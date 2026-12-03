import type { FlightPlan } from '../atc/types';
import type { Overrides } from '../data/store';

export interface Profile {
  pilotName: string; airline: string; callsign: string; aircraft: string;
  level: 'beginner' | 'intermediate' | 'professional'; language: 'en' | 'ar';
  audio?: { radioFx: boolean; staticLevel: number; volume: number; rate: number; stt: string; vox: boolean };
  stationVoices?: Record<string, string>;
}
export interface User { id: string; email: string; role: 'admin' | 'pilot'; profile: Profile; name?: string }

export interface VoiceDef { id: string; engine: 'piper' | 'elevenlabs' | 'browser' | 'claude'; name: string; gender: string; accent: string; license: string; group: string; lang?: string }

export interface WeatherResult {
  source: string; fetched: string; metar: { raw: string; obsTime: string } | null; taf: { raw: string; issueTime: string } | null;
  errors?: string[]; notams: { available: boolean; reason?: string; source?: string; fetched?: string; items?: { id: string; text: string; effective: string; expires: string }[] };
}
export interface Target { icao24: string; callsign: string; lat: number; lon: number; alt: number | null; gs: number | null; hdg: number | null; vs?: number | null; onGround?: boolean; squawk?: string | null; type?: string; source: 'live' | 'training' | 'sim' }
export interface Features { ai: boolean; serverTts: boolean; claudeTts: boolean; serverStt: boolean; dictation: boolean; weather: boolean; notam: boolean; liveTraffic: boolean; images: boolean; telemetry: boolean; admin: boolean; accounts: 'password' | 'claude' | 'local' }

export interface Platform {
  kind: 'server' | 'artifact' | 'local';
  features: Features;
  notice?: string;
  init(): Promise<void>;
  me(): Promise<User | null>;
  login?(email: string, password: string): Promise<User>;
  register?(email: string, password: string, profile: Partial<Profile>): Promise<User>;
  logout?(): Promise<void>;
  changePassword?(current: string, next: string): Promise<void>;
  saveProfile(p: Profile): Promise<User>;
  listFlights(): Promise<FlightPlan[]>;
  getFlight(id: string): Promise<FlightPlan | null>;
  saveFlight(f: FlightPlan): Promise<void>;
  deleteFlight(id: string): Promise<void>;
  getProgress(): Promise<Record<string, any>>;
  saveProgress(p: Record<string, any>): Promise<void>;
  ai?(prompt: string, json?: boolean): Promise<string>;
  voices(): Promise<VoiceDef[]>;
  tts?(voiceId: string, text: string, rate?: number): Promise<Blob>;
  ttsPreviewUrl?(voiceId: string): string;
  claudeSpeak?(text: string, voice: string, rate: number): Promise<void>;
  claudeStop?(): void;
  stt?(audio: Blob, prompt: string): Promise<string>;
  dictation?: any; // artifact dictation namespace (synchronous access for gesture-bound start)
  weather?(icao: string): Promise<WeatherResult>;
  traffic?(b: { lamin: number; lomin: number; lamax: number; lomax: number }): Promise<{ source: string; time: string; targets: Target[] }>;
  airportImage?(icao: string): Promise<{ url: string; page?: string; credit: string; license: string; source: string } | null>;
  telemetry?(): Promise<any | null>;
  overrides(): Promise<Overrides>;
  saveOverrides?(o: Overrides): Promise<void>;
  admin?: {
    users(): Promise<any[]>; updateUser(id: string, patch: any): Promise<void>; deleteUser(id: string): Promise<void>;
    settings(): Promise<any>; saveSettings(s: any): Promise<any>; logs(level?: string): Promise<any[]>; usage(): Promise<any>;
  };
}
