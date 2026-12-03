import { useState } from 'react';
import { useApp, useAsync, Loading, ErrorBox, fmtDate } from '../app';
import { PageHead, ConfirmButton } from '../components/ui';
import { getOverrides, setOverrides, type Overrides } from '../data/store';

type Tab = 'overview' | 'users' | 'settings' | 'data' | 'logs';

export function Admin() {
  const { p, user } = useApp();
  const [tab, setTab] = useState<Tab>(p.admin ? 'overview' : 'data');
  if (user?.role !== 'admin') return <div className="card"><h1>Administration</h1><p>Administrator access is required.</p></div>;
  const tabs: [Tab, string][] = p.admin ? [['overview', 'Overview & services'], ['users', 'Users'], ['settings', 'Settings'], ['data', 'Aviation data'], ['logs', 'Logs & errors']] : [['data', 'Aviation data']];
  return (
    <>
      <PageHead kicker="Administration" title="Control room">{p.admin ? 'Users, permissions, services, settings, data corrections and logs.' : 'As the owner of this deployment you can enter verified aviation data (with its source).'}</PageHead>
      <div className="seg mb" role="tablist">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'overview' && <Overview />}{tab === 'users' && <Users />}{tab === 'settings' && <Settings />}{tab === 'data' && <DataEditor />}{tab === 'logs' && <Logs />}
    </>
  );
}

function Overview() {
  const { p } = useApp();
  const u = useAsync(() => p.admin!.usage(), []);
  if (u.loading) return <Loading />; if (u.error) return <ErrorBox msg={u.error} />;
  const d = u.data;
  const byService: Record<string, { calls: number; units: number }> = {};
  for (const r of d.daily) { const s = (byService[r.service] ||= { calls: 0, units: 0 }); s.calls += r.calls; s.units += r.units; }
  return (
    <>
      <div className="grid g3 mb"><div className="card stat"><b>{d.totals.users}</b><span>users</span></div><div className="card stat"><b>{d.totals.flights}</b><span>flights</span></div><div className="card stat"><b>{d.totals.sessions}</b><span>active sessions</span></div></div>
      <div className="grid g2">
        <div className="card"><h3>External services</h3><table><tbody>
          {([['Anthropic Claude (AI understanding, debriefs)', d.services.anthropic, 'ANTHROPIC_API_KEY'], ['Piper neural voices', d.services.piperVoices > 0, `${d.services.piperVoices} voices installed`], ['ElevenLabs voices & STT', d.services.elevenlabs, 'ELEVENLABS_API_KEY'], ['FAA NOTAM API', d.services.notam, 'FAA_NOTAM_CLIENT_ID/SECRET'], ['OpenSky live traffic', d.services.opensky, 'OPENSKY_CLIENT_ID/SECRET (anonymous access is rate-limited)']] as const).map(([n, ok, h]) => (
            <tr key={n}><td>{n}<br /><small>{h}</small></td><td className="num"><span className={`pill ${ok ? 'ok' : 'warn'}`}>{ok ? 'Configured' : 'Not configured'}</span></td></tr>
          ))}
        </tbody></table><p className="small mt">Keys are read from the server environment only and never sent to browsers.</p></div>
        <div className="card"><h3>Usage — last 30 days</h3>{Object.keys(byService).length ? <table><thead><tr><th>Service</th><th className="num">Calls</th><th className="num">Units</th></tr></thead><tbody>{Object.entries(byService).map(([k, v]) => <tr key={k}><td>{k}</td><td className="num">{v.calls.toLocaleString()}</td><td className="num">{v.units.toLocaleString()}</td></tr>)}</tbody></table> : <p className="small">No usage recorded yet.</p>}<small>Units: characters for TTS, seconds for STT, tokens for AI.</small></div>
      </div>
    </>
  );
}

function Users() {
  const { p, user, toast } = useApp();
  const us = useAsync(() => p.admin!.users(), []);
  const act = async (fn: () => Promise<void>, msg: string) => { try { await fn(); toast(msg); us.reload(); } catch (e: any) { toast(e.message); } };
  if (us.loading) return <Loading />; if (us.error) return <ErrorBox msg={us.error} />;
  return (
    <div className="card tight"><table className="stack-t"><thead><tr><th>Email</th><th>Pilot</th><th>Role</th><th className="num">Flights</th><th>Joined / last login</th><th /></tr></thead><tbody>
      {us.data!.map((u: any) => <tr key={u.id} style={{ opacity: u.disabled ? 0.55 : 1 }}>
        <td data-l="Email">{u.email}{u.disabled ? <span className="pill bad" style={{ marginLeft: 6 }}>disabled</span> : null}</td><td data-l="Pilot">{u.profile.pilotName || '—'} <small>{u.profile.callsign}</small></td>
        <td data-l="Role"><span className={`pill ${u.role === 'admin' ? 'gold' : ''}`}>{u.role}</span></td><td data-l="Flights" className="num">{u.flights}</td><td data-l="Dates"><small>{fmtDate(u.created_at)}<br />{fmtDate(u.last_login)}</small></td>
        <td>{u.id !== user!.id && <div className="row" style={{ gap: 6 }}>
          <button className="small-btn" onClick={() => act(() => p.admin!.updateUser(u.id, { role: u.role === 'admin' ? 'pilot' : 'admin' }), 'Role updated.')}>{u.role === 'admin' ? 'Make pilot' : 'Make admin'}</button>
          <button className="small-btn" onClick={() => act(() => p.admin!.updateUser(u.id, { disabled: !u.disabled }), u.disabled ? 'Account enabled.' : 'Account disabled.')}>{u.disabled ? 'Enable' : 'Disable'}</button>
          <ConfirmButton className="small-btn" label="Delete" confirmLabel="Delete user & flights" onConfirm={() => act(() => p.admin!.deleteUser(u.id), 'User deleted.')} /></div>}</td>
      </tr>)}
    </tbody></table></div>
  );
}

