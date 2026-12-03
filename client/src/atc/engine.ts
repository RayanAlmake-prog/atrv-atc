// ATRV ATC controller engine.
// Deterministic ICAO phraseology + flight-phase state machine + readback verification +
// geography-driven handoffs. An optional LLM assists understanding of off-script calls.
import { parsePilot, llmNluPrompt, type Parsed, type Intent } from './nlu';
import { responsible, centerFor, type AirportStations, type Station, type Unit } from './stations';
import type { FlightPlan, SessionState, Tx, RbItem, Phase, AcState } from './types';
import { spokenCallsign, displayCallsign, parseCallsign } from '../data/airlines';
import { aircraftByIcao } from '../data/aircraft';
import { runwayEnds, runwayHeading, type Runway } from '../data/store';
import { sayAltitude, fmtAltitude, sayHeading, sayRunway, sayFreq, fmtFreq, saySquawk, sayQnh, sayWind, sayDigits, NATO } from '../lib/phonetics';
import { distanceNm, bearingDeg, alongPath, pathLength, angleDiff, windComponents, destination, type LatLon } from '../lib/geo';

export interface Wx { windDir: number | 'VRB' | null; windKt: number; gustKt?: number | null; qnh: number | null; source: 'live' | 'manual' | 'training'; raw?: string; time?: string }

export interface EngineContext {
  flight: FlightPlan;
  dep: AirportStations; dest: AirportStations;
  depRwys: Runway[]; destRwys: Runway[];
  enroute: AirportStations[];
  wxDep: Wx | null; wxDest: Wx | null;
  sids?: string[]; stars?: string[]; ilsRunways?: string[];
  ai?: (prompt: string, json?: boolean) => Promise<string>;
  loadAirport?: (icao: string) => Promise<{ st: AirportStations; rwys: Runway[]; wx: Wx | null } | null>;
}

const uid = () => Math.random().toString(36).slice(2, 10);
const rnd = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));

class Msg {
  d: string[] = []; s: string[] = []; items: RbItem[] = [];
  add(display: string, spoken = display) { this.d.push(display); this.s.push(spoken); return this; }
  rb(item: RbItem) { this.items.push(item); return this; }
  get text() { return this.d.filter(Boolean).join(', ').replace(/\s+,/g, ',') + '.'; }
  get spoken() { return this.s.filter(Boolean).join(', ') + '.'; }
}

export function chooseRunway(rwys: Runway[], wx: Wx | null, preferred?: string): string {
  const ends = runwayEnds(rwys).filter(e => e.id && /^\d/.test(e.id));
  if (!ends.length) return preferred || '';
  const pref = preferred && ends.find(e => e.id.toUpperCase() === preferred.toUpperCase());
  if (wx && wx.windDir !== null && wx.windDir !== 'VRB' && wx.windKt >= 3) {
    const scored = ends.map(e => ({ e, head: windComponents(runwayHeading(e) ?? 0, wx.windDir as number, wx.windKt).head }));
    if (pref) { const p = scored.find(s => s.e === pref)!; if (p.head > -5) return pref.id; }
    scored.sort((a, b) => b.head - a.head || (b.e.len ?? 0) - (a.e.len ?? 0));
    return scored[0].e.id;
  }
  if (pref) return pref.id;
  return [...ends].sort((a, b) => (b.len ?? 0) - (a.len ?? 0))[0].id;
}

function squawkCode() {
  for (;;) {
    const c = [rnd(1, 6), rnd(0, 7), rnd(0, 7), rnd(1, 7)].join('');
    if (!['7500', '7600', '7700', '2000', '1200', '7000'].includes(c)) return c;
  }
}

/** Was a readback item heard correctly in the pilot's transmission? (shared by the engine and Academy drills) */
export function itemHeard(i: RbItem, p: Parsed): 'ok' | 'wrong' | 'missing' {
  const n = p.norm, ex = p.ex;
  const rwyOk = (v: string) => ex.runways.some(r => r === v.toUpperCase().padStart(v.length + (/^\d[LRC]?$/.test(v) ? 1 : 0), '0'));
  switch (i.kind) {
    case 'altitude': {
      const v = +i.value; const all = [...ex.altitudes, ...ex.flightLevels];
      if (all.includes(v)) return 'ok';
      if (v >= 1000 && new RegExp(`\\b${v / 1000}\\b.*thousand|\\b${v}\\b`).test(n)) return 'ok';
      return all.length ? 'wrong' : 'missing';
    }
    case 'heading': return ex.headings.includes(+i.value) ? 'ok' : ex.headings.length ? 'wrong' : new RegExp(`\\b0*${+i.value}\\b`).test(n) ? 'ok' : 'missing';
    case 'runway': return rwyOk(String(i.value)) ? 'ok' : ex.runways.length ? 'wrong' : 'missing';
    case 'squawk': return ex.squawks.includes(String(i.value)) || new RegExp(`\\b${i.value}\\b`).test(n) ? 'ok' : (ex.squawks.length || /squawk/.test(n)) ? 'wrong' : 'missing';
    case 'freq': {
      const v = +i.value;
      if (ex.freqs.some(f => Math.abs(f - v) < 0.006)) return 'ok';
      const compact = fmtFreq(v).replace('.', '');
      if (n.replace(/\s/g, '').includes(compact) || n.includes(fmtFreq(v))) return 'ok';
      return ex.freqs.length ? 'wrong' : 'missing';
    }
    case 'qnh': return ex.qnh.includes(+i.value) || new RegExp(`\\b${i.value}\\b`).test(n) ? 'ok' : ex.qnh.length ? 'wrong' : 'missing';
    case 'holdShort': return /\bhold(ing)? short\b/.test(n) ? (rwyOk(String(i.value)) || !ex.runways.length ? 'ok' : 'wrong') : 'missing';
    case 'takeoff': return /\bcleared (for )?take ?off\b/.test(n) ? (ex.runways.length && !rwyOk(String(i.value)) ? 'wrong' : 'ok') : 'missing';
    case 'land': return /\bcleared (to )?land\b/.test(n) ? (ex.runways.length && !rwyOk(String(i.value)) ? 'wrong' : 'ok') : 'missing';
    case 'lineup': return /\bline ?up\b/.test(n) ? 'ok' : 'missing';
    case 'speed': return ex.speeds.includes(+i.value) || new RegExp(`\\b${i.value}\\b`).test(n) ? 'ok' : 'missing';
    case 'direct': return n.toUpperCase().replace(/\s/g, '').includes(String(i.value)) || p.ex.letters.join('') === i.value ? 'ok' : 'missing';
    case 'destination': return 'ok';
  }
}

/** Grade a readback against the expected items. */
export function gradeReadback(items: RbItem[], p: Parsed) {
  const missing: RbItem[] = [], wrong: RbItem[] = [], notes: string[] = [];
  for (const i of items) {
    const r = itemHeard(i, p);
    if (r === 'missing') { missing.push(i); notes.push(`Missing: ${i.say}.`); }
    if (r === 'wrong') { wrong.push(i); notes.push(`Incorrect: ${i.say}.`); }
  }
  if (/^\s*(roger|copy|copied|wilco)\b/.test(p.norm) && missing.length === items.length) notes.unshift('"Roger" is not a readback — safety-critical items must be read back.');
  return { ok: !missing.length && !wrong.length, missing, wrong, notes };
}

export class AtcEngine {
  s: SessionState; ctx: EngineContext; route: LatLon[]; perf: { cruise: number; climb: number; desc: number };
  private stationObjs = new Map<string, Station>();

