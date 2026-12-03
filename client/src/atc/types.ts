import type { Unit } from './stations';

export interface Waypoint { ident: string; lat: number; lon: number; type: string; name?: string }

export interface FlightPlan {
  id: string; createdAt: string; updatedAt: string; status: 'planned' | 'active' | 'completed' | 'abandoned';
  pilotName: string; callsign: string; airline: string; flightNumber: string; aircraft: string;
  dep: string; dest: string; rules: 'IFR' | 'VFR'; cruiseFt: number; depRunway: string; arrRunway?: string;
  route: string; waypoints: Waypoint[]; pax: number | null; fuelKg: number | null; etd: string; notes: string;
  distanceNm: number; eteMin: number; cruiseKtas: number;
  session?: SessionState; score?: number; summary?: string;
}

export type Phase = 'PARKED' | 'CLEARED' | 'PUSHBACK' | 'TAXI_OUT' | 'HOLDING' | 'LINEUP' | 'TAKEOFF' | 'DEPARTURE' | 'CLIMB' | 'CRUISE'
  | 'DESCENT' | 'APPROACH' | 'FINAL' | 'LANDING' | 'TAXI_IN' | 'ARRIVED';

export const PHASE_LABEL: Record<Phase, string> = {
  PARKED: 'At stand', CLEARED: 'Clearance received', PUSHBACK: 'Pushback', TAXI_OUT: 'Taxi out', HOLDING: 'Holding point', LINEUP: 'Line up',
  TAKEOFF: 'Take-off', DEPARTURE: 'Departure', CLIMB: 'Climb', CRUISE: 'Cruise', DESCENT: 'Descent', APPROACH: 'Approach', FINAL: 'Final',
  LANDING: 'Landing', TAXI_IN: 'Taxi in', ARRIVED: 'Arrived',
};

export interface RbItem { kind: 'altitude' | 'heading' | 'runway' | 'squawk' | 'freq' | 'qnh' | 'holdShort' | 'takeoff' | 'land' | 'lineup' | 'speed' | 'direct' | 'destination'; value: string | number; say: string }

export interface Tx {
  id: string; t: number; from: 'ATC' | 'PILOT' | 'SYSTEM'; stationKey: string; stationName: string; freq: number | null;
  text: string; spoken?: string; readback?: RbItem[]; grade?: { ok: boolean; notes: string[] }; aiAssisted?: boolean;
}

export interface AcState { lat: number; lon: number; alt: number; gs: number; hdg: number; onGround: boolean; routeDist: number; vs: number }

export interface SessionState {
  version: 1; startedAt: number; simTime: number; phase: Phase; stationKey: string; tunedFreq: number | null; activeUnit: Unit;
  squawk: string; clearedAlt: number; clearedHdg: number | null; directTo: string | null; depRunway: string; arrRunway: string;
  atis: string; clearance: boolean; pending: { items: RbItem[]; stationKey: string; text: string; tries: number } | null;
  emergency: null | { kind: 'MAYDAY' | 'PAN PAN' | 'MINIMUM FUEL' | 'COMMS'; type: string; acknowledged: boolean; souls?: number; fuelMin?: number };
  log: Tx[]; events: { t: number; text: string }[]; errors: { t: number; text: string; fix?: string }[];
  scores: number[]; ac: AcState; mode: 'sim' | 'manual'; simRate: number; level: 'beginner' | 'professional';
  flags: Record<string, number | boolean | string>; weatherSource: 'live' | 'manual' | 'training' | 'none';
  stations: Record<string, { name: string; freq: number | null; unit: Unit; freqSource: string; note?: string }>;
}
