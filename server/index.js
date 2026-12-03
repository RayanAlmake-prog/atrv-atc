// ATRV ATC server: accounts, flights, admin, and proxies to AI/voice/weather/traffic services.
import express from 'express';
import compression from 'compression';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { openDb, now, kvGet, kvSet, log, addUsage, usageToday, DEFAULT_SETTINGS } from './db.js';
import * as svc from './services.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DATA_DIR = process.env.ATRV_DATA_DIR || path.join(ROOT, 'var');
const PORT = +(process.env.PORT || 8080);
const SECURE_COOKIE = process.env.COOKIE_SECURE === '1' || process.env.NODE_ENV === 'production';
const SESSION_DAYS = 30;

export function createApp({ dbFile = path.join(DATA_DIR, 'atrv.db') } = {}) {
  const db = openDb(dbFile);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', process.env.TRUST_PROXY === '1' ? 1 : false);
  app.use(compression());

  // ---- security headers
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
      'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob: https://upload.wikimedia.org; media-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    });
    if (SECURE_COOKIE) res.set('Strict-Transport-Security', 'max-age=31536000');
    next();
  });

  const settings = () => ({ ...DEFAULT_SETTINGS, ...kvGet(db, 'settings', {}) });

  // ---- rate limiting (fixed window per key)
  const buckets = new Map();
  const limit = (name, max, windowMs, keyFn = req => req.user?.id || req.ip) => (req, res, next) => {
    const k = `${name}:${keyFn(req)}`, t = Date.now();
    let b = buckets.get(k);
    if (!b || t > b.reset) { b = { n: 0, reset: t + windowMs }; buckets.set(k, b); }
    if (++b.n > max) { res.set('Retry-After', String(Math.ceil((b.reset - t) / 1000))); return res.status(429).json({ error: 'Too many requests, slow down.' }); }
    next();
  };
  setInterval(() => { const t = Date.now(); for (const [k, b] of buckets) if (t > b.reset) buckets.delete(k); }, 60e3).unref();

  // ---- sessions
  const hash = s => crypto.createHash('sha256').update(s).digest('hex');
  const cookie = (req, name) => (req.headers.cookie || '').split(/;\s*/).map(c => c.split('=')).find(([k]) => k === name)?.[1];
  app.use((req, _res, next) => {
    const tok = cookie(req, 'atrv_sid');
    if (tok && /^[A-Za-z0-9_-]{40,}$/.test(tok)) {
      const row = db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires > ?').get(hash(tok), Date.now());
      if (row && !row.disabled) req.user = { id: row.id, email: row.email, role: row.role, profile: JSON.parse(row.profile) };
    }
    next();
  });
  const startSession = (req, res, userId) => {
    const tok = crypto.randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO sessions(token_hash, user_id, expires, created_at, ua) VALUES(?,?,?,?,?)').run(hash(tok), userId, Date.now() + SESSION_DAYS * 864e5, now(), String(req.headers['user-agent'] || '').slice(0, 200));
    res.set('Set-Cookie', `atrv_sid=${tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${SECURE_COOKIE ? '; Secure' : ''}`);
  };

  // ---- CSRF: state-changing API calls must carry a custom header (cannot be sent cross-site without CORS) and same origin
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (req.get('x-atrv') !== '1') return res.status(403).json({ error: 'Missing request header.' });
    const origin = req.get('origin');
    if (origin && new URL(origin).host !== req.get('host')) return res.status(403).json({ error: 'Cross-origin request refused.' });
    next();
  });

  const json = express.json({ limit: '1mb' });
  const auth = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Sign in required.' }));
  const admin = (req, res, next) => (req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Administrator access required.' }));
  const wrap = fn => async (req, res, next) => { try { await fn(req, res, next); } catch (e) { next(e); } };
  const publicUser = u => ({ id: u.id, email: u.email, role: u.role, profile: u.profile });

  // ---- password hashing (scrypt, per-user salt)
  const hashPass = p => { const salt = crypto.randomBytes(16); const h = crypto.scryptSync(p, salt, 64, { N: 16384, r: 8, p: 1 }); return `scrypt$${salt.toString('hex')}$${h.toString('hex')}`; };
  const checkPass = (p, stored) => {
    const [, s, h] = stored.split('$');
    const calc = crypto.scryptSync(p, Buffer.from(s, 'hex'), 64, { N: 16384, r: 8, p: 1 });
    return crypto.timingSafeEqual(calc, Buffer.from(h, 'hex'));
  };
  const cleanProfile = (p = {}) => {
    const s = (v, n = 80) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
    const num = (v, d) => (v === null || v === undefined || v === '' || !Number.isFinite(+v) ? d : +v);
    return {
      pilotName: s(p.pilotName), airline: s(p.airline), callsign: s(p.callsign, 10).toUpperCase().replace(/[^A-Z0-9]/g, ''),
      aircraft: s(p.aircraft, 6).toUpperCase(), level: ['beginner', 'intermediate', 'professional'].includes(p.level) ? p.level : 'beginner',
      language: ['en', 'ar'].includes(p.language) ? p.language : 'en',
      audio: typeof p.audio === 'object' && p.audio ? { radioFx: p.audio.radioFx !== false, staticLevel: Math.max(0, Math.min(1, num(p.audio.staticLevel, 0.25))), volume: Math.max(0, Math.min(1, num(p.audio.volume, 0.9))), rate: Math.max(0.7, Math.min(1.4, num(p.audio.rate, 1))), stt: s(p.audio.stt, 20), vox: !!p.audio.vox } : undefined,
      stationVoices: typeof p.stationVoices === 'object' && p.stationVoices ? Object.fromEntries(Object.entries(p.stationVoices).slice(0, 200).map(([k, v]) => [s(k, 40), s(v, 80)])) : {},
    };
  };

  // ================================================================ routes
  app.get('/api/health', (_req, res) => res.json({ ok: true, time: now() }));

  app.get('/api/config', wrap(async (req, res) => {
    const st = settings();
    res.json({
      kind: 'server', maintenance: st.maintenanceMessage, registrationOpen: st.registrationOpen,
      features: {
        ai: svc.aiAvailable() && st.aiEnabled, piper: (await svc.voiceWorkerAvailable()) && svc.piperCatalog().length > 0, whisper: await svc.voiceWorkerAvailable(),
        elevenlabs: svc.elevenAvailable(), weather: true, notam: !!process.env.FAA_NOTAM_CLIENT_ID, liveTraffic: st.liveTrafficEnabled, images: true, telemetry: true,
      },
    });
  }));

  // ---- auth
  app.post('/api/auth/register', limit('reg', 10, 3600e3), json, wrap(async (req, res) => {
    if (!settings().registrationOpen) return res.status(403).json({ error: 'Registration is closed.' });
    const { email, password, profile } = req.body || {};
    if (typeof email !== 'string' || !/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (typeof password !== 'string' || password.length < 10 || password.length > 200) return res.status(400).json({ error: 'Password must be 10–200 characters.' });
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) return res.status(409).json({ error: 'An account with this email already exists.' });
    const isFirst = !db.prepare('SELECT 1 FROM users LIMIT 1').get();
    const role = isFirst || (process.env.ADMIN_EMAIL && process.env.ADMIN_EMAIL.toLowerCase() === email.toLowerCase()) ? 'admin' : 'pilot';
    const id = crypto.randomUUID();
    db.prepare('INSERT INTO users(id, email, pass, role, profile, created_at) VALUES(?,?,?,?,?,?)').run(id, email.trim(), hashPass(password), role, JSON.stringify(cleanProfile(profile)), now());
    startSession(req, res, id);
    log(db, 'info', 'user registered', { id, role });
    res.status(201).json({ user: publicUser({ id, email, role, profile: cleanProfile(profile) }) });
  }));

  app.post('/api/auth/login', limit('login', 10, 15 * 60e3, req => req.ip), json, wrap(async (req, res) => {
    const { email, password } = req.body || {};
    const u = typeof email === 'string' ? db.prepare('SELECT * FROM users WHERE email = ?').get(email.trim()) : null;
    const ok = u && typeof password === 'string' && checkPass(password, u.pass);
    if (!ok) { log(db, 'warn', 'failed login', { email: String(email).slice(0, 80), ip: req.ip }); return res.status(401).json({ error: 'Incorrect email or password.' }); }
    if (u.disabled) return res.status(403).json({ error: 'This account is disabled.' });
    db.prepare('UPDATE users SET last_login = ? WHERE id = ?').run(now(), u.id);
    startSession(req, res, u.id);
    res.json({ user: publicUser({ ...u, profile: JSON.parse(u.profile) }) });
  }));

  app.post('/api/auth/logout', (req, res) => {
    const tok = cookie(req, 'atrv_sid');
    if (tok) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash(tok));
    res.set('Set-Cookie', `atrv_sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${SECURE_COOKIE ? '; Secure' : ''}`);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => res.json({ user: req.user ? publicUser(req.user) : null }));

  app.put('/api/profile', auth, json, (req, res) => {
    const p = cleanProfile({ ...req.user.profile, ...(req.body || {}) });
    db.prepare('UPDATE users SET profile = ? WHERE id = ?').run(JSON.stringify(p), req.user.id);
    res.json({ user: publicUser({ ...req.user, profile: p }) });
  });

  app.put('/api/password', auth, limit('pw', 10, 3600e3), json, (req, res) => {
    const { current, next: nw } = req.body || {};
    const u = db.prepare('SELECT pass FROM users WHERE id = ?').get(req.user.id);
    if (typeof current !== 'string' || !checkPass(current, u.pass)) return res.status(400).json({ error: 'Current password is incorrect.' });
    if (typeof nw !== 'string' || nw.length < 10) return res.status(400).json({ error: 'New password must be at least 10 characters.' });
    db.prepare('UPDATE users SET pass = ? WHERE id = ?').run(hashPass(nw), req.user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(req.user.id);
    startSession(req, res, req.user.id);
    res.json({ ok: true });
  });

  // ---- flights
  const validFlight = f => f && typeof f === 'object' && typeof f.id === 'string' && /^[A-Za-z0-9_-]{6,40}$/.test(f.id) && /^[A-Z]{4}$/.test(f.dep) && /^[A-Z]{4}$/.test(f.dest);
  app.get('/api/flights', auth, (req, res) => {
    const rows = db.prepare('SELECT id, status, callsign, dep, dest, score, created_at, updated_at, data FROM flights WHERE user_id = ? ORDER BY updated_at DESC LIMIT 500').all(req.user.id);
    res.json({ flights: rows.map(r => { const d = JSON.parse(r.data); delete d.session; return d; }) });
  });
  app.get('/api/flights/:id', auth, (req, res) => {
    const r = db.prepare('SELECT data FROM flights WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
    r ? res.json({ flight: JSON.parse(r.data) }) : res.status(404).json({ error: 'Flight not found.' });
  });
  app.put('/api/flights/:id', auth, limit('flt', 240, 60e3), express.json({ limit: '4mb' }), (req, res) => {
    const f = req.body;
    if (!validFlight(f) || f.id !== req.params.id) return res.status(400).json({ error: 'Invalid flight data.' });
    const existing = db.prepare('SELECT user_id FROM flights WHERE id = ?').get(f.id);
    if (existing && existing.user_id !== req.user.id) return res.status(404).json({ error: 'Flight not found.' });
    const count = db.prepare('SELECT COUNT(*) c FROM flights WHERE user_id = ?').get(req.user.id).c;
    if (!existing && count >= 2000) return res.status(409).json({ error: 'Flight history is full (2000). Delete old flights first.' });
    f.updatedAt = now(); f.createdAt ||= f.updatedAt;
    db.prepare(`INSERT INTO flights(id, user_id, status, callsign, dep, dest, score, data, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET status=excluded.status, callsign=excluded.callsign, dep=excluded.dep, dest=excluded.dest, score=excluded.score, data=excluded.data, updated_at=excluded.updated_at`)
      .run(f.id, req.user.id, String(f.status || 'planned').slice(0, 20), String(f.callsign || '').slice(0, 10), f.dep, f.dest, typeof f.score === 'number' ? f.score : null, JSON.stringify(f), f.createdAt, f.updatedAt);
    res.json({ flight: f });
  });
  app.delete('/api/flights/:id', auth, (req, res) => {
    db.prepare('DELETE FROM flights WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
    res.json({ ok: true });
  });

  // ---- training progress
  app.get('/api/progress', auth, (req, res) => {
    const r = db.prepare('SELECT data FROM progress WHERE user_id = ?').get(req.user.id);
    res.json({ progress: r ? JSON.parse(r.data) : {} });
  });
  app.put('/api/progress', auth, json, (req, res) => {
    const data = JSON.stringify(req.body || {});
    if (data.length > 500000) return res.status(413).json({ error: 'Progress data too large.' });
    db.prepare('INSERT INTO progress(user_id, data, updated_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at').run(req.user.id, data, now());
    res.json({ ok: true });
  });

  // ---- AI (Claude) — key stays on the server
  app.post('/api/ai/complete', auth, limit('ai', 30, 60e3), json, wrap(async (req, res) => {
    const st = settings();
    if (!st.aiEnabled || !svc.aiAvailable()) return res.status(503).json({ error: 'AI service is not configured on this server.' });
    if (usageToday(db, 'ai', req.user.id).calls >= st.aiDailyCallsPerUser) return res.status(429).json({ error: 'Daily AI limit reached.' });
    const { prompt, json: wantJson, maxTokens } = req.body || {};
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 12000) return res.status(400).json({ error: 'Invalid prompt.' });
    try {
      const r = await svc.aiComplete({ prompt, json: !!wantJson, model: process.env.ATRV_AI_MODEL || st.aiModel, maxTokens: Math.min(+maxTokens || 600, 2000) });
      addUsage(db, 'ai', req.user.id, r.usage.input + r.usage.output);
      res.json({ text: r.text });
    } catch (e) {
      log(db, 'error', 'AI request failed', { status: e.status, message: e.message });
      res.status(e.status === 429 ? 429 : 502).json({ error: e.status === 429 ? 'AI service is rate-limited, try again shortly.' : 'AI service error.' });
    }
  }));

  // ---- voices / TTS / STT
  app.get('/api/voices', wrap(async (_req, res) => {
    const piper = (await svc.voiceWorkerAvailable()) ? svc.piperCatalog() : [];
    let eleven = [];
    try { eleven = await svc.elevenCatalog(); } catch (e) { log(db, 'warn', 'ElevenLabs voices unavailable', { message: e.message }); }
    res.json({ voices: [...piper, ...eleven] });
  }));
  app.post('/api/tts', auth, limit('tts', 60, 60e3), json, wrap(async (req, res) => {
    const { voiceId, text, rate } = req.body || {};
    if (typeof text !== 'string' || !text.trim() || text.length > 1500 || typeof voiceId !== 'string') return res.status(400).json({ error: 'Invalid TTS request.' });
    const st = settings();
    if (usageToday(db, 'tts', req.user.id).units + text.length > st.ttsDailyCharsPerUser) return res.status(429).json({ error: 'Daily voice limit reached.' });
    const r = +rate > 0 ? Math.max(0.7, Math.min(1.4, +rate)) : 1;
    try {
      if (voiceId.startsWith('eleven:')) {
        if (!svc.elevenAvailable()) return res.status(503).json({ error: 'ElevenLabs is not configured.' });
        const out = await svc.ttsEleven(voiceId, text, r);
        addUsage(db, 'tts-elevenlabs', req.user.id, text.length);
        res.set('Content-Type', out.type).set('Cache-Control', 'private, max-age=3600').send(out.buf);
      } else {
        const out = await svc.ttsPiper(voiceId, text, r);
        addUsage(db, 'tts', req.user.id, text.length);
        res.set('Cache-Control', 'private, max-age=3600').type(out.type).sendFile(out.file);
      }
    } catch (e) {
      log(db, 'error', 'TTS failed', { voiceId, message: e.message });
      res.status(e.status || 502).json({ error: 'Voice synthesis failed.' });
    }
  }));
  app.get('/api/tts/preview', limit('ttsprev', 30, 60e3, req => req.ip), wrap(async (req, res) => {
    // Public, fixed-text preview so visitors can audition voices before signing in.
    const voiceId = String(req.query.voice || '');
    const text = 'Saudia one two three, Jeddah Tower, wind three three zero degrees, one two knots, runway three four center, cleared for take-off.';
    if (voiceId.startsWith('eleven:')) return res.status(401).json({ error: 'Sign in to preview ElevenLabs voices.' });
    try { const out = await svc.ttsPiper(voiceId, text, 1); res.set('Cache-Control', 'public, max-age=86400').type(out.type).sendFile(out.file); }
    catch (e) { res.status(e.status || 502).json({ error: 'Preview failed.' }); }
  }));
  app.post('/api/stt', auth, limit('stt', 40, 60e3), express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '6mb' }), wrap(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length < 500) return res.status(400).json({ error: 'No audio received.' });
    const st = settings();
    if (usageToday(db, 'stt', req.user.id).units > st.sttDailySecondsPerUser) return res.status(429).json({ error: 'Daily speech recognition limit reached.' });
    const prompt = String(req.query.prompt || '').slice(0, 300);
    try {
      const engine = req.query.engine === 'elevenlabs' && svc.elevenAvailable() ? 'elevenlabs' : 'whisper';
      const r = engine === 'elevenlabs' ? await svc.sttEleven(req.body) : await svc.sttWhisper(req.body, prompt);
      addUsage(db, 'stt', req.user.id, r.duration || 5);
      res.json({ text: r.text, engine });
    } catch (e) {
      log(db, 'error', 'STT failed', { message: e.message });
      res.status(502).json({ error: 'Speech recognition failed.' });
    }
  }));

  // ---- weather, traffic, images
  app.get('/api/weather/:icao', limit('wx', 60, 60e3, req => req.ip), wrap(async (req, res) => {
    const icao = req.params.icao.toUpperCase();
    if (!/^[A-Z]{4}$/.test(icao)) return res.status(400).json({ error: 'Invalid ICAO code.' });
    try { res.json(await svc.weather(icao)); }
    catch (e) { log(db, 'warn', 'weather failed', { icao, message: e.message }); res.status(502).json({ error: 'Weather service unreachable.', source: 'aviationweather.gov' }); }
  }));
  app.get('/api/traffic', auth, limit('traffic', 20, 60e3), wrap(async (req, res) => {
    if (!settings().liveTrafficEnabled) return res.status(503).json({ error: 'Live traffic disabled by administrator.' });
    const b = Object.fromEntries(['lamin', 'lomin', 'lamax', 'lomax'].map(k => [k, Number(req.query[k])]));
    if (Object.values(b).some(v => !Number.isFinite(v)) || b.lamax - b.lamin > 8 || b.lomax - b.lomin > 8) return res.status(400).json({ error: 'Invalid or too large area.' });
    try { addUsage(db, 'traffic', req.user.id, 1); res.json(await svc.traffic(b)); }
    catch (e) { res.status(502).json({ error: 'Live traffic source unreachable.', source: 'OpenSky Network' }); }
  }));
  app.get('/api/airport-image/:icao', limit('img', 60, 60e3, req => req.ip), wrap(async (req, res) => {
    const icao = req.params.icao.toUpperCase();
    if (!/^[A-Z]{4}$/.test(icao)) return res.status(400).json({ error: 'Invalid ICAO code.' });
    const ov = kvGet(db, 'overrides', {}).images?.[icao];
    if (ov) return res.json({ image: ov });
    try { res.json({ image: await svc.airportImage(icao) }); }
    catch { res.json({ image: null, error: 'Image source unreachable.' }); }
  }));

  // ---- simulator telemetry bridge (for a future PC-side bridge such as SimConnect; PS5 exposes no telemetry)
  app.post('/api/telemetry', auth, limit('tel', 120, 60e3), json, (req, res) => {
    const t = req.body || {};
    const n = (v, lo, hi) => (Number.isFinite(+v) && +v >= lo && +v <= hi ? +v : null);
    const d = { lat: n(t.lat, -90, 90), lon: n(t.lon, -180, 180), alt: n(t.alt, -2000, 60000), gs: n(t.gs, 0, 800), hdg: n(t.hdg, 0, 360), vs: n(t.vs, -10000, 10000), onGround: !!t.onGround, source: String(t.source || 'bridge').slice(0, 40), time: now() };
    if (d.lat == null || d.lon == null) return res.status(400).json({ error: 'lat/lon required' });
    db.prepare('INSERT INTO telemetry(user_id, data, updated_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at').run(req.user.id, JSON.stringify(d), d.time);
    res.json({ ok: true });
  });
  app.get('/api/telemetry', auth, (req, res) => {
    const r = db.prepare('SELECT data FROM telemetry WHERE user_id = ?').get(req.user.id);
    res.json({ telemetry: r ? JSON.parse(r.data) : null });
  });

  // ---- data overrides (official values entered by admins, with source)
  app.get('/api/overrides', (_req, res) => res.json({ overrides: kvGet(db, 'overrides', {}) }));
  app.put('/api/admin/overrides', auth, admin, express.json({ limit: '2mb' }), (req, res) => {
    if (typeof req.body !== 'object' || Array.isArray(req.body)) return res.status(400).json({ error: 'Invalid overrides.' });
    kvSet(db, 'overrides', req.body); log(db, 'info', 'overrides updated', { by: req.user.id });
    res.json({ ok: true });
  });

  // ---- admin
  app.get('/api/admin/users', auth, admin, (_req, res) => {
    res.json({ users: db.prepare(`SELECT u.id, u.email, u.role, u.disabled, u.created_at, u.last_login, u.profile, (SELECT COUNT(*) FROM flights f WHERE f.user_id = u.id) flights FROM users u ORDER BY u.created_at DESC LIMIT 1000`).all().map(u => ({ ...u, profile: JSON.parse(u.profile) })) });
  });
  app.patch('/api/admin/users/:id', auth, admin, json, (req, res) => {
    const { role, disabled } = req.body || {};
    if (req.params.id === req.user.id && (role === 'pilot' || disabled)) return res.status(400).json({ error: 'You cannot demote or disable yourself.' });
    if (role && !['admin', 'pilot'].includes(role)) return res.status(400).json({ error: 'Invalid role.' });
    if (role) db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, req.params.id);
    if (disabled != null) { db.prepare('UPDATE users SET disabled = ? WHERE id = ?').run(disabled ? 1 : 0, req.params.id); if (disabled) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(req.params.id); }
    log(db, 'info', 'user updated', { by: req.user.id, id: req.params.id, role, disabled });
    res.json({ ok: true });
  });
  app.delete('/api/admin/users/:id', auth, admin, (req, res) => {
    if (req.params.id === req.user.id) return res.status(400).json({ error: 'You cannot delete yourself.' });
    db.prepare('DELETE FROM users WHERE id = ?').run(req.params.id);
    log(db, 'info', 'user deleted', { by: req.user.id, id: req.params.id });
    res.json({ ok: true });
  });
  app.get('/api/admin/settings', auth, admin, (_req, res) => res.json({ settings: settings() }));
  app.put('/api/admin/settings', auth, admin, json, (req, res) => {
    const cur = settings(), b = req.body || {}, next = { ...cur };
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) if (k in b && typeof b[k] === typeof v) next[k] = typeof v === 'string' ? String(b[k]).slice(0, 200) : b[k];
    kvSet(db, 'settings', next); log(db, 'info', 'settings updated', { by: req.user.id });
    res.json({ settings: next });
  });
  app.get('/api/admin/logs', auth, admin, (req, res) => {
    const level = ['info', 'warn', 'error'].includes(req.query.level) ? req.query.level : null;
    res.json({ logs: db.prepare(`SELECT * FROM logs ${level ? 'WHERE level = ?' : ''} ORDER BY id DESC LIMIT 300`).all(...(level ? [level] : [])) });
  });
  app.get('/api/admin/usage', auth, admin, (_req, res) => {
    res.json({
      daily: db.prepare(`SELECT day, service, SUM(calls) calls, SUM(units) units FROM usage WHERE day >= date('now','-30 day') GROUP BY day, service ORDER BY day DESC`).all(),
      totals: { users: db.prepare('SELECT COUNT(*) c FROM users').get().c, flights: db.prepare('SELECT COUNT(*) c FROM flights').get().c, sessions: db.prepare('SELECT COUNT(*) c FROM sessions WHERE expires > ?').get(Date.now()).c },
      services: { anthropic: svc.aiAvailable(), elevenlabs: svc.elevenAvailable(), notam: !!process.env.FAA_NOTAM_CLIENT_ID, opensky: !!process.env.OPENSKY_CLIENT_ID, piperVoices: svc.piperCatalog().length },
    });
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

  // ---- static front end
  const web = path.join(ROOT, 'dist/web');
  app.use(express.static(web, { index: 'index.html', maxAge: '1h', setHeaders: (res, p) => { if (p.includes('/assets/')) res.set('Cache-Control', 'public, max-age=31536000, immutable'); } }));
  app.get(/^\/(?!api\/).*/, (_req, res) => fs.existsSync(path.join(web, 'index.html')) ? res.sendFile(path.join(web, 'index.html')) : res.status(503).send('Front end not built. Run: npm run build'));

  // ---- errors
  app.use((err, req, res, _next) => {
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request too large.' });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
    log(db, 'error', 'unhandled error', { path: req.path, message: err.message });
    res.status(500).json({ error: 'Internal server error.' });
  });

  setInterval(() => db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now()), 3600e3).unref();
  return { app, db };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { app, db } = createApp();
  app.listen(PORT, () => { log(db, 'info', `ATRV ATC listening on :${PORT}`); console.log(`ATRV ATC listening on http://localhost:${PORT}`); });
}
