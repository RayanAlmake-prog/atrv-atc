import { useEffect, useState } from 'react';
import { useApp } from '../app';
import { PageHead, AirportInput } from '../components/ui';
import { loadVoices, previewVoice, defaultVoiceFor, stopSpeaking } from '../audio/speech';
import { airport } from '../data/store';
import type { VoiceDef } from '../platform/types';

const UNITS: [string, string][] = [['DEL', 'Delivery'], ['GND', 'Ground'], ['TWR', 'Tower'], ['DEP', 'Departure'], ['APP', 'Approach'], ['CTR', 'Control / Center']];

export function Voices() {
  const { p, user, setUser, toast } = useApp();
  const [voices, setVoices] = useState<VoiceDef[] | null>(null);
  const [q, setQ] = useState(''); const [g, setG] = useState(''); const [eng, setEng] = useState('');
  const [playing, setPlaying] = useState<string | null>(null);
  const [icao, setIcao] = useState('OEJN'); const [unit, setUnit] = useState('TWR'); const [country, setCountry] = useState<string | null>('SA');
  useEffect(() => { loadVoices(p, true).then(setVoices); }, []);
  useEffect(() => { airport(icao).then(a => setCountry(a?.country ?? null)); }, [icao]);
  const play = async (v: VoiceDef) => {
    setPlaying(v.id);
    try { await previewVoice(p, v, user?.profile.audio?.rate ?? 1); } catch (e: any) { toast(`Preview failed: ${e.message}`); } finally { setPlaying(null); }
  };
  const list = (voices ?? []).filter(v => (!g || v.gender === g) && (!eng || v.engine === eng) && (!q || `${v.name} ${v.accent} ${v.group}`.toLowerCase().includes(q.toLowerCase())));
  const groups = [...new Set(list.map(v => v.group))];
  const key = unit === 'CTR' ? null : `${icao}-${unit}`;
  const assigned = user?.profile.stationVoices ?? {};
  const assign = async (voiceId: string) => {
    if (!user) return;
    const k = key ?? `CTR-*`;
    const sv = { ...assigned, [k]: voiceId };
    try { setUser(await p.saveProfile({ ...user.profile, stationVoices: sv })); toast(`Voice saved for ${k}.`); } catch (e: any) { toast(e.message); }
  };
  const current = key ? assigned[key] ?? defaultVoiceFor(key, country, voices ?? []) : null;
  const engines = [...new Set((voices ?? []).map(v => v.engine))];
  return (
    <>
      <PageHead kicker="Audio" title="Voice library">Only voices that can actually play here are listed. Each station keeps the same voice for the whole flight; regions get matching accents by default.</PageHead>
      <div className="card mb">
        <h3>Assign a voice to a station</h3>
        <div className="fields">
          <AirportInput label="Airport" value={icao} onChange={v => setIcao(v)} />
          <label>Unit<select value={unit} onChange={e => setUnit(e.target.value)}>{UNITS.filter(u => u[0] !== 'CTR').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <div><small>Current voice for <b className="mono">{key}</b>:</small><br /><b>{voices?.find(v => v.id === current)?.name ?? '—'}</b> <small>{key && assigned[key] ? '(your choice)' : '(automatic)'}</small>
            {key && assigned[key] && <button className="ghost small-btn" onClick={async () => { const sv = { ...assigned }; delete sv[key]; setUser(await p.saveProfile({ ...user!.profile, stationVoices: sv })); }}>Reset</button>}</div>
        </div>
        <small style={{ display: 'block', marginTop: 8 }}>Pick “Use for {key}” on any voice below.</small>
      </div>
      <div className="row mb">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search accent or name" style={{ maxWidth: 300 }} aria-label="Search voices" />
        <div className="seg">{[['', 'All'], ['F', 'Female'], ['M', 'Male']].map(([k, l]) => <button key={k} className={g === k ? 'on' : ''} onClick={() => setG(k)}>{l}</button>)}</div>
        {engines.length > 1 && <div className="seg">{[['', 'All engines'], ...engines.map(e => [e, ({ piper: 'Neural (server)', elevenlabs: 'ElevenLabs', browser: 'This device', claude: 'Claude' } as any)[e]])].map(([k, l]) => <button key={k} className={eng === k ? 'on' : ''} onClick={() => setEng(k)}>{l}</button>)}</div>}
        <span className="pill">{list.length} voices</span>
      </div>
      {voices === null ? <p>Loading voices…</p> : !voices.length ? <div className="empty">No speech voices are available on this device or server. Controller messages will be shown as text.</div> : groups.map(gr => (
        <div key={gr} className="card tight mb">
          <h3>{gr}</h3>
          <table className="stack-t"><thead><tr><th>Voice</th><th>Gender</th><th>Accent</th><th>Licence</th><th /></tr></thead><tbody>
            {list.filter(v => v.group === gr).map(v => <tr key={v.id}>
              <td data-l="Voice"><b>{v.name}</b>{current === v.id && <span className="pill gold" style={{ marginLeft: 6 }}>{key}</span>}</td><td data-l="Gender">{v.gender === 'F' ? 'Female' : v.gender === 'M' ? 'Male' : '—'}</td><td data-l="Accent">{v.accent}</td><td data-l="Licence"><small>{v.license}</small></td>
              <td><div className="row" style={{ gap: 6 }}><button className="small-btn" onClick={() => (playing === v.id ? (stopSpeaking(), setPlaying(null)) : play(v))}>{playing === v.id ? 'Stop' : 'Preview'}</button>{key && <button className="small-btn ghost" onClick={() => assign(v.id)}>Use for {key}</button>}</div></td>
            </tr>)}
          </tbody></table>
        </div>
      ))}
      <p className="small">Neural voices: Piper (rhasspy/piper-voices) — each voice keeps its own dataset licence shown above; voices marked NC are for non-commercial use only. Device voices come from your operating system. ElevenLabs voices appear only when the server has an ElevenLabs key.</p>
    </>
  );
}
