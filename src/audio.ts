import * as THREE from 'three';
import type { GunId } from './weapons';

/** Per-gun shot voice: noise cutoff (Hz), crack length (s), thump pitch (Hz), loudness. */
const SHOT: Record<GunId, { cutoff: number; decay: number; thump: number; body: number; gain: number; tail: number }> = {
  ak47: { cutoff: 2400, decay: 0.2, thump: 120, body: 0.9, gain: 1.05, tail: 0.45 },
  scar: { cutoff: 3000, decay: 0.17, thump: 150, body: 0.75, gain: 0.95, tail: 0.4 },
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
