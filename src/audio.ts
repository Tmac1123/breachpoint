import * as THREE from 'three';
import type { GunId } from './weapons';

/** Per-gun shot voice: noise cutoff (Hz), crack length (s), thump pitch (Hz), loudness. */
const SHOT: Record<GunId, { cutoff: number; decay: number; thump: number; body: number; gain: number; tail: number }> = {
  ak47: { cutoff: 2400, decay: 0.2, thump: 120, body: 0.9, gain: 1.05, tail: 0.45 },
  scar: { cutoff: 3000, decay: 0.17, thump: 150, body: 0.75, gain: 0.95, tail: 0.4 },
  m4: { cutoff: 3200, decay: 0.16, thump: 150, body: 0.7, gain: 0.95, tail: 0.4 },
  awm: { cutoff: 2200, decay: 0.35, thump: 80, body: 1.3, gain: 1.35, tail: 0.9 },
  mp9: { cutoff: 4200, decay: 0.1, thump: 230, body: 0.45, gain: 0.75, tail: 0.25 },
  mp5: { cutoff: 3900, decay: 0.11, thump: 210, body: 0.5, gain: 0.75, tail: 0.28 },
  m870: { cutoff: 1800, decay: 0.3, thump: 85, body: 1.25, gain: 1.25, tail: 0.7 },
  glock: { cutoff: 3800, decay: 0.12, thump: 210, body: 0.55, gain: 0.8, tail: 0.3 },
  beretta: { cutoff: 3400, decay: 0.13, thump: 190, body: 0.6, gain: 0.82, tail: 0.3 },
  deagle: { cutoff: 2000, decay: 0.26, thump: 95, body: 1.1, gain: 1.2, tail: 0.6 },
};

/** All sounds are synthesized with WebAudio, so there are no audio files to download or license. */
export class Sfx {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private master: GainNode | null = null;
  volume = 0.6;

