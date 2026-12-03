// The ATC console: radio panel, push-to-talk, transcript, station list, aircraft state, mini radar.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp, Loading, ErrorBox } from '../app';
import { FlightStrip, PageHead, ConfirmButton } from '../components/ui';
import { MapCanvas } from '../components/MapCanvas';
import { AtcEngine } from '../atc/engine';
import { buildContext, type WxMode } from '../atc/context';
import { PHASE_LABEL, type FlightPlan, type Phase, type Tx } from '../atc/types';
import { fmtFreq } from '../lib/phonetics';
import { alongPath, distanceNm } from '../lib/geo';
import { loadVoices, defaultVoiceFor, speak, stopSpeaking, startListening, availableStt, type Listener, type SttMode } from '../audio/speech';
import { radio } from '../audio/radio';
import { getOverrides } from '../data/store';
import { makeTrainingTraffic, advanceTraffic, conflicts } from '../atc/traffic';
import type { Target, VoiceDef } from '../platform/types';
import { DEFAULT_AUDIO } from './Account';

const PHASES: Phase[] = ['PARKED', 'CLEARED', 'PUSHBACK', 'TAXI_OUT', 'HOLDING', 'TAKEOFF', 'DEPARTURE', 'CLIMB', 'CRUISE', 'DESCENT', 'APPROACH', 'FINAL', 'LANDING', 'TAXI_IN', 'ARRIVED'];
const fmtT = (s: number) => `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function Atc({ id }: { id?: string }) {
  const { p } = useApp();
  const [flight, setFlight] = useState<FlightPlan | null | undefined>(undefined);
  const [eng, setEng] = useState<AtcEngine | null>(null);
  const [err, setErr] = useState('');
  const [notes, setNotes] = useState<string[]>([]);
  useEffect(() => { if (id) p.getFlight(id).then(setFlight, e => setErr(e.message)); else setFlight(null); }, [id]);

  const start = async (opts: { wx: WxMode; metarDep?: string; metarDest?: string; mode: 'sim' | 'manual'; level: 'beginner' | 'professional' }) => {
    setErr('');
    try {
      const { ctx, notes } = await buildContext(p, flight!, opts.wx, { dep: opts.metarDep, dest: opts.metarDest });
      const e = new AtcEngine(ctx, undefined, { level: opts.level, mode: opts.mode, simRate: 1 });
      e.s.weatherSource = opts.wx;
      if (opts.metarDep) e.s.flags.metarDep = opts.metarDep;
      if (opts.metarDest) e.s.flags.metarDest = opts.metarDest;
      setNotes(notes); setEng(e);
    } catch (e: any) { setErr(e.message); }
  };
  // resume an existing session
  useEffect(() => {
    if (!flight?.session || eng) return;
    const s = flight.session;
    buildContext(p, flight, s.weatherSource, { dep: s.flags.metarDep as string, dest: s.flags.metarDest as string })
      .then(({ ctx, notes }) => { setNotes(notes); setEng(new AtcEngine(ctx, s)); })
      .catch(e => setErr(e.message));
  }, [flight]);

  if (err) return <><ErrorBox msg={err} /><p className="mt"><a href="#history">Back to flights</a></p></>;
  if (flight === undefined) return <Loading what="Loading flight" />;
  if (!flight) return (
    <div className="card"><h1>ATC console</h1><p>Choose a flight to work with ATC, or file a new one.</p><div className="row"><a className="btn primary" href="#flight-new">File a flight</a><a className="btn" href="#history">My flights</a></div></div>
  );
  if (!eng) return flight.session ? <Loading what="Restoring your session" /> : <Setup flight={flight} onStart={start} />;
  return <Console flight={flight} eng={eng} notes={notes} />;
}

function Setup({ flight, onStart }: { flight: FlightPlan; onStart(o: any): void }) {
  const { p, user } = useApp();
  const [wx, setWx] = useState<WxMode>(p.features.weather ? 'live' : 'training');
  const [mode, setMode] = useState<'sim' | 'manual'>('sim');
  const [level, setLevel] = useState<'beginner' | 'professional'>(user?.profile.level === 'professional' ? 'professional' : 'beginner');
  const [md, setMd] = useState(''); const [ma, setMa] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <>
      <PageHead kicker="ATC console" title={`Ready ${flight.callsign}?`}>Choose how the session runs. You can’t change weather after the first call; the rest can be changed in the console.</PageHead>
      <FlightStrip f={flight} />
      <div className="grid g3 mt">
        <div className="card">
          <h3>Weather for the controllers</h3>
          <div className="stack">
            {([['live', 'Live METAR', p.features.weather ? 'Latest real METAR via aviationweather.gov. Rejected if older than 3 h.' : 'Needs the ATRV server — not available here.'],
              ['manual', 'Paste METARs', 'Use real reports you copy from your source.'],
              ['training', 'Training weather', 'Simulated wind & QNH, clearly marked as not real.'],
              ['none', 'No weather', 'Controllers will not give wind or QNH.']] as const).map(([k, l, d]) => (
              <label key={k} className="check" style={{ alignItems: 'flex-start' }}><input type="radio" name="wx" disabled={k === 'live' && !p.features.weather} checked={wx === k} onChange={() => setWx(k)} /><span><b>{l}</b><br /><small>{d}</small></span></label>
            ))}
            {wx === 'manual' && <><label>{flight.dep} METAR<input value={md} onChange={e => setMd(e.target.value.toUpperCase())} placeholder={`${flight.dep} 031200Z 33012KT 9999 FEW040 30/12 Q1012`} /></label><label>{flight.dest} METAR<input value={ma} onChange={e => setMa(e.target.value.toUpperCase())} /></label></>}
          </div>
        </div>
        <div className="card">
          <h3>Aircraft data</h3>
          <div className="stack">
            <label className="check" style={{ alignItems: 'flex-start' }}><input type="radio" checked={mode === 'sim'} onChange={() => setMode('sim')} /><span><b>Built-in flight model</b><br /><small>ATRV flies your filed route and follows ATC instructions so the session progresses alongside your simulator.</small></span></label>
            <label className="check" style={{ alignItems: 'flex-start' }}><input type="radio" checked={mode === 'manual'} onChange={() => setMode('manual')} /><span><b>Manual entry</b><br /><small>You type altitude, heading, speed and route progress from your sim (e.g. MSFS on PS5, which has no data link).</small></span></label>
          </div>
        </div>
        <div className="card">
          <h3>Controller style</h3>
          <div className="stack">
            <label className="check" style={{ alignItems: 'flex-start' }}><input type="radio" checked={level === 'beginner'} onChange={() => setLevel('beginner')} /><span><b>Beginner</b><br /><small>Suggested calls, “readback correct” confirmations, patient pacing.</small></span></label>
            <label className="check" style={{ alignItems: 'flex-start' }}><input type="radio" checked={level === 'professional'} onChange={() => setLevel('professional')} /><span><b>Professional</b><br /><small>Concise, no prompts, line-up-and-wait and busier frequency.</small></span></label>
          </div>
        </div>
      </div>
      <div className="row mt"><button className="primary" disabled={busy} onClick={async () => { radio.ensure(); setBusy(true); await onStart({ wx, metarDep: md, metarDest: ma, mode, level }); setBusy(false); }}>{busy ? 'Connecting to ATC…' : 'Start session'}</button><a className="btn ghost" href={`#flight-edit-${flight.id}`}>Edit flight plan</a></div>
    </>
  );
}

