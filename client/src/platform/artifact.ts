// Adapter for the Claude artifact host (claude.use capabilities) with a localStorage fallback
// for plain static hosting. Identity comes from the viewer's Claude account; data lives in
// the viewer's private db subtree (data/users/<id>/...).
import type { Platform, User, Profile, VoiceDef, Features } from './types';
import type { FlightPlan } from '../atc/types';
import type { Overrides } from '../data/store';

declare global { interface Window { claude?: { use(name: string): Promise<any> } } }
const use = (n: string) => (window.claude?.use ? window.claude.use(n).catch(() => null) : Promise.resolve(null));
const withTimeout = <T,>(p: Promise<T>, ms: number, fallback: T) => Promise.race([p, new Promise<T>(r => setTimeout(() => r(fallback), ms))]);

const DEFAULT_PROFILE: Profile = { pilotName: '', airline: '', callsign: '', aircraft: 'A20N', level: 'beginner', language: 'en', stationVoices: {} };
const CLAUDE_VOICES: VoiceDef[] = [
  { id: 'claude:buttery', engine: 'claude', name: 'Buttery', gender: '—', accent: 'Claude voice', license: 'Claude', group: 'Claude voices' },
  { id: 'claude:airy', engine: 'claude', name: 'Airy', gender: '—', accent: 'Claude voice', license: 'Claude', group: 'Claude voices' },
  { id: 'claude:glassy', engine: 'claude', name: 'Glassy', gender: '—', accent: 'Claude voice', license: 'Claude', group: 'Claude voices' },
  { id: 'claude:rounded', engine: 'claude', name: 'Rounded', gender: '—', accent: 'Claude voice', license: 'Claude', group: 'Claude voices' },
];

// Small key/value interface over either the artifact db or localStorage
interface KV { get(k: string): Promise<any>; set(k: string, v: any): Promise<void>; del(k: string): Promise<void>; list(prefix: string): Promise<any[]> }

function localKV(ns: string): KV {
  const key = (k: string) => `atrv:${ns}:${k}`;
  return {
    async get(k) { try { const v = localStorage.getItem(key(k)); return v ? JSON.parse(v) : null; } catch { return null; } },
    async set(k, v) { localStorage.setItem(key(k), JSON.stringify(v)); },
    async del(k) { localStorage.removeItem(key(k)); },
    async list(prefix) {
      const out: any[] = [];
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (k.startsWith(key(prefix))) out.push(JSON.parse(localStorage.getItem(k)!)); }
      return out;
    },
  };
}
function dbKV(db: any, uid: string): KV {
  const col = () => db.collection(`data/users/${uid}`);
  return {
    async get(k) { const s = await col().doc(k).get(); return s.exists ? s.data() : null; },
    async set(k, v) { await col().doc(k).set(JSON.parse(JSON.stringify(v))); },
    async del(k) { await col().doc(k).delete(); },
    async list(prefix) { const q = await col().get(); return q.docs.filter((d: any) => d.id.startsWith(prefix)).map((d: any) => d.data()); },
  };
}

export async function createArtifactPlatform(): Promise<Platform> {
  const inArtifact = !!window.claude?.use;
  const [db, user, sample, tts, dictation] = inArtifact
    ? await Promise.all(['db', 'user', 'sample', 'tts', 'dictation'].map(n => withTimeout(use(n), 10000, null)))
    : [null, null, null, null, null];
  const uid: string | null = user ? await user.id().catch(() => null) : null;
  const isOwner: boolean = user ? ((await user.isOwner().catch(() => false)) ?? false) : false;
  const kv: KV = db && uid ? dbKV(db, uid) : localKV(uid || 'guest');
  const persistent = !!(db && uid);

  const features: Features = {
    ai: !!sample, serverTts: false, claudeTts: !!tts, serverStt: false, dictation: !!dictation,
    weather: false, notam: false, liveTraffic: false, images: false, telemetry: false, admin: isOwner && !!db, accounts: persistent ? 'claude' : 'local',
  };
  let me: User | null = null;
  const writes = new Map<string, Promise<void>>(); // one write at a time per doc
  const serial = (k: string, fn: () => Promise<void>) => { const p = (writes.get(k) || Promise.resolve()).then(fn, fn); writes.set(k, p.catch(() => {})); return p; };

  const saveOverrides = async (o: Overrides) => { if (!db) throw new Error('Database unavailable'); await db.doc('config/overrides').set(JSON.parse(JSON.stringify(o))); };

  return {
    kind: inArtifact ? 'artifact' : 'local', features,
    notice: persistent ? undefined : inArtifact ? 'Sign in to Claude to save flights across devices. Data is kept only in this browser for now.' : 'Running without a server: data is kept in this browser only.',
    async init() {
      const p = (await kv.get('profile').catch(() => null)) as Profile | null;
      me = { id: uid || 'guest', email: '', role: isOwner ? 'admin' : 'pilot', profile: { ...DEFAULT_PROFILE, ...(p || {}) } };
    },
    async me() { return me; },
    async saveProfile(p) { await serial('profile', () => kv.set('profile', p)); me = { ...me!, profile: p }; return me; },
    async listFlights() { const l = (await kv.list('f_')) as FlightPlan[]; return l.map(f => ({ ...f, session: undefined })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)); },
    async getFlight(id) { return (await kv.get(`f_${id}`)) as FlightPlan | null; },
    async saveFlight(f) {
      const copy = { ...f, updatedAt: new Date().toISOString() };
      if (copy.session && JSON.stringify(copy).length > 240000) copy.session = { ...copy.session, log: copy.session.log.slice(-150) };
      await serial(`f_${f.id}`, () => kv.set(`f_${f.id}`, copy));
    },
    async deleteFlight(id) { await serial(`f_${id}`, () => kv.del(`f_${id}`)); },
    async getProgress() { return (await kv.get('progress')) || {}; },
    async saveProgress(p) { await serial('progress', () => kv.set('progress', p)); },
    ai: sample ? async (prompt: string, json?: boolean) => {
      if (json) { const v = await sample.json(prompt, { modelTier: 'quick', cache: false }); return typeof v === 'string' ? v : JSON.stringify(v); }
      const r = await sample(prompt, { modelTier: 'quick', cache: false }); return r.text;
    } : undefined,
    async voices() { return tts ? CLAUDE_VOICES : []; },
    claudeSpeak: tts ? async (text: string, voice: string, rate: number) => { await tts.speak(text.slice(0, 2000), { voice, rate: Math.max(0.7, Math.min(1.5, rate)), language: 'en' }); } : undefined,
    claudeStop: tts ? () => { try { tts.stop(); } catch { /* ignore */ } } : undefined,
    dictation: dictation || undefined,
    async overrides() {
      if (!db) return {};
      try { const s = await withTimeout(db.doc('config/overrides').get(), 8000, null as any); return s?.exists ? s.data() : {}; } catch { return {}; }
    },
    saveOverrides: isOwner && db ? saveOverrides : undefined,
  };
}
