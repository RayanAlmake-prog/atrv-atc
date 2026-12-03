// Geodesy and atmosphere helpers. All distances in nautical miles, angles in degrees.
export const R_NM = 3440.065;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export interface LatLon { lat: number; lon: number }

export function distanceNm(a: LatLon, b: LatLon): number {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_NM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearingDeg(a: LatLon, b: LatLon): number {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

/** Point at fraction f along the great circle from a to b. */
export function interpolate(a: LatLon, b: LatLon, f: number): LatLon {
  const d = distanceNm(a, b) / R_NM;
  if (d < 1e-9) return { ...a };
  const A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
  const x = A * Math.cos(rad(a.lat)) * Math.cos(rad(a.lon)) + B * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon));
  const y = A * Math.cos(rad(a.lat)) * Math.sin(rad(a.lon)) + B * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon));
  const z = A * Math.sin(rad(a.lat)) + B * Math.sin(rad(b.lat));
  return { lat: deg(Math.atan2(z, Math.hypot(x, y))), lon: deg(Math.atan2(y, x)) };
}

export function destination(p: LatLon, brg: number, distNm: number): LatLon {
  const d = distNm / R_NM, t = rad(brg), la = rad(p.lat), lo = rad(p.lon);
  const lat2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(t));
  const lon2 = lo + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(lat2));
  return { lat: deg(lat2), lon: ((deg(lon2) + 540) % 360) - 180 };
}

export function pathLength(points: LatLon[]): number {
  let s = 0;
  for (let i = 1; i < points.length; i++) s += distanceNm(points[i - 1], points[i]);
  return s;
}

/** Position at a given distance along a polyline. */
export function alongPath(points: LatLon[], distNm: number): { pos: LatLon; track: number; leg: number } {
  let rem = distNm;
  for (let i = 1; i < points.length; i++) {
    const L = distanceNm(points[i - 1], points[i]);
    if (rem <= L || i === points.length - 1) {
      const f = L > 0 ? Math.min(1, Math.max(0, rem / L)) : 1;
      return { pos: interpolate(points[i - 1], points[i], f), track: bearingDeg(points[i - 1], points[i]), leg: i };
    }
    rem -= L;
  }
  return { pos: points[0], track: 0, leg: 0 };
}

export const angleDiff = (a: number, b: number) => ((b - a + 540) % 360) - 180;

/** Head/crosswind components (kt). Positive headwind = on the nose; positive crosswind = from the right. */
export function windComponents(runwayHdg: number, windDir: number, windKt: number) {
  const a = rad(angleDiff(runwayHdg, windDir));
  return { head: windKt * Math.cos(a), cross: windKt * Math.sin(a) };
}

/** Pressure altitude (ft) from field elevation and QNH (hPa). Standard 27 ft/hPa approximation per ICAO standard atmosphere. */
export function pressureAltitude(elevFt: number, qnhHpa: number) {
  return elevFt + (1013.25 - qnhHpa) * 27;
}
/** Density altitude (ft): PA + 118.8 × (OAT − ISA temp). */
export function densityAltitude(pa: number, oatC: number) {
  const isa = 15 - 1.98 * (pa / 1000);
  return pa + 118.8 * (oatC - isa);
}

export function fmtLat(v: number) { return `${Math.abs(v).toFixed(4)}°${v >= 0 ? 'N' : 'S'}`; }
export function fmtLon(v: number) { return `${Math.abs(v).toFixed(4)}°${v >= 0 ? 'E' : 'W'}`; }
export const ftToM = (ft: number) => ft * 0.3048;
