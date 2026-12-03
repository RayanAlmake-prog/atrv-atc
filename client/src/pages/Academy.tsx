import { useRef, useState } from 'react';
import { useApp, useAsync } from '../app';
import { PageHead } from '../components/ui';
import { LESSONS, SECTIONS, lessonById, type Level, type Drill } from '../data/academy';
import { parsePilot } from '../atc/nlu';
import { gradeReadback } from '../atc/engine';
import { parseCallsign, spokenCallsign } from '../data/airlines';
import { startListening, availableStt, speak, loadVoices, type Listener, type SttMode } from '../audio/speech';
import { radio } from '../audio/radio';

const LV: Record<Level, string> = { beginner: 'Beginner', intermediate: 'Intermediate', professional: 'Professional' };

export function Academy() {
  const { p, user } = useApp();
  const prog = useAsync(() => p.getProgress(), []);
  const [lv, setLv] = useState<Level | 'all'>('all');
  const pr = prog.data ?? {};
  const done = LESSONS.filter(l => pr[l.id]?.best >= 7).length;
  return (
    <>
      <PageHead kicker="Training" title="Training academy">Short lessons on ICAO radiotelephony, each with a quiz and spoken readback drills graded by the same checker the controllers use. Scores are out of 10; 7+ counts as passed.</PageHead>
      <div className="row mb"><div className="seg">{(['all', 'beginner', 'intermediate', 'professional'] as const).map(k => <button key={k} className={lv === k ? 'on' : ''} onClick={() => setLv(k)}>{k === 'all' ? 'All levels' : LV[k]}</button>)}</div>
        <span className="pill gold">{done} of {LESSONS.length} lessons passed</span>{user && <span className="small">Your level: {LV[user.profile.level]}</span>}</div>
      <div className="meter mb" aria-label={`${done} of ${LESSONS.length} lessons passed`}><i style={{ width: `${(done / LESSONS.length) * 100}%` }} /></div>
      <div className="grid g2">
        {SECTIONS.map(sec => {
          const ls = LESSONS.filter(l => l.section === sec && (lv === 'all' || l.level === lv));
          if (!ls.length) return null;
          return (
            <div key={sec} className="card">
              <h2>{sec}</h2>
              <div className="stack">
                {ls.map(l => (
                  <a key={l.id} className="st-item" href={`#lesson-${l.id}`} style={{ color: 'inherit', textDecoration: 'none' }}>
                    <span><b>{l.title}</b><br /><small>{l.quiz.length} questions · {l.drills.length} voice drills</small></span>
                    <span className="pill">{LV[l.level]}</span>
                    <span className={`pill ${pr[l.id]?.best >= 7 ? 'ok' : pr[l.id] ? 'warn' : ''}`}>{pr[l.id] ? `${pr[l.id].best}/10` : 'New'}</span>
                  </a>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

export function Lesson({ id }: { id: string }) {
  const { p, toast } = useApp();
  const l = lessonById(id);
  const [answers, setAnswers] = useState<(number | null)[]>(() => (l ? l.quiz.map(() => null) : []));
  const [drillRes, setDrillRes] = useState<Record<number, { ok: boolean; notes: string[]; said: string; score: number }>>({});
  const [saved, setSaved] = useState<number | null>(null);
  if (!l) return <div className="card">Lesson not found. <a href="#academy">Academy</a></div>;
  const quizScore = answers.filter((a, i) => a === l.quiz[i].answer).length;
  const quizDone = answers.every(a => a !== null);
  const drillsDone = l.drills.every((_, i) => drillRes[i]);
  const total = l.quiz.length + l.drills.length;
  const pts = quizScore + Object.values(drillRes).reduce((a, r) => a + r.score, 0);
  const score10 = Math.round((pts / total) * 100) / 10;
  const finish = async () => {
    const prog = await p.getProgress().catch(() => ({}) as Record<string, any>);
    const prev = prog[l.id] ?? { best: 0, attempts: 0 };
    prog[l.id] = { best: Math.max(prev.best, score10), attempts: prev.attempts + 1, last: score10, at: new Date().toISOString() };
    try { await p.saveProgress(prog); setSaved(score10); toast(`Lesson score ${score10}/10 saved.`); } catch (e: any) { toast(e.message); }
  };
  return (
    <>
      <PageHead kicker={`${l.section} · ${LV[l.level]}`} title={l.title} actions={<a className="btn" href="#academy">All lessons</a>}>{l.intro}</PageHead>
      <div className="card lesson-body">
        <h3>Key points</h3><ul>{l.points.map((x, i) => <li key={i}>{x}</li>)}</ul>
        <h3>Examples</h3>{l.examples.map((x, i) => <div key={i} className="ex mb">{x}</div>)}
      </div>
      <div className="card mt">
        <h2>Quiz</h2>
        <div className="stack">
          {l.quiz.map((q, qi) => (
            <fieldset key={qi} style={{ border: 0, padding: 0, margin: 0 }}>
              <legend style={{ fontWeight: 600, marginBottom: 8 }}>{qi + 1}. {q.q}</legend>
              <div className="grid g2" style={{ gap: 8 }}>
                {q.options.map((o, oi) => {
                  const a = answers[qi];
                  const cls = a === null ? '' : oi === q.answer ? 'right' : oi === a ? 'wrong' : '';
                  return <button key={oi} className={`opt ${cls}`} disabled={a !== null} onClick={() => setAnswers(x => x.map((v, i) => (i === qi ? oi : v)))}>{o}</button>;
                })}
              </div>
              {answers[qi] !== null && <p className={answers[qi] === q.answer ? 'small' : 'err'} style={{ marginTop: 6 }}>{answers[qi] === q.answer ? '✓ Correct. ' : '✗ Not quite. '}{q.why}</p>}
            </fieldset>
          ))}
        </div>
      </div>
      {l.drills.length > 0 && <div className="card mt"><h2>Voice drills</h2><p className="small">Listen to the controller, then read back with your microphone (or type). Mandatory items and your callsign are checked.</p>
        <div className="stack">{l.drills.map((d, i) => <DrillBox key={i} d={d} res={drillRes[i]} onResult={r => setDrillRes(x => ({ ...x, [i]: r }))} />)}</div></div>}
      <div className="card mt">
        <div className="row between"><div><h2 style={{ margin: 0 }}>Score {quizDone && drillsDone ? `${score10}/10` : '—'}</h2><small>{quizScore}/{l.quiz.length} quiz · {Object.values(drillRes).reduce((a, r) => a + r.score, 0).toFixed(1)}/{l.drills.length} drills</small></div>
          <div className="row"><button onClick={() => { setAnswers(l.quiz.map(() => null)); setDrillRes({}); setSaved(null); }}>Retry</button><button className="primary" disabled={!quizDone || !drillsDone || saved !== null} onClick={finish}>{saved !== null ? 'Saved' : 'Save result'}</button></div></div>
      </div>
    </>
  );
}

function DrillBox({ d, res, onResult }: { d: Drill; res?: { ok: boolean; notes: string[]; said: string; score: number }; onResult(r: { ok: boolean; notes: string[]; said: string; score: number }): void }) {
  const { p, user, toast } = useApp();
  const [txt, setTxt] = useState(''); const [live, setLive] = useState(false); const [partial, setPartial] = useState('');
  const lis = useRef<Listener | null>(null);
  const modes = availableStt(p);
  const stt = (modes.includes(user?.profile.audio?.stt as SttMode) ? user!.profile.audio!.stt : modes[0]) as SttMode;
  const tel = parseCallsign(d.callsign).airline?.tel;
  const spokenAtc = d.atc.replace(d.atc.split(',')[0], spokenCallsign(d.callsign));
  const grade = (said: string) => {
    const pp = parsePilot(said, d.callsign, tel, true);
    const g = gradeReadback(d.items, pp);
    const notes = [...g.notes];
    if (!pp.callsignHeard) notes.push('Callsign missing — end your readback with it.');
    const itemsOk = d.items.length - g.missing.length - g.wrong.length;
    const score = Math.max(0, itemsOk / d.items.length - (pp.callsignHeard ? 0 : 0.2));
    onResult({ ok: g.ok && pp.callsignHeard, notes: notes.length ? notes : ['All mandatory items read back correctly.'], said, score: Math.round(score * 10) / 10 });
  };
  const play = async () => {
    radio.ensure();
    const vs = await loadVoices(p);
    const v = vs.find(x => x.engine === 'piper') ?? vs.find(x => x.engine === 'claude') ?? vs[0];
    try { await speak(p, v?.id ?? null, spokenAtc, { rate: user?.profile.audio?.rate ?? 1, quality: 0.9 }); } catch (e: any) { toast(`Voice unavailable: ${e.message}`); }
  };
  const down = () => { if (live) return; try { radio.ensure(); radio.pttClick(true); lis.current = startListening(p, stt, d.callsign, setPartial); setLive(true); } catch (e: any) { toast(e.message); } };
  const up = async () => { const l = lis.current; if (!l) return; lis.current = null; setLive(false); radio.pttClick(false); try { const t = await l.stop(); setPartial(''); if (t) { setTxt(t); grade(t); } else toast('Nothing heard.'); } catch (e: any) { setPartial(''); toast(e.message); } };
  return (
    <div className="card tight">
      <div className="row between"><div className="ex" style={{ flex: 1 }}>ATC: {d.atc}</div><button className="sky small-btn" onClick={play}>▶ Listen</button></div>
      <div className="row mt">
        {stt !== 'none' && <button className={`small-btn ${live ? 'danger' : ''}`} onPointerDown={e => { e.preventDefault(); down(); }} onPointerUp={up} onPointerLeave={() => live && up()} style={{ touchAction: 'none' }}>{live ? 'Release to send' : 'Hold to read back'}</button>}
        <form className="row" style={{ flex: 1 }} onSubmit={e => { e.preventDefault(); if (txt.trim()) grade(txt); }}><input value={txt} onChange={e => setTxt(e.target.value)} placeholder="Type your readback" style={{ flex: 1 }} aria-label="Readback" /><button className="small-btn">Check</button></form>
      </div>
      {partial && <div className="small mt">{partial}</div>}
      {res && <div className={`note mt ${res.ok ? '' : 'warn'}`}><b>{res.ok ? '✓ Correct readback' : '△ Needs correction'}</b> · {Math.round(res.score * 10)}/10<br />{res.notes.join(' ')}<br /><small>Model answer: {d.model}</small></div>}
    </div>
  );
}
