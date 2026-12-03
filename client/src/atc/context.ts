// Builds everything the ATC engine needs for a flight: real airport units, runways, weather.
import { airport, runwaysOf, freqsOf, getOverrides, runwayEnds, runwayHeading, type Runway } from '../data/store';
import { buildStations, type AirportStations } from './stations';
import type { EngineContext, Wx } from './engine';
import type { FlightPlan } from './types';
import type { Platform } from '../platform/types';
import { decodeMetar, ageMinutes } from '../lib/metar';
import { distanceNm } from '../lib/geo';
import { loadAirports } from '../data/store';

export type WxMode = 'live' | 'manual' | 'training' | 'none';

export async function stationsFor(icao: string): Promise<{ st: AirportStations; rwys: Runway[] } | null> {
  const ap = await airport(icao);
  if (!ap) return null;
  const [rwys, freqs] = await Promise.all([runwaysOf(icao), freqsOf(icao)]);
  return { st: buildStations(ap, freqs), rwys };
}

/** Live METAR → engine weather. Returns null if unavailable or older than 3 h (never presented as current). */
export async function liveWx(p: Platform, icao: string): Promise<{ wx: Wx | null; note: string }> {
  if (!p.weather) return { wx: null, note: 'Live weather requires the ATRV server (not available in this deployment).' };
  try {
    const r = await p.weather(icao);
    if (!r.metar) return { wx: null, note: `No METAR available for ${icao}${r.errors?.length ? ` (${r.errors[0]})` : ''}.` };
    const m = decodeMetar(r.metar.raw);
    const age = ageMinutes(m);
    if (age != null && age > 180) return { wx: null, note: `Latest METAR for ${icao} is ${Math.round(age / 60)} h old — not used.` };
    return { wx: { windDir: m.windDir, windKt: m.windKt, gustKt: m.gustKt, qnh: m.qnh, source: 'live', raw: m.raw, time: m.time?.toISOString() }, note: `METAR ${icao} ${age != null ? age + ' min old' : ''} — ${r.source}` };
  } catch (e: any) { return { wx: null, note: `Weather unavailable: ${e.message}` }; }
}

/** Training weather: a plausible, clearly-labelled simulated wind/QNH (never shown as real). */
export function trainingWx(rwys: Runway[], seed: string): Wx {
  let h = 0; for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const ends = runwayEnds(rwys);
  const main = ends.sort((a, b) => (b.len ?? 0) - (a.len ?? 0))[0];
  const hdg = main ? runwayHeading(main) ?? 0 : (h % 36) * 10;
  const dir = Math.round(((hdg + ((h % 41) - 20) + 360) % 360) / 10) * 10 || 360;
  return { windDir: dir, windKt: 4 + (h % 13), qnh: 1005 + (h % 18), source: 'training' };
}

export async function buildContext(p: Platform, flight: FlightPlan, wxMode: WxMode, manualMetar?: { dep?: string; dest?: string }): Promise<{ ctx: EngineContext; notes: string[] }> {
  const notes: string[] = [];
  const [d, a] = await Promise.all([stationsFor(flight.dep), stationsFor(flight.dest)]);
  if (!d || !a) throw new Error('Departure or destination airport not found in the database.');
  // En-route airports (used to name the area control unit along the route)
  const all = await loadAirports();
  const pts = [d.st.airport, ...flight.waypoints, a.st.airport];
  const near = all.filter(ap => ap.type === 'L' && pts.some(pt => distanceNm(pt, ap) < 200)).slice(0, 25);
  const enroute = (await Promise.all(near.map(ap => stationsFor(ap.icao)))).filter(Boolean).map(x => x!.st);

  let wxDep: Wx | null = null, wxDest: Wx | null = null;
  if (wxMode === 'live') {
    const [x, y] = await Promise.all([liveWx(p, flight.dep), liveWx(p, flight.dest)]);
    wxDep = x.wx; wxDest = y.wx; notes.push(x.note, y.note);
  } else if (wxMode === 'manual') {
    const dec = (raw?: string): Wx | null => { if (!raw?.trim()) return null; const m = decodeMetar(raw); return { windDir: m.windDir, windKt: m.windKt, gustKt: m.gustKt, qnh: m.qnh, source: 'manual', raw: m.raw }; };
    wxDep = dec(manualMetar?.dep); wxDest = dec(manualMetar?.dest);
    notes.push('Weather from METARs you entered.');
  } else if (wxMode === 'training') {
    wxDep = trainingWx(d.rwys, flight.dep + flight.id); wxDest = trainingWx(a.rwys, flight.dest + flight.id);
    notes.push('Simulated training weather (not real).');
  } else notes.push('No weather: the controller will not give wind or QNH.');

  const o = getOverrides();
  const ils = Object.entries(o.runways ?? {}).filter(([k, v]) => k.startsWith(flight.dest + '/') && v.ils && /ils/i.test(v.ils)).map(([k]) => k.split('/')[1]);
  for (const st of [d.st, a.st]) {
    for (const u of Object.values(st.units)) if (u?.freqSource === 'simulated') notes.push(`${u.name}: ${u.note}`);
    if (st.taAssumed) notes.push(`${st.airport.icao}: transition altitude assumed ${st.ta.toLocaleString()} ft (verify in AIP).`);
  }
  const ctx: EngineContext = {
    flight, dep: d.st, dest: a.st, depRwys: d.rwys, destRwys: a.rwys, enroute, wxDep, wxDest,
    sids: o.procedures?.[flight.dep]?.sids, stars: o.procedures?.[flight.dest]?.stars, ilsRunways: ils,
    ai: p.ai,
    loadAirport: async icao => { const s = await stationsFor(icao); return s ? { st: s.st, rwys: s.rwys, wx: wxMode === 'training' ? trainingWx(s.rwys, icao) : null } : null; },
  };
  return { ctx, notes: notes.filter(Boolean) };
}
