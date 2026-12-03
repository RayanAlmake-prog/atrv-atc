import { useState } from 'react';
import { useApp, uid } from '../app';
import { PageHead, AirportInput, SafetyNote } from '../components/ui';
import { airport } from '../data/store';
import { distanceNm } from '../lib/geo';
import { aircraftByIcao } from '../data/aircraft';
import type { FlightPlan } from '../atc/types';

const SCEN = [
  { id: 'engine', title: 'Engine failure after take-off', kind: 'MAYDAY', when: 'Climbing through ~3 000 ft with the departure controller.',
    say: 'MAYDAY MAYDAY MAYDAY, [Departure], [callsign], engine failure, request immediate return to [airport], [persons] persons on board, [fuel] endurance.',
    expect: 'ATC acknowledges the MAYDAY, gives priority vectors back to the field, asks for souls and fuel if missing, and offers the runway of your choice.' },
  { id: 'medical', title: 'Medical emergency', kind: 'PAN PAN', when: 'In cruise with the area controller.',
    say: 'PAN PAN, PAN PAN, PAN PAN, [Control], [callsign], medical emergency on board, request priority to [destination] / diversion to [airport].',
    expect: 'ATC acknowledges the PAN, offers direct routing and descent, and may coordinate medical services.' },
  { id: 'fuel', title: 'Low fuel', kind: 'MINIMUM FUEL → MAYDAY FUEL', when: 'During descent when delays are expected.',
    say: '[Approach], [callsign], minimum fuel.  — if landing fuel will fall below final reserve: MAYDAY MAYDAY MAYDAY, [callsign], MAYDAY fuel, …',
    expect: '“Minimum fuel” is acknowledged and no priority is implied; a MAYDAY fuel declaration gets priority handling.' },
  { id: 'comms', title: 'Radio failure', kind: 'SQUAWK 7600', when: 'Any phase. Say “radio failure” in the console to start the drill.',
    say: 'Transmitting blind, [callsign], radio failure, squawking 7600, continuing as cleared to [destination].',
    expect: 'The controller can no longer be heard; you transmit blind and follow lost-communication procedures. ATRV tracks your calls.' },
  { id: 'goaround', title: 'Go-around', kind: 'Non-normal', when: 'On final with the tower.',
    say: '[Tower], [callsign], going around.',
    expect: 'Tower acknowledges, gives missed-approach instructions (climb altitude, heading) and later a new approach.' },
  { id: 'divert', title: 'Diversion', kind: 'Non-normal', when: 'En route with the area controller.',
    say: '[Control], [callsign], request diversion to [ICAO / city] due to [reason].',
    expect: 'ATC gives a new clearance to the alternate, a level, and later a handoff to the alternate’s approach unit.' },
];

export function Emergency() {
  const { p, user, toast, go } = useApp();
  const [dep, setDep] = useState('OEJN'); const [dest, setDest] = useState('OERK');
  const [busy, setBusy] = useState('');
  const start = async (sc: typeof SCEN[number]) => {
    setBusy(sc.id);
    try {
      const [a, b] = await Promise.all([airport(dep), airport(dest)]);
      if (!a || !b) throw new Error('Choose valid airports.');
      const pr = user?.profile; const ac = aircraftByIcao(pr?.aircraft || 'A20N');
      const d = distanceNm(a, b);
      const f: FlightPlan = { id: uid(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), status: 'planned', pilotName: pr?.pilotName || 'Trainee', callsign: pr?.callsign || 'SVA123', airline: pr?.airline || '', flightNumber: '', aircraft: ac?.icao ?? 'A20N', dep: a.icao, dest: b.icao, rules: 'IFR', cruiseFt: Math.min(ac?.typicalFL ? ac.typicalFL * 100 : 35000, d < 150 ? 24000 : 37000), depRunway: '', route: '', waypoints: [], pax: 156, fuelKg: null, etd: '', notes: `Emergency training scenario: ${sc.title}. Script: ${sc.say}`, distanceNm: Math.round(d), eteMin: Math.round((d / (ac?.cruiseKtas ?? 450)) * 60 + 18), cruiseKtas: ac?.cruiseKtas ?? 450 };
      await p.saveFlight(f); go(`atc-${f.id}`);
    } catch (e: any) { toast(e.message); } finally { setBusy(''); }
  };
  return (
    <>
      <PageHead kicker="Training" title="Emergency training">Practise distress and urgency communication with controllers that respond like real ATC. Each scenario creates a training flight; declare the emergency on frequency when the moment comes.</PageHead>
      <SafetyNote />
      <div className="fields mt mb" style={{ maxWidth: 640 }}><AirportInput label="Departure" value={dep} onChange={setDep} /><AirportInput label="Destination" value={dest} onChange={setDest} /></div>
      <div className="grid g2">
        {SCEN.map(sc => (
          <div key={sc.id} className="card">
            <div className="row between"><h2 style={{ margin: 0 }}>{sc.title}</h2><span className={`pill ${sc.kind.startsWith('MAYDAY') ? 'bad' : sc.kind.startsWith('PAN') ? 'warn' : 'sky'}`}>{sc.kind}</span></div>
            <p className="small mt">{sc.when}</p>
            <div className="ex">{sc.say}</div>
            <p className="small mt"><b>Expect:</b> {sc.expect}</p>
            <button className="primary" disabled={!!busy} onClick={() => start(sc)}>{busy === sc.id ? 'Preparing…' : 'Start scenario'}</button>
          </div>
        ))}
      </div>
      <div className="card mt"><h3>Transponder codes</h3><dl className="kv"><dt className="mono">7700</dt><dd>Emergency</dd><dt className="mono">7600</dt><dd>Radio communication failure</dd><dt className="mono">7500</dt><dd>Unlawful interference — not simulated in ATRV</dd></dl></div>
    </>
  );
}
