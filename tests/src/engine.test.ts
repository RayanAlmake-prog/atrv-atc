// Engine tests: full IFR flight through every real unit, readback grading, frequency discipline, parser.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { AtcEngine, gradeReadback, type Wx } from '../../client/src/atc/engine';
import { buildStations } from '../../client/src/atc/stations';
import { parsePilot } from '../../client/src/atc/nlu';
import { normalize, extract } from '../../client/src/lib/phonetics';
import { decodeMetar } from '../../client/src/lib/metar';
import type { FlightPlan } from '../../client/src/atc/types';

const D = (n: string) => JSON.parse(fs.readFileSync(`client/public/data/${n}.json`, 'utf8'));
const airports = D('airports'), runways = D('runways'), freqs = D('freqs');
const ap = (i: string) => airports.find((a: any) => a.icao === i);
const st = (i: string) => buildStations(ap(i), freqs[i] || []);
const wx: Wx = { windDir: 330, windKt: 12, qnh: 1011, source: 'training' };
const flight = (): FlightPlan => ({ id: 't', createdAt: '', updatedAt: '', status: 'active', pilotName: 'Test', callsign: 'SVA123', airline: 'SVA', flightNumber: '123',
  aircraft: 'A20N', dep: 'OEJN', dest: 'OERK', rules: 'IFR', cruiseFt: 36000, depRunway: '', route: '', waypoints: [], pax: 150, fuelKg: 9000, etd: '', notes: '', distanceNm: 460, eteMin: 70, cruiseKtas: 450 });
const engine = () => new AtcEngine({ flight: flight(), dep: st('OEJN'), dest: st('OERK'), depRwys: runways.OEJN, destRwys: runways.OERK, enroute: [], wxDep: wx, wxDest: { ...wx, qnh: 1009 } }, undefined, { level: 'beginner', simRate: 1 });

test('full flight OEJN→OERK reaches the stand through every unit with correct readbacks', async () => {
  const e = engine();
  const say = (t: string) => e.pilot(t);
  for (let i = 0; i < 3000 && e.s.phase !== 'ARRIVED'; i++) {
    const s = e.suggestion();
    if (s.startsWith('Tune')) { e.tune(e.station().freq!); continue; }
    if (s.startsWith('(') || /complete/.test(s)) { e.tick(10); continue; }
    await say(s);
    e.tick(2);
  }
  assert.equal(e.s.phase, 'ARRIVED');
  const units = [...new Set(e.s.log.filter(t => t.from === 'ATC').map(t => t.stationName))];
  assert.ok(units.some(u => /Jeddah .*(Delivery|Clearance)/.test(u)), `units: ${units}`);
  for (const re of [/Jeddah Ground/, /Jeddah Tower/, /Riyadh .*(Approach|Arrival|Radar)/, /Riyadh Tower/, /Riyadh Ground/]) assert.ok(units.some(u => re.test(u)), `${re} missing in ${units}`);
  assert.ok(units.some(u => /Control|Center/.test(u)), 'en-route unit');
  assert.equal(e.s.log.filter(t => t.from === 'ATC' && /^SAUDIA 123, negative/.test(t.text)).length, 0, 'no failed readbacks');
  assert.ok(e.score() >= 9, `score ${e.score()}`);
});

test('wrong readback is corrected with "negative" and stays pending', async () => {
  const e = engine();
  await e.pilot(e.suggestion());                    // request clearance
  const items = e.s.pending!.items;
  const alt = items.find(i => i.kind === 'altitude')!;
  const bad = e.suggestion().replace(/[\d,]+ ft/, '9,000 ft');
  const r = await e.pilot(bad);
  assert.match(r[r.length - 1].text, /negative/);
  assert.ok(e.s.pending, 'still pending');
  assert.ok(e.s.errors.length >= 1);
  assert.notEqual(alt.value, 9000);
});

test('"roger" is not accepted as a readback', async () => {
  const e = engine();
  await e.pilot(e.suggestion());
  const r = await e.pilot('roger, SAUDIA 123');
  assert.match(r.map(t => t.text).join(' '), /negative/);
});

test('transmitting on a frequency with no station gets no reply', async () => {
  const e = engine();
  e.tune(130.0);
  const r = await e.pilot('Jeddah Delivery, SAUDIA 123, request clearance');
  assert.equal(r.filter(t => t.from === 'ATC').length, 0);
  assert.match(r[r.length - 1].text, /No reply/);
});

test('only units with published frequencies are created (no invented units)', () => {
  const s = st('OERK');
  for (const u of Object.values(s.units)) if (u!.freqSource === 'published') assert.ok((freqs.OERK as any[]).some(f => Math.abs(f.mhz - u!.freq!) < 0.001));
  const sim = Object.values(s.units).filter(u => u!.freqSource === 'simulated');
  for (const u of sim) assert.equal(u!.unit, 'TWR'); // only a missing tower may be simulated, and it is labelled
});

test('readback grader shared with the academy', () => {
  const items = [{ kind: 'heading', value: 250, say: 'heading 250' }, { kind: 'altitude', value: 5000, say: '5000 ft' }, { kind: 'qnh', value: 1011, say: 'QNH 1011' }] as any;
  assert.ok(gradeReadback(items, parsePilot('left heading two five zero, descend five thousand feet, QNH one zero one one, Saudia one two three', 'SVA123', 'SAUDIA', true)).ok);
  const g = gradeReadback(items, parsePilot('heading 250, 5000 ft, QNH 1013, Saudia 123', 'SVA123', 'SAUDIA', true));
  assert.equal(g.ok, false); assert.equal(g.wrong[0].kind, 'qnh');
});

test('number normalisation keeps headings and altitudes apart', () => {
  const ex = extract(normalize('turn left heading 300, descend 5,000 ft, QNH 1009'));
  assert.deepEqual(ex.headings, [300]); assert.ok(ex.altitudes.includes(5000)); assert.deepEqual(ex.qnh, [1009]);
  const fl = extract(normalize('climb flight level two four zero'));
  assert.ok(fl.flightLevels.includes(24000));
});

test('METAR decoding', () => {
  const m = decodeMetar('OERK 031200Z 34012G22KT 9999 FEW040 31/08 Q1013 NOSIG', new Date('2026-12-03T12:30:00Z'));
  assert.equal(m.windDir, 340); assert.equal(m.windKt, 12); assert.equal(m.gustKt, 22); assert.equal(m.qnh, 1013); assert.equal(m.tempC, 31); assert.equal(m.visM, 9999);
});
