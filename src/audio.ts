import * as THREE from 'three';
import type { GunId } from './weapons';

export type Surface = 'sand' | 'stone' | 'wood' | 'metal' | 'water';
const _rel = new THREE.Vector3(), _lp = new THREE.Vector3(), _ap = new THREE.Vector3();

/** Guns with their own recording; the others borrow the closest one, pitched to suit. */
type Recorded = 'ak47' | 'scar' | 'm4' | 'awm' | 'mp9' | 'mp5' | 'm870' | 'glock' | 'beretta' | 'deagle';
interface Voice { rec: Recorded; rate: number; gain: number; /** Reload and handling sounds. */ hand: string; /** Low-pass (Hz) of a silenced gun. */ lp?: number }
const own = (rec: Recorded, gain: number, hand: string): Voice => ({ rec, rate: 1, gain, hand });
/** Recordings are peak-normalised, so `gain` sets how loud each gun is next to the others. */
const VOICE: Record<GunId, Voice> = {
  ak47: own('ak47', 0.95, 'rifle'), scar: own('scar', 0.9, 'rifle'), m4: own('m4', 0.85, 'ar'), awm: own('awm', 1.1, 'bolt'),
  mp9: own('mp9', 0.75, 'smg'), mp5: own('mp5', 0.72, 'smg'), m870: own('m870', 1.05, 'pump'),
  glock: own('glock', 0.72, 'pistol'), beretta: own('beretta', 0.72, 'pistol'), deagle: own('deagle', 1, 'pistol'),
  usp: { rec: 'glock', rate: 0.86, gain: 0.42, hand: 'pistol', lp: 1500 },
  p226: { rec: 'beretta', rate: 0.94, gain: 0.76, hand: 'pistol' },
  fiveseven: { rec: 'glock', rate: 1.14, gain: 0.72, hand: 'pistol' },
  cz75: { rec: 'beretta', rate: 1.1, gain: 0.72, hand: 'pistol' },
  aps: { rec: 'glock', rate: 0.93, gain: 0.78, hand: 'pistol' },
  magnum: { rec: 'deagle', rate: 0.88, gain: 1.05, hand: 'revolver' },
  uzi: { rec: 'mp9', rate: 0.92, gain: 0.8, hand: 'smg' },
  mp7: { rec: 'mp9', rate: 1.12, gain: 0.68, hand: 'smg' },
  vector: { rec: 'mp5', rate: 0.86, gain: 0.8, hand: 'smg' },
  p90: { rec: 'mp9', rate: 1.2, gain: 0.7, hand: 'smg' },
  bizon: { rec: 'mp5', rate: 1.08, gain: 0.74, hand: 'smg' },
  m1014: { rec: 'm870', rate: 1.1, gain: 1, hand: 'shells' },
  sawedoff: { rec: 'm870', rate: 0.86, gain: 1.12, hand: 'break' },
  ksg: { rec: 'm870', rate: 0.96, gain: 1.05, hand: 'pump' },
  m249: { rec: 'scar', rate: 0.93, gain: 0.98, hand: 'belt' },
  pkm: { rec: 'ak47', rate: 0.88, gain: 1, hand: 'belt' },
  galil: { rec: 'ak47', rate: 1.1, gain: 0.88, hand: 'rifle' },
  famas: { rec: 'm4', rate: 1.1, gain: 0.85, hand: 'ar' },
  hk416: { rec: 'm4', rate: 0.84, gain: 0.46, hand: 'ar', lp: 1700 },
  sg550: { rec: 'scar', rate: 1.1, gain: 0.9, hand: 'rifle' },
  aug: { rec: 'm4', rate: 0.93, gain: 0.86, hand: 'ar' },
  scout: { rec: 'awm', rate: 1.2, gain: 0.95, hand: 'bolt' },
  svd: { rec: 'scar', rate: 0.78, gain: 1.08, hand: 'rifle' },
  m110: { rec: 'm4', rate: 0.76, gain: 1.05, hand: 'ar' },
  taser: { rec: 'glock', rate: 1, gain: 0.5, hand: 'pistol' },
};

