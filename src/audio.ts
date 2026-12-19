import * as THREE from 'three';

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

  /** Gunshot. kind: rifle | pistol. Position is optional (local player when omitted). */
  shot(kind: 'rifle' | 'pistol', listener?: THREE.Camera, at?: THREE.Vector3) {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuf) return;
    let gain = 0.55, pan = 0, cutoff = kind === 'rifle' ? 2600 : 3400;
    if (listener && at) {
      const rel = at.clone().applyMatrix4(listener.matrixWorldInverse);
      const dist = rel.length();
      gain = 0.5 / (1 + dist * 0.09);
      pan = rel.x / (dist + 1);
      cutoff = Math.max(500, cutoff - dist * 40);
    }
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(cutoff, t);
    f.frequency.exponentialRampToValueAtTime(300, t + 0.18);
    const env = ctx.createGain();
    env.gain.setValueAtTime(1, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + (kind === 'rifle' ? 0.22 : 0.16));
    const o = this.out(gain, pan);
    if (!o) return;
    src.connect(f).connect(env).connect(o);
    src.start(t);
    src.stop(t + 0.3);
    // low thump
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(40, t + 0.1);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.8, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(og).connect(o);
    osc.start(t);
    osc.stop(t + 0.13);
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
