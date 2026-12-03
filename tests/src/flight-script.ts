// End-to-end engine test: full IFR flight OEJN → OERK through every unit, using real dataset files.
import fs from 'node:fs';
import { AtcEngine, type Wx } from '../client/src/atc/engine';
import { buildStations } from '../client/src/atc/stations';
import type { FlightPlan } from '../client/src/atc/types';

const D = (n: string) => JSON.parse(fs.readFileSync(`client/public/data/${n}.json`, 'utf8'));
const airports = D('airports'), runways = D('runways'), freqs = D('freqs');
const ap = (i: string) => airports.find((a: any) => a.icao === i);
const st = (i: string) => buildStations(ap(i), (freqs[i] || []));
const wx: Wx = { windDir: 330, windKt: 12, qnh: 1011, source: 'training' };
const flight: FlightPlan = { id: 't', createdAt: '', updatedAt: '', status: 'active', pilotName: 'Test', callsign: 'SVA123', airline: 'Saudia', flightNumber: 'SV123',
  aircraft: 'A20N', dep: 'OEJN', dest: 'OERK', rules: 'IFR', cruiseFt: 36000, depRunway: '', route: 'DCT', waypoints: [], pax: 150, fuelKg: 9000, etd: '', notes: '', distanceNm: 460, eteMin: 70, cruiseKtas: 450 };
const e = new AtcEngine({ flight, dep: st('OEJN'), dest: st('OERK'), depRwys: runways.OEJN, destRwys: runways.OERK, enroute: [], wxDep: wx, wxDest: { ...wx, qnh: 1009 } }, undefined, { level: 'beginner', simRate: 1 });
const out: string[] = [];
const log = (txs: any[]) => txs.forEach(t => out.push(`[${Math.round(e.s.simTime)}s ${e.s.phase} alt${Math.round(e.s.ac.alt)} d${Math.round(e.distToDest)}] ${t.from === 'PILOT' ? 'PILOT' : t.stationName}: ${t.text}${t.grade && !t.grade.ok ? '  ⚠ ' + t.grade.notes.join(' | ') : ''}`));
const say = async (txt: string) => log(await e.pilot(txt));
const tuneCurrent = () => e.tune(e.station().freq!);
const run = (sec: number, step = 5) => { for (let s = 0; s < sec; s += step) { const t = e.tick(step); log(t); if (t.some(x => x.readback)) return t; } return []; };

await say(e.suggestion());
// read back exactly what suggestion says
await say(e.suggestion());
tuneCurrent(); await say(e.suggestion());
await say(e.suggestion()); await say(e.suggestion());           // push + readback qnh
await say(e.suggestion());                                     // request taxi
await say(e.suggestion());                                     // readback hold short
run(60);
await say(e.suggestion()); await say(e.suggestion());           // ready dep → contact tower + readback
tuneCurrent(); await say(e.suggestion());                       // check in tower
await say(e.suggestion());                                     // readback take off
for (let i = 0; i < 400; i++) {
  const t = e.tick(10); log(t);
  if (e.s.pending) await say(e.suggestion());
  if (e.s.flags.awaitCheckin) { tuneCurrent(); await say(e.suggestion()); }
  if (e.s.phase === 'CRUISE' && !e.s.flags.reqDesc && e.distToDest < 140) { e.s.flags.reqDesc = true; }
  if (e.s.phase === 'LANDING' || e.s.phase === 'TAXI_IN') break;
}
for (let i = 0; i < 30 && e.s.phase !== 'ARRIVED'; i++) {
  log(e.tick(10));
  if (e.s.pending) await say(e.suggestion());
  if (e.s.flags.awaitCheckin) { tuneCurrent(); await say(`${e.station().name}, SAUDIA 123, request taxi to stand`); }
}
// error cases
await say('roger');
console.log(out.join('\n'));
console.log('\nERRORS:', e.s.errors.length, e.s.errors.slice(0, 5));
console.log('SCORE', e.score(), 'PHASE', e.s.phase);
console.log(e.debrief());
