import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useApp, uid, fmtDur } from '../app';
import { AirportInput, PageHead, FlightStrip } from '../components/ui';
import { MapCanvas } from '../components/MapCanvas';
import { airport, runwaysOf, runwayEnds, findWaypoint, getOverrides, type Airport, type Runway } from '../data/store';
import { AIRLINES, airlineByIcao } from '../data/airlines';
import { AIRCRAFT, aircraftByIcao } from '../data/aircraft';
import { pathLength, distanceNm } from '../lib/geo';
import type { FlightPlan, Waypoint } from '../atc/types';

const blank = (): FlightPlan => ({
  id: uid(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), status: 'planned',
  pilotName: '', callsign: '', airline: '', flightNumber: '', aircraft: 'A20N', dep: '', dest: '', rules: 'IFR', cruiseFt: 35000, depRunway: '',
  route: '', waypoints: [], pax: null, fuelKg: null, etd: '', notes: '', distanceNm: 0, eteMin: 0, cruiseKtas: 0,
});

/** Resolve route tokens to fixes: navaids and airports from the dataset. Airways/SIDs/STARs are kept as text only (no airway data). */
async function resolveRoute(route: string, from?: Airport): Promise<{ wps: Waypoint[]; unresolved: string[] }> {
  const toks = route.toUpperCase().split(/[\s,]+/).filter(Boolean);
  const wps: Waypoint[] = []; const unresolved: string[] = [];
  let near: { lat: number; lon: number } | undefined = from;
  for (const t of toks) {
    if (t === 'DCT' || /^[A-Z]{1,2}\d{1,4}[A-Z]?$/.test(t) && !/^\d/.test(t) && t.length <= 6 && /\d/.test(t)) { if (t !== 'DCT') unresolved.push(`${t} (airway — not in database)`); continue; }
    const ll = t.match(/^(\d{2})(\d{2})?([NS])(\d{3})(\d{2})?([EW])$/);
    if (ll) { const lat = (+ll[1] + (+(ll[2] || 0)) / 60) * (ll[3] === 'S' ? -1 : 1), lon = (+ll[4] + (+(ll[5] || 0)) / 60) * (ll[6] === 'W' ? -1 : 1); wps.push({ ident: t, lat, lon, type: 'Coordinates' }); near = { lat, lon }; continue; }
    const w = await findWaypoint(t, near);
    if (w) { wps.push({ ident: w.ident, lat: w.lat, lon: w.lon, type: w.type, name: w.name }); near = w; }
    else unresolved.push(t);
  }
  return { wps, unresolved };
}

