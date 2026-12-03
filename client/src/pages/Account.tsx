import { useState, type FormEvent } from 'react';
import { useApp, useAsync, fmtDate } from '../app';
import { PageHead } from '../components/ui';
import { AIRLINES } from '../data/airlines';
import { AIRCRAFT } from '../data/aircraft';
import type { Profile as P } from '../platform/types';
import { availableStt } from '../audio/speech';
import { radio } from '../audio/radio';

export const DEFAULT_AUDIO = { radioFx: true, staticLevel: 0.25, volume: 0.9, rate: 1, stt: '', vox: false };

export function SignIn({ register }: { register?: boolean }) {
  const { p, setUser, go, user } = useApp();
  const [mode, setMode] = useState<'in' | 'up'>(register ? 'up' : 'in');
  const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [name, setName] = useState(''); const [cs, setCs] = useState('');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  if (p.kind !== 'server') return (
    <div className="card" style={{ maxWidth: 620 }}>
      <h1>Your account</h1>
      <p>{p.features.accounts === 'claude' ? 'In this deployment you are signed in with your Claude account — your profile and flights are private to you and saved automatically.' : 'This deployment has no account server, so your profile and flights are saved in this browser only.'}</p>
      <a className="btn primary" href="#profile">Open profile & settings</a>
    </div>
  );
  if (user) return <div className="card"><p>You are signed in as {user.email}.</p><a className="btn" href="#home">Continue</a></div>;
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const u = mode === 'in' ? await p.login!(email, pw) : await p.register!(email, pw, { pilotName: name, callsign: cs });
      setUser(u); go(mode === 'up' ? 'profile' : 'home');
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div style={{ maxWidth: 480, margin: '4vh auto' }}>
      <div className="card">
        <div className="kicker">ATRV ATC</div>
        <h1>{mode === 'in' ? 'Sign in' : 'Create your pilot account'}</h1>
        <form className="stack" onSubmit={submit}>
          {mode === 'up' && <>
            <label>Pilot name<input value={name} onChange={e => setName(e.target.value)} required maxLength={80} autoComplete="name" /></label>
            <label>Default callsign<input value={cs} onChange={e => setCs(e.target.value.toUpperCase())} placeholder="e.g. SVA123 or HZABC" maxLength={10} /></label>
          </>}
          <label>Email<input type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" /></label>
          <label>Password<input type="password" value={pw} onChange={e => setPw(e.target.value)} required minLength={mode === 'up' ? 10 : 1} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} />{mode === 'up' && <small>At least 10 characters.</small>}</label>
          {err && <div className="err" role="alert">{err}</div>}
          <button className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Create account'}</button>
        </form>
        <hr />
        <button className="ghost" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setErr(''); }}>{mode === 'in' ? 'New here? Create an account' : 'Already registered? Sign in'}</button>
      </div>
    </div>
  );
}

