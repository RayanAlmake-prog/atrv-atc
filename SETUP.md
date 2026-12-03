# External services — setup guide

Everything below is optional. Without any key, ATRV ATC still runs: built-in controllers, phraseology, readback checking, hand-offs, maps, airports, academy, history, Piper voices and Whisper recognition (both run locally on your server). Each service adds one capability. All keys are set as **environment variables on the server** and never reach the browser.

## 1. Anthropic Claude — understanding free-form calls and debriefs

Used when a pilot says something the built-in parser does not recognise (it classifies the intent), to answer off-script questions in controller style, and for the end-of-flight instructor debrief.

1. Create a key at <https://console.anthropic.com/> → API keys (on your own machine, `ant auth login` also works for local runs).
2. Set `ANTHROPIC_API_KEY=sk-ant-...` before `npm start`.
3. Optional: `ATRV_AI_MODEL` (default `claude-opus-5-5`), or change it in **Administration → Settings**. Per-user daily call limits are in the same place.

Check: Administration → Overview shows “Anthropic Claude — Configured”.

## 2. Piper neural voices (local, free)

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
bash scripts/download-voices.sh        # downloads from huggingface.co/rhasspy/piper-voices (~1.1 GB)
```

75 voices: American, British, Scottish, Irish, Welsh, and non-native English accents (Arabic, Chinese, Hindi, Korean, Spanish, Vietnamese speakers). Licences are shown per voice; the L2-ARCTIC accent voices are **CC BY-NC 4.0 (non-commercial)** — remove them from `scripts/download-voices.sh` for commercial use.

## 3. Speech recognition — faster-whisper (local, free)

Installed by `requirements.txt`. The `base.en` model (~150 MB) downloads from Hugging Face on first use; afterwards it works offline. It uses an aviation vocabulary prompt. Browsers that support the Web Speech API (Chrome, Edge, Safari) can use it instead — choose in **Profile → Audio**.

Microphone access requires **HTTPS** (or localhost).

## 4. ElevenLabs — premium voices and recognition (paid, optional)

1. Create an API key at <https://elevenlabs.io/> → Profile → API keys.
2. `ELEVENLABS_API_KEY=...` (optional `ELEVENLABS_MODEL`, default `eleven_flash_v2_5`).
Your account’s voices appear in the voice library; ElevenLabs Scribe is used for recognition when Whisper is unavailable.

## 5. Weather — aviationweather.gov (free, no key)

METAR and TAF come from NOAA’s Aviation Weather Center API. No setup; the server needs outbound HTTPS to `aviationweather.gov`. Reports are cached 5 minutes and any METAR older than 3 hours is never used as current weather.

## 6. NOTAMs — FAA NOTAM API (free, registration)

1. Register at <https://api.faa.gov/> and request access to the NOTAM API.
2. `FAA_NOTAM_CLIENT_ID=...` and `FAA_NOTAM_CLIENT_SECRET=...`.
Without them the weather page says NOTAMs are unavailable (never shows an empty list as “no NOTAMs”).

## 7. Live traffic — OpenSky Network (free, non-commercial)

Works anonymously with tight rate limits. For more: create an account at <https://opensky-network.org/>, create an API client, then set `OPENSKY_CLIENT_ID` and `OPENSKY_CLIENT_SECRET`. OpenSky data is for non-commercial use under their terms. Can be switched off in Administration → Settings.

## 8. Airport photos — Wikidata + Wikimedia Commons (free)

No key. The server looks up the airport’s Wikidata item (by ICAO code), takes its image (P18) and shows the Commons author and licence under the photo. If there is none, a labelled placeholder is shown. Administrators can add a photo (with credit and licence) in **Administration → Aviation data → Airport photos**.

## 9. Official data corrections (admin)

**Administration → Aviation data** lets an administrator enter values from the State AIP or certified manuals, always with a source and date:

- runway declared distances (TORA/TODA/ASDA/LDA), lighting and ILS,
- corrected frequency lists,
- SID/STAR names,
- certified take-off speed tables (V1/VR/V2 are only ever shown from these, by exact match),
- default station voices.

## 10. Refreshing the airport dataset

```bash
node scripts/build-data.mjs --download   # fetches the latest OurAirports CSVs and rebuilds client/public/data
npm run build
```

The retrieval date is recorded in `client/public/data/meta.json` and shown on the Data sources page.

## 11. The hosted Claude version

`npm run build:artifact` builds the same app for the Claude artifact host (no server). There, identity and private storage come from the viewer’s Claude account, AI from Claude, voices from Claude TTS plus device voices, and recognition from Claude dictation. Server-only features are labelled unavailable.