  constructor(ctx: EngineContext, state?: SessionState, opts?: { level?: 'beginner' | 'professional'; mode?: 'sim' | 'manual'; simRate?: number }) {
    this.ctx = ctx;
    const f = ctx.flight;
    this.route = [{ lat: ctx.dep.airport.lat, lon: ctx.dep.airport.lon }, ...f.waypoints.map(w => ({ lat: w.lat, lon: w.lon })), { lat: ctx.dest.airport.lat, lon: ctx.dest.airport.lon }];
    const ac = aircraftByIcao(f.aircraft);
    this.perf = { cruise: f.cruiseKtas || ac?.cruiseKtas || 430, climb: ac && ac.category === 'General aviation' ? 700 : 2200, desc: ac && ac.category === 'General aviation' ? 500 : 1800 };
    for (const st of [ctx.dep, ctx.dest, ...ctx.enroute]) for (const u of Object.values(st.units)) if (u) this.stationObjs.set(u.key, u);
    if (state) { this.s = state; this.restoreStations(); return; }
    const depRwy = chooseRunway(ctx.depRwys, ctx.wxDep, f.depRunway);
    const arrRwy = chooseRunway(ctx.destRwys, ctx.wxDest, f.arrRunway);
    const first = responsible(ctx.dep, 'clearance');
    this.s = {
      version: 1, startedAt: Date.now(), simTime: 0, phase: 'PARKED', stationKey: first.key, tunedFreq: first.freq, activeUnit: first.unit,
      squawk: '2000', clearedAlt: 0, clearedHdg: null, directTo: null, depRunway: depRwy, arrRunway: arrRwy,
      atis: NATO[String.fromCharCode(65 + rnd(0, 25))], clearance: false, pending: null, emergency: null,
      log: [], events: [], errors: [], scores: [],
      ac: { lat: ctx.dep.airport.lat, lon: ctx.dep.airport.lon, alt: ctx.dep.airport.elev ?? 0, gs: 0, hdg: 0, onGround: true, routeDist: 0, vs: 0 },
      mode: opts?.mode ?? 'sim', simRate: opts?.simRate ?? 1, level: opts?.level ?? 'beginner', flags: {},
      weatherSource: ctx.wxDep?.source ?? 'none', stations: {},
    };
    this.registerStation(first);
    this.event(`Session opened. Departure runway ${depRwy || 'n/a'}, arrival runway ${arrRwy || 'n/a'}.`);
  }

  // ------------------------------------------------------------------ helpers
  get pro() { return this.s.level === 'professional'; }
  get f() { return this.ctx.flight; }
  get cs() { return displayCallsign(this.f.callsign); }
  get csSay() { return spokenCallsign(this.f.callsign); }
  get ta() { return this.ctx.dep.ta; }
  get distToDest() { return distanceNm(this.s.ac, this.ctx.dest.airport); }
  get distFromDep() { return distanceNm(this.s.ac, this.ctx.dep.airport); }
  get totalDist() { return pathLength(this.route); }
  station(key = this.s.stationKey): Station { return this.stationObjs.get(key)!; }
  private registerStation(st: Station) {
    this.stationObjs.set(st.key, st);
    this.s.stations[st.key] = { name: st.name, freq: st.freq, unit: st.unit, freqSource: st.freqSource, note: st.note };
  }
  private restoreStations() {
    for (const [key, v] of Object.entries(this.s.stations)) if (!this.stationObjs.has(key)) this.stationObjs.set(key, { key, ...v, airport: null, freqSource: v.freqSource as Station['freqSource'] });
  }
  knownStations(): Station[] { return [...this.stationObjs.values()]; }
  stationByFreq(freq: number | null): Station | null {
    if (freq == null) return null;
    const relevant = [this.station(), ...Object.keys(this.s.stations).map(k => this.station(k)), ...this.knownStations()];
    return relevant.find(s => s?.freq != null && Math.abs(s.freq - freq) < 0.004) ?? null;
  }
  event(text: string) { this.s.events.push({ t: this.s.simTime, text }); }
  error(text: string, fix?: string) { this.s.errors.push({ t: this.s.simTime, text, fix }); }
  private setPhase(p: Phase) { if (this.s.phase !== p) { this.s.phase = p; this.event(`Phase: ${p}`); } }

  private tx(st: Station, m: Msg): Tx {
    const t: Tx = { id: uid(), t: this.s.simTime, from: 'ATC', stationKey: st.key, stationName: st.name, freq: st.freq, text: `${this.cs}, ${m.text}`, spoken: `${this.csSay}, ${m.spoken}`, readback: m.items.length ? m.items : undefined };
    if (m.items.length) this.s.pending = { items: m.items, stationKey: st.key, text: t.text, tries: 0 };
    this.s.log.push(t);
    return t;
  }
  private raw(st: Station, text: string, spoken = text): Tx {
    const t: Tx = { id: uid(), t: this.s.simTime, from: 'ATC', stationKey: st.key, stationName: st.name, freq: st.freq, text, spoken };
    this.s.log.push(t); return t;
  }
  private system(text: string): Tx {
    const t: Tx = { id: uid(), t: this.s.simTime, from: 'SYSTEM', stationKey: '', stationName: 'ATRV', freq: null, text };
    this.s.log.push(t); return t;
  }

  /** Hand the aircraft to another unit: controller instructs contact + frequency (readback required). */
  private handoff(to: Station, extra?: (m: Msg) => void): Tx {
    this.registerStation(to);
    const from = this.station();
    const m = new Msg();
    extra?.(m);
    const verb = this.s.phase === 'TAXI_IN' || this.s.phase === 'ARRIVED' ? 'contact' : 'contact';
    if (to.freq != null) m.add(`${verb} ${to.name} ${fmtFreq(to.freq)}`, `${verb} ${to.name} ${sayFreq(to.freq)}`).rb({ kind: 'freq', value: to.freq, say: `${to.name} ${fmtFreq(to.freq)}` });
    else m.add(`${verb} ${to.name}`);
    if (!this.pro && to.freq != null) m.add('goodbye', 'good day');
    this.s.flags.prevStation = from.key;
    this.s.stationKey = to.key; this.s.activeUnit = to.unit;
    this.s.flags.awaitCheckin = to.key;
    this.event(`Handoff ${from.name} → ${to.name}`);
    return this.tx(from, m);
  }

  private wx(at: 'dep' | 'dest') { return at === 'dep' ? this.ctx.wxDep : this.ctx.wxDest; }
  private windPhr(m: Msg, at: 'dep' | 'dest') {
    const w = this.wx(at);
    if (!w) return;
    const dir = w.windDir;
    m.add(w.windKt < 1 ? 'wind calm' : `wind ${dir === 'VRB' || dir == null ? 'VRB' : String(dir).padStart(3, '0')}° ${w.windKt} kt`, sayWind(dir, w.windKt));
  }
  private qnhPhr(m: Msg, at: 'dep' | 'dest', rb = true) {
    const q = this.wx(at)?.qnh;
    if (q == null) return;
    m.add(`QNH ${q}`, sayQnh(q));
    if (rb) m.rb({ kind: 'qnh', value: q, say: `QNH ${q}` });
  }
  private alt(m: Msg, verb: string, ft: number, rb = true) {
    const ta = this.s.phase === 'DESCENT' || this.s.phase === 'APPROACH' || this.s.phase === 'FINAL' ? this.ctx.dest.ta : this.ta;
    m.add(`${verb} ${fmtAltitude(ft, ta)}`, `${verb} ${sayAltitude(ft, ta)}`);
    if (rb) m.rb({ kind: 'altitude', value: ft, say: fmtAltitude(ft, ta) });
    this.s.clearedAlt = ft;
  }
  private initialAlt() {
    const e = this.ctx.dep.airport.elev ?? 0;
    const v = Math.max(3000, Math.min(7000, Math.round((e + 4000) / 1000) * 1000));
    return Math.min(v, this.f.cruiseFt);
  }
  private elevDest() { return this.ctx.dest.airport.elev ?? 0; }