function Settings() {
  const { p, toast } = useApp();
  const st = useAsync(() => p.admin!.settings(), []);
  const [s, setS] = useState<any>(null);
  const cur = s ?? st.data;
  if (st.loading) return <Loading />; if (st.error) return <ErrorBox msg={st.error} />;
  const set = (k: string, v: any) => setS({ ...cur, [k]: v });
  return (
    <div className="card" style={{ maxWidth: 760 }}>
      <form className="stack" onSubmit={async e => { e.preventDefault(); try { setS(await p.admin!.saveSettings(cur)); toast('Settings saved.'); } catch (er: any) { toast(er.message); } }}>
        <label className="check"><input type="checkbox" checked={cur.registrationOpen} onChange={e => set('registrationOpen', e.target.checked)} />Allow new registrations</label>
        <label className="check"><input type="checkbox" checked={cur.aiEnabled} onChange={e => set('aiEnabled', e.target.checked)} />Enable AI features (Claude)</label>
        <label className="check"><input type="checkbox" checked={cur.liveTrafficEnabled} onChange={e => set('liveTrafficEnabled', e.target.checked)} />Enable live traffic (OpenSky)</label>
        <div className="fields">
          <label>AI model<input value={cur.aiModel} onChange={e => set('aiModel', e.target.value)} /></label>
          <label>AI calls / user / day<input type="number" min={0} value={cur.aiDailyCallsPerUser} onChange={e => set('aiDailyCallsPerUser', +e.target.value)} /></label>
          <label>TTS characters / user / day<input type="number" min={0} value={cur.ttsDailyCharsPerUser} onChange={e => set('ttsDailyCharsPerUser', +e.target.value)} /></label>
          <label>STT seconds / user / day<input type="number" min={0} value={cur.sttDailySecondsPerUser} onChange={e => set('sttDailySecondsPerUser', +e.target.value)} /></label>
        </div>
        <label>Maintenance banner (shown to all users)<input value={cur.maintenanceMessage} onChange={e => set('maintenanceMessage', e.target.value)} maxLength={200} /></label>
        <div><button className="primary">Save settings</button></div>
      </form>
    </div>
  );
}

function Logs() {
  const { p } = useApp();
  const [lv, setLv] = useState('');
  const l = useAsync(() => p.admin!.logs(lv || undefined), [lv]);
  return (
    <div className="card tight">
      <div className="row mb"><div className="seg">{[['', 'All'], ['error', 'Errors'], ['warn', 'Warnings'], ['info', 'Info']].map(([k, n]) => <button key={k} className={lv === k ? 'on' : ''} onClick={() => setLv(k)}>{n}</button>)}</div><button className="small-btn" onClick={l.reload}>Refresh</button></div>
      {l.loading ? <Loading /> : l.error ? <ErrorBox msg={l.error} /> : !l.data?.length ? <div className="empty">No log entries.</div> : (
        <table className="stack-t"><thead><tr><th>Time</th><th>Level</th><th>Message</th><th>Details</th></tr></thead><tbody>
          {l.data.map((r: any) => <tr key={r.id}><td data-l="Time"><small>{fmtDate(r.ts)}</small></td><td data-l="Level"><span className={`pill ${r.level === 'error' ? 'bad' : r.level === 'warn' ? 'warn' : ''}`}>{r.level}</span></td><td data-l="Message">{r.msg}</td><td data-l="Details"><small className="mono">{r.meta}</small></td></tr>)}
        </tbody></table>
      )}
    </div>
  );
}

