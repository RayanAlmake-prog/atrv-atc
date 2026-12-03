// Loads the bundled aviation datasets and merges admin overrides.
import { distanceNm, type LatLon } from '../lib/geo';

export interface Airport { icao: string; iata: string | null; name: string; city: string | null; country: string; lat: number; lon: number; elev: number | null; type: 'L' | 'M'; sched: 0 | 1; web: string | null; wiki: string | null }
export interface RunwayEnd { id: string; lat: number | null; lon: number | null; elev: number | null; hdg: number | null; dthr: number | null }
export interface Runway { len: number | null; wid: number | null; surf: string | null; lit: boolean; le: RunwayEnd; he: RunwayEnd }
export interface Freq { type: string; desc: string | null; mhz: number; source?: string; updated?: string }
export type Navaid = [string, string, string, number | null, number, number, string];
export interface Meta { generated: string; retrieved: string; sources: Record<string, { name: string; url: string; license: string; reliability?: string }>; counts: Record<string, number> }

/** Admin-maintained overrides (official values entered with their source). */
export interface Overrides {
  runways?: Record<string, { tora?: number; toda?: number; asda?: number; lda?: number; ils?: string; lighting?: string; source: string; updated: string }>; // key ICAO/RWY
  freqs?: Record<string, Freq[]>;   // replaces dataset list for an airport
  images?: Record<string, { url: string; credit: string; license: string; source: string }>;
  stationVoices?: Record<string, string>; // stationKey → voiceId
  procedures?: Record<string, { sids: string[]; stars: string[]; source: string; updated: string }>;
  performance?: { aircraft: string; source: string; updated: string; rows: { weightKg: number; flaps: string; v1: number; vr: number; v2: number; runwayCond: string; paFt?: number; tempC?: number }[] }[];
  aircraftNotes?: Record<string, string>;
}

let cache: Record<string, Promise<any>> = {};
const load = <T,>(name: string): Promise<T> => (cache[name] ||= fetch(`data/${name}.json`).then(r => {
  if (!r.ok) throw new Error(`Failed to load ${name}`);
  return r.json();
}));

export const loadAirports = () => load<Airport[]>('airports');
export const loadRunways = () => load<Record<string, Runway[]>>('runways');
export const loadFreqs = () => load<Record<string, Freq[]>>('freqs');
export const loadNavaids = () => load<Navaid[]>('navaids');
export const loadCountries = () => load<Record<string, string>>('countries');
export const loadWorld = () => load<{ land: number[][]; lakes: number[][] }>('world');
export const loadMeta = () => load<Meta>('meta');

let overrides: Overrides = {};
export const setOverrides = (o: Overrides) => { overrides = o || {}; };
export const getOverrides = () => overrides;

let apIndex: Map<string, Airport> | null = null;
export async function airport(icao: string): Promise<Airport | undefined> {
  if (!apIndex) apIndex = new Map((await loadAirports()).map(a => [a.icao, a]));
  return apIndex.get(icao.toUpperCase());
}
export async function runwaysOf(icao: string): Promise<Runway[]> {
  return (await loadRunways())[icao.toUpperCase()] ?? [];
}
export async function freqsOf(icao: string): Promise<Freq[]> {
  const o = overrides.freqs?.[icao.toUpperCase()];
  if (o?.length) return o;
  return ((await loadFreqs())[icao.toUpperCase()] ?? []).map(f => ({ ...f, source: 'OurAirports' }));
}

export async function searchAirports(q: string, limit = 20): Promise<Airport[]> {
  const list = await loadAirports();
  const s = q.trim().toLowerCase();
  if (!s) return list.filter(a => a.type === 'L').slice(0, limit);
  const scored: [number, Airport][] = [];
  for (const a of list) {
    let sc = 0;
    if (a.icao.toLowerCase() === s) sc = 100;
    else if (a.iata?.toLowerCase() === s) sc = 95;
    else if (a.icao.toLowerCase().startsWith(s)) sc = 60;
    else if (a.city?.toLowerCase().startsWith(s)) sc = 50;
    else if (a.name.toLowerCase().includes(s)) sc = 40;
    else if (a.city?.toLowerCase().includes(s)) sc = 30;
    if (sc) scored.push([sc + (a.type === 'L' ? 5 : 0) + a.sched, a]);
  }
  return scored.sort((x, y) => y[0] - x[0]).slice(0, limit).map(x => x[1]);
}