  /** Must be called from a user gesture. */
  unlock() {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.volume;
        this.master.connect(this.ctx.destination);
        const len = this.ctx.sampleRate * 0.5;
        this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      } catch { this.ctx = null; }
    }
    this.ctx?.resume().catch(() => {});
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  private out(gain: number, pan: number): GainNode | null {
    if (!this.ctx || !this.master) return null;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p).connect(this.master);
    return g;
  }

  /** Gunshot, shaped per gun. Position is optional (local player when omitted). */
  shot(gun: GunId, listener?: THREE.Camera, at?: THREE.Vector3) {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuf) return;
    const S = SHOT[gun];
    let gain = 0.55 * S.gain, pan = 0, cutoff = S.cutoff, near = 1;
    if (listener && at) {
      const rel = at.clone().applyMatrix4(listener.matrixWorldInverse);
      const dist = rel.length();
      near = 1 / (1 + dist * 0.09);
      gain = 0.5 * S.gain * near;
      pan = rel.x / (dist + 1);
      cutoff = Math.max(500, cutoff - dist * 40);
    }
    const t = ctx.currentTime;
    const o = this.out(gain, pan);
    if (!o) return;
    const jitter = 0.94 + Math.random() * 0.12;
    // crack: bright filtered noise burst
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = jitter;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(cutoff, t);
    f.frequency.exponentialRampToValueAtTime(260, t + S.decay * 0.8);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(1, t + 0.003);
    env.gain.exponentialRampToValueAtTime(0.001, t + S.decay);
    src.connect(f).connect(env).connect(o);
    src.start(t, Math.random() * 0.5);
    src.stop(t + S.decay + 0.05);
    // body: pitched thump
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(S.thump * jitter, t);
    osc.frequency.exponentialRampToValueAtTime(S.thump * 0.28, t + 0.09);
    const og = ctx.createGain();
    og.gain.setValueAtTime(S.body, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    osc.connect(og).connect(o);
    osc.start(t);
    osc.stop(t + 0.12);
    // tail: quiet low echo off the walls
    const tail = ctx.createBufferSource();
    tail.buffer = this.noiseBuf;
    const tf = ctx.createBiquadFilter();
    tf.type = 'bandpass';
    tf.frequency.value = 520;
    tf.Q.value = 0.7;
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.0001, t + 0.02);
    tg.gain.exponentialRampToValueAtTime(0.22 * (0.4 + 0.6 * (1 - near)) + 0.08, t + 0.05);
    tg.gain.exponentialRampToValueAtTime(0.001, t + 0.05 + S.tail);
    tail.connect(tf).connect(tg).connect(o);
    tail.start(t + 0.02, Math.random() * 0.5);
    tail.stop(t + 0.1 + S.tail);
  }

  private beep(freq: number, dur: number, gain: number, type: OscillatorType = 'square') {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    const o = this.out(1, 0);
    if (!o) return;
    osc.connect(g).connect(o);
    osc.start(t);
    osc.stop(t + dur + 0.01);
  }

  chargeBeep() { this.beep(2200, 0.05, 0.1, 'square'); }
  planted() { this.beep(1400, 0.1, 0.15, 'square'); setTimeout(() => this.beep(1400, 0.1, 0.15, 'square'), 160); }
  buy() { this.beep(1200, 0.05, 0.1, 'triangle'); }
  /** Low boom from filtered noise. */
  explosion() {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuf) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(900, t);
    f.frequency.exponentialRampToValueAtTime(60, t + 1.6);
    const g = this.out(1.2, 0);
    if (!g) return;
    g.gain.setValueAtTime(1.2, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.8);
    src.connect(f).connect(g);
    src.start(t);
    src.stop(t + 1.9);
  }
  /** Distance and pan from the listener (camera) to a point. */
  private place(listener?: THREE.Camera, at?: THREE.Vector3) {
    if (!listener || !at) return { near: 1, pan: 0, dist: 0 };
    const rel = at.clone().applyMatrix4(listener.matrixWorldInverse);
    const dist = rel.length();
    return { near: 1 / (1 + dist * 0.09), pan: rel.x / (dist + 1), dist };
  }

  /** Filtered noise burst: the building block for grenades, knives and fire. */
  private noise(o: { gain: number; freq: number; to?: number; q?: number; type?: BiquadFilterType; dur: number; attack?: number; delay?: number; listener?: THREE.Camera; at?: THREE.Vector3 }) {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuf) return;
    const pl = this.place(o.listener, o.at);
    const out = this.out(o.gain * pl.near, pl.pan);
    if (!out) return;
    const t = ctx.currentTime + (o.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = o.type ?? 'bandpass';
    f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(Math.max(40, o.freq - pl.dist * 30), t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
    const g = ctx.createGain();
    const a = o.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(1, t + a);
    g.gain.exponentialRampToValueAtTime(0.001, t + a + o.dur);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random() * 0.4);
    src.stop(t + a + o.dur + 0.05);
  }

  private tone(freq: number, dur: number, gain: number, to?: number, type: OscillatorType = 'sine', listener?: THREE.Camera, at?: THREE.Vector3) {
    const ctx = this.ctx;
    if (!ctx) return;
    const pl = this.place(listener, at);
    const out = this.out(gain * pl.near, pl.pan);
    if (!out) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(1, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  knifeSwing(heavy: boolean) { this.noise({ gain: heavy ? 0.5 : 0.35, freq: 2600, to: 700, q: 1.4, dur: heavy ? 0.22 : 0.14, attack: 0.03 }); }
  knifeHit(listener?: THREE.Camera, at?: THREE.Vector3) { this.noise({ gain: 0.7, freq: 900, to: 300, q: 0.8, dur: 0.12, listener, at }); this.tone(220, 0.08, 0.3, 120, 'triangle', listener, at); }
  knifeWall() { this.noise({ gain: 0.45, freq: 4200, q: 3, dur: 0.08 }); this.tone(2900, 0.1, 0.12, 2500, 'triangle'); }
  throwNade(listener?: THREE.Camera, at?: THREE.Vector3) { this.noise({ gain: 0.4, freq: 1200, to: 400, q: 0.9, dur: 0.25, attack: 0.06, listener, at }); }
  bounce(listener: THREE.Camera, at: THREE.Vector3, glass = false) { this.tone(glass ? 1700 : 1150, 0.06, 0.18, glass ? 1500 : 900, 'triangle', listener, at); }
  /** Grenade blast: sharp crack plus a long low rumble. */
  blast(listener: THREE.Camera, at: THREE.Vector3) {
    this.noise({ gain: 1.6, freq: 3000, to: 200, type: 'lowpass', q: 0.7, dur: 0.35, listener, at });
    this.noise({ gain: 1.4, freq: 500, to: 40, type: 'lowpass', q: 0.6, dur: 1.4, listener, at });
    this.tone(70, 0.6, 0.9, 35, 'sine', listener, at);
  }
  flashPop(listener: THREE.Camera, at: THREE.Vector3) {
    this.noise({ gain: 1.3, freq: 5000, to: 900, type: 'highpass', q: 0.5, dur: 0.25, listener, at });
    this.tone(1600, 0.12, 0.3, 900, 'square', listener, at);
  }
  /** Ears ringing after being flashed. */
  ring(dur: number) { if (dur > 0.4) this.tone(3600, Math.min(4, dur), 0.07, 3400, 'sine'); }
  smokePop(listener: THREE.Camera, at: THREE.Vector3) { this.noise({ gain: 0.55, freq: 3200, to: 1400, type: 'highpass', q: 0.4, dur: 2.2, attack: 0.15, listener, at }); }
  ignite(listener: THREE.Camera, at: THREE.Vector3) {
    this.tone(1900, 0.1, 0.15, 1200, 'triangle', listener, at); // glass breaks
    this.noise({ gain: 0.9, freq: 700, to: 250, type: 'lowpass', q: 0.6, dur: 0.6, attack: 0.08, listener, at });
  }
  crackle(listener: THREE.Camera, at: THREE.Vector3) { this.noise({ gain: 0.22 + Math.random() * 0.2, freq: 900 + Math.random() * 1600, q: 2, dur: 0.05 + Math.random() * 0.08, listener, at }); }
  extinguish(listener: THREE.Camera, at: THREE.Vector3) { this.noise({ gain: 0.6, freq: 2500, to: 600, type: 'highpass', q: 0.4, dur: 0.8, listener, at }); }

  hit(head: boolean) { this.beep(head ? 1800 : 1100, 0.06, 0.12, 'triangle'); }
  hurt() { this.beep(180, 0.15, 0.25, 'sawtooth'); }
  click() { this.beep(900, 0.03, 0.08); }
  reload() { this.beep(500, 0.05, 0.1); setTimeout(() => this.beep(700, 0.05, 0.1), 180); }
  roundStart() { this.beep(660, 0.12, 0.12, 'triangle'); setTimeout(() => this.beep(990, 0.18, 0.12, 'triangle'), 140); }
  roundEnd(win: boolean) {
    const notes = win ? [523, 659, 784] : [392, 330, 262];
    notes.forEach((n, i) => setTimeout(() => this.beep(n, 0.2, 0.12, 'triangle'), i * 150));
  }
}
