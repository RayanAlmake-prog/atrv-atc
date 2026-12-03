// Adapter for the self-hosted ATRV ATC server (REST + cookie session).
import type { Platform, User, Profile, VoiceDef, Features } from './types';
import type { FlightPlan } from '../atc/types';

async function api<T = any>(path: string, opts: Omit<RequestInit, 'body'> & { body?: any } = {}): Promise<T> {
  const isBlob = opts.body instanceof Blob;
  const r = await fetch(`api/${path}`, {
    ...opts, credentials: 'same-origin',
    headers: { 'x-atrv': '1', ...(opts.body && !isBlob ? { 'content-type': 'application/json' } : {}), ...(opts.headers || {}) },
    body: opts.body && !isBlob && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body,
  });
  if (!r.ok) {
    let msg = `Request failed (${r.status})`;
    try { msg = (await r.json()).error || msg; } catch { /* not json */ }
    throw Object.assign(new Error(msg), { status: r.status });
  }
  const ct = r.headers.get('content-type') || '';
  return (ct.includes('json') ? r.json() : r.blob()) as Promise<T>;
}

export async function createServerPlatform(): Promise<Platform | null> {
  let cfg: any;
  try { const r = await fetch('api/config'); if (!r.ok) return null; cfg = await r.json(); if (cfg.kind !== 'server') return null; } catch { return null; }
  const f = cfg.features;
  const features: Features = { ai: f.ai, serverTts: f.piper || f.elevenlabs, claudeTts: false, serverStt: f.whisper || f.elevenlabs, dictation: false, weather: f.weather, notam: f.notam, liveTraffic: f.liveTraffic, images: f.images, telemetry: f.telemetry, admin: true, accounts: 'password' };
  let user: User | null = null;
  return {
    kind: 'server', features, notice: cfg.maintenance || undefined,
    async init() { user = (await api('auth/me')).user; },
    async me() { return user; },
    async login(email, password) { user = (await api('auth/login', { method: 'POST', body: { email, password } })).user; return user!; },
    async register(email, password, profile) { user = (await api('auth/register', { method: 'POST', body: { email, password, profile } })).user; return user!; },
    async logout() { await api('auth/logout', { method: 'POST' }); user = null; },
    async changePassword(current, next) { await api('password', { method: 'PUT', body: { current, next } }); },
    async saveProfile(p: Profile) { user = (await api('profile', { method: 'PUT', body: p })).user; return user!; },
    async listFlights() { return (await api('flights')).flights as FlightPlan[]; },
    async getFlight(id) { try { return (await api(`flights/${encodeURIComponent(id)}`)).flight; } catch (e: any) { if (e.status === 404) return null; throw e; } },
    async saveFlight(fl) { await api(`flights/${encodeURIComponent(fl.id)}`, { method: 'PUT', body: fl }); },
    async deleteFlight(id) { await api(`flights/${encodeURIComponent(id)}`, { method: 'DELETE' }); },
    async getProgress() { return (await api('progress')).progress; },
    async saveProgress(p) { await api('progress', { method: 'PUT', body: p }); },
    ai: f.ai ? async (prompt, json) => (await api('ai/complete', { method: 'POST', body: { prompt, json } })).text : undefined,
    async voices() { return (await api('voices')).voices as VoiceDef[]; },
    tts: features.serverTts ? (voiceId, text, rate) => api<Blob>('tts', { method: 'POST', body: { voiceId, text, rate } }) : undefined,
    ttsPreviewUrl: id => `api/tts/preview?voice=${encodeURIComponent(id)}`,
    stt: features.serverStt ? async (audio, prompt) => (await api(`stt?prompt=${encodeURIComponent(prompt)}`, { method: 'POST', body: audio, headers: { 'content-type': audio.type || 'audio/webm' } })).text : undefined,
    async weather(icao) { return api(`weather/${icao}`); },
    async traffic(b) { return api(`traffic?${new URLSearchParams(Object.entries(b).map(([k, v]) => [k, String(v)]))}`); },
    async airportImage(icao) { return (await api(`airport-image/${icao}`)).image; },
    async telemetry() { return (await api('telemetry')).telemetry; },
    async overrides() { return (await api('overrides')).overrides; },
    async saveOverrides(o) { await api('admin/overrides', { method: 'PUT', body: o }); },
    admin: {
      users: async () => (await api('admin/users')).users,
      updateUser: async (id, patch) => { await api(`admin/users/${id}`, { method: 'PATCH', body: patch }); },
      deleteUser: async id => { await api(`admin/users/${id}`, { method: 'DELETE' }); },
      settings: async () => (await api('admin/settings')).settings,
      saveSettings: async s => (await api('admin/settings', { method: 'PUT', body: s })).settings,
      logs: async level => (await api(`admin/logs${level ? '?level=' + level : ''}`)).logs,
      usage: async () => api('admin/usage'),
    },
  };
}
