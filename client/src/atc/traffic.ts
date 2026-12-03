// Training traffic (clearly simulated) and traffic-conflict alerts.
import { destination, distanceNm, bearingDeg, type LatLon } from '../lib/geo';
import type { Target } from '../platform/types';
import { AIRLINES } from '../data/airlines';

const TYPES = ['A20N', 'B738', 'A21N', 'B789', 'A359', 'B77W', 'E190', 'AT76', 'A332', 'B38M'];

export function makeTrainingTraffic(center: LatLon, n = 10, seed = 1): Target[] {
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: n }, (_, i) => {
    const al = AIRLINES[Math.floor(r() * AIRLINES.length)];
    const p = destination(center, r() * 360, 8 + r() * 70);
    const alt = Math.round((2000 + r() * 36000) / 500) * 500;
    return { icao24: `trn${i}`, callsign: `${al.icao}${Math.floor(100 + r() * 899)}`, lat: p.lat, lon: p.lon, alt, gs: alt > 20000 ? 430 + Math.round(r() * 60) : 210 + Math.round(r() * 60), hdg: Math.round(r() * 360), vs: Math.round((r() - 0.5) * 3000), type: TYPES[Math.floor(r() * TYPES.length)], source: 'training' as const };
  });
}

export function advanceTraffic(ts: Target[], dt: number) {
  for (const t of ts) {
    if (t.gs == null || t.hdg == null) continue;
    const p = destination(t, t.hdg, (t.gs * dt) / 3600);
    t.lat = p.lat; t.lon = p.lon;
    if (t.alt != null && t.vs) { t.alt = Math.max(1000, Math.min(41000, t.alt + (t.vs * dt) / 60)); if (t.alt <= 1000 || t.alt >= 41000) t.vs = 0; }
  }
}

export interface Conflict { a: string; b: string; distNm: number; vertFt: number; level: 'alert' | 'caution' }
/** Simplified short-term conflict alert: <5 NM lateral and <1000 ft vertical (alert), <8 NM / <1500 ft (caution). Airborne targets only. */
export function conflicts(own: Target | null, ts: Target[]): Conflict[] {
  const all = own ? [own, ...ts] : ts;
  const out: Conflict[] = [];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j];
    if (a.onGround || b.onGround || a.alt == null || b.alt == null || a.alt < 500 || b.alt < 500) continue;
    const d = distanceNm(a, b), v = Math.abs(a.alt - b.alt);
    if (d < 5 && v < 1000) out.push({ a: a.callsign, b: b.callsign, distNm: d, vertFt: v, level: 'alert' });
    else if (d < 8 && v < 1500) out.push({ a: a.callsign, b: b.callsign, distNm: d, vertFt: v, level: 'caution' });
  }
  return out;
}

export function trafficInfo(own: Target, t: Target): string {
  const brg = bearingDeg(own, t);
  const rel = ((brg - (own.hdg ?? 0) + 360) % 360);
  const clock = Math.round(rel / 30) || 12;
  return `traffic ${clock} o'clock, ${Math.round(distanceNm(own, t))} miles, ${t.alt != null ? Math.round(t.alt / 100) * 100 + ' ft' : 'altitude unknown'}`;
}