  // ------------------------------------------------------------------ pilot input
  async pilot(text: string): Promise<Tx[]> {
    const out: Tx[] = [];
    const tuned = this.stationByFreq(this.s.tunedFreq);
    const pTx: Tx = { id: uid(), t: this.s.simTime, from: 'PILOT', stationKey: tuned?.key ?? '', stationName: tuned?.name ?? (this.s.tunedFreq ? fmtFreq(this.s.tunedFreq) : '—'), freq: this.s.tunedFreq, text };
    this.s.log.push(pTx); out.push(pTx);
    if (this.s.emergency?.kind === 'COMMS' && !/may ?day|pan/i.test(text)) {
      pTx.grade = { ok: true, notes: ['Transmitting blind (radio failure training): no reply expected.'] };
      return out;
    }
    if (!tuned) {
      out.push(this.system(`No reply on ${this.s.tunedFreq ? fmtFreq(this.s.tunedFreq) : 'this frequency'} — no station is listening there. Check your active frequency.`));
      this.error('Transmitted on a frequency with no station.', `Tune ${this.station().name} ${this.station().freq ? fmtFreq(this.station().freq!) : ''}`);
      pTx.grade = { ok: false, notes: ['Wrong frequency'] };
      this.s.scores.push(4);
      return out;
    }
    const p = parsePilot(text, this.f.callsign, parseCallsign(this.f.callsign).airline?.tel, !!this.s.pending);
    if (p.intent === 'unknown' && this.ctx.ai) await this.aiClassify(p);
    const notes = [...p.issues];
    let penalty = (p.callsignHeard ? 0 : 2) + p.issues.filter(i => i.startsWith('Non-standard') || i.startsWith('"Repeat"')).length;

    // Wrong station addressed by name
    if (p.stationAddressed && !p.stationAddressed.split(' ').some(w => tuned.name.toLowerCase().includes(w)) && !['readback', 'ack'].includes(p.intent)) {
      notes.push(`You addressed "${p.stationAddressed}" but you are talking to ${tuned.name}.`); penalty += 1;
    }

    // Pilot changed frequency before reading back a hand-off: the new unit hears the check-in.
    if (this.s.pending && tuned.key === this.s.stationKey && this.s.pending.stationKey !== tuned.key && this.s.pending.items.every(i => i.kind === 'freq')) {
      this.s.pending = null;
      notes.push('Read back the new frequency before changing frequency.');
      penalty += 1;
    }
    // Readback has priority on the station that issued it
    if (this.s.pending && tuned.key === this.s.pending.stationKey && (p.intent === 'readback' || p.intent === 'ack' || p.intent === 'unknown' || this.looksLikeReadback(p))) {
      const res = this.checkReadback(p);
      if (res.ok) {
        notes.push('Readback correct.');
        this.s.pending = null;
        if (!this.pro || this.s.flags.forceRbConfirm) out.push(this.tx(tuned, new Msg().add('readback correct')));
        this.afterReadback(out);
      } else {
        penalty += 3;
        this.s.pending.tries++;
        const m = new Msg().add('negative', 'negative');
        for (const it of res.wrong.concat(res.missing)) m.add(it.say, this.sayItem(it));
        notes.push(...res.notes);
        this.error(`Readback incorrect: ${res.notes.join(' ')}`, `Correct readback: ${this.s.pending.items.map(i => i.say).join(', ')}, ${this.cs}`);
        const items = this.s.pending.items;
        out.push(this.tx(tuned, m));
        this.s.pending!.items = items; // keep full set pending
      }
      pTx.grade = { ok: res.ok && penalty < 2, notes };
      this.s.scores.push(Math.max(0, 10 - penalty));
      return out;
    }

    // Talking to the previous unit after a handoff
    const ctl = this.station();
    if (tuned.key !== ctl.key && !['mayday', 'panpan'].includes(p.intent)) {
      penalty += 2;
      notes.push(`Wrong unit: you should be talking to ${ctl.name}.`);
      const m = new Msg();
      if (ctl.freq != null) m.add(`contact ${ctl.name} ${fmtFreq(ctl.freq)}`, `contact ${ctl.name} ${sayFreq(ctl.freq)}`).rb({ kind: 'freq', value: ctl.freq, say: `${ctl.name} ${fmtFreq(ctl.freq)}` });
      else m.add(`contact ${ctl.name}`);
      const t = this.tx(tuned, m);
      this.s.stationKey = ctl.key; // control stays
      out.push(t);
      pTx.grade = { ok: false, notes };
      this.s.scores.push(Math.max(0, 10 - penalty));
      return out;
    }
    if (this.s.flags.awaitCheckin === ctl.key) { this.s.flags.awaitCheckin = false; this.s.flags.checkedIn = ctl.key; }

    const replies = await this.respond(p, ctl, notes);
    out.push(...replies);
    if (p.ex.altitudes.length && this.s.mode === 'manual' && /passing|leaving|level|maintaining/.test(p.norm)) this.s.ac.alt = p.ex.altitudes[0];
    if (p.ex.flightLevels.length && this.s.mode === 'manual' && /passing|leaving|level|maintaining/.test(p.norm)) this.s.ac.alt = p.ex.flightLevels[0];
    pTx.grade = { ok: penalty === 0, notes };
    pTx.aiAssisted = p.aiAssisted;
    this.s.scores.push(Math.max(0, 10 - penalty));
    if (penalty && !p.callsignHeard) this.error('Callsign missing from transmission.', `Include "${this.cs}" in every call.`);
    return out;
  }

  private looksLikeReadback(p: Parsed) {
    if (!this.s.pending) return false;
    if (['mayday', 'panpan', 'say_again', 'radio_check'].includes(p.intent)) return false;
    return this.s.pending.items.some(i => this.itemHeard(i, p) !== 'missing');
  }

  private async aiClassify(p: Parsed) {
    try {
      const raw = await this.ctx.ai!(llmNluPrompt(p.raw, { callsign: this.f.callsign, telephony: parseCallsign(this.f.callsign).airline?.tel, phase: this.s.phase, station: this.station().name, pending: this.s.pending?.items.map(i => i.say) ?? [] }), true);
      const j = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
      if (j.intent && j.intent !== 'unknown') { p.intent = j.intent as Intent; p.confidence = 0.7; p.aiAssisted = true; }
      if (j.direct_to) p.directTo = String(j.direct_to).toUpperCase().slice(0, 6);
      if (j.altitude_ft && !p.ex.altitudes.length) p.ex.altitudes.push(+j.altitude_ft);
      (p as any).question = j.question;
    } catch { /* AI optional */ }
  }

  // ------------------------------------------------------------------ readback
  sayItem(i: RbItem): string {
    switch (i.kind) {
      case 'altitude': return sayAltitude(+i.value, this.ta);
      case 'heading': return sayHeading(+i.value);
      case 'runway': return sayRunway(String(i.value));
      case 'squawk': return `squawk ${saySquawk(String(i.value))}`;
      case 'freq': return i.say.replace(/[\d.]+$/, m => sayFreq(+m));
      case 'qnh': return sayQnh(+i.value);
      case 'holdShort': return `hold short ${sayRunway(String(i.value))}`;
      case 'takeoff': return `${sayRunway(String(i.value))}, cleared for take-off`;
      case 'land': return `${sayRunway(String(i.value))}, cleared to land`;
      case 'lineup': return `line up and wait ${sayRunway(String(i.value))}`;
      case 'speed': return `${sayDigits(+i.value)} knots`;
      default: return i.say;
    }
  }
  private itemHeard(i: RbItem, p: Parsed) { return itemHeard(i, p); }
  checkReadback(p: Parsed) { return gradeReadback(this.s.pending!.items, p); }

