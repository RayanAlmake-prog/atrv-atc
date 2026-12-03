// Pilot transmission understanding: deterministic parser, optionally assisted by an LLM.
import { normalize, extract, fuzzyIncludes, type Extracted } from '../lib/phonetics';
import { parseCallsign } from '../data/airlines';

export type Intent =
  | 'radio_check' | 'request_clearance' | 'request_vfr' | 'request_push' | 'request_startup' | 'request_taxi' | 'ready_departure'
  | 'airborne' | 'checkin' | 'request_climb' | 'request_descent' | 'request_direct' | 'request_approach' | 'established'
  | 'go_around' | 'vacated' | 'request_taxi_in' | 'mayday' | 'panpan' | 'minimum_fuel' | 'say_again' | 'request_weather'
  | 'request_diversion' | 'comms_failure' | 'readback' | 'ack' | 'cancel_emergency' | 'unknown';

export interface Parsed {
  raw: string; norm: string; intent: Intent; confidence: number; ex: Extracted;
  callsignHeard: boolean; callsignPosition: 'start' | 'end' | 'none';
  stationAddressed: string | null; emergency?: { type: string; souls?: number; fuelMin?: number; intentions?: string; nature?: string };
  directTo?: string; issues: string[]; aiAssisted?: boolean;
}

const has = (n: string, re: RegExp) => re.test(n);

export function callsignMatch(norm: string, callsign: string, telephony: string | undefined): { heard: boolean; pos: 'start' | 'end' | 'none' } {
  const p = parseCallsign(callsign);
  const words = norm.trim().split(/\s+/);
  const numIdx = p.number ? words.findIndex(w => w === p.number.toLowerCase() || w.replace(/\D/g, '') === p.number) : -1;
  const telOk = telephony ? fuzzyIncludes(norm, telephony.toLowerCase(), 2) || norm.includes(p.prefix.toLowerCase()) : false;
  let heard = false, idx = -1;
  if (p.registration) {
    const letters = norm.split(/\s+/).map(w => w[0]?.toUpperCase()).join('');
    heard = norm.replace(/\s/g, '').toUpperCase().includes(p.prefix) || letters.includes(p.prefix) || letters.includes(p.prefix[0] + p.prefix.slice(-2));
    idx = heard ? 0 : -1;
  } else {
    heard = numIdx >= 0 && (telOk || !telephony);
    idx = numIdx;
  }
  if (!heard) return { heard: false, pos: 'none' };
  return { heard, pos: idx <= 4 ? 'start' : idx >= words.length - 3 ? 'end' : 'start' };
}

const STATION_RE = /\b([a-z]+(?:\s[a-z]+)?)\s(delivery|clearance|ground|tower|departure|approach|director|radar|control|center|centre|arrival)\b/;

