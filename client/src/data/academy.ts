// Training Academy content. Phraseology follows ICAO Doc 9432 (Manual of Radiotelephony) and
// ICAO Annex 10 Vol II / PANS-ATM (Doc 4444). Content is educational, not a substitute for approved training.
import type { RbItem } from '../atc/types';

export type Level = 'beginner' | 'intermediate' | 'professional';
export interface Quiz { q: string; options: string[]; answer: number; why: string }
export interface Drill { atc: string; items: RbItem[]; model: string; callsign: string }
export interface Lesson { id: string; section: string; level: Level; title: string; intro: string; points: string[]; examples: string[]; quiz: Quiz[]; drills: Drill[] }

export const SECTIONS = ['Phraseology', 'Radio communication', 'Taxi', 'Take-off', 'Landing', 'Readback', 'Emergency communication', 'Aviation English'];

const A = (v: number, say: string): RbItem => ({ kind: 'altitude', value: v, say });
const H = (v: number): RbItem => ({ kind: 'heading', value: v, say: `heading ${String(v).padStart(3, '0')}` });
const R = (v: string): RbItem => ({ kind: 'runway', value: v, say: `runway ${v}` });
const SQ = (v: string): RbItem => ({ kind: 'squawk', value: v, say: `squawk ${v}` });
const F = (v: number, unit: string): RbItem => ({ kind: 'freq', value: v, say: `${unit} ${v.toFixed(3).replace(/0+$/, '').replace(/\.$/, '.0')}` });
const Q = (v: number): RbItem => ({ kind: 'qnh', value: v, say: `QNH ${v}` });