function Console({ flight, eng, notes }: { flight: FlightPlan; eng: AtcEngine; notes: string[] }) {
  const { p, user, toast, go } = useApp();
  const [, bump] = useState(0);
  const refresh = useCallback(() => bump(x => x + 1), []);
  const [voices, setVoices] = useState<VoiceDef[]>([]);
  const [stby, setStby] = useState('');
  const [typed, setTyped] = useState('');
  const [live, setLive] = useState(false);
  const [partial, setPartial] = useState('');
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [showHint, setShowHint] = useState(user?.profile.level !== 'intermediate');
  const [traffic, setTraffic] = useState<Target[]>(() => makeTrainingTraffic(eng.s.ac, 8, flight.id.charCodeAt(0) + 7));
  const [trafficOn, setTrafficOn] = useState(true);
  const listener = useRef<Listener | null>(null);
  const queue = useRef<Tx[]>([]);
  const logRef = useRef<HTMLDivElement>(null);
  const dirty = useRef(false);
  const s = eng.s;
  const audio = { ...DEFAULT_AUDIO, ...user?.profile.audio };
  const stt = (availableStt(p).includes(audio.stt as SttMode) ? audio.stt : availableStt(p)[0]) as SttMode;

  useEffect(() => { loadVoices(p).then(setVoices); }, []);
  const voiceFor = useCallback((key: string) => {
    const st = eng.station(key);
    const ov = user?.profile.stationVoices?.[key] ?? getOverrides().stationVoices?.[key];
    const country = st?.airport ? (st.airport === eng.ctx.dep.airport.icao ? eng.ctx.dep.airport.country : st.airport === eng.ctx.dest.airport.icao ? eng.ctx.dest.airport.country : null) : eng.ctx.dep.airport.country;
    if (ov && voices.some(v => v.id === ov)) return ov;
    return defaultVoiceFor(key, country, voices);
  }, [voices]);

  // speech queue: one transmission at a time, never over the pilot
  const speakingRef = useRef(false), liveRef = useRef(false), busyRef = useRef(false);
  liveRef.current = live; busyRef.current = busy;
  const pump = useCallback(async (): Promise<void> => {
    if (speakingRef.current || liveRef.current) return;
    const tx = queue.current.shift(); if (!tx) return;
    const tuned = eng.stationByFreq(s.tunedFreq);
    if (tuned?.key !== tx.stationKey) return pump(); // not on that frequency → not heard
    speakingRef.current = true; setSpeaking(true);
    const q = s.ac.onGround ? 1 : Math.max(0.55, 1 - Math.min(distanceNm(s.ac, eng.ctx.dep.airport), distanceNm(s.ac, eng.ctx.dest.airport)) / 600);
    try { await speak(p, voiceFor(tx.stationKey), tx.spoken || tx.text, { rate: audio.rate, quality: tx.stationKey.includes('CTR') ? Math.min(q, 0.8) : q }); }
    catch (e: any) { toast(`Voice unavailable: ${e.message}. Showing text only.`); }
    finally { speakingRef.current = false; setSpeaking(false); }
  }, [voiceFor]);
  useEffect(() => { if (!speaking && !live && queue.current.length) pump(); }, [speaking, live, pump]);
  const enqueueRef = useRef<(t: Tx[]) => void>(() => {});
  const enqueue = (txs: Tx[]) => { const atc = txs.filter(t => t.from === 'ATC'); if (atc.length) { queue.current.push(...atc); pump(); } dirty.current = true; refresh(); };
  enqueueRef.current = enqueue;

  // first call on resume / start
  useEffect(() => { if (!s.log.length) eng.event('Tune the first unit and make your initial call.'); }, []);

  // simulation clock + autosave
  useEffect(() => {
    let last = performance.now();
    const iv = setInterval(() => {
      const now = performance.now(); const dt = Math.min(5, (now - last) / 1000); last = now;
      if (liveRef.current || busyRef.current) return;
      const txs = eng.tick(dt);
      if (trafficOn) advanceTraffic(traffic, dt * (s.mode === 'sim' ? s.simRate : 1));
      if (txs.length) enqueueRef.current(txs); else refresh();
    }, 1000);
    const save = setInterval(() => { if (dirty.current) persist('active'); }, 15000);
    return () => { clearInterval(iv); clearInterval(save); };
  }, [trafficOn]);
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' }); }, [s.log.length]);
  useEffect(() => () => { stopSpeaking(); listener.current?.cancel(); persist('active'); }, []);

  const persist = async (status: FlightPlan['status'], extra: Partial<FlightPlan> = {}) => {
    dirty.current = false;
    try { await p.saveFlight({ ...flight, ...extra, status, session: eng.s, score: eng.score() || undefined }); }
    catch (e: any) { dirty.current = true; toast(`Autosave failed: ${e.message}`); }
  };

  const send = async (text: string) => {
    text = text.trim(); if (!text) return;
    setBusy(true);
    try { enqueue(await eng.pilot(text)); } catch (e: any) { toast(e.message); } finally { setBusy(false); }
  };

  // push-to-talk
  const pttDown = () => {
    if (live) return;
    stopSpeaking(); speakingRef.current = false; setSpeaking(false); liveRef.current = true;
    radio.ensure(); radio.pttClick(true);
    try { listener.current = startListening(p, stt, `${flight.callsign} ${eng.station().name}`, setPartial); setLive(true); setPartial(''); }
    catch (e: any) { toast(e.message); }
  };
  const pttUp = async () => {
    if (!listener.current) return;
    const l = listener.current; listener.current = null; setLive(false); radio.pttClick(false);
    try { const t = await l.stop(); setPartial(''); if (t) await send(t); else toast('Nothing heard — try again, closer to the microphone.'); }
    catch (e: any) { setPartial(''); toast(e.message); }
  };
  const pttToggle = () => (live ? pttUp() : pttDown());
  // keyboard (Space) and gamepad (A / Cross) push-to-talk
  useEffect(() => {
    const kd = (e: KeyboardEvent) => { if (e.code === 'Space' && !e.repeat && !(e.target as HTMLElement).closest('input,textarea,select,button')) { e.preventDefault(); audio.vox ? pttToggle() : pttDown(); } };
    const ku = (e: KeyboardEvent) => { if (e.code === 'Space' && !audio.vox && !(e.target as HTMLElement).closest('input,textarea,select,button')) { e.preventDefault(); pttUp(); } };
    addEventListener('keydown', kd); addEventListener('keyup', ku);
    let raf = 0, was = false;
    const poll = () => { const gp = navigator.getGamepads?.().find(g => g); const pressed = !!gp?.buttons[0]?.pressed; if (pressed !== was) { was = pressed; if (audio.vox) { if (pressed) pttToggle(); } else pressed ? pttDown() : pttUp(); } raf = requestAnimationFrame(poll); };
    raf = requestAnimationFrame(poll);
    return () => { removeEventListener('keydown', kd); removeEventListener('keyup', ku); cancelAnimationFrame(raf); };
  });

  const swap = () => {
    const v = parseFloat(stby);
    if (!(v >= 108 && v <= 137)) return toast('Enter a VHF frequency between 118.000 and 136.975.');
    const prev = s.tunedFreq; eng.tune(v); setStby(prev ? prev.toFixed(3) : ''); dirty.current = true; refresh();
    radio.ensure(); radio.squelch();
  };
  const st = eng.station(), tuned = eng.stationByFreq(s.tunedFreq);
  const stations = useMemo(() => Object.entries(s.stations), [s.stations, Object.keys(s.stations).length]);
  const own: Target = { icao24: 'own', callsign: flight.callsign, lat: s.ac.lat, lon: s.ac.lon, alt: s.ac.alt, gs: s.ac.gs, hdg: s.ac.hdg, vs: s.ac.vs, onGround: s.ac.onGround, type: flight.aircraft, source: 'sim' };
  const conf = trafficOn ? conflicts(own, traffic) : [];
  const alerts = new Set(conf.filter(c => c.level === 'alert').flatMap(c => [c.a, c.b]));
  const phaseIdx = PHASES.indexOf(s.phase);
  const end = async () => {
    let summary = eng.debrief();
    if (p.ai) {
      try {
        summary += '\n\n' + (await p.ai(`You are an ATC instructor. Write a short debrief (max 120 words, plain text, no markdown) of a simulated flight for the pilot. Facts: ${eng.debrief()} Errors: ${s.errors.map(e => e.text).join(' | ') || 'none'}. Give 2 concrete tips on ICAO phraseology.`)).trim();
      } catch { /* optional */ }
    }
    await persist('completed', { summary });
    go(`flight-${flight.id}`);
  };

  return (
    <>
      <div className="row between mb">
        <div><div className="kicker">ATC console · {s.mode === 'sim' ? 'built-in flight model' : 'manual aircraft data'} · weather: {s.weatherSource}</div><h1 style={{ marginBottom: 0 }}>{flight.callsign} · {flight.dep} → {flight.dest}</h1></div>
        <div className="row"><span className="pill gold">Score {eng.score() || '—'}/10</span><span className="pill mono">{fmtT(s.simTime)}</span><ConfirmButton className="small-btn" label="End flight" confirmLabel="End & save debrief" onConfirm={end} /></div>
      </div>
      <FlightStrip f={flight} emergency={!!s.emergency} />
      <div className="phases mt" aria-label="Flight phase">{PHASES.map((ph, i) => <span key={ph} className={i < phaseIdx ? 'done' : i === phaseIdx ? 'cur' : ''}>{PHASE_LABEL[ph]}</span>)}</div>
      {notes.length > 0 && <details className="mt"><summary className="small">Session notes ({notes.length}) — data sources & simulated items</summary><ul className="small">{notes.map((n, i) => <li key={i}>{n}</li>)}</ul></details>}

      <div className="console mt">
        <div className="stack">
          <section className="radio" aria-label="Radio panel">
            <div className="freqs">
              <div className="freq"><div className="n">ACTIVE · {tuned ? tuned.name : 'no station'}</div><div className="v" aria-live="polite">{s.tunedFreq ? s.tunedFreq.toFixed(3) : '---.---'}</div></div>
              <button className="sky" onClick={swap} aria-label="Swap active and standby frequencies">⇆</button>
              <div className="freq stby"><div className="n">STANDBY</div><input value={stby} inputMode="decimal" aria-label="Standby frequency" placeholder="118.000" onChange={e => setStby(e.target.value.replace(/[^0-9.]/g, '').slice(0, 7))} onKeyDown={e => e.key === 'Enter' && swap()} /></div>
            </div>
            <div className="mt">
              <button className={`ptt ${live ? 'live' : ''} ${busy ? 'busy' : ''}`} disabled={stt === 'none'}
                onPointerDown={e => { e.preventDefault(); audio.vox ? pttToggle() : pttDown(); }} onPointerUp={() => !audio.vox && pttUp()} onPointerCancel={() => !audio.vox && pttUp()} onPointerLeave={() => !audio.vox && live && pttUp()} onContextMenu={e => e.preventDefault()}>
                {stt === 'none' ? 'Microphone unavailable — type below' : live ? (audio.vox ? 'TRANSMITTING — tap to send' : 'TRANSMITTING — release to send') : busy ? 'Controller is thinking…' : speaking ? 'Receiving… (press to interrupt)' : audio.vox ? 'TAP TO TALK' : 'HOLD TO TALK'}
              </button>
              <small style={{ display: 'block', marginTop: 6 }}>{stt !== 'none' && <>Hold the button, the Space bar or gamepad button A/✕ while you speak. </>}Recognition: {({ webspeech: 'browser', server: 'server Whisper', dictation: 'Claude dictation', none: 'none' } as any)[stt]}. <a href="#profile">Audio settings</a></small>
              {partial && <div className="ex mt" aria-live="polite">{partial}</div>}
            </div>
            <form className="row mt" onSubmit={e => { e.preventDefault(); send(typed); setTyped(''); }}>
              <input value={typed} onChange={e => setTyped(e.target.value)} placeholder="Or type your transmission…" aria-label="Type a transmission" style={{ flex: 1 }} />
              <button disabled={busy || !typed.trim()}>Send</button>
            </form>
          </section>

          {s.level === 'beginner' && (showHint ? <div className="suggest"><b>SUGGESTED CALL</b>{eng.suggestion()} <button className="ghost small-btn" onClick={() => send(eng.suggestion())} disabled={busy || eng.suggestion().startsWith('(') || /^Tune|^Flight complete/.test(eng.suggestion())}>Use</button></div> : <button className="ghost" onClick={() => setShowHint(true)}>Show hint</button>)}

          <section className="card tight" aria-label="Radio transcript">
            <div className="row between"><h3 style={{ margin: 0 }}>Transcript</h3><span className="small">{s.log.length} transmissions</span></div>
            <div className="log mt" ref={logRef}>
              {s.log.length === 0 && <div className="tx sys">Tune {st.name} {st.freq ? fmtFreq(st.freq) : ''} and make your first call.</div>}
              {s.log.map(t => (
                <div key={t.id} className={`tx ${t.from === 'ATC' ? 'atc' : t.from === 'PILOT' ? 'pilot' : 'sys'}`}>
                  <div className="who"><span>{t.from === 'PILOT' ? `${flight.callsign} → ${t.stationName}` : t.from === 'ATC' ? t.stationName : 'System'}{t.freq ? ` · ${t.freq.toFixed(3)}` : ''}</span><span>{fmtT(t.t)}</span></div>
                  <div className="t">{t.text}</div>
                  {t.grade && <div className={`g ${t.grade.ok ? 'ok' : ''}`}>{t.grade.ok ? '✓ ' : '△ '}{t.grade.notes.join(' ')}{t.aiAssisted ? ' (understood with AI help)' : ''}</div>}
                  {t.from === 'ATC' && <button className="ghost small-btn" style={{ marginTop: 4 }} onClick={() => { queue.current.unshift(t); pump(); }}>Replay</button>}
                </div>
              ))}
            </div>
          </section>
        </div>

        <div className="stack">
          <section className="card tight" aria-label="Stations">
            <h3>Stations</h3>
            <div className="st-list">
              {stations.map(([k, v]) => (
                <div key={k} className={`st-item ${k === s.stationKey ? 'cur' : ''}`}>
                  <span>{v.name}{k === s.stationKey && <small> · in control</small>}<br /><small>{v.freqSource === 'published' ? 'Published freq · OurAirports' : v.note || 'Simulated frequency'}</small></span>
                  <span className={`pill ${v.freqSource === 'published' ? 'ok' : 'warn'}`}>{v.freqSource === 'published' ? 'PUB' : 'SIM'}</span>
                  <button className="small-btn" disabled={v.freq == null} onClick={() => setStby(v.freq!.toFixed(3))}>{v.freq?.toFixed(3) ?? '—'}</button>
                </div>
              ))}
            </div>
            <small style={{ display: 'block', marginTop: 8 }}>Tap a frequency to load it in standby, then swap. Controllers only hear you on their own frequency.</small>
          </section>

          <section className="card tight" aria-label="Aircraft">
            <div className="row between"><h3 style={{ margin: 0 }}>Aircraft</h3>
              <div className="seg">{(['sim', 'manual'] as const).map(m => <button key={m} className={s.mode === m ? 'on' : ''} onClick={() => { s.mode = m; refresh(); }}>{m === 'sim' ? 'Built-in' : 'Manual'}</button>)}</div></div>
            {s.mode === 'sim' ? (
              <>
                <dl className="kv mt mono"><dt>ALT</dt><dd>{Math.round(s.ac.alt).toLocaleString()} ft {s.ac.vs > 100 ? '↑' : s.ac.vs < -100 ? '↓' : ''}</dd><dt>GS</dt><dd>{Math.round(s.ac.gs)} kt</dd><dt>HDG</dt><dd>{String(Math.round(s.ac.hdg)).padStart(3, '0')}°</dd><dt>CLEARED</dt><dd>{s.clearedAlt ? s.clearedAlt.toLocaleString() + ' ft' : '—'}</dd><dt>SQUAWK</dt><dd>{s.squawk}</dd><dt>TO DEST</dt><dd>{Math.round(eng.distToDest)} NM</dd></dl>
                <label className="mt">Simulation speed · {s.simRate}×<input type="range" min={1} max={8} step={1} value={s.simRate} onChange={e => { s.simRate = +e.target.value; refresh(); }} /></label>
              </>
            ) : (
              <div className="fields mt" style={{ gridTemplateColumns: 'repeat(2, minmax(0,1fr))' }}>
                <label>Altitude ft<input type="number" step={100} value={Math.round(s.ac.alt)} onChange={e => { eng.setAc({ alt: +e.target.value }); dirty.current = true; refresh(); }} /></label>
                <label>Heading °<input type="number" min={0} max={360} value={Math.round(s.ac.hdg)} onChange={e => { eng.setAc({ hdg: +e.target.value }); refresh(); }} /></label>
                <label>Ground speed kt<input type="number" min={0} max={700} value={Math.round(s.ac.gs)} onChange={e => { eng.setAc({ gs: +e.target.value }); refresh(); }} /></label>
                <label className="check" style={{ alignSelf: 'end' }}><input type="checkbox" checked={s.ac.onGround} onChange={e => { eng.setAc({ onGround: e.target.checked }); refresh(); }} />On ground</label>
                <label style={{ gridColumn: '1 / -1' }}>Route progress · {Math.round(s.ac.routeDist)} / {Math.round(eng.totalDist)} NM<input type="range" min={0} max={Math.round(eng.totalDist)} value={s.ac.routeDist} onChange={e => { const d = +e.target.value; const at = alongPath(eng.route, d); eng.setAc({ routeDist: d, lat: at.pos.lat, lon: at.pos.lon }); dirty.current = true; refresh(); }} /><small>Read “distance to destination” from your sim and move this to match. Squawk {s.squawk}.</small></label>
              </div>
            )}
          </section>

          <section className="card tight" aria-label="Radar">
            <div className="row between"><h3 style={{ margin: 0 }}>Radar</h3><label className="check small"><input type="checkbox" checked={trafficOn} onChange={e => setTrafficOn(e.target.checked)} />Training traffic</label></div>
            <div className="fig mt" style={{ minHeight: 300 }}>
              <MapCanvas radar center={s.ac} rangeNm={s.ac.onGround ? 12 : s.ac.alt > 20000 ? 80 : 35} route={eng.route} own={{ ...own, label: flight.callsign }} targets={trafficOn ? traffic : []} alerts={alerts} ariaLabel="Radar scope around your aircraft" showAirports />
            </div>
            {trafficOn && <small style={{ display: 'block', marginTop: 6 }}>Blue targets are simulated training traffic, not real aircraft. {conf.length ? <b style={{ color: 'var(--bad)' }}>{conf.length} traffic alert(s).</b> : 'No conflicts.'}</small>}
            {trafficOn && <button className="ghost small-btn mt" onClick={() => setTraffic(makeTrainingTraffic(s.ac, 8, Math.floor(Math.random() * 1e6)))}>New traffic</button>}
          </section>

          <section className="card tight" aria-label="Emergency">
            <h3>Emergency practice</h3>
            <p className="small">Declare on frequency, e.g. “MAYDAY MAYDAY MAYDAY, {st.name}, {flight.callsign}, engine failure, …”. Training only.</p>
            <div className="row">
              <button className="danger small-btn" onClick={() => setTyped(`MAYDAY MAYDAY MAYDAY, ${st.name}, ${flight.callsign}, engine failure, request immediate return, ${flight.pax ?? 150} persons on board`)}>MAYDAY template</button>
              <button className="small-btn" onClick={() => setTyped(`PAN PAN, PAN PAN, PAN PAN, ${st.name}, ${flight.callsign}, medical emergency on board, request priority landing`)}>PAN PAN template</button>
              <button className="small-btn" onClick={() => setTyped(`${st.name}, ${flight.callsign}, minimum fuel`)}>Minimum fuel</button>
            </div>
          </section>

          {s.errors.length > 0 && <section className="card tight"><h3>Corrections ({s.errors.length})</h3><ul className="small">{s.errors.slice(-6).map((e, i) => <li key={i}>{e.text}{e.fix && <><br /><span style={{ color: 'var(--ok)' }}>→ {e.fix}</span></>}</li>)}</ul></section>}
        </div>
      </div>
    </>
  );
}
