import { useState } from 'react';
import { useAsync } from '../app';
import { PageHead, AirportInput, SafetyNote } from '../components/ui';
import { AIRCRAFT } from '../data/aircraft';
import { airport, runwaysOf, runwayEnds, runwayHeading, getOverrides } from '../data/store';
import { pressureAltitude, densityAltitude, windComponents, ftToM } from '../lib/geo';

export function Performance() {
  const [ac, setAc] = useState('A20N');
  const [icao, setIcao] = useState('OEJN');
  const [rwy, setRwy] = useState('');
  const [tow, setTow] = useState(70000);
  const [oat, setOat] = useState(30); const [qnh, setQnh] = useState(1013);
  const [wdir, setWdir] = useState(330); const [wkt, setWkt] = useState(10);
  const [flaps, setFlaps] = useState('');
  const [cond, setCond] = useState('Dry');
  const ap = useAsync(() => airport(icao), [icao]);
  const rws = useAsync(() => runwaysOf(icao), [icao]);
  const ends = runwayEnds(rws.data ?? []).filter(e => /^\d/.test(e.id));
  const end = ends.find(e => e.id === rwy) ?? ends[0];
  const elev = end?.elev ?? ap.data?.elev ?? 0;
  const pa = pressureAltitude(elev, qnh), da = densityAltitude(pa, oat);
  const wc = end ? windComponents(runwayHeading(end) ?? 0, wdir, wkt) : null;
  const table = getOverrides().performance?.find(t => t.aircraft === ac);
  // Only exact-match lookups in an admin-entered certified table; no interpolation or extrapolation.
  const row = table?.rows.find(r => r.weightKg === tow && (!flaps || r.flaps === flaps) && r.runwayCond === cond && (r.paFt == null || Math.abs(r.paFt - pa) < 250) && (r.tempC == null || r.tempC === oat));
  return (
    <>
      <PageHead kicker="Reference" title="Take-off performance">Environmental calculations are standard-atmosphere arithmetic. Take-off speeds are shown only from certified data entered by an administrator, with its source — never estimated.</PageHead>
      <div className="grid g2">
        <div className="card">
          <div className="fields">
            <label>Aircraft<select value={ac} onChange={e => setAc(e.target.value)}>{AIRCRAFT.map(a => <option key={a.icao} value={a.icao}>{a.name} ({a.icao})</option>)}</select></label>
            <AirportInput label="Airport" value={icao} onChange={v => { setIcao(v); setRwy(''); }} />
            <label>Runway<select value={end?.id ?? ''} onChange={e => setRwy(e.target.value)}>{ends.map(e => <option key={e.id}>{e.id}</option>)}</select></label>
            <label>Take-off weight (kg)<input type="number" step={500} value={tow} onChange={e => setTow(+e.target.value)} /></label>
            <label>Flaps / config<input value={flaps} onChange={e => setFlaps(e.target.value)} placeholder="e.g. 1+F" /></label>
            <label>Runway condition<select value={cond} onChange={e => setCond(e.target.value)}><option>Dry</option><option>Wet</option><option>Contaminated</option></select></label>
            <label>OAT (°C)<input type="number" value={oat} onChange={e => setOat(+e.target.value)} /></label>
            <label>QNH (hPa)<input type="number" value={qnh} onChange={e => setQnh(+e.target.value)} /></label>
            <label>Wind direction (°)<input type="number" min={0} max={360} value={wdir} onChange={e => setWdir(+e.target.value)} /></label>
            <label>Wind speed (kt)<input type="number" min={0} value={wkt} onChange={e => setWkt(+e.target.value)} /></label>
          </div>
        </div>
        <div className="stack">
          <div className="card">
            <h3>Conditions</h3>
            <dl className="kv"><dt>Runway elevation</dt><dd>{Math.round(elev).toLocaleString()} ft</dd><dt>Runway length</dt><dd>{end?.len ? `${end.len.toLocaleString()} ft (${Math.round(ftToM(end.len)).toLocaleString()} m) — physical length, not TORA` : '—'}</dd>
              <dt>Pressure altitude</dt><dd>{Math.round(pa).toLocaleString()} ft</dd><dt>Density altitude</dt><dd>{Math.round(da).toLocaleString()} ft</dd>
              <dt>Headwind</dt><dd>{wc ? (wc.head >= 0 ? `${wc.head.toFixed(0)} kt` : `${(-wc.head).toFixed(0)} kt TAILWIND`) : '—'}</dd><dt>Crosswind</dt><dd>{wc ? `${Math.abs(wc.cross).toFixed(0)} kt from the ${wc.cross >= 0 ? 'right' : 'left'}` : '—'}</dd></dl>
            <small style={{ display: 'block', marginTop: 8 }}>PA = elevation + (1013.25 − QNH) × 27 ft; DA = PA + 118.8 × (OAT − ISA). Wind is treated as true, against true runway heading.</small>
          </div>
          <div className="card">
            <h3>V1 / VR / V2</h3>
            {row ? (<>
              <div className="grid g3"><div className="stat"><b>{row.v1}</b><span>V1 (kt)</span></div><div className="stat"><b>{row.vr}</b><span>VR (kt)</span></div><div className="stat"><b>{row.v2}</b><span>V2 (kt)</span></div></div>
              <small style={{ display: 'block', marginTop: 8 }}>From: {table!.source} (entered {table!.updated}). Exact table row; no interpolation.</small>
            </>) : (
              <div className="note warn"><b>Performance Data Unavailable</b><br />{table ? 'No exact row in the certified table for these inputs (ATRV never interpolates or extrapolates).' : `No certified performance data is loaded for this aircraft.`} Use your aircraft’s certified documentation or the performance tool of your simulator aircraft.</div>
            )}
          </div>
        </div>
      </div>
      <div className="mt"><SafetyNote /></div>
    </>
  );
}
