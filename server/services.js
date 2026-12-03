// External/optional services: Anthropic (AI), Piper/Whisper voice worker, ElevenLabs, weather, traffic, images.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import Anthropic from '@anthropic-ai/sdk';
import { buildCatalog } from './voice-catalog.js';

const UA = 'ATRV-ATC/1.0 (flight-simulation training app)';

// ------------------------------------------------------------------ AI (Claude)
let anthropic = null;
export function aiAvailable() { return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN); }
export async function aiComplete({ prompt, system, json, model, maxTokens = 600 }) {
  anthropic ||= new Anthropic();
  const res = await anthropic.beta.messages.create({
    model,
    max_tokens: maxTokens,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low' }, // latency-sensitive radio exchanges
    system: system || (json ? 'Reply with a single JSON object and nothing else.' : 'You are a concise assistant inside an air traffic control training simulator.'),
    messages: [{ role: 'user', content: prompt }],
  });
  if (res.stop_reason === 'refusal') throw Object.assign(new Error('The AI declined this request.'), { status: 422 });
  const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('').trim();
  return { text, usage: { input: res.usage?.input_tokens ?? 0, output: res.usage?.output_tokens ?? 0 }, model: res.model };
}

// ------------------------------------------------------------------ Voice worker (Piper TTS + faster-whisper STT)
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const VOICE_DIR = process.env.ATRV_VOICE_DIR || path.join(ROOT, 'voices');
const PY = process.env.ATRV_PYTHON || (fs.existsSync(path.join(ROOT, '.venv/bin/python')) ? path.join(ROOT, '.venv/bin/python') : 'python3');
const CACHE = path.join(process.env.ATRV_DATA_DIR || path.join(ROOT, 'var'), 'tts-cache');
fs.mkdirSync(CACHE, { recursive: true });

let worker = null, seq = 0;
const waiting = new Map();
let workerOk = null;
function startWorker() {
  if (worker) return worker;
  worker = spawn(PY, [path.join(ROOT, 'server/voice_worker.py')], { env: { ...process.env, ATRV_VOICE_DIR: VOICE_DIR }, stdio: ['pipe', 'pipe', 'pipe'] });
  // Do not keep the process alive just for the worker (the HTTP server does that).
  worker.unref(); for (const s of [worker.stdin, worker.stdout, worker.stderr]) s?.unref?.();
  let buf = '';
  worker.stdout.on('data', d => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      try { const m = JSON.parse(line); waiting.get(m.id)?.(m); waiting.delete(m.id); } catch { /* ignore */ }
    }
  });
  worker.stderr.on('data', d => { if (process.env.ATRV_DEBUG) process.stderr.write(d); });
  worker.on('exit', () => { worker = null; for (const [, r] of waiting) r({ ok: false, error: 'voice worker exited' }); waiting.clear(); });
  return worker;
}
function callWorker(req, timeoutMs = 60000) {
  const w = startWorker();
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { waiting.delete(id); reject(new Error('voice worker timeout')); }, timeoutMs);
    waiting.set(id, m => { clearTimeout(t); m.ok ? resolve(m) : reject(new Error(m.error)); });
    w.stdin.write(JSON.stringify({ id, ...req }) + '\n');
  });
}
export async function voiceWorkerAvailable() {
  if (workerOk != null) return workerOk;
  try { await callWorker({ op: 'ping' }, 15000); workerOk = true; } catch { workerOk = false; }
  return workerOk;
}

let catalog = null;
export function piperCatalog() {
  if (catalog) return catalog;
  const maps = {};
  for (const m of ['en_GB-vctk-medium', 'en_US-l2arctic-medium']) {
    const f = path.join(VOICE_DIR, `${m}.onnx.json`);
    if (fs.existsSync(f)) maps[m] = JSON.parse(fs.readFileSync(f, 'utf8')).speaker_id_map;
  }
  catalog = buildCatalog(maps).filter(v => fs.existsSync(path.join(VOICE_DIR, `${v.model}.onnx`)));
  return catalog;
}

export async function ttsPiper(voiceId, text, rate = 1) {
  const v = piperCatalog().find(x => x.id === voiceId);
  if (!v) throw Object.assign(new Error('Unknown or uninstalled voice'), { status: 404 });
  const key = crypto.createHash('sha256').update(`${voiceId}|${rate}|${text}`).digest('hex').slice(0, 32);
  const out = path.join(CACHE, `${key}.wav`);
  if (!fs.existsSync(out)) await callWorker({ op: 'tts', model: v.model, speaker: v.speaker, rate, text, out });
  return { file: out, type: 'audio/wav' };
}