export function parsePilot(raw: string, callsign: string, telephony?: string, pendingReadback = false): Parsed {
  const norm = normalize(raw);
  const ex = extract(norm);
  const cs = callsignMatch(norm, callsign, telephony);
  const st = norm.match(STATION_RE);
  const issues: string[] = [];
  let intent: Intent = 'unknown', confidence = 0.9;
  let emergency: Parsed['emergency'];
  let directTo: string | undefined;

  const maydays = (norm.match(/\bmay ?day\b/g) || []).length;
  const pans = (norm.match(/\bpan\b/g) || []).length;

  if (maydays) {
    intent = 'mayday';
    if (maydays < 3) issues.push('MAYDAY should be spoken three times (MAYDAY MAYDAY MAYDAY).');
    emergency = emergencyDetails(norm);
  } else if (pans >= 2 || has(norm, /\bpan pan\b/)) {
    intent = 'panpan';
    if (pans < 6 && !/pan pan pan pan pan pan|pan pan.*pan pan.*pan pan/.test(norm)) issues.push('PAN PAN should be spoken three times.');
    emergency = emergencyDetails(norm);
  } else if (has(norm, /\bcancel (the )?(mayday|pan|distress|emergency)\b/)) intent = 'cancel_emergency';
  else if (has(norm, /\bminimum fuel\b/)) intent = 'minimum_fuel';
  else if (has(norm, /\b(transmitting blind|radio failure|lost comm|comm(unication)?s? failure)\b/)) intent = 'comms_failure';
  else if (has(norm, /\bradio check\b|\bhow do you read\b/)) intent = 'radio_check';
  else if (has(norm, /\bsay again\b|\bplease repeat\b/)) intent = 'say_again';
  else if (has(norm, /\bgo(ing)? around\b|\bgo around\b/)) intent = 'go_around';
  else if (has(norm, /\b(request(ing)? )?divert(ing|sion)?\b/)) { intent = 'request_diversion'; directTo = wordAfter(norm, /divert(?:ing|sion)? to\s+([a-z0-9]+(?:\s[a-z]+)?)/); }
  else if (has(norm, /\b(request|requesting).*(ifr )?clearance\b|\bclearance to\b|\brequest(ing)? ifr\b|\bclearance delivery\b.*request/)) intent = 'request_clearance';
  else if (has(norm, /\bvfr\b.*\b(request|departure|depart)|\brequest(ing)? vfr\b/)) intent = 'request_vfr';
  else if (has(norm, /\b(request(ing)? )?(push ?back|push and start|pushback)\b/) && !pendingReadbackHint(norm, pendingReadback)) intent = 'request_push';
  else if (has(norm, /\brequest(ing)? start ?up\b|\bready (to|for) start\b/)) intent = 'request_startup';
  else if (has(norm, /\brequest(ing)? taxi\b|\bready (to|for) taxi\b/) && !has(norm, /\b(stand|gate|parking|apron)\b/)) intent = 'request_taxi';
  else if (has(norm, /\brequest(ing)? taxi\b.*\b(stand|gate|parking|apron)\b|\btaxi (to|in to) (the )?(stand|gate|parking)/)) intent = 'request_taxi_in';
  else if (has(norm, /\bready (for )?(departure|take ?off)\b|\bholding point\b.*\bready\b|\bready\b.*\bholding\b|\bfully ready\b/)) intent = 'ready_departure';
  else if (has(norm, /\b(runway )?vacated\b|\bclear of (the )?runway\b|\boff the runway\b/)) intent = 'vacated';
  else if (has(norm, /\bestablished\b|\blocali[sz]er (captured|established)\b|\bon final\b|\bfully established\b/)) intent = 'established';
  else if (has(norm, /\bairborne\b|\bjust departed\b|\bpositive (rate|climb)\b/)) intent = 'airborne';
  else if (has(norm, /\brequest(ing)? (the )?(ils|rnav|rnp|vor|visual|approach)\b|\bexpect(ing)? (the )?(ils|approach)/)) intent = 'request_approach';
  else if (has(norm, /\brequest(ing)? (direct|present position direct)\b|\bdirect to\b.*\brequest/)) { intent = 'request_direct'; directTo = wordAfter(norm, /direct(?: to)?\s+([a-z0-9]{2,5})/); if (ex.letters.length >= 2) directTo = ex.letters.join(''); }
  else if (has(norm, /\b(ready for|request(ing)?) (descent|lower)\b|\brequest(ing)? descent\b/)) intent = 'request_descent';
  else if (has(norm, /\brequest(ing)? (climb|higher)\b|\brequest(ing)? (fl|flight level)\b/) ) intent = 'request_climb';
  else if (has(norm, /\b(request(ing)? )?(weather|atis|qnh|altimeter|metar)\b/) && has(norm, /\brequest|\bsay\b|\bconfirm\b/)) intent = 'request_weather';
  else if (pendingReadback && readbackLike(norm, ex)) intent = 'readback';
  else if (has(norm, /\b(passing|climbing|descending|maintaining|level|leaving|with you|checking in|identified|on (the )?frequency)\b/)) intent = 'checkin';
  else if (has(norm, /\b(roger|wilco|copied|affirm|will do)\b/)) intent = pendingReadback ? 'readback' : 'ack';
  else { intent = pendingReadback && (ex.altitudes.length + ex.flightLevels.length + ex.headings.length + ex.squawks.length + ex.freqs.length + ex.runways.length) ? 'readback' : 'unknown'; confidence = intent === 'unknown' ? 0.2 : 0.6; }

  if (!cs.heard) issues.push('Callsign not included (or not recognised).');
  if (has(norm, /\b(okay|ok|yeah|yep|copy that|uh|um|gonna)\b/)) issues.push('Non-standard words used (e.g. "okay", "copy that"). Use ICAO terms: ROGER, WILCO, AFFIRM, NEGATIVE.');
  if (has(norm, /\b(repeat)\b/) && intent !== 'say_again') issues.push('"Repeat" is not ICAO phraseology — use "SAY AGAIN".');

  return { raw, norm, intent, confidence, ex, callsignHeard: cs.heard, callsignPosition: cs.pos, stationAddressed: st ? `${st[1]} ${st[2]}` : null, emergency, directTo, issues };
}

