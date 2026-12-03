// Builds compact JSON datasets for ATRV ATC from public-domain sources.
//  - OurAirports (public domain, community maintained): airports, runways, frequencies, navaids, countries
//  - Natural Earth 1:50m land + lakes (public domain)
// Usage: node scripts/build-data.mjs [--download]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const raw = path.join(root, 'data/raw');
const out = path.join(root, 'client/public/data');
fs.mkdirSync(raw, { recursive: true });
fs.mkdirSync(out, { recursive: true });

const OA = 'https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/';
const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/';
const files = {
  'airports.csv': OA + 'airports.csv',
  'runways.csv': OA + 'runways.csv',
  'airport-frequencies.csv': OA + 'airport-frequencies.csv',
  'navaids.csv': OA + 'navaids.csv',
  'countries.csv': OA + 'countries.csv',
  'ne_50m_land.geojson': NE + 'ne_50m_land.geojson',
  'ne_50m_lakes.geojson': NE + 'ne_50m_lakes.geojson',
};

if (process.argv.includes('--download') || !fs.existsSync(path.join(raw, 'airports.csv'))) {
  for (const [name, url] of Object.entries(files)) {
    process.stdout.write(`downloading ${name}... `);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    fs.writeFileSync(path.join(raw, name), Buffer.from(await res.arrayBuffer()));
    console.log('ok');
  }
  fs.writeFileSync(path.join(raw, 'RETRIEVED'), new Date().toISOString());
}
const retrieved = fs.existsSync(path.join(raw, 'RETRIEVED'))
  ? fs.readFileSync(path.join(raw, 'RETRIEVED'), 'utf8').trim()
  : fs.statSync(path.join(raw, 'airports.csv')).mtime.toISOString();

function parseCSV(text) {
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const head = rows.shift();
  return rows.filter(r => r.length > 1).map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
const read = f => parseCSV(fs.readFileSync(path.join(raw, f), 'utf8'));
const num = v => (v === '' || v == null ? null : Number(v));
const r5 = v => (v == null ? null : Math.round(v * 1e5) / 1e5);

// ---- countries
const countries = Object.fromEntries(read('countries.csv').map(c => [c.code, c.name]));

// ---- airports: large + medium with a 4-letter ICAO-style code
const ap = read('airports.csv').filter(a =>
  (a.type === 'large_airport' || a.type === 'medium_airport') &&
  /^[A-Z]{4}$/.test(a.icao_code || a.gps_code || a.ident));
const byRef = new Map();
const airports = ap.map(a => {
  const icao = a.icao_code || (/^[A-Z]{4}$/.test(a.gps_code) ? a.gps_code : a.ident);
  byRef.set(a.id, icao);
  return {
    icao, iata: a.iata_code || null, name: a.name, city: a.municipality || null, country: a.iso_country,
    lat: r5(num(a.latitude_deg)), lon: r5(num(a.longitude_deg)), elev: num(a.elevation_ft),
    type: a.type === 'large_airport' ? 'L' : 'M', sched: a.scheduled_service === 'yes' ? 1 : 0,
    web: /^https?:\/\//.test(a.home_link) ? a.home_link : null,
    wiki: /^https:\/\/en\.wikipedia\.org\//.test(a.wikipedia_link) ? a.wikipedia_link : null,
  };
});

// ---- runways
const runways = {};
for (const r of read('runways.csv')) {
  const icao = byRef.get(r.airport_ref);
  if (!icao || r.closed === '1' || !r.le_ident) continue;
  (runways[icao] ||= []).push({
    len: num(r.length_ft), wid: num(r.width_ft), surf: r.surface || null, lit: r.lighted === '1',
    le: { id: r.le_ident, lat: r5(num(r.le_latitude_deg)), lon: r5(num(r.le_longitude_deg)), elev: num(r.le_elevation_ft), hdg: num(r.le_heading_degT), dthr: num(r.le_displaced_threshold_ft) },
    he: { id: r.he_ident || null, lat: r5(num(r.he_latitude_deg)), lon: r5(num(r.he_longitude_deg)), elev: num(r.he_elevation_ft), hdg: num(r.he_heading_degT), dthr: num(r.he_displaced_threshold_ft) },
  });
}

// ---- frequencies (as published in OurAirports; community-maintained)
const freqs = {};
for (const f of read('airport-frequencies.csv')) {
  const icao = byRef.get(f.airport_ref);
  if (!icao || !f.frequency_mhz) continue;
  const mhz = Number(f.frequency_mhz);
  if (!(mhz >= 108 && mhz <= 137)) continue; // VHF aviation band only
  (freqs[icao] ||= []).push({ type: (f.type || '').toUpperCase(), desc: f.description || null, mhz });
}

// ---- navaids (usable as waypoints)
const navaids = read('navaids.csv')
  .filter(n => ['VOR', 'VOR-DME', 'VORTAC', 'NDB', 'NDB-DME', 'DME', 'TACAN'].includes(n.type) && n.latitude_deg)
  .map(n => [n.ident, n.name, n.type, num(n.frequency_khz), r5(num(n.latitude_deg)), r5(num(n.longitude_deg)), n.iso_country]);

// ---- coastline: Natural Earth land + lakes, quantized to 0.01°, simplified (Douglas-Peucker)
function simplify(pts, eps) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let max = 0, idx = -1;
    const [x1, y1] = pts[a], [x2, y2] = pts[b];
    const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1e-9;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + x2 * y1 - y2 * x1) / L;
      if (d > max) { max = d; idx = i; }
    }
    if (max > eps) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function rings(file) {
  const gj = JSON.parse(fs.readFileSync(path.join(raw, file), 'utf8'));
  const res = [];
  for (const f of gj.features) {
    const g = f.geometry;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    for (const p of polys) for (const ring of p) {
      const h = Math.floor(ring.length / 2);
      const s = [...simplify(ring.slice(0, h + 1), 0.02).slice(0, -1), ...simplify(ring.slice(h), 0.02)].map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
      if (s.length >= 3) res.push(s.flat());
    }
  }
  return res;
}
const world = { land: rings('ne_50m_land.geojson'), lakes: rings('ne_50m_lakes.geojson') };

const meta = {
  generated: new Date().toISOString(),
  retrieved,
  sources: {
    airports: { name: 'OurAirports', url: 'https://ourairports.com/data/', license: 'Public Domain', reliability: 'Community-maintained. Not an official source; verify against the State AIP before operational use.' },
    coastline: { name: 'Natural Earth 1:50m', url: 'https://www.naturalearthdata.com/', license: 'Public Domain' },
  },
  counts: { airports: airports.length, runways: Object.values(runways).reduce((s, r) => s + r.length, 0), frequencies: Object.values(freqs).reduce((s, r) => s + r.length, 0), navaids: navaids.length },
};

const w = (name, data) => {
  fs.writeFileSync(path.join(out, name), JSON.stringify(data));
  console.log(name.padEnd(16), (fs.statSync(path.join(out, name)).size / 1024).toFixed(0) + ' KB');
};
w('airports.json', airports);
w('runways.json', runways);
w('freqs.json', freqs);
w('navaids.json', navaids);
w('countries.json', countries);
w('world.json', world);
w('meta.json', meta);
console.log(meta.counts);