export async function sttWhisper(buf, prompt) {
  const tmp = path.join(os.tmpdir(), `atrv-${crypto.randomUUID()}.webm`);
  fs.writeFileSync(tmp, buf);
  try { return await callWorker({ op: 'stt', path: tmp, prompt }, 120000); }
  finally { fs.rm(tmp, () => {}); }
}

// ------------------------------------------------------------------ ElevenLabs (optional, needs ELEVENLABS_API_KEY)
export const elevenAvailable = () => !!process.env.ELEVENLABS_API_KEY;
let elevenVoices = null, elevenAt = 0;
export async function elevenCatalog() {
  if (!elevenAvailable()) return [];
  if (elevenVoices && Date.now() - elevenAt < 3600e3) return elevenVoices;
  const r = await fetch('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY } });
  if (!r.ok) throw new Error(`ElevenLabs voices HTTP ${r.status}`);
  const j = await r.json();
  elevenVoices = (j.voices || []).map(v => ({
    id: `eleven:${v.voice_id}`, engine: 'elevenlabs', name: v.name, gender: (v.labels?.gender || '').startsWith('f') ? 'F' : (v.labels?.gender || '').startsWith('m') ? 'M' : '?',
    accent: v.labels?.accent ? `${v.labels.accent}` : 'Unspecified', license: 'ElevenLabs subscription', group: 'ElevenLabs',
  }));
  elevenAt = Date.now();
  return elevenVoices;
}
export async function ttsEleven(voiceId, text, rate = 1) {
  const id = voiceId.replace(/^eleven:/, '');
  if (!/^[A-Za-z0-9]{8,40}$/.test(id)) throw Object.assign(new Error('bad voice id'), { status: 400 });
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${id}?output_format=mp3_44100_64`, {
    method: 'POST', headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ text, model_id: process.env.ELEVENLABS_MODEL || 'eleven_flash_v2_5', voice_settings: { stability: 0.6, similarity_boost: 0.7, speed: Math.max(0.7, Math.min(1.2, rate)) } }),
  });
  if (!r.ok) throw new Error(`ElevenLabs TTS HTTP ${r.status}`);
  return { buf: Buffer.from(await r.arrayBuffer()), type: 'audio/mpeg' };
}
export async function sttEleven(buf) {
  const fd = new FormData();
  fd.append('model_id', 'scribe_v1'); fd.append('language_code', 'en');
  fd.append('file', new Blob([buf], { type: 'audio/webm' }), 'tx.webm');
  const r = await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY }, body: fd });
  if (!r.ok) throw new Error(`ElevenLabs STT HTTP ${r.status}`);
  const j = await r.json();
  return { text: j.text || '' };
}

// ------------------------------------------------------------------ small TTL cache
const cache = new Map();
async function cached(key, ttlMs, fn) {
  const c = cache.get(key);
  if (c && Date.now() - c.t < ttlMs) return c.v;
  const v = await fn();
  cache.set(key, { t: Date.now(), v });
  if (cache.size > 2000) cache.delete(cache.keys().next().value);
  return v;
}
async function getJson(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { 'user-agent': UA, accept: 'application/json', ...(opts.headers || {}) }, signal: AbortSignal.timeout(12000) });
  if (r.status === 204) return null;
  if (!r.ok) throw Object.assign(new Error(`${new URL(url).host} HTTP ${r.status}`), { status: 502 });
  return r.json();
}

// ------------------------------------------------------------------ Weather: NOAA Aviation Weather Center (official, public)
export async function weather(icao) {
  return cached(`wx:${icao}`, 5 * 60e3, async () => {
    const base = 'https://aviationweather.gov/api/data';
    const [metar, taf] = await Promise.all([
      getJson(`${base}/metar?ids=${icao}&format=json&hours=3`).catch(e => ({ error: e.message })),
      getJson(`${base}/taf?ids=${icao}&format=json`).catch(e => ({ error: e.message })),
    ]);
    const m = Array.isArray(metar) ? metar[0] : null;
    const t = Array.isArray(taf) ? taf[0] : null;
    let notams = { available: false, reason: 'NOTAM source not configured (set FAA_NOTAM_CLIENT_ID / FAA_NOTAM_CLIENT_SECRET).' };
    if (process.env.FAA_NOTAM_CLIENT_ID && process.env.FAA_NOTAM_CLIENT_SECRET) {
      try {
        const j = await getJson(`https://external-api.faa.gov/notamapi/v1/notams?icaoLocation=${icao}&pageSize=50`, { headers: { client_id: process.env.FAA_NOTAM_CLIENT_ID, client_secret: process.env.FAA_NOTAM_CLIENT_SECRET } });
        notams = { available: true, source: 'FAA NOTAM API', fetched: new Date().toISOString(), items: (j.items || []).map(i => ({ id: i.properties?.coreNOTAMData?.notam?.number, text: i.properties?.coreNOTAMData?.notam?.text, effective: i.properties?.coreNOTAMData?.notam?.effectiveStart, expires: i.properties?.coreNOTAMData?.notam?.effectiveEnd })) };
      } catch (e) { notams = { available: false, reason: e.message }; }
    }
    return {
      source: 'NOAA Aviation Weather Center (aviationweather.gov)', fetched: new Date().toISOString(),
      metar: m ? { raw: m.rawOb, obsTime: m.obsTime ? new Date(m.obsTime * 1000).toISOString() : m.reportTime } : null,
      taf: t ? { raw: t.rawTAF, issueTime: t.issueTime } : null,
      errors: [metar?.error, taf?.error].filter(Boolean), notams,
    };
  });
}