function pendingReadbackHint(norm: string, pending: boolean) { return pending && /\bapproved\b/.test(norm); }
function readbackLike(norm: string, ex: Extracted) {
  return ex.altitudes.length + ex.flightLevels.length + ex.headings.length + ex.squawks.length + ex.freqs.length + ex.runways.length + ex.qnh.length > 0
    || /\b(cleared|hold short|line up|wilco|roger|contact|monitor|squawk|climb|descend|maintain|taxi|holding point|push|approved|vacate)\b/.test(norm);
}
function wordAfter(norm: string, re: RegExp) { const m = norm.match(re); return m?.[1]?.toUpperCase(); }

function emergencyDetails(norm: string) {
  const souls = norm.match(/\b(\d{1,3})\s(souls|persons|people|pob|passengers)\b/) || norm.match(/\b(?:souls on board|persons on board|pob)\s(\d{1,3})\b/);
  const fuelH = norm.match(/\b(\d{1,2})\s(hours?)\b/), fuelM = norm.match(/\b(\d{1,3})\s(minutes?|mins?)\b/);
  const type = /engine (failure|fire|out)|lost (an |one |number \d )?engine|engine (shut ?down|flame ?out)|single engine/.test(norm) ? 'engine'
    : /\bfire|smoke\b/.test(norm) ? 'fire'
      : /medical|passenger.*(ill|unconscious|heart|sick)|ill passenger|unwell/.test(norm) ? 'medical'
        : /fuel/.test(norm) ? 'fuel'
          : /pressuri[sz]ation|decompression|cabin altitude/.test(norm) ? 'pressurization'
            : /bird strike/.test(norm) ? 'birdstrike'
              : /hydraulic|gear|flap/.test(norm) ? 'technical' : 'unspecified';
  const intentions = norm.match(/\b(request(ing)?|intend(ing)?( to)?|will)\s((return|land|divert|immediate|vectors|priority)[a-z0-9 ]{0,40})/)?.[5];
  return { type, souls: souls ? +souls[1] : undefined, fuelMin: fuelH ? +fuelH[1] * 60 : fuelM ? +fuelM[1] : undefined, intentions };
}

/** Prompt for the optional LLM intent classifier. Returns strict JSON. */
export function llmNluPrompt(text: string, ctx: { callsign: string; telephony?: string; phase: string; station: string; pending: string[] }) {
  return `You classify one pilot radio transmission for an air traffic control simulator.
Context: aircraft callsign ${ctx.callsign}${ctx.telephony ? ` (telephony "${ctx.telephony}")` : ''}; flight phase ${ctx.phase}; pilot is talking to ${ctx.station}.
Items awaiting pilot readback: ${ctx.pending.length ? ctx.pending.join('; ') : 'none'}.
Transcript (from speech recognition, may contain recognition errors): """${text.slice(0, 500)}"""
Reply with JSON only: {"intent": one of ["radio_check","request_clearance","request_vfr","request_push","request_startup","request_taxi","ready_departure","airborne","checkin","request_climb","request_descent","request_direct","request_approach","established","go_around","vacated","request_taxi_in","mayday","panpan","minimum_fuel","say_again","request_weather","request_diversion","comms_failure","readback","ack","cancel_emergency","unknown"], "direct_to": string|null, "altitude_ft": number|null, "question": string|null}`;
}
