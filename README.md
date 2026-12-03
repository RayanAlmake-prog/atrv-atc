# ATRV ATC — AI air traffic control voice simulator

Talk to realistic controllers for a whole flight — clearance, pushback, taxi, take-off, departure, en-route, approach, landing, taxi-in — using the real units and published frequencies of real airports. Built to run on a phone, tablet or computer next to your flight simulator (including MSFS 2024 on PlayStation 5, via manual or built-in aircraft data).

## What is in this repository

| Path | What it is |
|---|---|
| `client/` | React 19 + TypeScript front end (Vite). All ATC logic runs here: `client/src/atc/` (engine, phraseology, readback grading, hand-offs, stations), `client/src/audio/` (radio effects, speech in/out), `client/src/pages/` (every screen). |
| `client/public/data/` | Aviation dataset generated from OurAirports + Natural Earth (`npm run data`). |
| `server/` | Node 22 + Express 5 + SQLite server: accounts, flights, admin, and the proxies to Claude, Piper/Whisper, ElevenLabs, aviationweather.gov, FAA NOTAM, OpenSky, Wikimedia. |
| `server/voice_worker.py` | Python worker for Piper neural TTS and faster-whisper speech recognition. |
| `scripts/` | Dataset builder and voice downloader. |
| `tests/` | Engine tests (full flight, readback, frequency discipline, parser, METAR) and API/security tests. |
| `SETUP.md` | External services guide (API keys, voices, hosting). |
| `REPORT.md` | What is complete, what is not, and the PS5/data limitations. |

## Two ways to run it

1. **Full server (recommended)** — every feature: accounts with email/password, neural voices, server speech recognition, live METAR/TAF/NOTAM, live traffic, airport photos, admin dashboard.
2. **Claude artifact / static build** (`npm run build:artifact`) — the same front end without a server: identity and storage from the Claude account (or the browser), Claude voices and dictation, AI understanding through Claude. Live weather, traffic, photos and neural voices are shown as unavailable.

## Run the server locally

Requirements: Node.js ≥ 22.13, Python 3.10+ (for voices/recognition), ~1.5 GB disk for voices.

```bash
npm install
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt   # Piper TTS + faster-whisper
bash scripts/download-voices.sh                                      # ~1.1 GB of Piper voices into voices/
npm run data            # optional: rebuild client/public/data from fresh OurAirports downloads (--download)
npm run build           # builds the front end into dist/web
ANTHROPIC_API_KEY=... npm start                                      # http://localhost:8080
```

The **first account registered becomes administrator** (or the account whose email equals `ADMIN_EMAIL`).

Development: `npm run dev` (server with reload) and `npm run dev:client` (Vite on :5173, proxies `/api` to :8080).

Tests: `npm test` · Type check: `npm run typecheck`.

## Production

```bash
NODE_ENV=production PORT=8080 TRUST_PROXY=1 ANTHROPIC_API_KEY=... npm start
```

Put it behind HTTPS (Caddy, nginx, a PaaS load balancer). `NODE_ENV=production` makes the session cookie `Secure`. Data lives in `var/atrv.db` (SQLite, WAL) — back it up; change location with `ATRV_DATA_DIR`. Any host that runs Node 22 and Python works (a small VM, Fly.io, Railway, Render with a disk). Microphone capture in browsers requires HTTPS.

## Environment variables

| Variable | Purpose |
|---|---|
| `PORT` | HTTP port (default 8080) |
| `NODE_ENV=production` / `COOKIE_SECURE=1` | Secure cookies |
| `TRUST_PROXY=1` | Behind a reverse proxy (correct client IPs for rate limits) |
| `ADMIN_EMAIL` | Email that always registers as admin |
| `ATRV_DATA_DIR` | Where the database and caches are stored (default `var/`) |
| `ANTHROPIC_API_KEY` | Claude: understanding off-script calls, free-form replies, debriefs |
| `ATRV_AI_MODEL` | Claude model (default `claude-opus-5-5`; also editable in Admin → Settings) |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_MODEL` | Optional premium voices and speech recognition |
| `FAA_NOTAM_CLIENT_ID`, `FAA_NOTAM_CLIENT_SECRET` | NOTAMs |
| `OPENSKY_CLIENT_ID`, `OPENSKY_CLIENT_SECRET` | Live traffic with higher rate limits (anonymous access works, limited) |
| `ATRV_PYTHON`, `ATRV_VOICE_DIR` | Python interpreter and voice folder (defaults `.venv/bin/python`, `voices/`) |

Keys stay on the server; browsers never see them.