export function FlightNew({ editId }: { editId?: string }) {
  const { p, user, toast, go } = useApp();
  const [f, setF] = useState<FlightPlan>(() => {
    const b = blank(); const pr = user?.profile;
    if (pr) { b.pilotName = pr.pilotName; b.callsign = pr.callsign; b.airline = pr.airline; b.aircraft = pr.aircraft || 'A20N'; }
    const ac = aircraftByIcao(b.aircraft); if (ac) b.cruiseFt = ac.typicalFL * 100;
    return b;
  });
  const [dep, setDep] = useState<Airport>(); const [dest, setDest] = useState<Airport>();
  const [depRwys, setDepRwys] = useState<Runway[]>([]); const [arrRwys, setArrRwys] = useState<Runway[]>([]);
  const [unresolved, setUnresolved] = useState<string[]>([]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');

  useEffect(() => { if (editId) p.getFlight(editId).then(x => x && setF(x)); }, [editId]);
  useEffect(() => { if (f.dep.length === 4) { airport(f.dep).then(setDep); runwaysOf(f.dep).then(setDepRwys); } else { setDep(undefined); setDepRwys([]); } }, [f.dep]);
  useEffect(() => { if (f.dest.length === 4) { airport(f.dest).then(setDest); runwaysOf(f.dest).then(setArrRwys); } else { setDest(undefined); setArrRwys([]); } }, [f.dest]);
  useEffect(() => {
    const t = setTimeout(() => resolveRoute(f.route, dep).then(r => { setUnresolved(r.unresolved); setF(x => ({ ...x, waypoints: r.wps })); }), 350);
    return () => clearTimeout(t);
  }, [f.route, dep?.icao]);

  const ac = aircraftByIcao(f.aircraft);
  const pts = useMemo(() => (dep && dest ? [dep, ...f.waypoints, dest] : []), [dep, dest, f.waypoints]);
  const dist = pts.length ? pathLength(pts) : 0;
  const ktas = ac?.cruiseKtas ?? 430;
  const ete = dist ? Math.round((dist / ktas) * 60 + 18) : 0; // +18 min allowance for climb/descent & manoeuvring, still-air
  const set = <K extends keyof FlightPlan>(k: K, v: FlightPlan[K]) => setF(x => ({ ...x, [k]: v }));
  const procs = getOverrides().procedures;
  const sids = dep ? procs?.[dep.icao]?.sids : undefined, stars = dest ? procs?.[dest.icao]?.stars : undefined;
  const directDist = dep && dest ? distanceNm(dep, dest) : 0;

  const submit = async (e: FormEvent, open: boolean) => {
    e.preventDefault(); setErr('');
    if (!dep || !dest) return setErr('Choose departure and destination airports from the list.');
    if (!/^[A-Z0-9]{2,10}$/.test(f.callsign)) return setErr('Callsign must be 2–10 letters/digits, e.g. SVA123 or HZABC.');
    if (dep.icao === dest.icao && f.rules === 'IFR') return setErr('For a local flight choose VFR, or pick a different destination.');
    if (ac && f.cruiseFt > ac.ceilingFt) return setErr(`Requested level is above the ${ac.name} service ceiling (${ac.ceilingFt.toLocaleString()} ft).`);
    if (ac && dist > ac.rangeNm) toast(`Note: route is longer than the typical range of the ${ac.name}.`);
    setBusy(true);
    const fl: FlightPlan = { ...f, distanceNm: Math.round(dist), eteMin: ete, cruiseKtas: ktas, updatedAt: new Date().toISOString() };
    try { await p.saveFlight(fl); toast('Flight plan saved.'); go(open ? `atc-${fl.id}` : 'history'); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const rwyOpts = (rw: Runway[]) => runwayEnds(rw).filter(e => e.id && /^\d/.test(e.id)).map(e => e.id);

  return (
    <>
      <PageHead kicker="Flight registration" title={editId ? 'Edit flight plan' : 'File a new flight'}>Everything here is saved with the flight and used by the controllers: your callsign, route, requested level and runway.</PageHead>
      <form className="stack" onSubmit={e => submit(e, true)}>
        <div className="card">
          <h2>Crew & aircraft</h2>
          <div className="fields">
            <label>Pilot name<input value={f.pilotName} onChange={e => set('pilotName', e.target.value)} required maxLength={80} /></label>
            <label>Airline<select value={f.airline} onChange={e => { const a = airlineByIcao(e.target.value); setF(x => ({ ...x, airline: e.target.value, callsign: a ? a.icao + (x.flightNumber || '') : x.callsign })); }}>
              <option value="">Private / general aviation</option>{AIRLINES.map(a => <option key={a.icao} value={a.icao}>{a.name} ({a.icao})</option>)}</select></label>
            <label>Flight number<input value={f.flightNumber} inputMode="numeric" onChange={e => { const n = e.target.value.replace(/[^0-9A-Z]/gi, '').slice(0, 5).toUpperCase(); setF(x => ({ ...x, flightNumber: n, callsign: x.airline ? x.airline + n : x.callsign })); }} maxLength={5} placeholder="123" /></label>
            <label>Callsign<input value={f.callsign} onChange={e => set('callsign', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10))} required placeholder="SVA123 / HZABC" />
              <small>{airlineByIcao(f.callsign.slice(0, 3)) ? `Spoken as “${airlineByIcao(f.callsign.slice(0, 3))!.tel} ${f.callsign.slice(3)}”` : 'Registration or airline code + number'}</small></label>
            <label>Aircraft<select value={f.aircraft} onChange={e => { const a = aircraftByIcao(e.target.value); setF(x => ({ ...x, aircraft: e.target.value, cruiseFt: a ? Math.min(x.cruiseFt, a.ceilingFt) : x.cruiseFt })); }}>
              {AIRCRAFT.map(a => <option key={a.icao} value={a.icao}>{a.name} ({a.icao})</option>)}</select></label>
            <label>Flight rules<div className="seg">{(['IFR', 'VFR'] as const).map(r => <button type="button" key={r} className={f.rules === r ? 'on' : ''} onClick={() => setF(x => ({ ...x, rules: r, cruiseFt: r === 'VFR' ? Math.min(x.cruiseFt, 9500) : x.cruiseFt }))}>{r}</button>)}</div></label>
          </div>
        </div>
        <div className="card">
          <h2>Route</h2>
          <div className="fields">
            <AirportInput label="Departure" value={f.dep} onChange={v => set('dep', v)} required />
            <AirportInput label="Destination" value={f.dest} onChange={v => set('dest', v)} required />
            <label>Requested level (ft)<input type="number" min={1000} max={ac?.ceilingFt ?? 51000} step={500} value={f.cruiseFt} onChange={e => set('cruiseFt', +e.target.value)} required /><small>{f.cruiseFt >= 18000 ? `FL${Math.round(f.cruiseFt / 100)}` : `${f.cruiseFt.toLocaleString()} ft`}{ac ? ` · typical FL${ac.typicalFL}, ceiling ${ac.ceilingFt.toLocaleString()} ft` : ''}</small></label>
            <label>Departure runway<select value={f.depRunway} onChange={e => set('depRunway', e.target.value)}><option value="">Assigned by ATC (wind)</option>{rwyOpts(depRwys).map(r => <option key={r}>{r}</option>)}</select></label>
            <label>Arrival runway (request)<select value={f.arrRunway ?? ''} onChange={e => set('arrRunway', e.target.value)}><option value="">Assigned by ATC (wind)</option>{rwyOpts(arrRwys).map(r => <option key={r}>{r}</option>)}</select></label>
            <label>ETD (UTC)<input type="datetime-local" value={f.etd ? f.etd.slice(0, 16) : ''} onChange={e => set('etd', e.target.value ? e.target.value + ':00Z' : '')} /></label>
          </div>
          <label className="mt">Route / waypoints<input value={f.route} onChange={e => set('route', e.target.value.toUpperCase())} placeholder="e.g. DCT ALSOD DCT RIBOK  (navaids, airports or 2440N04530E)" spellCheck={false} />
            <small>{f.waypoints.length ? `Resolved: ${f.waypoints.map(w => `${w.ident}${w.type ? ' (' + w.type + ')' : ''}`).join(' → ')}` : 'Leave empty for a direct route.'}{unresolved.length ? ` · Not found: ${unresolved.join(', ')}` : ''}</small></label>
          <p className="small mt">Waypoints are matched against OurAirports navaids (VOR/NDB/DME) and airports. Airway and RNAV-fix data is not in the database, so airways are kept as text and the route is drawn direct between known points.</p>
          <div className="grid g2 mt">
            <div className="note">{sids?.length ? <>SIDs at {dep!.icao}: <b>{sids.join(', ')}</b> <small>({procs![dep!.icao].source})</small></> : <>SID data unavailable for {dep?.icao || 'departure'} — the controller will clear you via radar vectors or as filed. Check the AIP for published procedures.</>}</div>
            <div className="note">{stars?.length ? <>STARs at {dest!.icao}: <b>{stars.join(', ')}</b> <small>({procs![dest!.icao].source})</small></> : <>STAR data unavailable for {dest?.icao || 'destination'} — expect radar vectors.</>}</div>
          </div>
        </div>
        <div className="card">
          <h2>Load & notes</h2>
          <div className="fields">
            <label>Passengers / souls<input type="number" min={0} max={900} value={f.pax ?? ''} onChange={e => set('pax', e.target.value === '' ? null : +e.target.value)} /></label>
            <label>Fuel on board (kg)<input type="number" min={0} max={400000} value={f.fuelKg ?? ''} onChange={e => set('fuelKg', e.target.value === '' ? null : +e.target.value)} /></label>
          </div>
          <label className="mt">Notes<textarea value={f.notes} onChange={e => set('notes', e.target.value)} maxLength={1000} /></label>
        </div>

        {dep && dest && <div className="card">
          <div className="row between"><h2>Flight plan</h2><span className="pill sky">{Math.round(dist)} NM · ETE {fmtDur(ete)}</span></div>
          <FlightStrip f={{ ...f, distanceNm: dist, eteMin: ete }} />
          <dl className="kv mt"><dt>Great-circle distance</dt><dd>{Math.round(directDist)} NM direct · {Math.round(dist)} NM via route</dd><dt>ETE estimate</dt><dd>{fmtDur(ete)} at {ktas} kt TAS, still air, +18 min climb/descent allowance (not a dispatch calculation)</dd></dl>
          <div className="fig mt" style={{ minHeight: 360 }}>
            <MapCanvas center={{ lat: (dep.lat + dest.lat) / 2, lon: (dep.lon + dest.lon) / 2 }} rangeNm={Math.max(60, directDist * 0.7)} route={pts} routeLabels={pts.map((x: any) => ({ p: x, label: x.icao ?? x.ident }))} ariaLabel={`Route map ${dep.icao} to ${dest.icao}`} />
          </div>
        </div>}

        {err && <div className="note bad" role="alert">{err}</div>}
        <div className="row">
          <button className="primary" disabled={busy}>Save & open ATC</button>
          <button type="button" disabled={busy} onClick={e => submit(e as any, false)}>Save for later</button>
        </div>
      </form>
    </>
  );
}
