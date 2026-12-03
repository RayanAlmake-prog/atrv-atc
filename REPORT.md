# ATRV ATC — delivery report

Date: 2026-12-03

## Links and source

- **Hosted version (Claude artifact):** https://claude.ai/artifact/3cDVd2D5Z538ZrMmAB64Cy — private to the owner until shared from its page on claude.ai. Runs without the ATRV server: sign-in is the viewer’s Claude account, flights are saved privately per viewer, AI and voices come from Claude.
- **Full version (self-hosted server):** this repository. `npm install && npm run build && npm start` — see `README.md`. It was run and tested in the build environment; there is no permanent public server yet because hosting needs your own domain/VM and API keys (see “Deployment” below).
- **External services guide:** `SETUP.md`.

## Verified by tests

| Area | How it was tested | Result |
|---|---|---|
| Sign-up, sign-in, sign-out, sessions | API tests + browser (register → profile → sign in) | Pass |
| Security: password hashing, HttpOnly cookie, CSRF header, owner-only flights, admin-only routes, disabled accounts, CSP | `tests/server.test.mjs` (9 tests) | Pass |
| Flight registration → plan, strip, distance, ETE, map, save | Browser test (OEJN→OERK: 460 NM, 1 h 19 min) | Pass |
| ATC engine: full IFR flight through Delivery, Ground, Tower, Approach-as-Departure, Control, Riyadh Approach, Tower, Ground to the stand | `tests/src/engine.test.ts` | Pass, 0 failed readbacks, score ≥ 9 |
| Readback verification and correction (“negative …”), “roger” refused as readback, wrong-frequency silence | Engine tests | Pass |
| ATC console in the browser (tuning, standby/swap, typed transmissions, controller-initiated calls, autosave, radar) | Playwright, server build and static build, desktop + iPhone 13 | Pass |
| Every page on desktop (1440 px) and phone (iPhone 13) | Playwright sweep of 20 routes: no script errors, no horizontal overflow | Pass |
| Neural voice output (Piper) and server recognition (Whisper) | API round-trip: Piper audio of “Saudia 123, climb flight level 240” transcribed back correctly by Whisper | Pass |
| Radio effect (VHF band-pass, compression, static, squelch, PTT click) | Runs in Web Audio; checked it renders without errors | Pass (listening quality needs a human ear) |
| Academy quizzes and readback drills (same grader as the controllers) | Unit test of the grader + page render | Pass |
| Number/phraseology parsing, METAR decoding | Unit tests | Pass |

Run them yourself: `npm test` (17 tests) and `npm run typecheck`.

## Could not be verified from the build environment

The build sandbox had no outbound access to these hosts, so they are implemented but **untested against the live service**: aviationweather.gov (METAR/TAF), FAA NOTAM API, OpenSky (live traffic), Wikidata/Commons (airport photos), ElevenLabs, and the Anthropic API from the server (no key was available; the server correctly reports “AI unavailable”). In the hosted Claude version, Claude TTS, dictation and AI cannot be exercised by automated tests; they need a real viewer. A real microphone could not be tested (headless browser); speech input was tested with Piper-generated audio.

## Complete

- Accounts and profile (pilot name, airline, callsign, preferred aircraft, training level, language, audio and microphone settings, station voices, flight record, academy progress).
- Flight registration with all requested fields; route resolution to navaids/airports/coordinates; distance, ETE, flight strip, map; saved and used by ATC.
- AI ATC: ICAO phraseology, callsign handling (airline telephony), readback request/verification/correction, context memory across the flight, all phases (clearance, pushback, taxi, holding point, line-up, take-off, departure, climb, cruise, descent, approach, landing, go-around, emergency, hand-offs, taxi-in), beginner and professional modes, frequency discipline (a controller only hears you on their frequency).
- Real units only: each airport uses the units that have a published frequency; missing units are not invented (duties fall back, e.g. Ground issues clearance). Only a missing tower or the en-route sector may get a simulated frequency, always labelled SIM.
- Geography-based hand-offs (altitude/distance/phase), no random timers.
- Voice library with preview and per-station assignment; voice identity fixed per station; region-aware defaults (e.g. Arabic-accented English in the Gulf, British in the UK).
- Radio effects, push-to-talk (button, Space bar, gamepad A/✕), tap-to-talk option, typed fallback.
- Radar: Live (ADS-B, server), Simulator (telemetry endpoint), Training (clearly marked), conflict alerts.
- Airports (5 038), runways (7 045), frequencies (14 137) with source and date; airport and runway pages with diagrams, comparisons, weather, chart links to official AIPs.
- Take-off performance: pressure/density altitude and wind components; V1/VR/V2 shown only from admin-entered certified tables, otherwise “Performance Data Unavailable”.
- Weather page (live METAR/TAF/NOTAM on the server, METAR decoder everywhere, stale-report warnings).
- Aircraft database (30 types incl. A320neo, A350, A380, 737, 777, 787, freighters, business jets) — no performance speeds.
- Emergency training (MAYDAY, PAN PAN, engine failure, medical, low fuel, radio failure, go-around, diversion) with safety disclaimer.
- Training Academy: 10 lessons across the 8 requested sections and 3 levels, quizzes with explanations, voice readback drills, score /10, saved progress.
- Flight history with plan, map, transcript, instructions, phases, errors with corrections, score and debrief (AI-enriched when available).
- Administration: users and roles, enable/disable/delete, settings (registration, AI model, quotas, live traffic, maintenance banner), aviation data corrections with mandatory source/date, logs and errors, service status and usage.
- Data sources page with source, licence, date and reliability for everything.

## Not complete / limitations

- **PlayStation 5:** MSFS 2024 on PS5 exposes no telemetry or add-on interface, so ATRV cannot read the aircraft from the console. Use the built-in flight model or manual entry beside the console. A Windows SimConnect bridge for PC users is not included (the server endpoint for it exists).
- **Taxiways:** no open taxiway graph, so taxi clearances name the holding point but not the taxiway route.
- **Airspace:** no FIR/sector boundaries; en-route units use the nearest published centre frequency within 250 NM, else a labelled simulated one.
- **SIDs/STARs/airways:** licensed data, not included; vectors/“as filed” unless an admin enters procedure names.
- **Declared distances, ILS, lighting type:** only from the AIP; shown as “Requires AIP” until entered.
- **Transition altitude** is known for US, CA, GB, IE, SA; elsewhere 10 000 ft is assumed and flagged.
- **Frequencies and runways** come from OurAirports (community-maintained, public domain): broadly accurate but not official.
- **Flight model** is simplified (no wind, constant rates).
- **Arabic interface** is not implemented: the interface is English and the profile’s language choice is only stored. Radiotelephony is English by ICAO standard.
- **Hosted Claude version** lacks live weather, NOTAMs, live traffic, airport photos and Piper voices (no server); it says so on each page.

## Deployment of the full server

Needs a machine with Node 22 and Python 3.10+, HTTPS, and ~2 GB disk (voices). Steps are in `README.md` → Production. After deploying, register first (that account becomes admin), add `ANTHROPIC_API_KEY`, and check **Administration → Overview** for the status of each service.
