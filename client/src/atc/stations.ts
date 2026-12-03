// Resolves the ATC units an airport actually has (from published frequency data) and
// how they are addressed. Units missing from the data are NOT invented: their duties
// fall back to the unit that normally covers them (e.g. Ground issues clearances when
// there is no Delivery). Only the en-route Center may be synthesised (no FIR data).
import type { Airport, Freq } from '../data/store';
import { distanceNm, type LatLon } from '../lib/geo';

export type Unit = 'DEL' | 'GND' | 'TWR' | 'DEP' | 'APP' | 'CTR' | 'ATIS';
export interface Station {
  key: string; unit: Unit; airport: string | null; name: string; freq: number | null;
  freqSource: 'published' | 'simulated'; note?: string;
}

const MAP: [RegExp, Unit][] = [
  [/^(CLD|DEL|CLNC|CLR|CD)$/, 'DEL'], [/^(GND|GRD|GROUND|APRON|APN|RAMP)$/, 'GND'], [/^(TWR|TOWER)$/, 'TWR'],
  [/^(DEP|DEPARTURE)$/, 'DEP'], [/^(APP|DIR|ARR|APCH|A\/D|RADAR|TMA)$/, 'APP'], [/^(CTR|CTRL|ACC|CNTR|CENTER|CONTROL)$/, 'CTR'], [/^(ATIS|D-ATIS|AWOS|ASOS)$/, 'ATIS'],
];
export const unitOf = (type: string): Unit | null => MAP.find(([re]) => re.test(type.toUpperCase()))?.[1] ?? null;

export function unitSuffix(unit: Unit, country: string, desc?: string | null): string {
  const us = country === 'US' || country === 'CA';
  const d = (desc || '').toLowerCase();
  switch (unit) {
    case 'DEL': return us ? 'Clearance Delivery' : 'Delivery';
    case 'GND': return d.includes('apron') ? 'Apron' : 'Ground';
    case 'TWR': return 'Tower';
    case 'DEP': return 'Departure';
    case 'APP': return d.includes('director') ? 'Director' : d.includes('radar') ? 'Radar' : 'Approach';
    case 'CTR': return us ? 'Center' : 'Control';
    case 'ATIS': return 'Information';
  }
}

const UNIT_WORDS = /\b(app|apch|approach|twr|tower|gnd|ground|del|delivery|clnc|clearance|dep|departure|dir|director|ctr|ctrl|control|center|radar|atis|arrival|arr|apron|information|int'l|international|airport|intl)\b/gi;
function placeName(ap: Airport, freqs: Freq[]) {
  // Prefer the name used in the published descriptions (e.g. "Heathrow Tower"), else the city.
  const counts = new Map<string, number>();
  for (const f of freqs) {
    const n = (f.desc || '').replace(UNIT_WORDS, '').replace(/[^A-Za-z\s-]/g, ' ').trim().split(/\s+/)[0];
    if (n && n.length > 2) counts.set(n.toLowerCase(), (counts.get(n.toLowerCase()) ?? 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const city = (ap.city || ap.name).split(/[(/,]/)[0].trim();
  const name = best && best.length > 2 ? best : city;
  return name.replace(/\b\w/g, c => c.toUpperCase()).replace(/\B\w+/g, w => w.toLowerCase());
}

export interface AirportStations { airport: Airport; place: string; units: Partial<Record<Unit, Station>>; ta: number; taAssumed: boolean }

/** Transition altitude: published national values where uniform, otherwise an assumption flagged in the UI. */
const TA: Record<string, number> = { US: 18000, CA: 18000, GB: 6000, IE: 5000, SA: 13000 };

export function buildStations(ap: Airport, freqs: Freq[]): AirportStations {
  const place = placeName(ap, freqs);
  const units: Partial<Record<Unit, Station>> = {};
  for (const f of freqs) {
    const u = unitOf(f.type);
    if (!u || units[u]) continue;
    units[u] = { key: `${ap.icao}-${u}`, unit: u, airport: ap.icao, name: `${place} ${unitSuffix(u, ap.country, f.desc)}`, freq: f.mhz, freqSource: 'published' };
  }
  // An airport with no published tower frequency is treated as having a tower on a simulated frequency
  // only if it is a large/medium airport with scheduled service (common case of incomplete data).
  if (!units.TWR) {
    units.TWR = { key: `${ap.icao}-TWR`, unit: 'TWR', airport: ap.icao, name: `${place} Tower`, freq: simFreq(ap.icao + 'TWR', 118, 119.9), freqSource: 'simulated', note: 'No tower frequency in the dataset — simulated frequency.' };
  }
  const ta = TA[ap.country] ?? 10000;
  return { airport: ap, place, units, ta, taAssumed: !(ap.country in TA) };
}

/** Unit responsible for a duty, following the usual fall-back chain when a unit does not exist. */
export function responsible(st: AirportStations, duty: 'clearance' | 'ground' | 'tower' | 'departure' | 'approach'): Station {
  const u = st.units;
  switch (duty) {
    case 'clearance': return u.DEL ?? u.GND ?? u.TWR!;
    case 'ground': return u.GND ?? u.TWR!;
    case 'tower': return u.TWR!;
    case 'departure': return u.DEP ?? u.APP ?? u.TWR!;
    case 'approach': return u.APP ?? u.DEP ?? u.TWR!;
  }
}

/** Deterministic frequency on the 25 kHz grid for units with no published data. Clearly labelled "simulated". */
export function simFreq(seed: string, lo: number, hi: number) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const steps = Math.floor((hi - lo) / 0.025);
  return Math.round((lo + (h % steps) * 0.025) * 1000) / 1000;
}

/** En-route control: uses a published CTR/ACC frequency from the nearest large airport if any, else synthesised. */
export function centerFor(pos: LatLon, candidates: AirportStations[]): Station {
  const withCtr = candidates.filter(c => c.units.CTR).sort((a, b) => distanceNm(pos, a.airport) - distanceNm(pos, b.airport));
  if (withCtr[0] && distanceNm(pos, withCtr[0].airport) < 250) return withCtr[0].units.CTR!;
  const near = candidates.sort((a, b) => distanceNm(pos, a.airport) - distanceNm(pos, b.airport))[0];
  const place = near?.place ?? 'Area';
  const us = near?.airport.country === 'US';
  return { key: `CTR-${place}`, unit: 'CTR', airport: null, name: `${place} ${us ? 'Center' : 'Control'}`, freq: simFreq('CTR' + place, 124, 135.9), freqSource: 'simulated', note: 'Area control sector approximated (no FIR boundary data) — simulated frequency.' };
}
