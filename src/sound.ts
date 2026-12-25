// Every sound is synthesised here from noise and a few oscillators: no files to download.
import type { Effects } from './types';

const KEY = 'powderbox.sound';

export class Sound {
  on = true;
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private noise!: AudioBuffer;
  private fire!: GainNode;
  private water!: GainNode;
  private last: Record<string, number> = {};

  constructor() {
    try { this.on = localStorage.getItem(KEY) !== 'off'; } catch { /* storage blocked */ }
  }

  toggle(): void {
    this.on = !this.on;
    try { localStorage.setItem(KEY, this.on ? 'on' : 'off'); } catch { /* best effort */ }
    if (this.on) this.unlock();
    if (this.ctx) this.out.gain.setTargetAtTime(this.on ? 0.5 : 0, this.ctx.currentTime, 0.03);
  }

  /** Browsers only allow audio after a press, so call this from one. */
  unlock(): void {
    if (!this.on || !('AudioContext' in window)) return;
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const c = this.ctx = new AudioContext();
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const squash = c.createDynamicsCompressor();
    this.out = c.createGain();
    this.out.gain.value = 0.5;
    this.out.connect(squash).connect(c.destination);
    this.fire = this.bed('bandpass', 420, 0.5, 0.7);
    this.water = this.bed('bandpass', 1100, 0.6, 1);
  }

  suspend(): void { if (this.ctx?.state === 'running') void this.ctx.suspend(); }
  resume(): void { if (this.on && this.ctx?.state === 'suspended') void this.ctx.resume(); }

  /** Play one frame of the world. `running` is false while paused. */
  play(f: Effects, running: boolean): void {
    if (!this.on || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.fire.gain.setTargetAtTime(running ? Math.min(0.22, Math.sqrt(f.fire) / 70) * (0.7 + Math.random() * 0.6) : 0, now, 0.08);
    this.water.gain.setTargetAtTime(running ? Math.min(0.1, Math.sqrt(f.flow) / 160) : 0, now, 0.15);
    if (f.boom > 0 && this.due('boom', 0.05)) this.boom(f.boom);
    if (f.zap > 0 && this.due('zap', 0.12)) this.hit('highpass', 2500, 900, 0.09 + 0.1 * Math.min(1, f.zap), Math.min(0.35, f.zap * 0.35));
    if (f.pop > 0 && this.due('pop', 0.07)) { this.tone(900 + Math.random() * 500, 200, 0.14, 0.12); this.hit('highpass', 3000, 1500, 0.35, 0.09); }
    if (f.thud > 0.05 && this.due('thud', 0.1)) { this.tone(95, 38, 0.3, Math.min(0.7, 0.25 + f.thud * 0.4)); this.hit('lowpass', 700, 120, 0.25, 0.3); }
    if (f.shatter > 0 && this.due('shatter', 0.1)) for (let k = 0; k < 4; k++) this.tone(2200 + Math.random() * 3000, 1800, 0.08 + Math.random() * 0.15, 0.05 + 0.05 * f.shatter);
    if (f.hiss > 2 && this.due('hiss', 0.12)) this.hit('highpass', 5000, 2600, 0.22, Math.min(0.08, f.hiss / 300));
  }

  /** Small sounds for the interface: a rising pair for good news, a falling one for bad. */
  chime(good: boolean): void {
    if (!this.on || !this.ctx) return;
    (good ? [523, 659, 784, 1047] : [392, 311, 233]).forEach((hz, k) => window.setTimeout(() => this.tone(hz, hz, 0.22, 0.12), k * 90));
  }

  tick(): void { if (this.on && this.ctx) this.tone(1300, 1300, 0.04, 0.05); }

  private due(name: string, gap: number): boolean {
    const now = (this.ctx as AudioContext).currentTime;
    if (now - (this.last[name] ?? -1) < gap) return false;
    this.last[name] = now;
    return true;
  }

  private boom(r: number): void {
    const size = Math.min(1, r / 40);
    this.tone(150 - 70 * size, 30, 0.35 + size * 0.7, 0.35 + 0.5 * size);
    this.hit('lowpass', 1800 - 900 * size, 90, 0.3 + size * 0.9, 0.35 + 0.45 * size);
  }

  /** A looping bed of filtered noise, silent until its gain is raised. */
  private bed(type: BiquadFilterType, hz: number, q: number, rate: number): GainNode {
    const c = this.ctx as AudioContext;
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; s.loop = true; s.playbackRate.value = rate;
    f.type = type; f.frequency.value = hz; f.Q.value = q;
    g.gain.value = 0;
    s.connect(f).connect(g).connect(this.out);
    s.start();
    return g;
  }

  /** A burst of noise whose filter slides from one frequency to another. */
  private hit(type: BiquadFilterType, from: number, to: number, secs: number, gain: number): void {
    const c = this.ctx as AudioContext, t = c.currentTime;
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise;
    f.type = type;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + secs);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + secs);
    s.connect(f).connect(g).connect(this.out);
    s.start(t, Math.random(), secs + 0.05);
  }

  private tone(from: number, to: number, secs: number, gain: number): void {
    const c = this.ctx as AudioContext, t = c.currentTime;
    const o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + secs);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + secs);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + secs + 0.05);
  }
}
