// API tests: accounts, sessions, CSRF protection, flight ownership, admin permissions, input limits.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { createApp } from '../server/index.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atrv-'));
const { app } = createApp({ dbFile: path.join(dir, 't.db') });
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api/`;
test.after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const client = () => {
  let cookie = '';
  return async (p, { method = 'GET', body, csrf = true } = {}) => {
    const r = await fetch(base + p, { method, headers: { ...(csrf ? { 'x-atrv': '1' } : {}), ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    let j = null; try { j = await r.json(); } catch { /* empty */ }
    return { status: r.status, j, headers: r.headers };
  };
};
const admin = client(), pilot = client(), anon = client();
const flight = id => ({ id, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), status: 'planned', pilotName: 'P', callsign: 'SVA1', airline: 'SVA', flightNumber: '1', aircraft: 'A20N', dep: 'OEJN', dest: 'OERK', rules: 'IFR', cruiseFt: 36000, depRunway: '', route: '', waypoints: [], pax: 1, fuelKg: 1, etd: '', notes: '', distanceNm: 460, eteMin: 80, cruiseKtas: 450 });

test('first account becomes admin, second is a pilot', async () => {
  const a = await admin('auth/register', { method: 'POST', body: { email: 'a@x.test', password: 'aaaaaaaaaaaa', profile: { pilotName: 'A' } } });
  assert.equal(a.status, 201); assert.equal(a.j.user.role, 'admin');
  const b = await pilot('auth/register', { method: 'POST', body: { email: 'b@x.test', password: 'bbbbbbbbbbbb' } });
  assert.equal(b.j.user.role, 'pilot');
  assert.match(b.headers.get('set-cookie'), /HttpOnly/i);
});

test('short passwords and duplicate emails are rejected', async () => {
  assert.equal((await anon('auth/register', { method: 'POST', body: { email: 'c@x.test', password: 'short' } })).status, 400);
  assert.equal((await anon('auth/register', { method: 'POST', body: { email: 'a@x.test', password: 'aaaaaaaaaaaa' } })).status, 409);
});

test('wrong password fails, correct one signs in', async () => {
  const c = client();
  assert.equal((await c('auth/login', { method: 'POST', body: { email: 'b@x.test', password: 'nope' } })).status, 401);
  assert.equal((await c('auth/login', { method: 'POST', body: { email: 'b@x.test', password: 'bbbbbbbbbbbb' } })).status, 200);
  assert.equal((await c('auth/me')).j.user.email, 'b@x.test');
});

test('state-changing requests without the CSRF header are refused', async () => {
  const r = await pilot(`flights/flight01`, { method: 'PUT', body: flight('flight01'), csrf: false });
  assert.equal(r.status, 403);
});

test('flights are private to their owner', async () => {
  assert.equal((await pilot('flights/flight01', { method: 'PUT', body: flight('flight01') })).status, 200);
  assert.equal((await pilot('flights')).j.flights.length, 1);
  assert.equal((await admin('flights/flight01')).status, 404);
  assert.equal((await admin('flights/flight01', { method: 'PUT', body: flight('flight01') })).status, 404); // cannot overwrite another user's flight
  assert.equal((await anon('flights')).status, 401);
});

test('admin routes require the admin role', async () => {
  assert.equal((await pilot('admin/users')).status, 403);
  const u = await admin('admin/users');
  assert.equal(u.status, 200); assert.equal(u.j.users.length, 2);
  assert.equal((await pilot('admin/overrides', { method: 'PUT', body: {} })).status, 403);
  assert.equal((await admin('admin/overrides', { method: 'PUT', body: { runways: {} } })).status, 200);
});

test('admin can disable a pilot, whose session then stops working', async () => {
  const id = (await admin('admin/users')).j.users.find(x => x.email === 'b@x.test').id;
  assert.equal((await admin(`admin/users/${id}`, { method: 'PATCH', body: { disabled: true } })).status, 200);
  assert.equal((await pilot('auth/me')).j.user, null);
});

test('security headers are present', async () => {
  const r = await anon('config');
  assert.match(r.headers.get('content-security-policy') || '', /default-src 'self'/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
});

test('AI endpoint reports unavailable without a key instead of failing silently', async () => {
  if (process.env.ANTHROPIC_API_KEY) return;
  const r = await admin('ai/complete', { method: 'POST', body: { prompt: 'hi' } });
  assert.equal(r.status, 503);
});