  private afterReadback(out: Tx[]) {
    const f = this.s.flags;
    if (f.afterRb === 'clearanceToGround') {
      f.afterRb = '';
      const g = responsible(this.ctx.dep, 'ground');
      if (g.key !== this.s.stationKey) out.push(this.handoff(g, m => m.add(this.pro ? '' : 'when ready for start-up', this.pro ? '' : 'when ready for start-up')));
    }
  }

  // ------------------------------------------------------------------ responses
  private async respond(p: Parsed, st: Station, notes: string[]): Promise<Tx[]> {
    const out: Tx[] = [];
    const ph = this.s.phase;
    const say = (m: Msg) => { out.push(this.tx(st, m)); return out; };
    const U = st.unit;
    const onGround = this.s.ac.onGround;

    switch (p.intent) {
      case 'radio_check': return say(new Msg().add(`${st.name}, reading you five`, `${st.name}, reading you five`));
      case 'say_again': {
        const last = [...this.s.log].reverse().find(t => t.from === 'ATC' && t.stationKey === st.key);
        if (last) { const t = { ...last, id: uid(), t: this.s.simTime }; this.s.log.push(t); out.push(t); }
        else say(new Msg().add('go ahead'));
        return out;
      }
      case 'mayday': case 'panpan': return this.emergency(p, st, out);
      case 'cancel_emergency': {
        if (this.s.emergency) { this.event(`${this.s.emergency.kind} cancelled`); this.s.emergency = null; }
        return say(new Msg().add('roger, distress traffic ended', 'roger, distress traffic ended'));
      }
      case 'minimum_fuel': {
        this.s.emergency = { kind: 'MINIMUM FUEL', type: 'fuel', acknowledged: true };
        notes.push('MINIMUM FUEL is not an emergency; declare MAYDAY FUEL if landing with less than final reserve fuel is expected.');
        return say(new Msg().add('roger minimum fuel, expect no delay'));
      }
      case 'comms_failure': {
        this.s.emergency = { kind: 'COMMS', type: 'radio', acknowledged: false };
        this.event('Communication failure training started');
        out.push(this.system('Radio failure training: squawk 7600, follow the last clearance and the published lost-communication procedure. Transmissions are now one-way (transmitting blind). Say "MAYDAY" or use the panel to end the drill.'));
        return out;
      }
      case 'request_weather': {
        const at = onGround && ['PARKED', 'CLEARED', 'PUSHBACK', 'TAXI_OUT', 'HOLDING'].includes(ph) ? 'dep' : 'dest';
        const w = this.wx(at);
        if (!w) return say(new Msg().add('weather information not available'));
        const m = new Msg(); this.windPhr(m, at); this.qnhPhr(m, at, false);
        if (w.source === 'training') m.add('(training weather)', '');
        return say(m);
      }
    }

    // ----- ground: clearance
    if (p.intent === 'request_clearance' || p.intent === 'request_vfr') {
      if (!onGround) return say(new Msg().add('you are already airborne'));
      if (this.s.clearance) return say(new Msg().add('you are already cleared, report ready for start-up'));
      if (U !== 'DEL' && responsible(this.ctx.dep, 'clearance').key !== st.key) return say(new Msg().add('request clearance on delivery frequency'));
      return say(this.clearanceMsg(p.intent === 'request_vfr' || this.f.rules === 'VFR'));
    }
    if (p.intent === 'request_push' || p.intent === 'request_startup') {
      if (!this.s.clearance && this.f.rules === 'IFR') {
        const d = responsible(this.ctx.dep, 'clearance');
        return say(new Msg().add(`you have no clearance, contact ${d.name}${d.freq ? ' ' + fmtFreq(d.freq) : ''}`, `you have no clearance, contact ${d.name}${d.freq ? ' ' + sayFreq(d.freq) : ''}`));
      }
      if (U === 'DEL' && responsible(this.ctx.dep, 'ground').key !== st.key) { out.push(this.handoff(responsible(this.ctx.dep, 'ground'))); return out; }
      this.setPhase('PUSHBACK'); this.s.flags.pushAt = this.s.simTime;
      const m = new Msg().add(p.intent === 'request_startup' ? 'start-up approved' : 'push and start-up approved');
      if (this.wx('dep')?.qnh && !this.s.flags.qnhGiven) { this.qnhPhr(m, 'dep'); this.s.flags.qnhGiven = true; }
      if (!this.pro) m.add('report ready for taxi', 'report ready for taxi');
      return say(m);
    }
    if (p.intent === 'request_taxi') {
      if (!onGround) return say(new Msg().add('say again your request'));
      if (!this.s.clearance && this.f.rules === 'IFR') return say(new Msg().add('you are not cleared yet, request clearance first'));
      if (U === 'DEL') { out.push(this.handoff(responsible(this.ctx.dep, 'ground'))); return out; }
      if (U === 'TWR' && this.ctx.dep.units.GND) { out.push(this.handoff(this.ctx.dep.units.GND)); return out; }
      this.setPhase('TAXI_OUT'); this.s.flags.taxiAt = this.s.simTime;
      const r = this.s.depRunway;
      const m = new Msg().add(`taxi to holding point ${r ? 'runway ' + r : ''}`, `taxi to holding point ${r ? sayRunway(r) : ''}`);
      if (this.wx('dep')?.qnh && !this.s.flags.qnhGiven) { this.qnhPhr(m, 'dep'); this.s.flags.qnhGiven = true; }
      if (r) m.rb({ kind: 'runway', value: r, say: `taxi holding point runway ${r}` });
      this.s.flags.towerAtHolding = true;
      return say(m);
    }
    if (p.intent === 'ready_departure') {
      if (!onGround) return say(new Msg().add('say again'));
      const twr = responsible(this.ctx.dep, 'tower');
      if (U === 'GND' || U === 'DEL') {
        if (twr.key !== st.key) { this.setPhase('HOLDING'); out.push(this.handoff(twr)); return out; }
      }
      this.setPhase('HOLDING');
      const r = this.s.depRunway;
      if (!this.s.flags.lineupGiven && Math.random() < 0.3 && this.pro) {
        this.s.flags.lineupGiven = true; this.s.flags.lineupAt = this.s.simTime; this.setPhase('LINEUP');
        return say(new Msg().add(`runway ${r}, line up and wait`, `${sayRunway(r)}, line up and wait`).add('one landing traffic', 'one landing traffic').rb({ kind: 'lineup', value: r, say: `line up and wait runway ${r}` }));
      }
      return say(this.takeoffMsg());
    }
    if (p.intent === 'airborne') {
      if (['TAKEOFF', 'LINEUP', 'HOLDING'].includes(ph) || this.s.ac.onGround) this.airborne();
      if (U === 'TWR') { out.push(this.handoff(responsible(this.ctx.dep, 'departure'))); return out; }
      return this.checkinReply(st, p, out);
    }
    if (p.intent === 'go_around') {
      this.s.flags.approachCleared = false; this.s.flags.landCleared = false; this.s.flags.established = false;
      this.setPhase('APPROACH');
      this.s.ac.onGround = false;
      this.event('Go-around');
      const rh = this.rwyHeading(this.s.arrRunway, 'dest');
      const m = new Msg().add('roger');
      if (rh != null) m.add(`fly runway heading`, `fly runway heading`);
      this.alt(m, 'climb', Math.round(((this.elevDest()) + 3000) / 1000) * 1000);
      return say(m);
    }
    if (p.intent === 'vacated') {
      if (U === 'TWR') { this.setPhase('TAXI_IN'); out.push(this.handoff(responsible(this.ctx.dest, 'ground'))); return out; }
      return say(new Msg().add('roger'));
    }
    if (p.intent === 'request_taxi_in') {
      if (U === 'TWR' && this.ctx.dest.units.GND) { this.setPhase('TAXI_IN'); out.push(this.handoff(this.ctx.dest.units.GND)); return out; }
      this.setPhase('TAXI_IN'); this.s.flags.taxiInAt ||= this.s.simTime;
      return say(new Msg().add('taxi to your stand', 'taxi to your stand').add(this.pro ? '' : 'welcome', this.pro ? '' : 'welcome'));
    }
    if (p.intent === 'established') {
      this.s.flags.established = true;
      if (['APP', 'DEP', 'CTR'].includes(U)) { this.setPhase('FINAL'); out.push(this.handoff(responsible(this.ctx.dest, 'tower'))); return out; }
      if (U === 'TWR') return this.towerArrival(st, out);
    }
    if (p.intent === 'request_climb') {
      const want = p.ex.flightLevels[0] ?? p.ex.altitudes[0] ?? this.f.cruiseFt;
      const ceil = aircraftByIcao(this.f.aircraft)?.ceilingFt ?? 41000;
      if (want > ceil) return say(new Msg().add(`unable ${fmtAltitude(want)}, above aircraft ceiling`));
      const m = new Msg(); this.alt(m, 'climb', want); return say(m);
    }
    if (p.intent === 'request_descent') {
      const tod = ((this.s.ac.alt - this.elevDest()) / 1000) * 3 + 10;
      if (this.distToDest > tod + 60) { this.s.flags.descentExpected = true; return say(new Msg().add(`expect descent in ${Math.round((this.distToDest - tod) / (this.s.ac.gs || 420) * 60)} minutes`)); }
      return this.issueDescent(st, out);
    }
    if (p.intent === 'request_direct') {
      const wp = p.directTo && (this.f.waypoints.find(w => w.ident === p.directTo) ?? (p.directTo === this.f.dest ? { ident: this.f.dest } : null));
      if (!wp) return say(new Msg().add(`unable direct${p.directTo ? ' ' + p.directTo : ''}, continue on your cleared route`));
      this.s.directTo = wp.ident;
      return say(new Msg().add(`proceed direct ${wp.ident}`).rb({ kind: 'direct', value: wp.ident, say: `direct ${wp.ident}` }));
    }
    if (p.intent === 'request_approach') {
      if (U === 'APP' || U === 'DEP' || U === 'CTR') {
        const typ = /\bils\b/.test(p.norm) ? 'ILS' : /\brn(av|p)\b/.test(p.norm) ? 'RNP' : /\bvisual\b/.test(p.norm) ? 'visual' : null;
        this.s.flags.approachType = typ ?? '';
        return say(new Msg().add(`expect ${typ ? typ + ' ' : ''}approach runway ${this.s.arrRunway}`, `expect ${typ ? typ + ' ' : ''}approach ${sayRunway(this.s.arrRunway)}`));
      }
    }
    if (p.intent === 'request_diversion') return this.diversion(p, st, out);
    if (p.intent === 'checkin' || (p.intent === 'unknown' && this.s.flags.checkedIn === st.key && !this.s.flags[`answered_${st.key}`])) return this.checkinReply(st, p, out);
    if (p.intent === 'ack') { if (!this.pro) notes.push('Acknowledged.'); return out; }

    // Unknown / off-script: optional LLM, else ask to say again
    if (this.ctx.ai && p.raw.trim().length > 6) {
      try {
        const reply = await this.ctx.ai(this.aiReplyPrompt(p.raw, st), false);
        const clean = reply.replace(/^["']|["']$/g, '').replace(/^[A-Z ]+:\s*/, '').trim().slice(0, 300);
        if (clean) { const t = this.raw(st, clean); t.aiAssisted = true; out.push(t); return out; }
      } catch { /* fall through */ }
    }
    notes.push('Transmission not understood. Use standard phraseology.');
    return say(new Msg().add('say again'));
  }

  private aiReplyPrompt(text: string, st: Station) {
    const f = this.f;
    return `You are ${st.name}, a professional air traffic controller in a training simulator. Reply to the pilot with ONE short radio transmission using ICAO standard phraseology only (no explanations, no stage directions). Start with the callsign "${this.cs}". Do not issue new altitude, heading, runway or frequency instructions unless the pilot asked a question about them; if the request is unclear reply "say again". ${this.pro ? 'Be terse.' : 'Speak clearly and completely.'}
Flight: ${f.callsign} ${f.aircraft} from ${f.dep} to ${f.dest}, phase ${this.s.phase}, cleared altitude ${this.s.clearedAlt ? fmtAltitude(this.s.clearedAlt) : 'none'}, squawk ${this.s.squawk}, departure runway ${this.s.depRunway}, arrival runway ${this.s.arrRunway}.
Recent radio log:\n${this.s.log.slice(-6).map(t => `${t.from === 'PILOT' ? 'PILOT' : t.stationName}: ${t.text}`).join('\n')}
Pilot just said: "${text.slice(0, 400)}"
Your transmission:`;
  }

  private clearanceMsg(vfr: boolean): Msg {
    const f = this.f, m = new Msg();
    this.s.squawk = squawkCode();
    this.s.clearance = true; this.setPhase('CLEARED');
    const dest = this.ctx.dest;
    if (vfr) {
      m.add(`VFR to ${dest.place}`, `V F R to ${dest.place}`).add(`runway ${this.s.depRunway}`, sayRunway(this.s.depRunway));
      m.rb({ kind: 'runway', value: this.s.depRunway, say: `runway ${this.s.depRunway}` });
      this.alt(m, 'climb', Math.min(this.initialAlt(), 3500));
    } else {
      m.add(`cleared to ${dest.place}`, `cleared to ${dest.place}`).rb({ kind: 'destination', value: f.dest, say: `cleared to ${dest.place}` });
      const sid = this.ctx.sids?.[0];
      if (sid) m.add(`${sid} departure`, `${sid} departure`);
      else m.add(f.route ? 'via flight planned route' : 'as filed', f.route ? 'via flight planned route' : 'as filed');
      m.add(`runway ${this.s.depRunway}`, sayRunway(this.s.depRunway)).rb({ kind: 'runway', value: this.s.depRunway, say: `runway ${this.s.depRunway}` });
      if (!sid && !this.pro) m.add('after departure fly runway heading', 'after departure fly runway heading');
      this.alt(m, 'climb', this.initialAlt());
      if (!this.pro) m.add(`expect ${fmtAltitude(f.cruiseFt, this.ta)} ten minutes after departure`, `expect ${sayAltitude(f.cruiseFt, this.ta)} one zero minutes after departure`);
      const dep = responsible(this.ctx.dep, 'departure');
      if (dep.freq != null) m.add(`departure frequency ${fmtFreq(dep.freq)}`, `departure frequency ${sayFreq(dep.freq)}`).rb({ kind: 'freq', value: dep.freq, say: `departure ${fmtFreq(dep.freq)}` });
    }
    m.add(`squawk ${this.s.squawk}`, `squawk ${saySquawk(this.s.squawk)}`).rb({ kind: 'squawk', value: this.s.squawk, say: `squawk ${this.s.squawk}` });
    if (this.ctx.wxDep?.source === 'training') m.add(`information ${this.s.atis}`, `information ${this.s.atis}`);
    this.s.flags.afterRb = 'clearanceToGround';
    this.event(`Clearance issued: squawk ${this.s.squawk}, initial ${fmtAltitude(this.s.clearedAlt, this.ta)}`);
    return m;
  }

  private takeoffMsg(): Msg {
    const r = this.s.depRunway, m = new Msg();
    if (!this.pro && this.s.clearedAlt) m.add(`after departure climb ${fmtAltitude(this.s.clearedAlt, this.ta)}`, `after departure climb ${sayAltitude(this.s.clearedAlt, this.ta)}`);
    this.windPhr(m, 'dep');
    m.add(`runway ${r}, cleared for take-off`, `${sayRunway(r)}, cleared for take-off`).rb({ kind: 'takeoff', value: r, say: `runway ${r}, cleared for take-off` });
    this.setPhase('TAKEOFF'); this.s.flags.takeoffAt = this.s.simTime;
    return m;
  }

  private airborne() {
    this.s.ac.onGround = false; this.setPhase('DEPARTURE');
    if (!this.s.clearedAlt) this.s.clearedAlt = this.initialAlt();
    this.s.flags.airborneAt = this.s.simTime;
  }

  private checkinReply(st: Station, p: Parsed, out: Tx[]): Tx[] {
    this.s.flags[`answered_${st.key}`] = true;
    const m = new Msg();
    const U = st.unit;
    if (U === 'DEP' || (U === 'APP' && ['DEPARTURE', 'CLIMB', 'TAKEOFF'].includes(this.s.phase))) {
      m.add(this.pro ? 'identified' : 'radar contact', this.pro ? 'identified' : 'radar contact');
      const next = Math.min(this.f.cruiseFt, this.f.cruiseFt > 15000 ? 15000 : this.f.cruiseFt);
      this.setPhase('CLIMB');
      this.alt(m, 'climb', next > this.s.clearedAlt ? next : this.s.clearedAlt);
      if (this.f.waypoints[0]) m.add(`direct ${this.f.waypoints[0].ident}`, `proceed direct ${this.f.waypoints[0].ident}`);
    } else if (U === 'CTR') {
      if (['DESCENT', 'APPROACH'].includes(this.s.phase)) m.add('identified', 'identified');
      else { this.alt(m, 'climb', Math.max(this.f.cruiseFt, this.s.clearedAlt)); this.setPhase('CLIMB'); }
    } else if (U === 'APP') {
      this.setPhase('APPROACH');
      const target = Math.max(3000, Math.round((this.elevDest() + 3000) / 1000) * 1000);
      if (!this.pro) m.add('identified');
      const stepDown = Math.ceil((6000 + this.elevDest()) / 1000) * 1000;
      this.alt(m, 'descend', Math.max(target, Math.min(this.s.clearedAlt || 99999, stepDown)));
      this.qnhPhr(m, 'dest');
      const typ = this.s.flags.approachType || (this.ctx.ilsRunways?.includes(this.s.arrRunway) ? 'ILS' : '');
      m.add(`expect ${typ ? typ + ' ' : ''}approach runway ${this.s.arrRunway}`, `expect ${typ ? typ + ' ' : ''}approach ${sayRunway(this.s.arrRunway)}`);
    } else if (U === 'TWR') {
      if (!this.s.ac.onGround || ['FINAL', 'APPROACH', 'DESCENT'].includes(this.s.phase)) return this.towerArrival(st, out);
      if (this.s.phase === 'HOLDING' || this.s.phase === 'TAXI_OUT') { m.add(`hold short runway ${this.s.depRunway}`, `hold short ${sayRunway(this.s.depRunway)}`); }
      else m.add(`${st.name}`);
    } else if (U === 'GND') {
      if (this.s.phase === 'TAXI_IN' || (!this.s.ac.onGround && false)) { this.s.flags.taxiInAt = this.s.simTime; m.add('taxi to your stand', 'taxi to your stand'); }
      else m.add('go ahead');
    } else m.add('go ahead');
    out.push(this.tx(st, m));
    return out;
  }

  private towerArrival(st: Station, out: Tx[]): Tx[] {
    const m = new Msg();
    if (this.distToDest > 8 && this.s.mode === 'sim') {
      m.add(`continue approach runway ${this.s.arrRunway}`, `continue approach ${sayRunway(this.s.arrRunway)}`);
      this.s.flags.landPending = true;
    } else {
      this.windPhr(m, 'dest');
      m.add(`runway ${this.s.arrRunway}, cleared to land`, `${sayRunway(this.s.arrRunway)}, cleared to land`).rb({ kind: 'land', value: this.s.arrRunway, say: `runway ${this.s.arrRunway}, cleared to land` });
      this.s.flags.landCleared = true;
      this.setPhase('FINAL');
    }
    out.push(this.tx(st, m)); return out;
  }

  private issueDescent(st: Station, out: Tx[]): Tx[] {
    const m = new Msg();
    this.setPhase('DESCENT');
    const destTa = this.ctx.dest.ta;
    const tgt = st.unit === 'CTR' ? Math.max(Math.min(this.s.ac.alt - 1000, Math.max(12000, destTa + 2000)), 6000) : Math.max(4000, this.elevDest() + 3000);
    const rounded = tgt >= destTa ? Math.round(tgt / 1000) * 1000 : Math.round(tgt / 500) * 500;
    this.alt(m, this.pro ? 'descend' : 'descend', rounded);
    if (rounded < destTa) this.qnhPhr(m, 'dest');
    this.s.flags.descentIssued = true;
    out.push(this.tx(st, m)); return out;
  }

  private emergency(p: Parsed, st: Station, out: Tx[]): Tx[] {
    const e = p.emergency ?? { type: 'unspecified' };
    const kind = p.intent === 'mayday' ? 'MAYDAY' : 'PAN PAN';
    this.s.emergency = { kind, type: e.type, acknowledged: true, souls: e.souls, fuelMin: e.fuelMin };
    this.event(`${kind} declared (${e.type})`);
    const m = new Msg().add(`roger ${kind}`, `roger ${kind === 'MAYDAY' ? 'MAYDAY' : 'PAN PAN'}`);
    if (this.s.ac.onGround) {
      m.add('hold position, emergency services alerted', 'hold position, emergency services alerted');
    } else {
      if (kind === 'MAYDAY' && this.s.squawk !== '7700' && !this.pro) m.add('squawk 7700 if able', 'squawk seven seven zero zero if able');
      const missing: string[] = [];
      if (!e.souls) missing.push('persons on board');
      if (!e.fuelMin) missing.push('fuel endurance');
      if (!e.intentions) missing.push('intentions');
      if (e.intentions && /return|back/.test(e.intentions)) {
        this.divertTo(this.ctx.dep.airport.icao, m);
      } else if (e.intentions && /land|immediate|nearest/.test(e.intentions)) {
        m.add(`runway ${this.s.arrRunway} at ${this.ctx.dest.place} available`, `${sayRunway(this.s.arrRunway)} at ${this.ctx.dest.place} available`);
      }
      if (e.type === 'pressurization' || e.type === 'fire') m.add('descend at your discretion', 'descend at your discretion');
      if (missing.length) m.add(`say ${missing.join(' and ')}`, `say ${missing.join(' and ')}`);
    }
    if (kind === 'MAYDAY') {
      const req = ['nature of the emergency', 'intentions', 'position/level', 'persons on board', 'fuel endurance'];
      const given = [e.type !== 'unspecified', !!e.intentions, p.ex.altitudes.length + p.ex.flightLevels.length > 0, !!e.souls, !!e.fuelMin];
      const miss = req.filter((_, i) => !given[i]);
      if (miss.length) this.error(`MAYDAY call incomplete: missing ${miss.join(', ')}.`, 'MAYDAY ×3, station, callsign, nature of emergency, intentions, position/level/heading, persons on board, fuel endurance.');
    }
    out.push(this.tx(st, m)); return out;
  }

  private divertTo(icao: string, m: Msg) {
    if (icao === this.ctx.dep.airport.icao) {
      this.ctx.dest = this.ctx.dep; this.ctx.destRwys = this.ctx.depRwys; this.ctx.wxDest = this.ctx.wxDep;
      this.s.arrRunway = chooseRunway(this.ctx.depRwys, this.ctx.wxDep);
      this.route = [{ lat: this.s.ac.lat, lon: this.s.ac.lon }, { lat: this.ctx.dep.airport.lat, lon: this.ctx.dep.airport.lon }];
      this.s.ac.routeDist = 0;
      this.s.flags.diverted = icao;
      m.add(`cleared direct ${this.ctx.dep.place}`, `cleared direct ${this.ctx.dep.place}`).add(`expect runway ${this.s.arrRunway}`, `expect ${sayRunway(this.s.arrRunway)}`);
      this.event(`Returning to ${icao}`);
    }
  }

  private async diversion(p: Parsed, st: Station, out: Tx[]): Promise<Tx[]> {
    const icao = p.directTo && /^[A-Z]{4}$/.test(p.directTo) ? p.directTo : null;
    if (icao && icao === this.ctx.dep.airport.icao) { const m = new Msg(); this.divertTo(icao, m); out.push(this.tx(st, m)); return out; }
    if (icao && this.ctx.loadAirport) {
      const a = await this.ctx.loadAirport(icao);
      if (a) {
        this.ctx.dest = a.st; this.ctx.destRwys = a.rwys; this.ctx.wxDest = a.wx;
        for (const u of Object.values(a.st.units)) if (u) this.stationObjs.set(u.key, u);
        this.s.arrRunway = chooseRunway(a.rwys, a.wx);
        this.route = [{ lat: this.s.ac.lat, lon: this.s.ac.lon }, { lat: a.st.airport.lat, lon: a.st.airport.lon }];
        this.s.ac.routeDist = 0; this.s.flags.diverted = icao;
        this.event(`Diversion to ${icao}`);
        out.push(this.tx(st, new Msg().add(`cleared direct ${a.st.place}`, `cleared direct ${a.st.place}`).add(`expect runway ${this.s.arrRunway}`, `expect ${sayRunway(this.s.arrRunway)}`)));
        return out;
      }
    }
    out.push(this.tx(st, new Msg().add('say diversion airfield using its ICAO code', 'say diversion airfield')));
    return out;
  }

  private rwyHeading(id: string, at: 'dep' | 'dest') {
    const e = runwayEnds(at === 'dep' ? this.ctx.depRwys : this.ctx.destRwys).find(x => x.id === id);
    return e ? runwayHeading(e) : null;
  }

  // ------------------------------------------------------------------ time / controller-initiated calls
  /** Advance simulation by real seconds; returns any controller-initiated transmissions. */
  tick(realDt: number): Tx[] {
    const dt = realDt * (this.s.mode === 'sim' ? this.s.simRate : 1);
    this.s.simTime += dt;
    if (this.s.mode === 'sim') this.fly(dt);
    if (this.s.pending || this.s.emergency?.kind === 'COMMS') return [];
    const out: Tx[] = [];
    const st = this.station(), U = st.unit, ph = this.s.phase, f = this.s.flags, ac = this.s.ac;
    const tunedOk = this.stationByFreq(this.s.tunedFreq)?.key === st.key;
    if (f.awaitCheckin) return out; // pilot must check in first
    // Line-up → take-off after landing traffic
    if (ph === 'LINEUP' && this.s.simTime - (f.lineupAt as number) > 60 && tunedOk) out.push(this.tx(st, this.takeoffMsg()));
    // Tower → departure after airborne
    else if (U === 'TWR' && !ac.onGround && ['TAKEOFF', 'DEPARTURE'].includes(ph) && ac.alt > (this.ctx.dep.airport.elev ?? 0) + 800 && this.distFromDep < 15) out.push(this.handoff(responsible(this.ctx.dep, 'departure')));
    // Departure → centre (geography: leaving terminal area) or straight to destination approach on short hops
    else if ((U === 'DEP' || (U === 'APP' && st.airport === this.ctx.dep.airport.icao)) && !ac.onGround && this.s.flags[`answered_${st.key}`] && !['DESCENT', 'APPROACH', 'FINAL'].includes(ph)) {
      if (this.distToDest < 45 && this.ctx.dest !== this.ctx.dep) out.push(this.handoff(responsible(this.ctx.dest, 'approach')));
      else if (this.distFromDep > 40 || ac.alt >= 14500) out.push(this.handoff(centerFor(ac, [this.ctx.dep, this.ctx.dest, ...this.ctx.enroute])));
    }
    // Centre: top of descent, then handoff to approach
    else if (U === 'CTR' && this.s.flags[`answered_${st.key}`]) {
      const tod = ((ac.alt - this.elevDest()) / 1000) * 3 + 15;
      if (!f.descentIssued && this.distToDest <= tod && ph !== 'DESCENT') this.issueDescent(st, out);
      else if (f.descentIssued && this.distToDest < 50 && ac.alt < 20000) out.push(this.handoff(responsible(this.ctx.dest, 'approach')));
      else if (ph === 'CLIMB' && Math.abs(ac.alt - this.f.cruiseFt) < 300) this.setPhase('CRUISE');
    }
    // Approach: vectors + approach clearance, then tower
    else if (U === 'APP' && st.airport === this.ctx.dest.airport.icao && this.s.flags[`answered_${st.key}`] && !ac.onGround) {
      if (!f.approachCleared && this.distToDest < 25) {
        const fac = this.rwyHeading(this.s.arrRunway, 'dest') ?? bearingDeg(ac, this.ctx.dest.airport);
        const brg = bearingDeg(ac, this.ctx.dest.airport);
        const side = angleDiff(fac, brg) > 0 ? 1 : -1;
        const hdg = Math.round(((fac - side * 30 + 360) % 360) / 5) * 5;
        const typ = f.approachType || (this.ctx.ilsRunways?.includes(this.s.arrRunway) ? 'ILS' : '');
        const m = new Msg().add(`turn ${side > 0 ? 'left' : 'right'} heading ${String(hdg).padStart(3, '0')}`, `turn ${side > 0 ? 'left' : 'right'} ${sayHeading(hdg)}`).rb({ kind: 'heading', value: hdg, say: `heading ${String(hdg).padStart(3, '0')}` });
        this.s.clearedHdg = hdg;
        const apprAlt = Math.ceil((this.elevDest() + 2500) / 500) * 500;
        if (ac.alt > apprAlt + 500) this.alt(m, 'descend', apprAlt);
        m.add(`cleared ${typ ? typ + ' ' : ''}approach runway ${this.s.arrRunway}`, `cleared ${typ ? typ + ' ' : ''}approach ${sayRunway(this.s.arrRunway)}`).rb({ kind: 'runway', value: this.s.arrRunway, say: `runway ${this.s.arrRunway}` });
        m.add('report established', 'report established');
        f.approachCleared = true;
        out.push(this.tx(st, m));
      } else if (f.approachCleared && (f.established || this.distToDest < 10)) {
        this.setPhase('FINAL');
        out.push(this.handoff(responsible(this.ctx.dest, 'tower')));
      }
    }
    // Tower: landing clearance when close, then vacate → ground
    else if (U === 'TWR' && this.s.flags[`answered_${st.key}`] && st.airport === this.ctx.dest.airport.icao) {
      if (f.landPending && !f.landCleared && this.distToDest < 6) { f.landPending = false; this.towerArrival(st, out); }
      else if (f.landCleared && ac.onGround && ac.gs < 40 && !f.vacateGiven) {
        f.vacateGiven = true; this.setPhase('TAXI_IN');
        const g = responsible(this.ctx.dest, 'ground');
        if (g.key !== st.key) out.push(this.handoff(g, m => m.add('vacate when able', 'vacate when able')));
        else out.push(this.tx(st, new Msg().add('vacate when able, taxi to your stand')));
      }
    }
    return out;
  }

  /** Simple kinematic model of the aircraft following the route and cleared altitudes. */
  private fly(dt: number) {
    const ac = this.s.ac, f = this.s.flags, ph = this.s.phase;
    const depElev = this.ctx.dep.airport.elev ?? 0;
    if (ac.onGround) {
      if (ph === 'TAXI_OUT' || ph === 'TAXI_IN') ac.gs = 15;
      else if (ph === 'TAKEOFF' && this.s.simTime - (f.takeoffAt as number) > 5) {
        ac.gs = Math.min(160, ac.gs + 3 * dt);
        if (this.s.simTime - (f.takeoffAt as number) > 40) this.airborne();
      } else if (ph === 'FINAL' || ph === 'LANDING') { ac.gs = Math.max(20, ac.gs - 3 * dt); }
      else ac.gs = 0;
      if (ph === 'TAXI_IN' && f.taxiInAt && this.s.simTime - (f.taxiInAt as number) > 120 && !f.parked) { f.parked = true; this.setPhase('ARRIVED'); ac.gs = 0; }
      return;
    }
    const total = pathLength(this.route);
    const target = this.s.clearedAlt || this.initialAlt();
    const lowSpeed = ac.alt < 10000 ? 250 : this.perf.cruise;
    const dToGo = total - ac.routeDist;
    let spd = Math.min(this.perf.cruise, lowSpeed);
    if (dToGo < 30) spd = Math.min(spd, 210);
    if (dToGo < 8) spd = 150;
    ac.gs += Math.sign(spd - ac.gs) * Math.min(Math.abs(spd - ac.gs), 2 * dt);
    ac.routeDist = Math.min(total, ac.routeDist + (ac.gs * dt) / 3600);
    const at = alongPath(this.route, ac.routeDist);
    ac.lat = at.pos.lat; ac.lon = at.pos.lon; ac.hdg = this.s.clearedHdg && ph === 'APPROACH' ? this.s.clearedHdg : at.track;
    // vertical
    let tgt = target;
    if (ph === 'FINAL' && (f.landCleared || f.established)) tgt = this.elevDest() + Math.max(0, dToGo) * 318;
    const rate = tgt > ac.alt ? this.perf.climb : this.perf.desc * (ph === 'FINAL' ? 1.5 : 1);
    const step = Math.min(Math.abs(tgt - ac.alt), (rate / 60) * dt);
    ac.vs = Math.sign(tgt - ac.alt) * rate;
    ac.alt += Math.sign(tgt - ac.alt) * step;
    if (Math.abs(tgt - ac.alt) < 1) ac.vs = 0;
    if (ph === 'DEPARTURE' && ac.alt > depElev + 3000) this.setPhase('CLIMB');
    if (dToGo < 0.3 && (ph === 'FINAL' || f.landCleared)) {
      ac.onGround = true; ac.alt = this.elevDest(); ac.vs = 0; this.setPhase('LANDING'); this.event('Touchdown');
    }
  }

  /** Example of what the pilot should say next (training aid). */
  suggestion(): string {
    const st = this.station(), cs = this.cs, s = this.s;
    const tuned = this.stationByFreq(s.tunedFreq);
    if (s.pending && tuned?.key === s.pending.stationKey) return `${s.pending.items.map(i => i.say).join(', ')}, ${cs}`;
    if (s.pending && !s.pending.items.every(i => i.kind === 'freq')) return `Tune back to ${this.station(s.pending.stationKey).name} and read back the instruction.`;
    if (tuned?.key !== st.key) return `Tune ${st.name} ${st.freq ? fmtFreq(st.freq) : ''} on your radio panel, then check in.`;
    if (s.flags.awaitCheckin) {
      const alt = s.ac.onGround ? '' : `, ${s.ac.vs > 200 ? 'passing ' + fmtAltitude(Math.round(s.ac.alt / 100) * 100, this.ta) + ' climbing ' : s.ac.vs < -200 ? 'passing ' + fmtAltitude(Math.round(s.ac.alt / 100) * 100, this.ta) + ' descending ' : 'maintaining '}${fmtAltitude(s.clearedAlt, this.ta)}`;
      return `${st.name}, ${cs}${alt}${s.phase === 'HOLDING' ? ', holding point runway ' + s.depRunway + ', ready for departure' : ''}`;
    }
    switch (s.phase) {
      case 'PARKED': return `${st.name}, ${cs}, ${this.f.aircraft} at stand, request IFR clearance to ${this.ctx.dest.place}, information ${s.atis}`;
      case 'CLEARED': return `${st.name}, ${cs}, request push and start`;
      case 'PUSHBACK': return `${st.name}, ${cs}, request taxi`;
      case 'TAXI_OUT': case 'HOLDING': return `${st.name}, ${cs}, holding point runway ${s.depRunway}, ready for departure`;
      case 'TAKEOFF': case 'LINEUP': return s.ac.onGround ? '(Take-off roll — wait for the controller.)' : `${st.name}, ${cs}, airborne`;
      case 'DEPARTURE': case 'CLIMB': case 'CRUISE': {
        const tod = ((s.ac.alt - this.elevDest()) / 1000) * 3 + 15;
        return st.unit === 'CTR' && s.phase === 'CRUISE' && !s.flags.descentExpected && !s.flags.descentIssued && this.distToDest < tod + 40 ? `${st.name}, ${cs}, request descent` : '(Monitor the frequency. The controller will call you.)';
      }
      case 'DESCENT': case 'APPROACH': return s.flags.approachCleared ? `${st.name}, ${cs}, established runway ${s.arrRunway}` : `(Expect vectors for runway ${s.arrRunway}.)`;
      case 'FINAL': return st.unit === 'TWR' && !s.flags.landCleared ? `${st.name}, ${cs}, established runway ${s.arrRunway}` : '(Land, then wait for vacate instructions.)';
      case 'LANDING': return `${st.name}, ${cs}, runway vacated`;
      case 'TAXI_IN': return s.flags.taxiInAt ? '(Taxi to your stand — the session completes when you are parked.)' : `${st.name}, ${cs}, request taxi to stand`;
      case 'ARRIVED': return 'Flight complete — end the session to save your debrief.';
    }
  }

  tune(freq: number) { this.s.tunedFreq = Math.round(freq * 1000) / 1000; }
  setAc(p: Partial<AcState>) { Object.assign(this.s.ac, p); }

  score(): number {
    if (!this.s.scores.length) return 0;
    return Math.round((this.s.scores.reduce((a, b) => a + b, 0) / this.s.scores.length) * 10) / 10;
  }

  /** Deterministic debrief; can be enriched by the AI summary. */
  debrief(): string {
    const pilotTx = this.s.log.filter(t => t.from === 'PILOT').length;
    const atcTx = this.s.log.filter(t => t.from === 'ATC').length;
    const stations = [...new Set(this.s.log.filter(t => t.from === 'ATC').map(t => t.stationName))];
    return `${this.f.callsign} ${this.f.dep}→${this.f.dest} (${this.f.aircraft}). Final phase: ${this.s.phase}. ${pilotTx} pilot / ${atcTx} ATC transmissions. Units worked: ${stations.join(', ') || 'none'}. Errors: ${this.s.errors.length}. Score ${this.score()}/10.`;
  }
}

export { destination };