// ------------------------------------------------------------------ Live traffic: OpenSky Network
export async function traffic(b) {
  const q = `lamin=${b.lamin}&lomin=${b.lomin}&lamax=${b.lamax}&lomax=${b.lomax}`;
  return cached(`tr:${q}`, 15e3, async () => {
    const headers = {};
    if (process.env.OPENSKY_CLIENT_ID && process.env.OPENSKY_CLIENT_SECRET) headers.authorization = `Bearer ${await openskyToken()}`;
    const j = await getJson(`https://opensky-network.org/api/states/all?${q}`, { headers });
    return {
      source: 'The OpenSky Network (opensky-network.org)', time: j?.time ? new Date(j.time * 1000).toISOString() : new Date().toISOString(),
      targets: (j?.states || []).slice(0, 400).map(s => ({ icao24: s[0], callsign: (s[1] || '').trim(), country: s[2], lon: s[5], lat: s[6], alt: s[13] != null ? Math.round(s[13] * 3.28084) : s[7] != null ? Math.round(s[7] * 3.28084) : null, onGround: s[8], gs: s[9] != null ? Math.round(s[9] * 1.94384) : null, hdg: s[10], vs: s[11] != null ? Math.round(s[11] * 196.85) : null, squawk: s[14] })).filter(t => t.lat != null),
    };
  });
}
let osTok = null;
async function openskyToken() {
  if (osTok && osTok.exp > Date.now() + 60e3) return osTok.t;
  const r = await fetch('https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: process.env.OPENSKY_CLIENT_ID, client_secret: process.env.OPENSKY_CLIENT_SECRET }),
  });
  const j = await r.json();
  osTok = { t: j.access_token, exp: Date.now() + (j.expires_in || 1800) * 1000 };
  return osTok.t;
}

// ------------------------------------------------------------------ Airport photo: Wikidata (ICAO code P239 → image P18) + Commons licence metadata
export async function airportImage(icao) {
  return cached(`img:${icao}`, 24 * 3600e3, async () => {
    const sparql = `SELECT ?item ?img WHERE { ?item wdt:P239 "${icao}"; wdt:P18 ?img } LIMIT 1`;
    const j = await getJson(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`);
    const b = j?.results?.bindings?.[0];
    if (!b) return null;
    const file = decodeURIComponent(b.img.value.split('/').pop());
    const info = await getJson(`https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=1280&titles=${encodeURIComponent('File:' + file)}`);
    const page = Object.values(info?.query?.pages || {})[0];
    const ii = page?.imageinfo?.[0];
    if (!ii) return null;
    const md = ii.extmetadata || {};
    const strip = s => (s || '').replace(/<[^>]+>/g, '').trim();
    return { url: ii.thumburl || ii.url, page: ii.descriptionurl, credit: strip(md.Artist?.value) || 'Unknown author', license: strip(md.LicenseShortName?.value) || 'See Commons', source: 'Wikimedia Commons via Wikidata (ICAO code match)', wikidata: b.item.value };
  });
}
