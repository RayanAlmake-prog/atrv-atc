// SQLite persistence (Node's built-in node:sqlite; WAL mode, foreign keys on).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL COLLATE NOCASE, pass TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'pilot', disabled INTEGER NOT NULL DEFAULT 0,
      profile TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, last_login TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires INTEGER NOT NULL, created_at TEXT NOT NULL, ua TEXT
    );
    CREATE TABLE IF NOT EXISTS flights (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL, callsign TEXT, dep TEXT, dest TEXT, score REAL,
      data TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS flights_user ON flights(user_id, updated_at DESC);
    CREATE TABLE IF NOT EXISTS progress (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, data TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS logs (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, level TEXT NOT NULL, msg TEXT NOT NULL, meta TEXT);
    CREATE TABLE IF NOT EXISTS usage (day TEXT NOT NULL, service TEXT NOT NULL, user_id TEXT NOT NULL DEFAULT '', calls INTEGER NOT NULL DEFAULT 0, units INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(day, service, user_id));
    CREATE TABLE IF NOT EXISTS telemetry (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, data TEXT NOT NULL, updated_at TEXT NOT NULL);
  `);
  return db;
}

export const now = () => new Date().toISOString();

export function kvGet(db, key, fallback) {
  const r = db.prepare('SELECT value FROM kv WHERE key = ?').get(key);
  return r ? JSON.parse(r.value) : fallback;
}
export function kvSet(db, key, value) {
  db.prepare('INSERT INTO kv(key, value, updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at').run(key, JSON.stringify(value), now());
}

export function log(db, level, msg, meta) {
  try {
    db.prepare('INSERT INTO logs(ts, level, msg, meta) VALUES(?,?,?,?)').run(now(), level, String(msg).slice(0, 500), meta ? JSON.stringify(meta).slice(0, 2000) : null);
    db.prepare('DELETE FROM logs WHERE id < (SELECT MAX(id) - 5000 FROM logs)').run();
  } catch { /* logging must never throw */ }
  if (level === 'error') console.error(`[${level}] ${msg}`, meta ?? '');
}

export function addUsage(db, service, userId, units = 0) {
  const day = now().slice(0, 10);
  db.prepare(`INSERT INTO usage(day, service, user_id, calls, units) VALUES(?,?,?,1,?)
    ON CONFLICT(day, service, user_id) DO UPDATE SET calls = calls + 1, units = units + excluded.units`).run(day, service, userId || '', Math.round(units));
}
export function usageToday(db, service, userId) {
  return db.prepare('SELECT calls, units FROM usage WHERE day = ? AND service = ? AND user_id = ?').get(now().slice(0, 10), service, userId || '') ?? { calls: 0, units: 0 };
}

export const DEFAULT_SETTINGS = {
  registrationOpen: true,
  aiEnabled: true,
  aiModel: 'claude-opus-5-5',
  aiDailyCallsPerUser: 400,
  ttsDailyCharsPerUser: 60000,
  sttDailySecondsPerUser: 3600,
  liveTrafficEnabled: true,
  maintenanceMessage: '',
};