export const LESSONS: Lesson[] = [
  {
    id: 'phraseology-alphabet', section: 'Phraseology', level: 'beginner', title: 'The phonetic alphabet & numbers',
    intro: 'Radio clarity starts with the ICAO spelling alphabet and the way numbers are pronounced.',
    points: ['Letters: Alfa, Bravo, Charlie, Delta, Echo, Foxtrot, Golf, Hotel, India, Juliett, Kilo, Lima, Mike, November, Oscar, Papa, Quebec, Romeo, Sierra, Tango, Uniform, Victor, Whiskey, X-ray, Yankee, Zulu.',
      'Numbers are spoken digit by digit, except whole hundreds and thousands: 3 = “tree”, 5 = “fife”, 9 = “niner”.',
      'Altitudes: 5 000 ft = “five thousand”; 2 500 ft = “two thousand five hundred”; FL350 = “flight level tree fife zero”.',
      'Frequencies: 118.1 = “one one eight decimal one”; 121.725 = “one two one decimal seven two fife”.',
      'Headings always use three digits: 090 = “heading zero niner zero”.'],
    examples: ['HZ-ABC → “Hotel Zulu Alfa Bravo Charlie”', 'Squawk 4521 → “squawk four fife two one”', 'QNH 1013 → “QNH one zero one tree”'],
    quiz: [
      { q: 'How is flight level 290 spoken?', options: ['Flight level two hundred ninety', 'Flight level two niner zero', 'Twenty-nine thousand', 'Level two nine'], answer: 1, why: 'Flight levels are spoken digit by digit: “flight level two niner zero”.' },
      { q: 'Which word is used for the letter J?', options: ['Juliet', 'Juliett', 'Jupiter', 'Jay'], answer: 1, why: 'ICAO spelling is “Juliett” (double t) so French speakers do not drop the final t.' },
      { q: 'How is 121.5 MHz spoken?', options: ['One twenty-one point five', 'One two one decimal fife', 'One two one dot five', 'Twelve fifteen'], answer: 1, why: 'Use “decimal” and digit-by-digit pronunciation.' },
      { q: 'How do you say 3 500 ft?', options: ['Tree fife zero zero', 'Thirty-five hundred', 'Tree thousand fife hundred', 'Flight level tree fife'], answer: 2, why: 'Thousands and hundreds are spoken as “tree thousand fife hundred”.' },
      { q: 'Heading 70° is spoken as…', options: ['Heading seventy', 'Heading seven zero', 'Heading zero seven zero', 'Heading seven'], answer: 2, why: 'Headings are always three digits.' },
    ],
    drills: [
      { callsign: 'SVA123', atc: 'Saudia 123, climb flight level 240.', items: [A(24000, 'flight level 240')], model: 'Climb flight level two four zero, Saudia one two three.' },
      { callsign: 'SVA123', atc: 'Saudia 123, squawk 4521.', items: [SQ('4521')], model: 'Squawk four five two one, Saudia one two three.' },
    ],
  },
  {
    id: 'phraseology-standard-words', section: 'Phraseology', level: 'intermediate', title: 'Standard words and phrases',
    intro: 'A small set of words has an exact meaning on frequency. Using them correctly removes ambiguity.',
    points: ['ROGER — I have received all of your last transmission. It is never an answer to a question requiring “affirm/negative” and never replaces a readback.',
      'WILCO — I understand your message and will comply.', 'AFFIRM — yes. NEGATIVE — no / permission not granted / that is not correct.',
      'SAY AGAIN — repeat. (Never “repeat”, which is an artillery term.)', 'STANDBY — wait and I will call you. It is not an approval.',
      'UNABLE — I cannot comply with your request, instruction or clearance.', 'CORRECTION — an error has been made; the correct version is…'],
    examples: ['“Saudia 123, say again your altitude.”', '“Negative, climb flight level 240, Saudia 123.”'],
    quiz: [
      { q: 'ATC asks: “Saudia 123, confirm you are ready?” You are ready. Reply:', options: ['Roger', 'Affirm, Saudia 123', 'Yes sir', 'Wilco'], answer: 1, why: '“Affirm” is the standard word for yes.' },
      { q: 'You did not hear the frequency. You say:', options: ['Repeat the frequency', 'Say again the frequency', 'What?', 'Standby'], answer: 1, why: '“Say again” is the ICAO phrase; “repeat” is not used.' },
      { q: '“Standby” from ATC means…', options: ['Permission granted', 'Wait, ATC will call you', 'Line up and wait', 'Request denied'], answer: 1, why: 'Standby is neither approval nor denial.' },
      { q: 'You cannot accept a climb due to weight. Say:', options: ['Negative', 'Unable', 'Roger', 'No thanks'], answer: 1, why: '“Unable” tells ATC you cannot comply.' },
      { q: 'Can “roger” replace the readback of a clearance?', options: ['Yes, it means received', 'Only on ground', 'No, clearances must be read back', 'Only from beginners'], answer: 2, why: 'Safety-critical items must always be read back in full.' },
    ],
    drills: [{ callsign: 'BAW45', atc: 'Speedbird 45, descend 6000 ft, QNH 1009.', items: [A(6000, '6000 ft'), Q(1009)], model: 'Descend six thousand feet, QNH one zero zero niner, Speedbird four five.' }],
  },
  {
    id: 'radio-initial-call', section: 'Radio communication', level: 'beginner', title: 'Initial calls and frequency changes',
    intro: 'Every first call follows the same order: who you are calling, who you are, where you are, what you want.',
    points: ['Structure: station called → your callsign → position / level → request.', 'Listen before you transmit; do not interrupt another exchange.',
      'Hold the PTT a moment before speaking and keep transmissions short.', 'On a hand-off, read back the new frequency, change, then check in with altitude (and assigned heading if any).',
      'After the first contact the controller may abbreviate your callsign; never abbreviate it first.'],
    examples: ['“Jeddah Delivery, Saudia 123, stand 14, request IFR clearance to Riyadh, information Bravo.”', '“Riyadh Control, Saudia 123, flight level 240 climbing flight level 350.”'],
    quiz: [
      { q: 'What comes first in an initial call?', options: ['Your callsign', 'The station you are calling', 'Your request', 'Your altitude'], answer: 1, why: 'Address the station, then identify yourself.' },
      { q: 'Correct check-in with Departure after take-off:', options: ['Departure, hello', 'Jeddah Departure, Saudia 123, passing 2 500 ft climbing 6 000 ft', 'Saudia 123 airborne', 'Jeddah, Saudia 123 with you'], answer: 1, why: 'Give station, callsign, current and cleared altitude.' },
      { q: 'When should you read back a new frequency?', options: ['After changing', 'Before changing', 'Never', 'Only if asked'], answer: 1, why: 'Read back first, so the old controller can catch errors.' },
    ],
    drills: [{ callsign: 'SVA123', atc: 'Saudia 123, contact Riyadh Control 132.4.', items: [F(132.4, 'Riyadh Control')], model: 'Riyadh Control one three two decimal four, Saudia one two three.' }],
  },
  {
    id: 'taxi-basics', section: 'Taxi', level: 'beginner', title: 'Taxi instructions and holding points',
    intro: 'Taxi clearances contain the runway, the route and any holding restrictions — every “hold short” must be read back.',
    points: ['Read back the runway, the taxi route and every hold short / holding point instruction.', 'A taxi clearance to a holding point is never a clearance to enter or cross a runway.',
      'If unsure of the route, ask: “say again taxi instructions” or request progressive taxi.', 'Report “holding point runway 34C, ready for departure” only when you are actually ready.'],
    examples: ['ATC: “Saudia 123, taxi to holding point runway 34C via A, B, hold short runway 34R.”', 'Pilot: “Taxi holding point runway 34C via A, B, hold short runway 34R, Saudia 123.”'],
    quiz: [
      { q: 'Which part of a taxi clearance must always be read back?', options: ['The gate number', 'Hold short instructions', 'The ATIS letter', 'Nothing'], answer: 1, why: 'Runway and hold-short instructions are mandatory readback items.' },
      { q: 'Does “taxi to holding point runway 16” allow you to enter runway 16?', options: ['Yes', 'No', 'Only at night', 'Only if clear'], answer: 1, why: 'Stop at the holding point; you need a separate line-up or take-off clearance.' },
    ],
    drills: [{ callsign: 'UAE5', atc: 'Emirates 5, taxi to holding point runway 12L, hold short runway 12R.', items: [R('12L'), { kind: 'holdShort', value: '12R', say: 'hold short runway 12R' }], model: 'Taxi holding point runway one two left, hold short runway one two right, Emirates five.' }],
  },
  {
    id: 'takeoff-clearance', section: 'Take-off', level: 'beginner', title: 'Line-up and take-off clearances',
    intro: 'The words “take-off” are used only in the take-off clearance itself (or to cancel it). Everywhere else say “departure”.',
    points: ['Line-up: “line up and wait runway 34C” — read back runway and “line up and wait”.', 'Take-off clearance: wind, runway, “cleared for take-off” — read back runway and clearance.',
      'Readiness: “ready for departure”, never “ready for take-off”.', 'If ATC cancels: “hold position, cancel take-off, I say again cancel take-off”.'],
    examples: ['ATC: “Saudia 123, wind 330 degrees 12 knots, runway 34C, cleared for take-off.”', 'Pilot: “Runway 34C, cleared for take-off, Saudia 123.”'],
    quiz: [
      { q: 'Which phrase reports you are ready at the holding point?', options: ['Ready for take-off', 'Ready for departure', 'Ready to go', 'Rolling'], answer: 1, why: '“Take-off” is reserved for the clearance itself.' },
      { q: 'What must you read back in a take-off clearance?', options: ['Only the wind', 'Runway and “cleared for take-off”', 'Nothing, just go', 'Callsign only'], answer: 1, why: 'Runway and clearance are mandatory readback items.' },
    ],
    drills: [
      { callsign: 'SVA123', atc: 'Saudia 123, runway 34C, line up and wait.', items: [R('34C'), { kind: 'lineup', value: '34C', say: 'line up and wait' }], model: 'Line up and wait runway three four centre, Saudia one two three.' },
      { callsign: 'SVA123', atc: 'Saudia 123, wind 330 degrees 12 knots, runway 34C, cleared for take-off.', items: [{ kind: 'takeoff', value: '34C', say: 'runway 34C cleared for take-off' }], model: 'Runway three four centre, cleared for take-off, Saudia one two three.' },
    ],
  },
  {
    id: 'landing-clearance', section: 'Landing', level: 'beginner', title: 'Approach, landing and vacating',
    intro: 'From approach clearance to runway vacated, keep the runway and clearance in every readback.',
    points: ['Approach clearance: read back the approach type and runway (e.g. “cleared ILS approach runway 15R”).', 'Landing: “runway 15R, cleared to land”.',
      'If you are not cleared to land by short final, ask; if in doubt, go around.', 'After landing report “runway vacated” and contact Ground when told.'],
    examples: ['ATC: “Saudia 123, runway 15R, cleared to land, wind 340 degrees 10 knots.”', 'Pilot: “Runway 15R, cleared to land, Saudia 123.”'],
    quiz: [
      { q: 'You have not received a landing clearance at 2 NM final. You should…', options: ['Land anyway', 'Ask the tower, and go around if not cleared', 'Circle', 'Switch off the radio'], answer: 1, why: 'Never land without clearance at a controlled aerodrome.' },
      { q: 'Correct landing clearance readback:', options: ['Roger', 'Cleared to land', 'Runway 15R, cleared to land, Saudia 123', 'Landing, Saudia'], answer: 2, why: 'Runway + clearance + callsign.' },
    ],
    drills: [{ callsign: 'SVA123', atc: 'Saudia 123, runway 15R, cleared to land, wind 340 degrees 10 knots.', items: [{ kind: 'land', value: '15R', say: 'runway 15R cleared to land' }], model: 'Runway one five right, cleared to land, Saudia one two three.' }],
  },
  {
    id: 'readback-essentials', section: 'Readback', level: 'intermediate', title: 'What must be read back',
    intro: 'ICAO requires readback of the safety-related parts of ATC clearances and instructions (PANS-ATM 4.5.7.5).',
    points: ['ATC route clearances.', 'Clearances and instructions to enter, land on, take off from, hold short of, cross, taxi and backtrack on any runway.',
      'Runway in use, altimeter settings (QNH), SSR codes (squawk), level instructions, heading and speed instructions, transition levels.', 'Frequency changes and type of radar service.',
      'End the readback with your callsign. If the controller says “negative”, correct only what was wrong — but repeat the full item.'],
    examples: ['ATC: “Saudia 123, turn left heading 250, descend 5000 ft, QNH 1011.”', 'Pilot: “Left heading two five zero, descend five thousand feet, QNH one zero one one, Saudia 123.”'],
    quiz: [
      { q: 'Which item does NOT need to be read back?', options: ['QNH', 'Squawk', 'Traffic information', 'Heading'], answer: 2, why: 'Traffic information is acknowledged (e.g. “looking out”), not read back.' },
      { q: 'Where does your callsign go in a readback?', options: ['Start or end — ICAO recommends the end', 'Not needed', 'Twice', 'Only on first contact'], answer: 0, why: 'Doc 4444: readbacks are terminated with the callsign.' },
      { q: 'ATC: “descend 4000 ft, QNH 1008”. Correct readback:', options: ['Roger, descending', 'Descend 4000 ft, QNH 1008, [callsign]', 'Down to four', 'Wilco'], answer: 1, why: 'Both level and QNH are mandatory readback items.' },
    ],
    drills: [
      { callsign: 'SVA123', atc: 'Saudia 123, turn left heading 250, descend 5000 ft, QNH 1011.', items: [H(250), A(5000, '5000 ft'), Q(1011)], model: 'Left heading two five zero, descend five thousand feet, QNH one zero one one, Saudia one two three.' },
      { callsign: 'QTR8', atc: 'Qatari 8, cleared to Doha via flight planned route, climb 6000 ft, squawk 6115, departure frequency 120.9.', items: [A(6000, '6000 ft'), SQ('6115'), F(120.9, 'departure')], model: 'Cleared to Doha via flight planned route, climb six thousand feet, squawk six one one five, departure one two zero decimal niner, Qatari eight.' },
    ],
  },
  {
    id: 'readback-pro', section: 'Readback', level: 'professional', title: 'Complex clearances under pressure',
    intro: 'Busy frequencies mean long, compressed instructions. Write them down and read back in the order given.',
    points: ['Copy clearances with the CRAFT order: Clearance limit, Route, Altitude, Frequency, Transponder.', 'Conditional clearances (“behind the landing A320, line up and wait…”) must include the condition in the readback.',
      'Never read back an instruction meant for another aircraft with a similar callsign — query it.', 'Speed and level restrictions (“at or above”, “not below”) are part of the clearance.'],
    examples: ['ATC: “Speedbird 45, descend flight level 120, speed 250 knots, direct LOVAN.”', 'Pilot: “Descend flight level one two zero, speed two fife zero knots, direct LOVAN, Speedbird 45.”'],
    quiz: [
      { q: 'CRAFT stands for…', options: ['Clearance, Route, Altitude, Frequency, Transponder', 'Climb, Report, Approach, Final, Taxi', 'Callsign, Runway, Altitude, Fuel, Time', 'None'], answer: 0, why: 'CRAFT is the common order for copying IFR clearances.' },
      { q: 'A conditional line-up clearance readback must include…', options: ['Only the runway', 'The condition', 'Nothing', 'The wind'], answer: 1, why: 'The condition is a safety-critical part of the clearance.' },
    ],
    drills: [{ callsign: 'BAW45', atc: 'Speedbird 45, descend flight level 120, speed 250 knots, direct LOVAN.', items: [A(12000, 'flight level 120'), { kind: 'speed', value: 250, say: '250 knots' }, { kind: 'direct', value: 'LOVAN', say: 'direct LOVAN' }], model: 'Descend flight level one two zero, speed two five zero knots, direct LOVAN, Speedbird four five.' }],
  },
  {
    id: 'emergency-mayday', section: 'Emergency communication', level: 'intermediate', title: 'MAYDAY and PAN PAN',
    intro: 'Distress (MAYDAY) and urgency (PAN PAN) calls have a fixed structure so the controller gets everything at once. Training only.',
    points: ['MAYDAY ×3 — grave and imminent danger requiring immediate assistance (e.g. engine fire, loss of control).', 'PAN PAN ×3 — urgency without immediate danger (e.g. medical case, precautionary diversion).',
      'Content: station, callsign, nature of emergency, intentions, position/level/heading, persons on board, fuel endurance.', 'Squawk 7700 (emergency), 7600 (radio failure), 7500 (unlawful interference).',
      '“Minimum fuel” is not an emergency — it warns that any delay will lead to one. “MAYDAY fuel” is an emergency.'],
    examples: ['“MAYDAY MAYDAY MAYDAY, Jeddah Control, Saudia 123, engine failure, descending flight level 200, returning to Jeddah, 156 persons on board, 3 hours endurance.”'],
    quiz: [
      { q: 'A passenger has a heart attack; the aircraft is fine. Which call?', options: ['MAYDAY', 'PAN PAN', 'Minimum fuel', 'None'], answer: 1, why: 'Urgency, not distress — PAN PAN (unless the situation becomes grave).' },
      { q: 'Which squawk indicates radio failure?', options: ['7700', '7600', '7500', '2000'], answer: 1, why: '7600 = communication failure.' },
      { q: 'How many times is MAYDAY said?', options: ['Once', 'Twice', 'Three times', 'As many as needed'], answer: 2, why: 'Three times, at the start of the first distress message.' },
      { q: '“Minimum fuel” means…', options: ['Fuel emergency', 'No delay can be accepted without an emergency resulting', 'Request refuel', 'Divert now'], answer: 1, why: 'It is an advisory, not a declaration of emergency.' },
    ],
    drills: [{ callsign: 'SVA123', atc: 'Saudia 123, roger MAYDAY, squawk 7700, turn right heading 340, descend flight level 150.', items: [SQ('7700'), H(340), A(15000, 'flight level 150')], model: 'Squawk seven seven zero zero, right heading three four zero, descend flight level one five zero, Saudia one two three.' }],
  },
  {
    id: 'english-plain', section: 'Aviation English', level: 'intermediate', title: 'Plain language when phraseology runs out',
    intro: 'ICAO language proficiency (Level 4+) requires clear plain English when no standard phrase exists.',
    points: ['Speak slowly and in short sentences; avoid idioms and slang.', 'State the problem, then what you need: “We have a cracked windshield. We request descent to flight level one zero zero.”',
      'Confirm understanding with a question: “Confirm you want us to hold at LOVAN?”', 'Numbers are still spoken in radiotelephony style even in plain language.'],
    examples: ['“Riyadh Control, Saudia 123, we have a passenger with a medical problem, we would like to continue to Riyadh with priority.”'],
    quiz: [
      { q: 'Best way to explain a non-standard situation:', options: ['Long story with context', 'Problem, then request, in short sentences', 'Say nothing', 'Use only standard words even if unclear'], answer: 1, why: 'Concise plain language is the ICAO expectation.' },
      { q: 'Which is appropriate?', options: ['“We’re kinda low on gas”', '“Minimum fuel”', '“Running on fumes”', '“Gas is an issue”'], answer: 1, why: 'Use standard phrases where they exist; avoid slang.' },
    ],
    drills: [],
  },
];

export const lessonById = (id: string) => LESSONS.find(l => l.id === id);