export function Profile() {
  const { p, user, setUser, toast, go } = useApp();
  const [f, setF] = useState<P | null>(user ? { ...user.profile, audio: { ...DEFAULT_AUDIO, ...user.profile.audio } } : null);
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState({ cur: '', next: '' });
  const flights = useAsync(() => p.listFlights(), []);
  const progress = useAsync(() => p.getProgress(), []);
  if (!user || !f) return <div className="card">Loading profile…</div>;
  const set = (k: keyof P, v: any) => setF({ ...f, [k]: v });
  const setA = (k: string, v: any) => { const audio = { ...DEFAULT_AUDIO, ...f.audio, [k]: v }; setF({ ...f, audio }); radio.setOpts({ enabled: audio.radioFx, staticLevel: audio.staticLevel, volume: audio.volume }); };
  const save = async (e: FormEvent) => { e.preventDefault(); setBusy(true); try { setUser(await p.saveProfile(f)); toast('Profile saved.'); } catch (e: any) { toast(`Could not save: ${e.message}`); } finally { setBusy(false); } };
  const stt = availableStt(p);
  const done = flights.data?.filter(x => x.status === 'completed') ?? [];
  const prog = progress.data ?? {};
  return (
    <>
      <PageHead kicker="Pilot" title="Profile & settings" actions={p.logout && <button className="ghost" onClick={async () => { await p.logout!(); setUser(null); go('home'); }}>Sign out</button>}>
        {p.kind === 'server' ? user.email : p.features.accounts === 'claude' ? 'Private to your Claude account.' : 'Stored in this browser.'}
      </PageHead>
      <form onSubmit={save} className="stack">
        <div className="card">
          <h2>Pilot</h2>
          <div className="fields">
            <label>Pilot name<input value={f.pilotName} onChange={e => set('pilotName', e.target.value)} maxLength={80} /></label>
            <label>Airline<select value={f.airline} onChange={e => set('airline', e.target.value)}><option value="">Private / none</option>{AIRLINES.map(a => <option key={a.icao} value={a.icao}>{a.name} ({a.icao}) — “{a.tel}”</option>)}</select></label>
            <label>Default callsign<input value={f.callsign} onChange={e => set('callsign', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} maxLength={10} placeholder="SVA123" /></label>
            <label>Preferred aircraft<select value={f.aircraft} onChange={e => set('aircraft', e.target.value)}>{AIRCRAFT.map(a => <option key={a.icao} value={a.icao}>{a.name} ({a.icao})</option>)}</select></label>
            <label>Training level<select value={f.level} onChange={e => set('level', e.target.value)}><option value="beginner">Beginner — prompts, suggestions, patient controllers</option><option value="intermediate">Intermediate — fewer hints</option><option value="professional">Professional — busy, concise, no prompts</option></select></label>
            <label>Interface language<select value={f.language} onChange={e => set('language', e.target.value)}><option value="en">English</option><option value="ar">العربية (planned — interface currently English)</option></select><small>ATC radiotelephony is always in English (ICAO standard).</small></label>
          </div>
        </div>
        <div className="card">
          <h2>Audio & microphone</h2>
          <div className="fields">
            <label className="check"><input type="checkbox" checked={f.audio!.radioFx} onChange={e => setA('radioFx', e.target.checked)} />Radio effect (VHF filter, squelch, click)</label>
            <label>Static level · {Math.round(f.audio!.staticLevel * 100)}%<input type="range" min={0} max={1} step={0.05} value={f.audio!.staticLevel} onChange={e => setA('staticLevel', +e.target.value)} /></label>
            <label>Volume · {Math.round(f.audio!.volume * 100)}%<input type="range" min={0} max={1} step={0.05} value={f.audio!.volume} onChange={e => setA('volume', +e.target.value)} /></label>
            <label>Controller speech rate · {f.audio!.rate.toFixed(2)}×<input type="range" min={0.75} max={1.35} step={0.05} value={f.audio!.rate} onChange={e => setA('rate', +e.target.value)} /></label>
            <label>Speech recognition<select value={f.audio!.stt || stt[0]} onChange={e => setA('stt', e.target.value)}>
              {stt.map(m => <option key={m} value={m}>{({ webspeech: 'Browser speech recognition', server: 'Server Whisper / ElevenLabs (recorded audio)', dictation: 'Claude dictation', none: 'Not available — type' } as any)[m]}</option>)}
            </select></label>
            <label className="check"><input type="checkbox" checked={!!f.audio!.vox} onChange={e => setA('vox', e.target.checked)} />Tap-to-talk (press once to start, again to send) instead of hold</label>
          </div>
          <div className="row mt"><button type="button" onClick={async () => { radio.ensure(); radio.pttClick(true); radio.startBed(); setTimeout(() => { radio.stopBed(); radio.squelch(); }, 1200); }}>Test radio effect</button><a href="#voices">Choose controller voices →</a></div>
        </div>
        <div className="row"><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button></div>
      </form>

      {p.changePassword && (
        <div className="card mt" style={{ maxWidth: 620 }}>
          <h2>Change password</h2>
          <form className="fields" onSubmit={async e => { e.preventDefault(); try { await p.changePassword!(pw.cur, pw.next); setPw({ cur: '', next: '' }); toast('Password changed.'); } catch (er: any) { toast(er.message); } }}>
            <label>Current<input type="password" value={pw.cur} onChange={e => setPw({ ...pw, cur: e.target.value })} required autoComplete="current-password" /></label>
            <label>New (10+ characters)<input type="password" value={pw.next} minLength={10} onChange={e => setPw({ ...pw, next: e.target.value })} required autoComplete="new-password" /></label>
            <div style={{ alignSelf: 'end' }}><button>Change</button></div>
          </form>
        </div>
      )}

      <div className="grid g2 mt">
        <div className="card">
          <h2>Flight record</h2>
          <dl className="kv">
            <dt>Flights filed</dt><dd>{flights.data?.length ?? 0}</dd>
            <dt>Completed</dt><dd>{done.length}</dd>
            <dt>Average score</dt><dd>{done.length ? (done.reduce((a, x) => a + (x.score ?? 0), 0) / done.length).toFixed(1) + ' / 10' : '—'}</dd>
            <dt>Last flight</dt><dd>{flights.data?.[0] ? `${flights.data[0].dep} → ${flights.data[0].dest}, ${fmtDate(flights.data[0].updatedAt)}` : '—'}</dd>
          </dl>
          <a className="btn mt" href="#history">Open flight history</a>
        </div>
        <div className="card">
          <h2>Academy progress</h2>
          {Object.keys(prog).length ? <dl className="kv">{Object.entries(prog).filter(([, v]: any) => v && typeof v === 'object' && 'best' in v).map(([k, v]: any) => <><dt key={k + 'k'}>{k.replace(/-/g, ' ')}</dt><dd key={k + 'v'}>{v.best}/10 best · {v.attempts} attempt(s)</dd></>)}</dl> : <p className="small">No lessons completed yet.</p>}
          <a className="btn mt" href="#academy">Training academy</a>
        </div>
      </div>
    </>
  );
}