export async function nearestAirports(p: LatLon, n = 5, maxNm = 300): Promise<(Airport & { dist: number })[]> {
  const list = await loadAirports();
  return list.map(a => ({ ...a, dist: distanceNm(p, a) })).filter(a => a.dist <= maxNm).sort((a, b) => a.dist - b.dist).slice(0, n);
}

export async function findWaypoint(ident: string, near?: LatLon): Promise<{ ident: string; name: string; type: string; lat: number; lon: number } | null> {
  const id = ident.toUpperCase();
  const ap = await airport(id);
  if (ap) return { ident: id, name: ap.name, type: 'Airport', lat: ap.lat, lon: ap.lon };
  const nav = (await loadNavaids()).filter(n => n[0] === id);
  if (!nav.length) return null;
  const best = near ? nav.sort((a, b) => distanceNm(near, { lat: a[4], lon: a[5] }) - distanceNm(near, { lat: b[4], lon: b[5] }))[0] : nav[0];
  return { ident: best[0], name: best[1], type: best[2], lat: best[4], lon: best[5] };
}

/** Runway end helpers */
export function runwayEnds(rwys: Runway[]) {
  const ends: (RunwayEnd & { len: number | null; wid: number | null; surf: string | null; lit: boolean; opp: RunwayEnd })[] = [];
  for (const r of rwys) {
    ends.push({ ...r.le, len: r.len, wid: r.wid, surf: r.surf, lit: r.lit, opp: r.he });
    if (r.he?.id) ends.push({ ...r.he, len: r.len, wid: r.wid, surf: r.surf, lit: r.lit, opp: r.le });
  }
  return ends;
}
export function runwayHeading(end: RunwayEnd): number | null {
  if (end.hdg != null) return end.hdg;
  const n = parseInt(end.id, 10);
  return Number.isFinite(n) ? n * 10 : null; // magnetic-ish estimate from designator
}

const SURFACE: Record<string, string> = { ASP: 'Asphalt', ASPH: 'Asphalt', CON: 'Concrete', CONC: 'Concrete', 'ASP-CON': 'Asphalt/Concrete', GRS: 'Grass', GRVL: 'Gravel', TURF: 'Turf', PEM: 'Partially concrete/asphalt', BIT: 'Bitumen', DIRT: 'Dirt', WATER: 'Water' };
export const surfaceName = (s: string | null) => (s ? SURFACE[s.toUpperCase()] ?? s : 'Unknown');

/** National AIP / chart portals. Links only — ATRV ATC does not redistribute charts. */
export const AIP_PORTALS: Record<string, { name: string; url: string }> = {
  SA: { name: 'Saudi Arabia AIP (GACA / SANS AIM)', url: 'https://aimss.sans.com.sa/' },
  GB: { name: 'UK AIP (NATS AIS)', url: 'https://www.aurora.nats.co.uk/' },
  FR: { name: 'France AIP (SIA)', url: 'https://www.sia.aviation-civile.gouv.fr/' },
  US: { name: 'FAA d-TPP / Chart Supplement', url: 'https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/dtpp/' },
  AE: { name: 'UAE AIP (GCAA)', url: 'https://www.gcaa.gov.ae/' },
  DE: { name: 'Germany AIP (DFS)', url: 'https://aip.dfs.de/' },
  IE: { name: 'Ireland AIP (IAA)', url: 'https://www.airnav.ie/' },
  NL: { name: 'Netherlands AIP (LVNL)', url: 'https://eaip.lvnl.nl/' },
  CA: { name: 'Canada Air Pilot (NAV CANADA)', url: 'https://www.navcanada.ca/' },
  AU: { name: 'Australia AIP (Airservices)', url: 'https://www.airservicesaustralia.com/aip/' },
  EG: { name: 'Egypt AIP (NANSC)', url: 'https://www.nansceg.org/' },
};
export const EUROCONTROL_EAD = { name: 'EUROCONTROL EAD Basic (European AIPs)', url: 'https://www.ead.eurocontrol.int/' };
export const ICAO_LINK = { name: 'ICAO', url: 'https://www.icao.int/' };
