// Speech output (controller voices) and input (pilot microphone) across all supported engines.
import { radio } from './radio';
import type { Platform, VoiceDef } from '../platform/types';

// ------------------------------------------------------------------ voice library
let voiceCache: VoiceDef[] | null = null;
export function browserVoices(): VoiceDef[] {
  if (!('speechSynthesis' in window)) return [];
  return speechSynthesis.getVoices().filter(v => /^en[-_]/i.test(v.lang)).map(v => ({
    id: `browser:${v.voiceURI}`, engine: 'browser' as const, name: v.name.replace(/^(Microsoft|Google)\s*/, ''), gender: /female|zira|samantha|karen|moira|tessa|fiona|victoria|susan|hazel|libby|sonia|aria|jenny/i.test(v.name) ? 'F' : /male|david|daniel|alex|fred|george|guy|ryan|thomas|mark/i.test(v.name) ? 'M' : '—',
    accent: ({ 'en-US': 'American', 'en-GB': 'British', 'en-AU': 'Australian', 'en-IN': 'Indian', 'en-IE': 'Irish', 'en-ZA': 'South African', 'en-CA': 'Canadian', 'en-NZ': 'New Zealand' } as Record<string, string>)[v.lang.replace('_', '-')] ?? v.lang,
    license: 'Device voice', group: 'This device', lang: v.lang,
  }));
}
export async function loadVoices(p: Platform, refresh = false): Promise<VoiceDef[]> {
  if (voiceCache && !refresh) return voiceCache;
  if ('speechSynthesis' in window && !speechSynthesis.getVoices().length) await new Promise(r => { speechSynthesis.onvoiceschanged = () => r(null); setTimeout(r, 1200); });
  let remote: VoiceDef[] = [];
  try { remote = await p.voices(); } catch { /* offline */ }
  voiceCache = [...remote, ...browserVoices()];
  return voiceCache;
}

/** Default voice per station: deterministic, region-aware (e.g. British voices for UK units). Stable for the life of a contact. */
export function defaultVoiceFor(stationKey: string, country: string | null, voices: VoiceDef[]): string | null {
  if (!voices.length) return null;
  const prefer = (fn: (v: VoiceDef) => boolean) => voices.filter(fn);
  let pool: VoiceDef[] = [];
  const server = voices.filter(v => v.engine === 'piper' || v.engine === 'elevenlabs');
  const base = server.length ? server : voices;
  if (country === 'GB' || country === 'IE') pool = base.filter(v => /British|English|Scottish|Irish|Welsh/.test(v.accent) && !/American/.test(v.accent));
  else if (country === 'US' || country === 'CA') pool = base.filter(v => /American|Canadian/.test(v.accent));
  else if (['SA', 'AE', 'QA', 'BH', 'KW', 'OM', 'JO', 'EG', 'LB', 'MA'].includes(country ?? '')) pool = base.filter(v => /Arabic/.test(v.accent));
  else if (['IN', 'PK', 'BD', 'LK'].includes(country ?? '')) pool = base.filter(v => /Indian|Hindi/.test(v.accent));
  else if (['AU', 'NZ'].includes(country ?? '')) pool = base.filter(v => /Australian|New Zealand/.test(v.accent));
  else if (['CN', 'TW', 'HK'].includes(country ?? '')) pool = base.filter(v => /Mandarin/.test(v.accent));
  else if (['KR'].includes(country ?? '')) pool = base.filter(v => /Korean/.test(v.accent));
  else if (['ES', 'MX', 'AR', 'CO', 'CL', 'PE'].includes(country ?? '')) pool = base.filter(v => /Spanish/.test(v.accent));
  if (pool.length < 2) pool = base;
  void prefer;
  let h = 0; for (const c of stationKey) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return pool[h % pool.length].id;
}

// ------------------------------------------------------------------ speaking
let speakingAbort: (() => void) | null = null;
export async function speak(p: Platform, voiceId: string | null, text: string, opts: { rate: number; quality: number }) {
  stopSpeaking();
  const engine = voiceId?.split(':')[0];
  if ((engine === 'piper' || engine === 'eleven') && p.tts) {
    const blob = await p.tts(voiceId!, text, opts.rate);
    await radio.playSpeech(await blob.arrayBuffer(), opts.quality);
    return;
  }
  if (engine === 'claude' && p.claudeSpeak) {
    speakingAbort = () => p.claudeStop?.();
    await radio.wrapExternal(() => p.claudeSpeak!(text, voiceId!.slice(7), opts.rate), opts.quality);
    return;
  }
  if ('speechSynthesis' in window) {
    const u = new SpeechSynthesisUtterance(text);
    const v = speechSynthesis.getVoices().find(x => `browser:${x.voiceURI}` === voiceId) ?? speechSynthesis.getVoices().find(x => /^en/i.test(x.lang));
    if (v) u.voice = v;
    u.rate = opts.rate; u.lang = v?.lang || 'en-US';
    speakingAbort = () => speechSynthesis.cancel();
    await radio.wrapExternal(() => new Promise<void>(res => { u.onend = () => res(); u.onerror = () => res(); speechSynthesis.speak(u); }), opts.quality);
    return;
  }
  throw new Error('No speech output available on this device.');
}
export function stopSpeaking() { radio.stop(); speakingAbort?.(); speakingAbort = null; }

