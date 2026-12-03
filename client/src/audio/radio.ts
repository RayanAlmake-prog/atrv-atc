// VHF radio simulation with the Web Audio API:
// band-limited voice (300–3000 Hz), soft-clip + compression, static bed with slow fading,
// carrier-on hiss, squelch tail, and push-to-talk clicks. Speech is always kept intelligible.
export interface RadioOpts { enabled: boolean; staticLevel: number; volume: number }

export class Radio {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private noiseBuf!: AudioBuffer;
  private bed: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  opts: RadioOpts = { enabled: true, staticLevel: 0.25, volume: 0.9 };
  private current: AudioBufferSourceNode | null = null;

  /** Must be called from a user gesture (browser autoplay policy). */
  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return this.ctx; }
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    this.ctx = ctx;
    this.master = ctx.createGain(); this.master.gain.value = this.opts.volume; this.master.connect(ctx.destination);
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }
  setOpts(o: Partial<RadioOpts>) {
    this.opts = { ...this.opts, ...o };
    if (this.ctx) this.master.gain.value = this.opts.volume;
    if (this.bed) this.bed.gain.gain.value = this.bedLevel();
  }
  private bedLevel() { return this.opts.enabled ? 0.012 * this.opts.staticLevel * 4 : 0; }

  /** Light continuous receiver hiss while the radio panel is on. */
  startBed() {
    const ctx = this.ensure();
    if (this.bed) return;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2200; bp.Q.value = 0.4;
    const g = ctx.createGain(); g.gain.value = this.bedLevel();
    src.connect(bp).connect(g).connect(this.master); src.start();
    this.bed = { src, gain: g };
  }
  stopBed() { this.bed?.src.stop(); this.bed = null; }

  private noise(at: number, dur: number, level: number, fc = 1800, q = 0.5, fade = 0.005) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = fc; bp.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(level, at + fade);
    g.gain.setValueAtTime(level, at + dur - Math.min(fade * 4, dur / 2)); g.gain.linearRampToValueAtTime(0, at + dur);
    src.connect(bp).connect(g).connect(this.master);
    src.start(at, Math.random()); src.stop(at + dur + 0.05);
    return g;
  }
  private click(at: number, level = 0.25) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.setValueAtTime(1400, at); o.frequency.exponentialRampToValueAtTime(300, at + 0.012);
    const g = ctx.createGain(); g.gain.setValueAtTime(level, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.025);
    o.connect(g).connect(this.master); o.start(at); o.stop(at + 0.03);
  }

  /** Pilot's own push-to-talk press/release click. */
  pttClick(down: boolean) {
    if (!this.opts.enabled) return;
    const ctx = this.ensure();
    this.click(ctx.currentTime, down ? 0.18 : 0.12);
  }

  /** Carrier key-up: click + short hiss burst. Returns the time speech may start. */
  keyUp(quality = 1): number {
    const ctx = this.ensure();
    const t = ctx.currentTime + 0.02;
    if (!this.opts.enabled) return t;
    this.click(t, 0.12);
    this.noise(t, 0.09, 0.08 * (0.6 + this.opts.staticLevel) * (1.4 - quality * 0.4), 2400, 0.6);
    return t + 0.07;
  }
  /** Squelch tail at end of a transmission. */
  squelch(at?: number) {
    const ctx = this.ensure();
    if (!this.opts.enabled) return;
    const t = at ?? ctx.currentTime;
    this.noise(t, 0.16, 0.18 * (0.5 + this.opts.staticLevel), 2600, 0.7, 0.004);
    this.click(t + 0.16, 0.08);
  }

  /** Play recorded/synthesised speech through the VHF chain. Resolves when finished. */
  async playSpeech(data: ArrayBuffer, quality = 1): Promise<void> {
    const ctx = this.ensure();
    const buf = await ctx.decodeAudioData(data.slice(0));
    this.stop();
    const start = this.keyUp(quality);
    const src = ctx.createBufferSource(); src.buffer = buf;
    let out: AudioNode = src;
    if (this.opts.enabled) {
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 320; hp.Q.value = 0.7;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2900; lp.Q.value = 0.9;
      const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 1700; pk.gain.value = 5; pk.Q.value = 1;
      const ws = ctx.createWaveShaper(); ws.curve = softClip(2.2 + (1 - quality) * 2.5); ws.oversample = '2x';
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -26; comp.ratio.value = 10; comp.attack.value = 0.003; comp.release.value = 0.12; comp.knee.value = 6;
      const g = ctx.createGain(); g.gain.value = 1.15;
      src.connect(hp).connect(lp).connect(pk).connect(ws).connect(comp).connect(g);
      out = g;
      // static under the voice, with slow random fading to mimic signal variation
      const ng = this.noise(start, buf.duration + 0.05, 0.035 * this.opts.staticLevel * 3 * (1.3 - quality * 0.5), 2000, 0.4, 0.02);
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.4 + Math.random() * 0.8;
      const lg = ctx.createGain(); lg.gain.value = 0.012 * this.opts.staticLevel * 3 * (1.2 - quality);
      lfo.connect(lg).connect(ng.gain); lfo.start(start); lfo.stop(start + buf.duration + 0.1);
    }
    out.connect(this.master);
    this.current = src;
    src.start(start);
    await new Promise<void>(res => { src.onended = () => res(); });
    if (this.current === src) { this.current = null; this.squelch(); }
  }

  /** For engines that play audio themselves (browser speech, Claude TTS): wrap with key-up / squelch / static. */
  async wrapExternal(play: () => Promise<void>, quality = 1) {
    const ctx = this.ensure();
    this.keyUp(quality);
    let bedNoise: GainNode | null = null;
    if (this.opts.enabled) bedNoise = this.noise(ctx.currentTime + 0.05, 30, 0.02 * this.opts.staticLevel * 3 * (1.3 - quality * 0.5), 2000, 0.4, 0.05);
    try { await play(); }
    finally {
      if (bedNoise) { bedNoise.gain.cancelScheduledValues(ctx.currentTime); bedNoise.gain.setValueAtTime(bedNoise.gain.value, ctx.currentTime); bedNoise.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.05); }
      this.squelch();
    }
  }

  stop() { try { this.current?.stop(); } catch { /* already stopped */ } this.current = null; }
}

function softClip(k: number) {
  const n = 1024, c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i * 2) / n - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); }
  return c;
}

export const radio = new Radio();
