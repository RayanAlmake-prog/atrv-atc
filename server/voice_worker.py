"""ATRV ATC voice worker: offline neural TTS (Piper) and speech recognition (faster-whisper).

Protocol: one JSON object per line on stdin, one JSON reply per line on stdout.
  {"id": 1, "op": "tts", "model": "en_GB-vctk-medium", "speaker": 5, "rate": 1.0, "text": "...", "out": "/path.wav"}
  {"id": 2, "op": "stt", "path": "/path.webm", "prompt": "Saudia 123 Jeddah Tower"}
  {"id": 3, "op": "ping"}
"""
import json
import os
import sys
import time
import wave
from collections import OrderedDict

VOICE_DIR = os.environ.get("ATRV_VOICE_DIR", os.path.join(os.path.dirname(__file__), "..", "voices"))
WHISPER_MODEL = os.environ.get("ATRV_WHISPER_MODEL", "base.en")
_voices: "OrderedDict[str, object]" = OrderedDict()
_whisper = None


def voice(model: str):
    from piper import PiperVoice
    if model in _voices:
        _voices.move_to_end(model)
        return _voices[model]
    path = os.path.join(VOICE_DIR, f"{model}.onnx")
    if not os.path.isfile(path) or "/" in model or ".." in model:
        raise FileNotFoundError(f"voice model not installed: {model}")
    v = PiperVoice.load(path)
    _voices[model] = v
    while len(_voices) > 8:
        _voices.popitem(last=False)
    return v


def tts(req):
    from piper import SynthesisConfig
    v = voice(req["model"])
    rate = float(req.get("rate") or 1.0)
    cfg = SynthesisConfig(speaker_id=req.get("speaker"), length_scale=max(0.6, min(1.6, 1.0 / rate)), noise_scale=0.6, noise_w_scale=0.7)
    with wave.open(req["out"], "wb") as w:
        v.synthesize_wav(req["text"][:1500], w, syn_config=cfg)
    return {"path": req["out"]}


def stt(req):
    global _whisper
    if _whisper is None:
        from faster_whisper import WhisperModel
        _whisper = WhisperModel(WHISPER_MODEL, device="cpu", compute_type="int8")
    prompt = ("Aviation radio. ICAO phraseology: roger, wilco, affirm, negative, request, cleared, climb, descend, "
              "flight level, heading, squawk, QNH, runway, holding point, ready for departure, MAYDAY, PAN PAN. " + (req.get("prompt") or ""))
    segs, info = _whisper.transcribe(req["path"], language="en", beam_size=3, initial_prompt=prompt[:600], vad_filter=True)
    text = " ".join(s.text.strip() for s in segs).strip()
    return {"text": text, "duration": round(info.duration, 2)}


def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except json.JSONDecodeError:
            continue
        t0 = time.time()
        try:
            op = req.get("op")
            if op == "tts":
                res = tts(req)
            elif op == "stt":
                res = stt(req)
            elif op == "ping":
                res = {"pong": True}
            else:
                raise ValueError(f"unknown op {op}")
            out = {"id": req.get("id"), "ok": True, "ms": int((time.time() - t0) * 1000), **res}
        except Exception as e:  # noqa: BLE001 - report every failure to the caller
            out = {"id": req.get("id"), "ok": False, "error": str(e)[:300]}
        sys.stdout.write(json.dumps(out) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