export async function previewVoice(p: Platform, v: VoiceDef, rate = 1) {
  radio.ensure();
  const text = 'Saudia one two three, Jeddah Tower, wind three three zero degrees, one two knots, runway three four center, cleared for take-off.';
  if (v.engine === 'piper' && p.ttsPreviewUrl) {
    const r = await fetch(p.ttsPreviewUrl(v.id));
    if (!r.ok) throw new Error('Preview unavailable');
    await radio.playSpeech(await r.arrayBuffer(), 0.9);
    return;
  }
  await speak(p, v.id, text, { rate, quality: 0.9 });
}

// ------------------------------------------------------------------ listening (pilot)
export type SttMode = 'webspeech' | 'server' | 'dictation' | 'none';
export const webSpeechSupported = () => !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
export const micSupported = () => !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

export function availableStt(p: Platform): SttMode[] {
  const m: SttMode[] = [];
  if (p.features.dictation) m.push('dictation');
  if (webSpeechSupported() && p.kind !== 'artifact') m.push('webspeech');
  if (p.stt && micSupported()) m.push('server');
  return m.length ? m : ['none'];
}

export interface Listener { stop(): Promise<string>; cancel(): void; onPartial?: (t: string) => void }

/** Begin capturing one pilot transmission. Call directly from the PTT press handler. */
export function startListening(p: Platform, mode: SttMode, prompt: string, onPartial: (t: string) => void): Listener {
  if (mode === 'webspeech') {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const rec = new SR(); rec.lang = 'en-US'; rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1;
    let final = '', interim = '', done: ((t: string) => void) | null = null, err: string | null = null;
    rec.onresult = (e: any) => {
      interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) final += r[0].transcript + ' '; else interim += r[0].transcript; }
      onPartial((final + interim).trim());
    };
    rec.onerror = (e: any) => { err = e.error; };
    rec.onend = () => done?.((final + interim).trim());
    rec.start();
    return {
      stop: () => new Promise((res, rej) => { done = t => (err && !t && err !== 'no-speech' ? rej(new Error(`Speech recognition error: ${err}`)) : res(t)); setTimeout(() => { try { rec.stop(); } catch { done!((final + interim).trim()); } }, 350); }),
      cancel: () => { done = null; try { rec.abort(); } catch { /* ignore */ } },
    };
  }
  if (mode === 'dictation') {
    const d = p.dictation;
    let text = '', partial = '';
    const unsub: any[] = [
      d.onPartial(({ text: t }: any) => { partial = t; onPartial((text + ' ' + t).trim()); }),
      d.onFinal(({ text: t }: any) => { text = (text + ' ' + t).trim(); partial = ''; onPartial(text); }),
    ];
    const started: Promise<void> = d.start(); // synchronous call inside the gesture
    started.catch(() => {});
    const off = () => unsub.forEach(u => typeof u === 'function' && u());
    return {
      stop: async () => {
        try { await started; } catch (e: any) { off(); throw new Error(e?.code === 'not_granted' ? 'Dictation permission was declined.' : 'Dictation unavailable.'); }
        await d.stop(); off(); return (text + ' ' + partial).trim();
      },
      cancel: () => { try { d.stop(); } catch { /* ignore */ } off(); },
    };
  }
  if (mode === 'server') {
    const chunks: Blob[] = [];
    let rec: MediaRecorder | null = null, stream: MediaStream | null = null;
    const ready = navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } }).then(s => {
      stream = s;
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find(m => MediaRecorder.isTypeSupported(m)) || '';
      rec = new MediaRecorder(s, mime ? { mimeType: mime } : undefined);
      rec.ondataavailable = e => e.data.size && chunks.push(e.data);
      rec.start(250);
      onPartial('● recording…');
    });
    const cleanup = () => stream?.getTracks().forEach(t => t.stop());
    return {
      stop: async () => {
        await ready;
        await new Promise<void>(res => { rec!.onstop = () => res(); setTimeout(() => rec!.stop(), 250); });
        cleanup();
        const blob = new Blob(chunks, { type: rec!.mimeType || 'audio/webm' });
        if (blob.size < 1500) return '';
        onPartial('… transcribing');
        return p.stt!(blob, prompt);
      },
      cancel: () => { try { rec?.stop(); } catch { /* ignore */ } cleanup(); },
    };
  }
  throw new Error('No speech recognition available — type your transmission instead.');
}