const SECTIONS: { k: keyof Overrides; title: string; help: string; example: any }[] = [
  { k: 'runways', title: 'Runway declared distances, lighting, ILS', help: 'Key "ICAO/RWY". Distances in metres from the State AIP AD 2.13; ILS from AD 2.19.', example: { 'OEJN/34C': { tora: 3800, toda: 3860, asda: 3800, lda: 3800, ils: 'ILS CAT I 109.9 IJCC', lighting: 'HIALS, PAPI, CL, TDZ', source: 'GACA AIP Saudi Arabia AD 2 OEJN', updated: '2026-11-27' } } },
  { k: 'freqs', title: 'Frequencies (replace dataset for an airport)', help: 'Key ICAO → list of {type, desc, mhz, source, updated}. Type uses DEL, GND, TWR, DEP, APP, CTR, ATIS.', example: { OEJN: [{ type: 'TWR', desc: 'Jeddah Tower', mhz: 118.2, source: 'AIP', updated: '2026-11-27' }] } },
  { k: 'procedures', title: 'SIDs and STARs', help: 'Names only (charts are not redistributed). Key ICAO.', example: { OEJN: { sids: ['EXAMPLE1A'], stars: ['EXAMPLE1B'], source: 'AIP AD 2.24', updated: '2026-11-27' } } },
  { k: 'images', title: 'Airport photos', help: 'Only images you have the right to use, of the correct airport. Key ICAO.', example: { OEJN: { url: 'https://upload.wikimedia.org/…', credit: 'Author', license: 'CC BY-SA 4.0', source: 'Wikimedia Commons' } } },
  { k: 'stationVoices', title: 'Default station voices', help: 'Station key (e.g. OEJN-TWR) → voice id from the voice library.', example: { 'OEJN-TWR': 'piper:en_GB-vctk-medium:p243' } },
  { k: 'performance', title: 'Certified take-off performance tables', help: 'Only from certified AFM/FCOM data with the document reference. Exact-match lookup; never interpolated.', example: [{ aircraft: 'A20N', source: 'Operator FCOM ref …', updated: '2026-11-27', rows: [{ weightKg: 70000, flaps: '1+F', runwayCond: 'Dry', paFt: 0, tempC: 30, v1: 0, vr: 0, v2: 0 }] }] },
  { k: 'aircraftNotes', title: 'Aircraft notes', help: 'Type designator → note shown on the aircraft page.', example: { A20N: 'Fleet note…' } },
];

function DataEditor() {
  const { p, toast } = useApp();
  const [o, setO] = useState<Overrides>(() => JSON.parse(JSON.stringify(getOverrides())));
  const [text, setText] = useState<Record<string, string>>(() => Object.fromEntries(SECTIONS.map(s => [s.k, JSON.stringify(getOverrides()[s.k] ?? (Array.isArray(s.example) ? [] : {}), null, 2)])));
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  if (!p.saveOverrides) return <div className="note warn">Data editing is not available in this deployment.</div>;
  const parse = (k: string, v: string) => {
    setText(t => ({ ...t, [k]: v }));
    try { const j = JSON.parse(v || 'null'); setO(x => ({ ...x, [k]: j ?? undefined })); setErrs(e => ({ ...e, [k]: '' })); }
    catch (e: any) { setErrs(er => ({ ...er, [k]: e.message })); }
  };
  const validate = (): string | null => {
    for (const [k, v] of Object.entries(o.runways ?? {})) if (!/^[A-Z0-9]{4}\/\w{1,4}$/.test(k) || !v.source || !v.updated) return `Runway entry ${k}: key must be ICAO/RWY and source + updated are required.`;
    for (const t of o.performance ?? []) if (!t.source || !t.aircraft || !Array.isArray(t.rows)) return 'Every performance table needs aircraft, source and rows.';
    for (const [k, v] of Object.entries(o.images ?? {})) if (!v.url?.startsWith('https://') || !v.license || !v.credit) return `Image ${k}: https url, credit and license are required.`;
    for (const [k, v] of Object.entries(o.procedures ?? {})) if (!v.source) return `Procedures ${k}: source is required.`;
    return null;
  };
  const save = async () => {
    if (Object.values(errs).some(Boolean)) return toast('Fix the JSON errors first.');
    const v = validate(); if (v) return toast(v);
    setBusy(true);
    try { await p.saveOverrides!(o); setOverrides(o); toast('Aviation data saved. It is now used by all pages and controllers.'); } catch (e: any) { toast(e.message); } finally { setBusy(false); }
  };
  return (
    <>
      <div className="note gold mb">Enter only values from official sources (State AIP, certified manuals) and always fill in <b>source</b> and <b>updated</b>. These corrections override the community dataset everywhere in ATRV.</div>
      <div className="grid g2">
        {SECTIONS.map(s => (
          <div key={s.k} className="card tight">
            <h3>{s.title}</h3><p className="small">{s.help}</p>
            <textarea value={text[s.k]} onChange={e => parse(s.k, e.target.value)} spellCheck={false} style={{ fontFamily: 'var(--mono)', fontSize: 13, minHeight: 160 }} aria-label={s.title} />
            {errs[s.k] && <div className="err">{errs[s.k]}</div>}
            <details><summary className="small">Example format</summary><pre className="ex">{JSON.stringify(s.example, null, 2)}</pre></details>
          </div>
        ))}
      </div>
      <div className="row mt"><button className="primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save aviation data'}</button></div>
    </>
  );
}
