import { useApp, useAsync, Loading, ErrorBox, fmtDate, fmtDur } from '../app';
import { PageHead, FlightStrip, ConfirmButton } from '../components/ui';
import { MapCanvas } from '../components/MapCanvas';
import { airport } from '../data/store';
import { displayCallsign } from '../data/airlines';
import { PHASE_LABEL } from '../atc/types';

export function History() {
  const { p, toast } = useApp();
  const fl = useAsync(() => p.listFlights(), []);
  const del = async (id: string) => { try { await p.deleteFlight(id); fl.reload(); toast('Flight deleted.'); } catch (e: any) { toast(e.message); } };
  return (
    <>
      <PageHead kicker="Logbook" title="Flight history" actions={<a className="btn primary" href="#flight-new">New flight</a>}>Every flight keeps its plan, transcript, instructions, phases, errors, score and debrief.</PageHead>
      {fl.loading ? <Loading /> : fl.error ? <ErrorBox msg={fl.error} /> : !fl.data?.length ? <div className="empty">No flights yet.</div> : (
        <div className="card tight"><table className="stack-t"><thead><tr><th>Date</th><th>Callsign</th><th>Route</th><th>Aircraft</th><th>Status</th><th className="num">Score</th><th /></tr></thead><tbody>
          {fl.data.map(f => <tr key={f.id}>
            <td data-l="Date">{fmtDate(f.updatedAt)}</td><td data-l="Callsign"><b>{displayCallsign(f.callsign)}</b></td><td data-l="Route" className="mono">{f.dep} → {f.dest}<br /><small>{Math.round(f.distanceNm)} NM · {fmtDur(f.eteMin)}</small></td><td data-l="Aircraft">{f.aircraft}</td>
            <td data-l="Status"><span className={`pill ${f.status === 'completed' ? 'ok' : f.status === 'active' ? 'sky' : ''}`}>{f.status}</span></td><td data-l="Score" className="num">{f.score ?? '—'}</td>
            <td><div className="row" style={{ gap: 6 }}><a className="btn small-btn" href={`#flight-${f.id}`}>Details</a>{f.status !== 'completed' && <a className="btn small-btn sky" href={`#atc-${f.id}`}>ATC</a>}<ConfirmButton className="small-btn" label="Delete" confirmLabel="Delete flight" onConfirm={() => del(f.id)} /></div></td>
          </tr>)}
        </tbody></table></div>
      )}
    </>
  );
}

export function FlightView({ id }: { id: string }) {
  const { p } = useApp();
  const d = useAsync(async () => {
    const f = await p.getFlight(id); if (!f) return null;
    const [a, b] = await Promise.all([airport(f.dep), airport(f.dest)]);
    return { f, a, b };
  }, [id]);
  if (d.loading) return <Loading />;
  if (d.error) return <ErrorBox msg={d.error} />;
  if (!d.data) return <div className="card">Flight not found. <a href="#history">History</a></div>;
  const { f, a, b } = d.data; const s = f.session;
  const pts = a && b ? [a, ...f.waypoints, b] : [];
  const instructions = s?.log.filter(t => t.from === 'ATC' && t.readback?.length) ?? [];
  const phases = s?.events.filter(e => e.text.startsWith('Phase:')) ?? [];
  return (
    <>
      <PageHead kicker={`Flight · ${fmtDate(f.createdAt)}`} title={`${displayCallsign(f.callsign)} ${f.dep} → ${f.dest}`} actions={<>{f.status !== 'completed' && <a className="btn sky" href={`#atc-${f.id}`}>Open ATC</a>}<a className="btn" href={`#flight-edit-${f.id}`}>Edit plan</a></>} />
      <FlightStrip f={f} />
      <div className="grid g3 mt">
        <div className="card stat"><b>{f.score ?? '—'}<small>/10</small></b><span>radio score</span></div>
        <div className="card stat"><b>{s?.errors.length ?? 0}</b><span>errors corrected</span></div>
        <div className="card stat"><b>{s ? PHASE_LABEL[s.phase] : 'Not flown'}</b><span>last phase</span></div>
      </div>
      {f.summary && <div className="card mt"><h2>Debrief</h2><p style={{ whiteSpace: 'pre-wrap' }}>{f.summary}</p></div>}
      <div className="grid g2 mt">
        <div className="card"><h3>Flight plan</h3><dl className="kv"><dt>Pilot</dt><dd>{f.pilotName || '—'}</dd><dt>Airline / flight</dt><dd>{f.airline || '—'} {f.flightNumber}</dd><dt>Rules</dt><dd>{f.rules}</dd><dt>Requested level</dt><dd>{f.cruiseFt.toLocaleString()} ft</dd><dt>Runways</dt><dd>{s ? `${s.depRunway || '—'} / ${s.arrRunway || '—'}` : f.depRunway || 'ATC'}</dd><dt>Route</dt><dd className="mono">{f.route || 'DCT'}</dd><dt>Souls / fuel</dt><dd>{f.pax ?? '—'} / {f.fuelKg ? f.fuelKg.toLocaleString() + ' kg' : '—'}</dd><dt>Notes</dt><dd>{f.notes || '—'}</dd></dl></div>
        <div className="fig" style={{ minHeight: 320 }}>{a && b && <MapCanvas center={{ lat: (a.lat + b.lat) / 2, lon: (a.lon + b.lon) / 2 }} rangeNm={Math.max(40, f.distanceNm * 0.65)} route={pts} routeLabels={[{ p: a, label: a.icao }, { p: b, label: b.icao }]} own={s ? { icao24: 'own', callsign: f.callsign, lat: s.ac.lat, lon: s.ac.lon, alt: s.ac.alt, gs: s.ac.gs, hdg: s.ac.hdg, source: 'sim' } : null} ariaLabel="Route map" />}</div>
      </div>
      {s && <>
        <div className="grid g2 mt">
          <div className="card"><h3>Errors & corrections</h3>{s.errors.length ? <ul>{s.errors.map((e, i) => <li key={i}>{e.text}{e.fix && <><br /><small style={{ color: 'var(--ok)' }}>Correct: {e.fix}</small></>}</li>)}</ul> : <p className="small">No errors recorded.</p>}</div>
          <div className="card"><h3>Phases & instructions</h3><ul className="small">{phases.map((e, i) => <li key={i}>{e.text.replace('Phase: ', '')}</li>)}</ul><p className="small">{instructions.length} instructions requiring readback · {s.log.filter(t => t.from === 'PILOT').length} pilot transmissions</p></div>
        </div>
        <div className="card mt"><h3>Transcript</h3><div className="log" style={{ maxHeight: 'none' }}>{s.log.map(t => <div key={t.id} className={`tx ${t.from === 'ATC' ? 'atc' : t.from === 'PILOT' ? 'pilot' : 'sys'}`}><div className="who"><span>{t.from === 'PILOT' ? f.callsign : t.from === 'ATC' ? t.stationName : 'System'}</span></div><div className="t">{t.text}</div>{t.grade && <div className={`g ${t.grade.ok ? 'ok' : ''}`}>{t.grade.notes.join(' ')}</div>}</div>)}</div></div>
      </>}
    </>
  );
}