/** Per-gun shot voice: noise cutoff (Hz), crack length (s), thump pitch (Hz), loudness. */
const SHOT: Record<Recorded, { cutoff: number; decay: number; thump: number; body: number; gain: number; tail: number }> = {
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

/** Game units to metres (a soldier is 2.1 units tall), for the speed-of-sound delay. */
const UNIT_M = 0.86;

/** A placed sound: where its nodes plug in, and how far away it is. */
interface Spot { input: AudioNode; dist: number; delay: number; occluded: boolean }

/**
 * Sound: real CC0 recordings (gunshots and gun handling from the Free Firearm Sound Library,
 * footsteps, impacts and knife from Kenney) for everything that has one, WebAudio synthesis for
 * the rest. World sounds go through HRTF 3D panning, distance and wall muffling (low-pass),
 * a speed-of-sound delay and a shared town reverb.
 */
export class Sfx {
  private ctx: AudioContext | null = null;
  private bank = new Map<string, { buf: AudioBuffer; start: number }[]>();
  private bankData: Promise<{ keys: Record<string, string[]>; data: Record<string, string> } | null> | null = null;
  private rev: ConvolverNode | null = null;
  private revIn: GainNode | null = null;
  /** True when something solid stands between the two points (set by the match). */
  occluded: ((a: THREE.Vector3, b: THREE.Vector3) => boolean) | null = null;
  /** Start fetching the recordings (decoded once audio is unlocked). */
  preload() {
    this.bankData ??= fetch(new URL('sfx/bank.json', document.baseURI).href).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  }
  get loaded() { return this.bank.size > 0; }
  private async decodeBank() {
    const ctx = this.ctx;
    const j = await this.bankData;
    if (!ctx || !j) return;
    await Promise.all(Object.entries(j.keys).map(async ([key, names]) => {
      const list: { buf: AudioBuffer; start: number }[] = [];
      for (const nm of names) {
        const b64 = j.data[nm];
        if (!b64) continue;
        const bin = atob(b64), u8 = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        try {
          const buf = await ctx.decodeAudioData(u8.buffer);
          // skip any encoder padding: start just before the first loud sample
          const d = buf.getChannelData(0);
          let pk = 0;
          for (let i = 0; i < d.length; i++) pk = Math.max(pk, Math.abs(d[i]));
          let i0 = 0;
          while (i0 < d.length && Math.abs(d[i0]) < pk * 0.02) i0++;
          list.push({ buf, start: Math.max(0, i0 / buf.sampleRate - 0.002) });
        } catch { /* skip a bad file */ }
      }
      if (list.length) this.bank.set(key, list);
    }));
  }
  private pick(key: string) {
    const l = this.bank.get(key);
    return l ? l[Math.floor(Math.random() * l.length)] : null;
  }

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
        // EQ profile (CS2 has Natural and Crisp): Crisp lifts the highs where footsteps and
        // reloads live and trims the low rumble
        this.low = this.ctx.createBiquadFilter(); this.low.type = 'lowshelf'; this.low.frequency.value = 220;
        this.high = this.ctx.createBiquadFilter(); this.high.type = 'highshelf'; this.high.frequency.value = 2800;
        // a gentle limiter keeps a full firefight from clipping
        const lim = this.ctx.createDynamicsCompressor();
        lim.threshold.value = -9; lim.knee.value = 6; lim.ratio.value = 5; lim.attack.value = 0.002; lim.release.value = 0.22;
        this.master.connect(this.low).connect(this.high).connect(lim).connect(this.ctx.destination);
        this.setEq(this.eq);
        const len = this.ctx.sampleRate * 0.5;
        this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.buildReverb();
        this.preload();
        this.decodeBank();
      } catch { this.ctx = null; }
    }
    this.ctx?.resume().catch(() => {});
  }

  private low: BiquadFilterNode | null = null;
  private high: BiquadFilterNode | null = null;
  eq: 'natural' | 'crisp' = 'natural';
  ambienceLevel = 0.8;
  setEq(mode: 'natural' | 'crisp') {
    this.eq = mode;
    if (this.low && this.high) { this.low.gain.value = mode === 'crisp' ? -4 : 0; this.high.gain.value = mode === 'crisp' ? 4.5 : 0; }
  }
  setAmbience(v: number) {
    this.ambienceLevel = v;
    if (this.amb && this.ctx) this.amb.bus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1);
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  /** Town reverb: early slap-back off the house fronts, then a short bright decay. */
  private buildReverb() {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate, len = Math.floor(sr * 1.8);
    const ir = ctx.createBuffer(2, len, sr);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        // decay with the highs dying faster (simple one-pole smoothing that thickens over time)
        const n = Math.random() * 2 - 1;
        const k = Math.min(0.85, t * 0.9);
        lp = lp * k + n * (1 - k);
        d[i] = lp * Math.exp(-t * 3.6) * (t < 0.012 ? t / 0.012 : 1) * 0.5;
      }
      // a few discrete wall reflections, different per ear
      for (const [ms, g] of [[23, 0.5], [41, 0.35], [67, 0.28], [96, 0.2], [131, 0.14]] as const) {
        const at = Math.floor(((ms + (c ? 7 : 0)) / 1000) * sr);
        for (let j = 0; j < 90; j++) d[at + j] += g * (1 - j / 90) * (Math.random() * 2 - 1);
      }
    }
    this.rev = ctx.createConvolver();
    this.rev.buffer = ir;
    this.revIn = ctx.createGain();
    this.revIn.gain.value = 0.55;
    this.revIn.connect(this.rev).connect(this.master!);
  }

  /**
   * Route a sound from a point in the world to the listener: HRTF direction, distance loudness,
   * air and wall muffling, reverb send. Without a position it plays dry and centred (your own sounds).
   */
  private spot(gain: number, listener?: THREE.Camera, at?: THREE.Vector3, o: { roll?: number; send?: number; air?: number } = {}): Spot | null {
    const ctx = this.ctx;
    if (!ctx || !this.master) return null;
    const g = ctx.createGain();
    if (!listener || !at) {
      g.gain.value = gain;
      g.connect(this.master);
      if (this.revIn && o.send !== 0) { const sg = ctx.createGain(); sg.gain.value = o.send ?? 0.12; g.connect(sg).connect(this.revIn); }
      return { input: g, dist: 0, delay: 0, occluded: false };
    }
    const rel = _rel.copy(at).applyMatrix4(listener.matrixWorldInverse);
    const dist = rel.length();
    const occ = !!this.occluded && dist > 1.5 && this.occluded(_lp.setFromMatrixPosition(listener.matrixWorld), _ap.copy(at).setY(at.y + 0.6));
    g.gain.value = (gain / (1 + dist * (o.roll ?? 0.09))) * (occ ? 0.5 : 1);
    // air soaks up the highs with distance; a wall takes far more
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = occ ? Math.max(500, 1400 - dist * 12) : Math.max(1800, 20000 - dist * (o.air ?? 260));
    lp.Q.value = 0.5;
    const pan = ctx.createPanner();
    pan.panningModel = 'HRTF';
    pan.distanceModel = 'linear';
    pan.rolloffFactor = 0;
    const r = Math.max(dist, 0.5);
    pan.positionX.value = (rel.x / r) * 2; pan.positionY.value = (rel.y / r) * 2; pan.positionZ.value = (rel.z / r) * 2;
    g.connect(lp).connect(pan).connect(this.master);
    if (this.revIn) {
      const sg = ctx.createGain();
      sg.gain.value = (o.send ?? 0.18) + Math.min(0.5, dist / 60) + (occ ? 0.25 : 0);
      lp.connect(sg).connect(this.revIn);
    }
    return { input: g, dist, delay: (dist * UNIT_M) / 343, occluded: occ };
  }

  /** Play one recording through a spot. Returns its gain node (for ducking) or null. */
  private play(key: string, gain: number, listener?: THREE.Camera, at?: THREE.Vector3, o: { rate?: number; delay?: number; roll?: number; send?: number; air?: number; lp?: number } = {}) {
    const ctx = this.ctx;
    const take = this.pick(key);
    if (!ctx || !take) return null;
    const sp = this.spot(gain, listener, at, o);
    if (!sp) return null;
    const src = ctx.createBufferSource();
    src.buffer = take.buf;
    src.playbackRate.value = o.rate ?? 0.96 + Math.random() * 0.08;
    const v = ctx.createGain();
    if (o.lp) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = o.lp; f.Q.value = 0.4;
      src.connect(f).connect(v).connect(sp.input);
    } else src.connect(v).connect(sp.input);
    src.start(ctx.currentTime + (o.delay ?? 0) + sp.delay, take.start);
    return v;
  }
  /** Last shot voice per shooter key, so a burst's tails don't pile into mush. */
  private lastShot = new Map<string, { v: GainNode; t: number }>();

  private out(gain: number, pan: number): GainNode | null {
    if (!this.ctx || !this.master) return null;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p).connect(this.master);
    return g;
  }

  /**
   * Gunshot: a real recording of a similar gun. Close shots use the near recording, far ones the
   * mid-distance one (duller, more echo), crossfaded by distance and delayed by the speed of sound.
   */
  shot(gun: GunId, listener?: THREE.Camera, at?: THREE.Vector3, who = 'me') {
    if (gun === 'taser') { this.zap(listener, at); return; }
    const ctx = this.ctx, V = VOICE[gun], rec = V.rec;
    if (ctx && this.bank.has(rec + '.near')) {
      const base = 1.05 * V.gain, rate = V.rate * (0.98 + Math.random() * 0.04), lp = V.lp;
      const key = who + gun;
      const prev = this.lastShot.get(key);
      // the next shot of a burst cuts the last one's tail down
      if (prev && ctx.currentTime - prev.t < 0.25) {
        prev.v.gain.setTargetAtTime(0.25, ctx.currentTime + 0.05, 0.04);
      }
      let v: GainNode | null;
      if (!listener || !at) v = this.play(rec + '.near', base, undefined, undefined, { send: 0.1, rate, lp });
      else {
        const d = _rel.copy(at).applyMatrix4(listener.matrixWorldInverse).length();
        const far = THREE.MathUtils.smoothstep(d, 10, 34);
        const o = { roll: lp ? 0.12 : 0.04, air: 150, send: lp ? 0.1 : 0.2, rate, lp };
        v = far < 1 ? this.play(rec + '.near', base * (1 - far), listener, at, o) : null;
        const vf = far > 0 ? this.play(rec + '.far', base * 1.4 * far, listener, at, o) : null;
        v ??= vf;
      }
      if (v) this.lastShot.set(key, { v, t: ctx.currentTime });
      // bolt and pump guns cycle after each shot
      const h = V.hand;
      if (h === 'bolt') { this.play('bolt.back', 0.5, listener, at, { delay: 0.5 }); this.play('bolt.fwd', 0.5, listener, at, { delay: 0.85 }); }
      if (h === 'pump') this.play('pump.cycle', 0.55, listener, at, { delay: 0.32 });
      return;
    }
    this.synthShot(rec, listener, at);
  }

  /** The taser: a sharp snap, then half a second of crackle. */
  private zap(listener?: THREE.Camera, at?: THREE.Vector3) {
    const ctx = this.ctx;
    const sp = this.spot(0.5, listener, at, { roll: 0.14, send: 0.1 });
    if (!ctx || !sp || !this.noiseBuf) return;
    const t = ctx.currentTime + sp.delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 3400; f.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(1.6, t);
    g.gain.exponentialRampToValueAtTime(0.3, t + 0.05);
    // crackle: the discharge ticks about 40 times a second, unevenly
    for (let k = 0; k < 20; k++) {
      const u = t + 0.05 + k * 0.026 + Math.random() * 0.008;
      g.gain.setValueAtTime(0.7 * (1 - k / 24), u);
      g.gain.exponentialRampToValueAtTime(0.02, u + 0.014);
    }
    src.connect(f).connect(g).connect(sp.input);
    src.start(t, Math.random() * 0.3);
    src.stop(t + 0.62);
  }

  /** Reload: mag out, mag in, bolt or slide, timed across the reload (positional for others). */
  reload(gun?: GunId, dur = 2.4, listener?: THREE.Camera, at?: THREE.Vector3) {
    if (!gun || !this.loaded) { this.beep(500, 0.05, 0.1); setTimeout(() => this.beep(700, 0.05, 0.1), 180); return; }
    const h = VOICE[gun].hand;
    const g = at ? 0.9 : 0.55;
    const o = (t: number) => ({ delay: t * dur, send: 0.08, roll: 0.12 });
    const seq: [string, number][] =
      h === 'rifle' ? [['rifle.magout', 0.2], ['rifle.magin', 0.55], ['rifle.boltback', 0.76], ['rifle.boltfwd', 0.84]]
      : h === 'ar' ? [['ar.magout', 0.2], ['ar.magin', 0.55], ['ar.drop', 0.82]]
      : h === 'smg' ? [['smg.magout', 0.18], ['smg.magin', 0.55], ['smg.bolt', 0.8]]
      : h === 'pistol' ? [['pistol.magout', 0.15], ['pistol.magin', 0.55], ['pistol.slide', 0.8]]
      : h === 'belt' ? [['rifle.boltback', 0.08], ['rifle.magout', 0.24], ['rifle.magin', 0.58], ['ar.drop', 0.74], ['rifle.boltfwd', 0.86]]
      : h === 'revolver' ? [['pistol.magout', 0.12], ['pump.shell', 0.35], ['pump.shell', 0.5], ['pistol.magin', 0.62], ['pistol.slide', 0.84]]
      : h === 'break' ? [['pistol.magout', 0.08], ['pump.shell', 0.32], ['pump.shell', 0.56], ['pistol.magin', 0.84]]
      : h === 'shells' ? [['pump.shell', 0.12], ['pump.shell', 0.3], ['pump.shell', 0.48], ['pump.shell', 0.66], ['rifle.boltfwd', 0.86]]
      : h === 'bolt' ? [['bolt.back', 0.08], ['rifle.magout', 0.25], ['rifle.magin', 0.6], ['bolt.fwd', 0.86]]
      : [['pump.shell', 0.12], ['pump.shell', 0.3], ['pump.shell', 0.48], ['pump.shell', 0.66], ['pump.cycle', 0.84]];
    for (const [k, t] of seq) this.play(k, g, listener, at, o(t));
  }

  /** Synthesised gunshot, used until the recordings have loaded. */
  private synthShot(gun: Recorded, listener?: THREE.Camera, at?: THREE.Vector3) {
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
  /** Someone starts on the wires. */
  defusing() { this.beep(900, 0.06, 0.12, 'square'); setTimeout(() => this.beep(1250, 0.06, 0.12, 'square'), 110); setTimeout(() => this.beep(900, 0.06, 0.12, 'square'), 220); }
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
    const sp = this.spot(o.gain, o.listener, o.at);
    if (!sp) return;
    const out = sp.input;
    const t = ctx.currentTime + (o.delay ?? 0) + sp.delay;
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

  private tone(freq: number, dur: number, gain: number, to?: number, type: OscillatorType = 'sine', listener?: THREE.Camera, at?: THREE.Vector3, delay = 0) {
    const ctx = this.ctx;
    if (!ctx) return;
    const sp = this.spot(gain, listener, at);
    if (!sp) return;
    const out = sp.input;
    const t = ctx.currentTime + delay + sp.delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(1, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  knifeDraw() { this.play('knife.draw', 0.35, undefined, undefined, { send: 0.05 }); }
  knifeSwing(heavy: boolean) { if (this.play('swing', heavy ? 0.5 : 0.35, undefined, undefined, { send: 0.04, rate: heavy ? 0.85 : 1.05 })) return; this.noise({ gain: heavy ? 0.5 : 0.35, freq: 2600, to: 700, q: 1.4, dur: heavy ? 0.22 : 0.14, attack: 0.03 }); }
  knifeHit(listener?: THREE.Camera, at?: THREE.Vector3) { if (this.play('knife.slice', 0.8, listener, at)) { this.play('hit.body', 0.6, listener, at); return; } this.noise({ gain: 0.7, freq: 900, to: 300, q: 0.8, dur: 0.12, listener, at }); this.tone(220, 0.08, 0.3, 120, 'triangle', listener, at); }
  knifeWall() { if (this.play('hit.metalLight', 0.5, undefined, undefined, { rate: 1.3 })) return; this.noise({ gain: 0.45, freq: 4200, q: 3, dur: 0.08 }); this.tone(2900, 0.1, 0.12, 2500, 'triangle'); }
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

  // ---------------------------------------------------------------- world sounds

  /** One footstep. Surfaces sound different; your own steps are quieter than enemies'. */
  step(surface: Surface, listener?: THREE.Camera, at?: THREE.Vector3, loud = 1) {
    const self = !at;
    const key = surface === 'metal' ? 'hit.metalLight' : 'step.' + surface;
    if (this.bank.has(key)) {
      // others' steps are loud on purpose: hearing where enemies walk is part of the game
      const g = (self ? 0.32 : 1.3) * loud * (0.85 + Math.random() * 0.3) * (surface === 'metal' ? 0.5 : 1);
      this.play(key, g, listener, at, { roll: 0.11, send: self ? 0.04 : 0.12, rate: 0.9 + Math.random() * 0.2 });
      if (Math.random() < 0.35) this.play('cloth', g * 0.25, listener, at, { roll: 0.14, send: 0 });
      return;
    }
    const g = (self ? 0.16 : 0.75) * loud * (0.85 + Math.random() * 0.3);
    const j = 0.9 + Math.random() * 0.2;
    if (surface === 'water') { // a slosh, then drops falling back
      this.noise({ gain: g * 1.1, freq: 700 * j, to: 1700, q: 0.8, dur: 0.16, attack: 0.03, listener, at });
      this.noise({ gain: g * 0.5, freq: 2600 * j, q: 1.6, dur: 0.2, attack: 0.07, listener, at });
    } else if (surface === 'sand') {
      this.noise({ gain: g * 0.9, freq: 2300 * j, q: 0.7, dur: 0.07, attack: 0.012, listener, at });
      this.noise({ gain: g * 0.7, freq: 380 * j, type: 'lowpass', q: 0.6, dur: 0.05, listener, at });
    } else if (surface === 'stone') {
      this.tone(150 * j, 0.05, g * 0.9, 80, 'triangle', listener, at);
      this.noise({ gain: g * 0.6, freq: 1700 * j, q: 1.4, dur: 0.035, listener, at });
    } else if (surface === 'wood') {
      this.tone(190 * j, 0.09, g * 1.1, 120, 'triangle', listener, at);
      this.noise({ gain: g * 0.6, freq: 650 * j, q: 2.2, dur: 0.07, listener, at });
    } else {
      this.tone(380 * j, 0.22, g * 0.5, 360, 'triangle', listener, at);
      this.tone(970 * j, 0.16, g * 0.25, 940, 'sine', listener, at);
      this.noise({ gain: g * 0.6, freq: 3000, type: 'highpass', q: 0.7, dur: 0.04, listener, at });
    }
  }
  /** Landing from a jump: a heavier step. */
  land(surface: Surface, listener?: THREE.Camera, at?: THREE.Vector3) {
    this.step(surface, listener, at, 1.8);
    this.noise({ gain: at ? 0.5 : 0.18, freq: 260, type: 'lowpass', q: 0.7, dur: 0.12, listener, at });
  }
  /** A bullet hitting the world: stone, wood, metal or glass. */
  impact(kind: 'stone' | 'wood' | 'metal' | 'glass' | 'sand', listener: THREE.Camera, at: THREE.Vector3) {
    const key = kind === 'sand' ? 'hit.stone' : 'hit.' + kind;
    this.play(key, kind === 'sand' ? 0.25 : 0.45, listener, at, { roll: 0.13, rate: 1.1 + Math.random() * 0.25, send: 0.1 });
  }
  /** Spent brass on the floor. */
  tink(listener?: THREE.Camera, at?: THREE.Vector3) {
    const f = 3800 + Math.random() * 1500;
    this.tone(f, 0.12, 0.05, f * 0.98, 'sine', listener, at);
    this.tone(f * 1.52, 0.07, 0.03, undefined, 'sine', listener, at);
  }
  /** A bottle shot: a burst of high glassy partials. */
  glass(listener: THREE.Camera, at: THREE.Vector3) {
    this.noise({ gain: 0.55, freq: 4500, type: 'highpass', q: 0.6, dur: 0.18, listener, at });
    for (let i = 0; i < 6; i++) this.tone(2400 + Math.random() * 4200, 0.08 + Math.random() * 0.2, 0.08, undefined, 'sine', listener, at, Math.random() * 0.12);
  }
  /** A clay jug shot: a dull crunch. */
  clay(listener: THREE.Camera, at: THREE.Vector3) {
    this.noise({ gain: 0.8, freq: 900, to: 300, q: 0.9, dur: 0.14, listener, at });
    this.tone(520, 0.06, 0.2, 300, 'triangle', listener, at);
    this.noise({ gain: 0.3, freq: 2600, q: 1.2, dur: 0.1, delay: 0.05, listener, at });
  }
  /** A tin can hit or bouncing. */
  can(listener: THREE.Camera, at: THREE.Vector3, k = 1) {
    this.tone(1250 + Math.random() * 300, 0.18, 0.16 * k, 1150, 'triangle', listener, at);
    this.tone(2900 + Math.random() * 400, 0.1, 0.08 * k, undefined, 'sine', listener, at);
  }

  // ------------------------------------------------------------------- ambience

  private amb: { bus: GainNode; wind: GainNode; whistle: GainNode; whistleF: BiquadFilterNode; water: GainNode; waterPan: StereoPannerNode; fountain: GainNode; fountainPan: StereoPannerNode; srcs: AudioBufferSourceNode[] } | null = null;
  private longNoise: AudioBuffer | null = null;

  /** Start the looping bed: wind, plus sea and fountain on the harbour map. Quiet by design. */
  startAmbience() {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    this.stopAmbience();
    if (!this.longNoise) {
      // 4 s of brown-ish noise: long enough that the loop never sounds like a loop
      const len = ctx.sampleRate * 4;
      this.longNoise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.longNoise.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) { last = last * 0.96 + (Math.random() * 2 - 1) * 0.3; d[i] = last; }
      // fade the seam
      for (let i = 0; i < 2000; i++) { const k = i / 2000; d[i] *= k; d[len - 1 - i] *= k; }
    }
    const bus = ctx.createGain();
    bus.gain.value = 0;
    bus.gain.setTargetAtTime(this.ambienceLevel, ctx.currentTime, 1.5);
    bus.connect(this.master);
    const srcs: AudioBufferSourceNode[] = [];
    const loop = (rate: number) => {
      const s = ctx.createBufferSource();
      s.buffer = this.longNoise;
      s.loop = true;
      s.playbackRate.value = rate;
      s.start(ctx.currentTime, Math.random() * 3.5);
      srcs.push(s);
      return s;
    };
    const filt = (type: BiquadFilterType, f: number, q: number) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const gain = (v: number) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    // wind: low rumble plus a thin whistle that rises in gusts
    const wind = gain(0);
    loop(1).connect(filt('lowpass', 420, 0.5)).connect(wind).connect(bus);
    const whistleF = filt('bandpass', 900, 6);
    const whistle = gain(0);
    loop(1.7).connect(whistleF).connect(whistle).connect(bus);
    // sea and fountain (left silent on maps without them)
    const waterPan = ctx.createStereoPanner();
    const water = gain(0);
    loop(0.8).connect(filt('lowpass', 650, 0.7)).connect(water).connect(waterPan).connect(bus);
    const fountainPan = ctx.createStereoPanner();
    const fountain = gain(0);
    loop(2.4).connect(filt('bandpass', 2400, 0.5)).connect(fountain).connect(fountainPan).connect(bus);
    this.amb = { bus, wind, whistle, whistleF, water, waterPan, fountain, fountainPan, srcs };
  }

  stopAmbience() {
    const a = this.amb;
    if (!a || !this.ctx) return;
    const t = this.ctx.currentTime;
    a.bus.gain.setTargetAtTime(0, t, 0.3);
    for (const s of a.srcs) s.stop(t + 1.5);
    setTimeout(() => a.bus.disconnect(), 1600);
    this.amb = null;
  }

  /** Per-frame mix of the bed. Levels are 0..1; pans -1..1. */
  ambience(wind: number, water: number, waterPan: number, fountain: number, fountainPan: number) {
    const a = this.amb;
    if (!a || !this.ctx) return;
    const t = this.ctx.currentTime;
    a.wind.gain.setTargetAtTime(0.05 + wind * 0.2, t, 0.3);
    a.whistle.gain.setTargetAtTime(Math.max(0, wind - 0.45) * 0.05, t, 0.4);
    a.whistleF.frequency.setTargetAtTime(700 + wind * 700, t, 0.5);
    a.water.gain.setTargetAtTime(water * 0.5, t, 0.3);
    a.waterPan.pan.setTargetAtTime(waterPan, t, 0.1);
    a.fountain.gain.setTargetAtTime(fountain * 0.14, t, 0.2);
    a.fountainPan.pan.setTargetAtTime(fountainPan, t, 0.1);
  }

  /** A ship's horn far out at sea: two low reedy notes that swell and hold. */
  horn(listener: THREE.Camera, at: THREE.Vector3) {
    const ctx = this.ctx;
    if (!ctx) return;
    const pl = this.place(listener, at);
    const out = this.out(0.5 * Math.max(0.25, pl.near), pl.pan);
    if (!out) return;
    const t = ctx.currentTime;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 380; f.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.5);
    g.gain.setValueAtTime(0.35, t + 2.2);
    g.gain.exponentialRampToValueAtTime(0.001, t + 3.4);
    f.connect(g).connect(out);
    for (const hz of [92, 138.5]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = hz;
      o.connect(f);
      o.start(t);
      o.stop(t + 3.5);
    }
  }
  /** A small songbird phrase: a few quick chirps. */
  chirp(listener: THREE.Camera, at: THREE.Vector3) {
    const base = 2800 + Math.random() * 1800, n = 2 + Math.floor(Math.random() * 5), gap = 0.06 + Math.random() * 0.06;
    for (let i = 0; i < n; i++) {
      const f = base * (0.9 + Math.random() * 0.25);
      this.tone(f, 0.05, 0.06, f * (Math.random() < 0.5 ? 1.35 : 0.75), 'sine', listener, at, i * gap);
    }
  }
  /** Pigeon coo. */
  coo(listener: THREE.Camera, at: THREE.Vector3) {
    this.tone(420, 0.35, 0.12, 330, 'sine', listener, at);
    this.tone(390, 0.4, 0.1, 300, 'sine', listener, at, 0.42);
  }
  /** Wings clapping as a flock takes off. */
  flutter(listener: THREE.Camera, at: THREE.Vector3, birds: number) {
    const n = 6 + Math.min(10, birds * 2);
    for (let i = 0; i < n; i++) this.noise({ gain: 0.35 * (1 - i / n) + 0.08, freq: 900 + Math.random() * 900, q: 1.1, dur: 0.035, delay: i * (0.055 + Math.random() * 0.03), listener, at });
  }
  /** Gull cry: a nasal falling call, two or three times. */
  gull(listener: THREE.Camera, at: THREE.Vector3) {
    const n = 2 + Math.floor(Math.random() * 3), f = 1300 + Math.random() * 300;
    for (let i = 0; i < n; i++) {
      this.tone(f, 0.22, 0.07, f * 0.62, 'sawtooth', listener, at, i * 0.28);
      this.tone(f * 2, 0.18, 0.03, f * 1.3, 'sine', listener, at, i * 0.28);
    }
  }
  /** Distant church-style bell: inharmonic partials, long decay. */
  bell(listener: THREE.Camera, at: THREE.Vector3, strikes = 3) {
    const f = 196;
    for (let s = 0; s < strikes; s++) for (const [m, g] of [[0.5, 0.1], [1, 0.12], [1.19, 0.06], [1.5, 0.05], [2, 0.05], [2.74, 0.03]] as const) {
      this.tone(f * m, 3.2, g, undefined, 'sine', listener, at, s * 1.9);
    }
  }

  /** You hit someone: a helmet ping for a headshot, a dull thud for the body. */
  hit(head: boolean) {
    if (this.play(head ? 'helmet' : 'hit.body', head ? 0.55 : 0.4, undefined, undefined, { send: 0.03, rate: head ? 1.15 : 1 })) return;
    this.beep(head ? 1800 : 1100, 0.06, 0.12, 'triangle');
  }
  /**
   * You got a kill: a low thump under a bright two-note ping, a hair after the shot so the gun
   * doesn't bury it. Kills in quick succession climb in pitch; headshots ring longer.
   */
  kill(head: boolean, combo: number, vol: number) {
    if (vol <= 0) return;
    const f = 784 * 2 ** ([0, 2, 4, 7, 9, 12][Math.min(5, combo)] / 12), d = 0.045;
    this.tone(180, 0.2, 0.36 * vol, 48, 'sine', undefined, undefined, d);
    this.noise({ gain: 0.2 * vol, freq: 3600, q: 0.7, dur: 0.03, attack: 0.001, delay: d });
    this.tone(f, 0.2, 0.15 * vol, undefined, 'triangle', undefined, undefined, d);
    this.tone(f * 1.5, 0.32, 0.13 * vol, undefined, 'triangle', undefined, undefined, d + 0.07);
    if (head) for (const [m, g] of [[2, 0.09], [2.76, 0.06], [4.07, 0.03]] as const) this.tone(f * m, 0.5, g * vol, undefined, 'sine', undefined, undefined, d + 0.07);
  }
  /** You got hit. */
  hurt() { if (this.play('hit.punch', 0.55, undefined, undefined, { send: 0, rate: 0.8 })) return; this.beep(180, 0.15, 0.25, 'sawtooth'); }
  /** Empty gun: the trigger clicks. */
  click() { if (this.play('dry', 0.6, undefined, undefined, { send: 0 })) return; this.beep(900, 0.03, 0.08); }
  /** Case reel: a tick as each item passes the marker, and a chime for what you got. */
  reelTick() { this.beep(2400, 0.015, 0.05, 'square'); }
  reveal(level: number) { [0, 1, 2].slice(0, 1 + Math.min(2, level)).forEach((k) => setTimeout(() => this.beep(660 * Math.pow(1.26, k + level), 0.18, 0.12, 'triangle'), k * 110)); }
  roundStart() { this.beep(660, 0.12, 0.12, 'triangle'); setTimeout(() => this.beep(990, 0.18, 0.12, 'triangle'), 140); }
  roundEnd(win: boolean) {
    const notes = win ? [523, 659, 784] : [392, 330, 262];
    notes.forEach((n, i) => setTimeout(() => this.beep(n, 0.2, 0.12, 'triangle'), i * 150));
  }
}
