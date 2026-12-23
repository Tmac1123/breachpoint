import * as THREE from 'three';
import type { Agent, Team } from './agent';
import { angleDiff, Bot, type DifficultyId } from './bot';
import { buy, sell, NADES, type ItemId, type NadeId } from './economy';
import type { Input } from './input';
import { FREEZE_TIME, type KillFlags, type Match } from './match';
import { SITES } from './map';
import type { NetClient, NetHost, Msg } from './net';
import type { ModeId } from './settings';
import { GUNS, type GunId, type WeaponId } from './weapons';
import { STARTERS } from './loadout';

/**
 * Multiplayer match sync. The host's browser runs the real match (rounds, money, damage, bots);
 * friends send where they are and what they hit, and get back 20 snapshots a second.
 * Each friend moves and aims on their own screen with no delay, and their own hits count
 * ("favour the shooter"), which feels right between friends on ordinary connections.
 */

/** Bumped when the messages change, so mismatched builds refuse to play together. */
export const MP_VERSION = 7;
export const MP_MODES: ModeId[] = ['classic', 'wingman', 'deathmatch'];

export interface RosterEntry { nid: number; name: string; team: Team; bot: boolean; peer?: string; agent?: string }
export interface MpSetup {
  role: 'host' | 'client';
  you: number;
  roster: RosterEntry[];
  mode: ModeId;
  map: string;
  difficulty: DifficultyId;
  /** Counts the side changes: each half is a new match object, and late messages from the last one are ignored. */
  epoch?: number;
  host?: NetHost;
  client?: NetClient;
}

const GUN_IDS = Object.keys(GUNS) as GunId[];
const STATES = ['freeze', 'live', 'end', 'over'] as const;
const CSTATES = ['carried', 'dropped', 'planted', 'defused', 'exploded'] as const;
const SLOTS: WeaponId[] = ['pistol', 'rifle', 'taser'];
const HANDS = ['gun', 'knife', 'nade'] as const;
const SNAP_HZ = 20;
const SEND_HZ = 30;
const now = () => performance.now() / 1000;
const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

interface Sample { t: number; x: number; y: number; z: number; yaw: number; pitch: number; crouch: number; vx: number; vy: number; vz: number; g: boolean }

/**
 * Turns the sender's clock into ours. Updates leave at an even pace but arrive bunched up (wifi,
 * a relay server), so stamping them on arrival made friends stutter. The quickest recent trip
 * tells the clock difference; how much the others lag behind it is the jitter, and people are
 * drawn just far enough in the past to hide it: about 70 ms on a good link, up to 250 on a bad one.
 */
export class Playout {
  private trips: number[] = [];
  private gaps: number[] = [];
  private lastSent = 0;
  private offset = 0;
  delay = 0.1;

  /** An update stamped `sent` (sender's clock, seconds) just arrived. */
  got(sent: number, at = now()) {
    const trip = at - sent;
    // a jump in either clock (sleep, the sender reloaded): start over
    if (this.trips.length && Math.abs(trip - this.offset) > 5) { this.trips.length = 0; this.gaps.length = 0; this.lastSent = 0; }
    const fresh = !this.trips.length;
    this.trips.push(trip);
    if (this.trips.length > 80) this.trips.shift();
    if (this.lastSent && sent > this.lastSent) { this.gaps.push(sent - this.lastSent); if (this.gaps.length > 40) this.gaps.shift(); }
    this.lastSent = Math.max(this.lastSent, sent);
    const best = Math.min(...this.trips);
    this.offset = fresh ? best : this.offset + (best - this.offset) * 0.1;
    const pick = (a: number[], q: number) => a.length ? a.slice().sort((x, y) => x - y)[Math.floor((a.length - 1) * q)] : 0;
    const want = Math.min(0.25, Math.max(0.06, pick(this.gaps, 0.8) * 1.3 + (pick(this.trips, 0.92) - best)));
    // grow quickly when the link gets worse, shrink slowly: the change itself must not show
    this.delay += (want - this.delay) * (want > this.delay ? 0.12 : 0.015);
  }
  /** The moment to draw, on the sender's clock. */
  time() { return now() - this.offset - this.delay; }
}

/** Moves a body along the positions the network reports, a little in the past, blending between them. */
export class Puppet {
  private buf: Sample[] = [];
  reloading = false;
  constructor(readonly clock = new Playout()) {}

  push(s: Sample) {
    const last = this.buf[this.buf.length - 1];
    if (last && s.t <= last.t) return;
    this.buf.push(s);
    if (this.buf.length > 40) this.buf.shift();
  }

  clear() { this.buf.length = 0; }

  step(b: Bot) {
    const B = this.buf;
    b.weapon.reloading = this.reloading ? 1 : 0;
    if (!B.length) return;
    const t = this.clock.time();
    while (B.length > 2 && B[1].t <= t) B.shift();
    const s0 = B[0], s1 = B[1] ?? B[0];
    let x: number, y: number, z: number, yaw: number, pitch: number, crouch: number;
    if (t >= s1.t || s1 === s0) {
      // ran out of updates: carry on along the last velocity for a moment, then wait
      const e = Math.min(Math.max(0, t - s1.t), 0.15);
      x = s1.x + s1.vx * e; y = s1.y; z = s1.z + s1.vz * e;
      yaw = s1.yaw; pitch = s1.pitch; crouch = s1.crouch;
    } else {
      const h = s1.t - s0.t, u = Math.max(0, (t - s0.t) / h);
      // follow the reported speeds too (a curve, not straight hops), so strafes and stops look round;
      // straight lines after a gap or a teleport, where the curve could swing wide
      const curve = h < 0.2 && Math.hypot(s1.x - s0.x, s1.z - s0.z) < 2.5;
      const u2 = u * u, u3 = u2 * u;
      const mix = (a: number, b: number, va: number, vb: number) => curve
        ? (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * h * va + (3 * u2 - 2 * u3) * b + (u3 - u2) * h * vb
        : a + (b - a) * u;
      x = mix(s0.x, s1.x, s0.vx, s1.vx); y = s0.y + (s1.y - s0.y) * u; z = mix(s0.z, s1.z, s0.vz, s1.vz);
      b.vel.set(s0.vx + (s1.vx - s0.vx) * u, s1.vy, s0.vz + (s1.vz - s0.vz) * u);
      yaw = s0.yaw + angleDiff(s1.yaw, s0.yaw) * u;
      pitch = s0.pitch + (s1.pitch - s0.pitch) * u;
      crouch = s0.crouch + (s1.crouch - s0.crouch) * u;
    }
    b.pos.set(x, y, z);
    b.yaw = yaw; b.pitch = pitch; b.crouch = crouch;
    if (t >= s1.t || s1 === s0) {
      const live = t - s1.t < 0.25; // no news for a while: stand still rather than run on the spot
      b.vel.set(live ? s1.vx : 0, live ? s1.vy : 0, live ? s1.vz : 0);
    }
    b.grounded = s1.g;
  }
}

/** The network side of one match, on the host or on a friend's machine. */
export class NetSync {
  readonly isClient: boolean;
  private epoch: number;
  private host: NetHost | null;
  private client: NetClient | null;
  private byNid = new Map<number, Agent>();
  private sendAcc = 0;
  private statAcc = 0;
  /** Friend: everyone else's positions come from the host, on the host's clock. */
  readonly hostClock = new Playout();
  private snapK = 0;
  private lastK = -1;
  /** Friend: seconds to keep our own guesses about money and gear after buying or throwing. */
  private lockLoadout = 0;
  private mySeq = -1;
  private deadFor = 0;
  private started = false;
  /** Host: friends whose game has finished loading, and when we started waiting. */
  private ready = new Set<string>();
  private waitT = 0;
  /** Host: where each friend's body was put on its last respawn (x, z, yaw). */
  private spawnAt = new Map<Bot, [number, number, number]>();

  constructor(private m: Match, public setup: MpSetup) {
    this.isClient = setup.role === 'client';
    this.epoch = setup.epoch ?? 0;
    for (const b of m.bots) b.spawnSeq = this.epoch * 1000;
    this.host = setup.host ?? null;
    this.client = setup.client ?? null;
    for (const a of m.agents) this.byNid.set(a.nid, a);
    if (this.isClient) for (const b of m.bots) b.puppet = new Puppet(this.hostClock);
  }

  private agent(nid: number) { return this.byNid.get(nid) ?? null; }
  private puppets() { return this.m.bots.filter((b) => b.peer); }
  private byPeer(id: string) { return this.m.bots.find((b) => b.peer === id) ?? null; }

  // ------------------------------------------------------------------ hooks from the match

  /** A shot from someone on this machine (the host's own player and bots, or a friend's own player). */
  shot(a: Agent, o: THREE.Vector3, ends: number[]) {
    const e = ends.map(r2);
    const oo = [r2(o.x), r2(o.y), r2(o.z)];
    if (this.isClient) { if (a.isPlayer) this.client!.send({ t: 'sh', o: oo, e }, true); }
    else if (!(a as Bot).puppet) this.host!.broadcast({ t: 'sh', n: a.nid, o: oo, e }, true);
  }

  /** Friend: our bullet hit someone. The host applies the damage; we show the hit marker now. */
  hit(victim: Agent, amount: number, head: boolean, weapon: string, legs = 0) {
    const p = this.m.player;
    this.client!.send({ t: 'hit', v: victim.nid, d: Math.round(amount * 10) / 10, h: head ? 1 : 0, w: weapon, l: Math.round(legs * 10) / 10 });
    const pen = penFor(weapon);
    const covered = Math.max(0, amount - legs);
    const armorCut = victim.armor > 0 && (!head || victim.helmet) ? covered * pen + legs : amount;
    const dealt = Math.min(Math.max(0, victim.health), armorCut);
    // the kill effect waits for the host to say they died, so it never shows for someone who lived
    this.m.hud.hit(head, this.m.settings.killFx === 'off' && victim.health - dealt <= 0);
    this.m.sfx.hit(head);
    const r = p.roundDmg.get(victim) ?? { dmg: 0, hits: 0 };
    r.dmg += dealt; r.hits++;
    p.roundDmg.set(victim, r);
  }

  /** Host: a friend took damage (for their hurt indicator and damage report). */
  hurt(to: Bot, from: Agent, dealt: number) {
    this.host?.send(to.peer, { t: 'hurt', f: from.nid, d: Math.round(dealt) });
  }

  killed(from: Agent, to: Agent, weapon: string, f: KillFlags) {
    if (!this.host) return;
    const bits = (f.head ? 1 : 0) | (f.blind ? 2 : 0) | (f.smoke ? 4 : 0) | (f.noscope ? 8 : 0) | (f.air ? 16 : 0) | (f.flashAssist ? 32 : 0) | (f.wall ? 64 : 0);
    this.host.broadcast({ t: 'kill', k: from.nid, v: to.nid, w: weapon, f: bits, as: f.assister?.nid ?? -1 });
  }

  roundStarted() {
    if (!this.host) return;
    for (const b of this.puppets()) this.respawned(b);
    this.host.broadcast({ t: 'round', n: this.m.round });
  }

  respawned(b: Bot) {
    if (!b.peer) return;
    b.spawnSeq++;
    (b.puppet as Puppet).clear();
    this.spawnAt.set(b, [r2(b.pos.x), r2(b.pos.z), r3(b.yaw)]);
  }

  roundEnded(winner: Team, reason: string, mvp: Agent | null, why: string) {
    this.host?.broadcast({ t: 'end', w: winner, r: reason, mvp: mvp?.nid ?? -1, why, sc: [this.m.score.attack, this.m.score.defend] });
  }

  matchOver(reason: string) {
    if (!this.host) return;
    this.sendStats();
    const m = this.m, draw = m.result.draw ? 1 : 0;
    const key = (a: Agent) => a.score;
    const best = m.agents.reduce((x, a) => (key(a) > key(x) ? a : x), m.agents[0]);
    for (const b of this.puppets()) {
      const won = m.mode.respawn ? key(b) >= key(best) : m.score[b.team] > m.score[b.team === 'attack' ? 'defend' : 'attack'];
      this.host.send(b.peer, { t: 'over', won, r: reason, dr: draw });
    }
  }

  chat(a: Agent, text: string) { this.host?.broadcast({ t: 'chat', n: a.nid, x: text }); }

  swing(a: Agent, heavy: boolean, hit: boolean) {
    if (this.isClient) { if (a.isPlayer) this.client!.send({ t: 'kn', hv: heavy ? 1 : 0, h: hit ? 1 : 0 }, true); }
    else if (!(a as Bot).puppet) this.host!.broadcast({ t: 'kn', n: a.nid, hv: heavy ? 1 : 0, h: hit ? 1 : 0 }, true);
  }

  thrown(a: Agent, type: NadeId, p: THREE.Vector3, v: THREE.Vector3) {
    const msg = { t: 'nade', n: a.nid, k: type, p: [r3(p.x), r3(p.y), r3(p.z)], v: [r3(v.x), r3(v.y), r3(v.z)] };
    if (this.isClient) { if (a.isPlayer) { this.client!.send(msg); this.lockLoadout = 0.8; } }
    else this.host!.broadcast(msg, false, (a as Bot).peer || undefined);
  }

  /** Friend: my gun goes on the ground / I want the one at my feet. */
  dropGun() { const w = this.m.player.weapons.rifle; this.client?.send({ t: 'dr', am: [w.ammo, w.reserve] }); this.lockLoadout = 0.8; }
  swap() { this.client?.send({ t: 'sw' }); }

  buy(id: ItemId) {
    if (!this.isClient) return;
    this.client!.send({ t: 'buy', i: id });
    this.lockLoadout = 0.8;
  }

  sell(id: ItemId) {
    if (!this.isClient) return;
    this.client!.send({ t: 'sell', i: id });
    this.lockLoadout = 0.8;
  }

  // ------------------------------------------------------------------ per frame

  pre(dt: number) {
    this.lockLoadout -= dt;
    const m = this.m;
    if (this.host && !this.started) {
      // hold the first freeze time until every friend has loaded the map (at most 90 s)
      const waiting = this.puppets().filter((b) => !this.ready.has(b.peer));
      this.waitT += dt;
      if (waiting.length && this.waitT < 90 && m.state === 'freeze') {
        m.stateT = Math.max(m.stateT, m.mode.respawn ? 3 : 10);
        if (Math.floor(this.waitT) !== Math.floor(this.waitT - dt)) m.hud.notice(`Waiting for ${waiting.map((b) => b.name).join(', ')} to load`);
      } else { if (this.waitT > dt * 2) m.hud.notice(''); this.started = true; }
    }
    if (this.isClient && m.charge.state === 'planted' && m.state === 'live') m.charge.timer -= dt;
  }

  post(dt: number, input: Input) {
    this.sendAcc += dt;
    this.statAcc += dt;
    if (this.host) {
      if (this.sendAcc >= 1 / SNAP_HZ) { this.sendAcc = 0; this.sendSnapshot(); }
      if (this.statAcc >= 1) { this.statAcc = 0; this.sendStats(); }
    } else if (this.client && this.sendAcc >= 1 / SEND_HZ) {
      this.sendAcc = 0;
      const p = this.m.player;
      this.client.send({
        t: 'st', ts: r3(now()), q: this.mySeq, p: [r2(p.pos.x), r2(p.pos.y), r2(p.pos.z)], v: [r2(p.vel.x), r2(p.vel.y), r2(p.vel.z)],
        y: r3(p.yaw), pi: r3(p.pitch), c: r2(p.crouch), g: p.grounded ? 1 : 0, h: HANDS.indexOf(p.hand), w: SLOTS.indexOf(p.current),
        r: p.weapon.reloading > 0 ? 1 : 0, u: input.down('KeyE') ? 1 : 0, n: NADES.indexOf(p.nadeSel),
      }, true);
    }
  }

  private sendSnapshot() {
    const m = this.m, c = m.charge;
    const a: number[][] = [];
    for (const x of m.agents) {
      const fl = (x.alive ? 1 : 0) | (x.grounded ? 2 : 0) | (x.weapon.reloading > 0 ? 4 : 0) | (x.carrying ? 8 : 0) | (x.hand === 'knife' ? 16 : x.hand === 'nade' ? 32 : 0);
      a.push([x.nid, r2(x.pos.x), r2(x.pos.y), r2(x.pos.z), r3(x.yaw), r3(x.pitch), r2(x.crouch), r2(x.vel.x), r2(x.vel.y), r2(x.vel.z), fl, Math.ceil(Math.max(0, x.health)), GUN_IDS.indexOf(x.weapon.def.gun)]);
    }
    const base = {
      t: 'sn', ep: this.epoch, ts: r3(now()), k: ++this.snapK, s: STATES.indexOf(m.state), sT: r2(m.stateT), rc: r2(m.roundClock), tl: r2(Math.min(m.timeLeft, 1e6)), sc: [m.score.attack, m.score.defend], rn: m.round,
      ch: [CSTATES.indexOf(c.state), c.carrier?.nid ?? -1, r2(c.pos.x), r2(c.pos.z), r2(c.timer), r2(c.progress), c.worker?.nid ?? -1, SITES.indexOf(c.site), r2(c.pos.y)],
      a, dg: m.drops.pack(),
    };
    for (const b of this.puppets()) {
      const me = {
        q: b.spawnSeq, s: this.spawnAt.get(b) ?? [r2(b.pos.x), r2(b.pos.z), r3(b.yaw)], hp: Math.ceil(Math.max(0, b.health)), al: b.alive ? 1 : 0,
        mo: b.money, ar: Math.round(b.armor), hm: b.helmet ? 1 : 0, kt: b.kit ? 1 : 0, tz: b.hasTaser ? 1 : 0,
        r: b.hasRifle ? b.weapons.rifle.def.gun : '', pi: b.weapons.pistol.def.gun, n: NADES.map((k) => b.nades[k]), am: [b.weapons.rifle.ammo, b.weapons.rifle.reserve],
      };
      this.host!.send(b.peer, { ...base, me }, true);
    }
  }

  private sendStats() {
    const a = this.m.agents.map((x) => [x.nid, x.kills, x.deaths, x.assists, x.mvps, x.score, Math.round(x.damageDealt), x.money, x.headKills, x.bestRound, Math.round(x.armor), x.helmet ? 1 : 0]);
    this.host!.broadcast({ t: 'stats', a });
  }

  // ------------------------------------------------------------------ friend's side

  /** Friend: wait at our spawn, frozen, until the host's first snapshot. */
  clientInit() {
    const m = this.m;
    m.state = 'freeze';
    m.stateT = FREEZE_TIME;
    m.round++;
    m.charge.state = 'carried';
    m.charge.carrier = null;
    for (const b of m.bots) b.vanish();
    m.hud.message(m.round > 1 ? m.roundTitle() : 'Joining', 'Waiting for the host');
    m.hud.clearFeed();
    this.client!.send({ t: 'ready', ep: this.epoch, sa: m.player.sidearm });
  }

  /** Friend: what the round clock does between snapshots. */
  clientState(dt: number) {
    const m = this.m;
    if (m.state === 'freeze') {
      m.stateT -= dt;
      if (this.lastK >= 0) m.hud.message(m.mode.respawn ? m.mode.name : m.roundTitle(), `Starts in ${Math.max(1, Math.ceil(m.stateT))}${m.mode.respawn ? '' : '. Press B to buy'}`);
    } else if (m.state === 'live') {
      m.roundClock += dt;
      m.timeLeft -= dt;
      // dead on the host but the kill message hasn't come: the charge, most likely
    }
    if (m.player.alive && this.deadFor > 0.3) this.localDeath(null, 'The charge');
  }

  private localDeath(killer: Agent | null, weapon: string) {
    const m = this.m, p = m.player;
    const was = p.alive;
    p.alive = false;
    p.health = 0;
    if (was) { p.loseLoadout(); m.specIdx = 0; }
    m.showDamageReport(killer, weapon);
  }

  private applySnapshot(s: Msg) {
    const m = this.m, p = m.player;
    if ((s.ep ?? 0) !== this.epoch) return; // from before the sides changed (or just after, and we haven't yet)
    const k = s.k as number;
    if (k <= this.lastK) return; // late, out of order
    const first = this.lastK < 0;
    this.lastK = k;
    const prevState = m.state;
    const st = STATES[s.s as number] ?? 'live';
    if (st !== 'over') m.state = st; // 'over' comes with its own message (results)
    m.stateT = s.sT as number;
    m.roundClock = s.rc as number;
    m.timeLeft = s.tl as number;
    const sc = s.sc as number[];
    m.score.attack = sc[0]; m.score.defend = sc[1];
    m.round = s.rn as number;
    if (prevState === 'freeze' && m.state === 'live') { m.hud.message('', ''); m.sfx.roundStart(); }
    if (first && m.state !== 'freeze') m.hud.message('', '');
    // the charge
    const ch = s.ch as number[];
    const c = m.charge;
    const prevC = c.state, prevCarrier = c.carrier;
    c.state = CSTATES[ch[0]] ?? 'exploded';
    c.carrier = this.agent(ch[1]);
    c.pos.set(ch[2], ch[8] ?? 0, ch[3]);
    c.timer = ch[4];
    c.progress = ch[5];
    c.worker = this.agent(ch[6]);
    c.site = SITES[ch[7]] ?? SITES[0];
    for (const a of m.agents) a.carrying = c.state === 'carried' && c.carrier === a;
    if (!first && !m.mode.respawn) {
      if ((prevC === 'carried' || prevC === 'dropped') && c.state === 'planted') {
        m.sfx.planted();
        let site = SITES[0], bd = Infinity;
        for (const st of SITES) { const d = Math.hypot(st.x - c.pos.x, st.z - c.pos.z); if (d < bd) { bd = d; site = st; } }
        m.hud.notice(`Charge planted at site ${site.id}`);
        c.beepT = 0;
      }
      if (prevC === 'planted' && c.state === 'exploded') m.boomFx();
      if (prevC === 'carried' && c.state === 'dropped' && p.team === 'attack') m.hud.notice('The charge was dropped');
      if (c.state === 'carried' && c.carrier === p && prevCarrier !== p && prevC === 'dropped') m.hud.notice('You picked up the charge');
    }
    m.drops.unpack((s.dg as number[][]) ?? []);
    // everyone else
    const t = Number(s.ts) || 0;
    this.hostClock.got(t);
    for (const e of s.a as number[][]) {
      const ag = this.agent(e[0]);
      if (!ag || ag === p || !(ag instanceof Bot)) continue;
      const pup = ag.puppet as Puppet;
      const fl = e[10];
      const alive = !!(fl & 1);
      if (alive && !ag.alive) { ag.respawn(e[1], e[3], e[4]); ag.pos.y = e[2]; ag.plan(0); pup.clear(); }
      else if (!alive && ag.alive) { ag.alive = false; }
      if (alive) pup.push({ t, x: e[1], y: e[2], z: e[3], yaw: e[4], pitch: e[5], crouch: e[6], vx: e[7], vy: e[8], vz: e[9], g: !!(fl & 2) });
      pup.reloading = !!(fl & 4);
      ag.health = e[11];
      ag.hand = fl & 16 ? 'knife' : fl & 32 ? 'nade' : 'gun';
      const g = GUN_IDS[e[12]];
      if (g) {
        const slot = GUNS[g].id;
        if (ag.weapons[slot].def.gun !== g) ag.give(g);
        ag.current = slot;
      }
    }
    // us
    const me = s.me as { q: number; s: [number, number, number]; hp: number; al: number; mo: number; ar: number; hm: number; kt: number; tz: number; r: string; pi: GunId; n: number[]; am: number[] };
    if (!me) return;
    if (me.q !== this.mySeq) {
      this.mySeq = me.q;
      p.respawn(me.s[0], me.s[1], me.s[2]);
      m.stand(p);
      m.hud.damageReport(null);
      m.hud.spectate(null);
      m.specIdx = 0;
      this.deadFor = 0;
      if (!me.al) { p.alive = false; p.health = 0; }
      else if (m.mode.id === 'deathmatch' && m.dmPick) { const pick = m.dmPick; setTimeout(() => { if (m.player.alive) m.playerBuy(pick); }, 50); }
    }
    if (p.alive) p.health = me.hp;
    this.deadFor = me.al || !p.alive ? 0 : this.deadFor + 1 / SNAP_HZ;
    p.money = this.lockLoadout > 0 ? p.money : me.mo;
    if (this.lockLoadout <= 0) {
      p.armor = me.ar; p.helmet = !!me.hm; p.kit = !!me.kt; p.hasTaser = !!me.tz;
      NADES.forEach((n, i) => (p.nades[n] = me.n[i]));
      if (me.r && (!p.hasRifle || p.weapons.rifle.def.gun !== me.r)) { p.give(me.r as GunId); [p.weapons.rifle.ammo, p.weapons.rifle.reserve] = me.am; if (p.alive && p.hand === 'gun') p.switchTo('rifle', true); }
      if (!me.r && p.hasRifle) { p.hasRifle = false; if (p.current === 'rifle') p.switchTo('pistol', true); }
      if (p.weapons.pistol.def.gun !== me.pi) { p.give(me.pi); if (p.alive && p.hand === 'gun' && p.current === 'pistol') p.switchTo('pistol', true); }
    }
  }

  // ------------------------------------------------------------------ messages

  onMsg(from: string, msg: Msg) {
    if (this.isClient) this.clientMsg(msg); else this.hostMsg(from, msg);
  }

  private clientMsg(msg: Msg) {
    const m = this.m, p = m.player;
    switch (msg.t) {
      case 'sn': this.applySnapshot(msg); break;
      case 'stats':
        for (const e of msg.a as number[][]) {
          const a = this.agent(e[0]);
          if (!a) continue;
          [a.kills, a.deaths, a.assists, a.mvps, a.score] = [e[1], e[2], e[3], e[4], e[5]];
          a.damageDealt = e[6];
          if (a !== p) { a.money = e[7]; a.armor = e[10]; a.helmet = !!e[11]; }
          a.headKills = e[8];
          a.bestRound = e[9];
        }
        break;
      case 'sh': {
        const a = this.agent(msg.n as number);
        const o = msg.o as number[];
        if (a && a !== p) m.shotFx(a, new THREE.Vector3(o[0], o[1], o[2]), msg.e as number[]);
        break;
      }
      case 'kn': {
        const a = this.agent(msg.n as number);
        if (a instanceof Bot) { if (msg.hv) a.model.gesture('stab'); if (msg.h) m.sfx.knifeHit(p.camera, a.pos); }
        break;
      }
      case 'nade': {
        const a = this.agent(msg.n as number);
        if (!a || a === p) break;
        const pp = msg.p as number[], v = msg.v as number[];
        const at = new THREE.Vector3(pp[0], pp[1], pp[2]);
        m.nades.throw(a, msg.k as NadeId, at, new THREE.Vector3(v[0], v[1], v[2]));
        if (a instanceof Bot) a.model.gesture('throw');
        m.sfx.throwNade(p.camera, at);
        break;
      }
      case 'kill': {
        const k = this.agent(msg.k as number), v = this.agent(msg.v as number);
        if (!k || !v) break;
        const f = msg.f as number;
        const flags: KillFlags = { head: !!(f & 1), blind: !!(f & 2), smoke: !!(f & 4), noscope: !!(f & 8), air: !!(f & 16), wall: !!(f & 64), assister: this.agent(msg.as as number), flashAssist: !!(f & 32) };
        const w = msg.w as string;
        if (v !== p) { v.alive = false; v.health = 0; }
        m.hud.kill(k, v, w, flags);
        if (v === p) this.localDeath(k !== v ? k : null, w);
        if (k === p && v !== p && v.team !== p.team) {
          p.roundKills++;
          m.killPop(flags.head);
          const gun = Object.values(GUNS).some((d) => d.name === w);
          if (w === 'Knife') m.onEvent('knife');
          if (!gun && w !== 'Knife') m.onEvent('nade');
          if (flags.noscope) m.onEvent('noscope');
          if (flags.blind) m.onEvent('blindkill');
          if (flags.smoke) m.onEvent('smokekill');
          if (p.roundKills >= 5 && !m.mode.respawn) m.onEvent('ace');
        }
        break;
      }
      case 'hurt': {
        const f = this.agent(msg.f as number);
        if (f && f !== p) {
          const ang = Math.atan2(-(f.pos.x - p.pos.x), -(f.pos.z - p.pos.z)) - p.yaw;
          m.hud.hurt(-Math.atan2(Math.sin(ang), Math.cos(ang)));
          const r = f.roundDmg.get(p) ?? { dmg: 0, hits: 0 };
          r.dmg += msg.d as number; r.hits++;
          f.roundDmg.set(p, r);
          m.flinch(f, p, false, f.weapon.def.name);
        } else m.hud.hurt();
        m.sfx.hurt();
        break;
      }
      case 'round': {
        m.round = msg.n as number;
        m.state = 'freeze';
        m.stateT = FREEZE_TIME;
        m.endKillcam();
        m.hud.damageReport(null);
        for (const a of m.agents) { a.roundDmg.clear(); a.roundKills = 0; }
        m.fx.clearDecals();
        m.ambient?.reset();
        m.nades.clear();
        m.fx.setFire(null);
        m.hud.clearFeed();
        m.openBuy(m.freshRound());
        m.hud.message(m.roundTitle(), 'Buy time');
        if (m.freshRound() && m.round > 1 && m.mode.rounds) m.freshNotice();
        m.hud.spectate(null);
        break;
      }
      case 'end': {
        const sc = msg.sc as number[];
        m.score.attack = sc[0]; m.score.defend = sc[1];
        const mvp = this.agent(msg.mvp as number);
        m.lastMvp = mvp ? { a: mvp, why: msg.why as string } : null;
        m.state = 'end';
        m.sfx.roundEnd(msg.w === p.team);
        m.roundBanner(msg.w as Team, msg.r as string, mvp, msg.why as string);
        break;
      }
      case 'over': m.finish(!!msg.won, msg.r as string, !!msg.dr); break;
      case 'chat': {
        const a = this.agent(msg.n as number);
        if (a) m.hud.chat(a.name, a.team, msg.x as string, a.alive);
        break;
      }
      case 'rename': { const a = this.agent(msg.n as number); if (a) a.name = msg.name as string; break; }
      case 'note': m.hud.notice(msg.x as string); break;
    }
  }

  private hostMsg(from: string, msg: Msg) {
    const m = this.m;
    const b = this.byPeer(from);
    if (msg.t === 'ready') {
      if ((msg.ep ?? 0) !== this.epoch) return;
      this.ready.add(from);
      // the free pistol they picked in their own Loadout
      const sa = msg.sa as GunId;
      if (b && STARTERS[b.team].includes(sa)) {
        const had = b.weapons.pistol.def.gun === b.sidearm;
        b.sidearm = sa;
        if (had) b.give(sa);
      }
      return;
    }
    if (!b) return;
    switch (msg.t) {
      case 'st': {
        if (msg.q !== b.spawnSeq || !b.alive) break; // from before a respawn: ignore
        this.ready.add(from);
        const pp = msg.p as number[], v = msg.v as number[];
        const ts = Number(msg.ts) || 0;
        (b.puppet as Puppet).clock.got(ts);
        (b.puppet as Puppet).push({ t: ts, x: pp[0], y: pp[1], z: pp[2], yaw: msg.y as number, pitch: msg.pi as number, crouch: msg.c as number, vx: v[0], vy: v[1], vz: v[2], g: !!msg.g });
        (b.puppet as Puppet).reloading = !!msg.r;
        b.hand = HANDS[msg.h as number] ?? 'gun';
        { const w = SLOTS[msg.w as number]; b.current = (w === 'rifle' && b.hasRifle) || (w === 'taser' && b.hasTaser) ? w : 'pistol'; }
        b.nadeSel = NADES[msg.n as number] ?? 'he';
        b.onObjective = !!msg.u;
        break;
      }
      case 'sh': {
        if (!b.alive) break;
        const o = msg.o as number[];
        m.shotFx(b, new THREE.Vector3(o[0], o[1], o[2]), msg.e as number[]);
        this.host!.broadcast({ t: 'sh', n: b.nid, o, e: msg.e }, true, from);
        break;
      }
      case 'hit': {
        const v = this.agent(msg.v as number);
        // nobody can be hurt in freeze time, whatever a friend's client claims
        if (!v || !v.alive || v.team === b.team || m.state === 'over' || (m.state === 'freeze' && !m.mode.respawn)) break;
        const d = Math.min(Math.max(0, Number(msg.d) || 0), 500);
        const w = String(msg.w).slice(0, 24);
        m.damage(b, v, d, !!msg.h, w, false, penFor(w), Math.min(d, Math.max(0, Number(msg.l) || 0)));
        break;
      }
      case 'kn':
        if (msg.hv) b.model.gesture('stab');
        this.host!.broadcast({ t: 'kn', n: b.nid, hv: msg.hv, h: msg.h }, true, from);
        break;
      case 'nade': {
        const k = msg.k as NadeId;
        if (!b.alive || !NADES.includes(k) || b.nades[k] <= 0 || (m.state === 'freeze' && !m.mode.respawn)) break;
        b.nades[k]--;
        const pp = msg.p as number[], v = msg.v as number[];
        const at = new THREE.Vector3(pp[0], pp[1], pp[2]);
        m.nades.throw(b, k, at, new THREE.Vector3(v[0], v[1], v[2]));
        b.model.gesture('throw');
        m.sfx.throwNade(m.player.camera, at);
        this.host!.broadcast({ t: 'nade', n: b.nid, k, p: pp, v }, false, from);
        break;
      }
      case 'dr': {
        if (!b.alive || !b.hasRifle || m.mode.respawn) break;
        const am = (msg.am as number[]) ?? [], w = b.weapons.rifle;
        w.ammo = Math.min(w.def.mag, Math.max(0, Number(am[0]) || 0)); w.reserve = Math.min(w.def.reserve, Math.max(0, Number(am[1]) || 0));
        m.drops.drop(b, true);
        break;
      }
      case 'sw': if (b.alive && b.hasRifle && !m.mode.respawn) m.swapGun(b); break;
      case 'buy': {
        const id = msg.i as ItemId;
        if (m.canShopFor(b)) buy(b, id);
        break;
      }
      case 'sell': if (m.canShopFor(b)) sell(b, msg.i as ItemId); break;
    }
  }

  // ------------------------------------------------------------------ people coming and going

  /** Host: a friend dropped out; a bot carries on in their place. */
  left(peer: string) {
    const b = this.byPeer(peer);
    if (!b) return;
    this.ready.delete(peer);
    b.peer = '';
    b.puppet = null;
    if (b.alive) b.plan(Math.floor(Math.random() * 10));
    const name = b.name;
    b.name = `${name} (bot)`;
    const r = this.setup.roster.find((x) => x.nid === b.nid);
    if (r) { r.bot = true; r.peer = undefined; r.name = b.name; }
    this.m.hud.notice(`${name} left. A bot took over.`);
    this.host?.broadcast({ t: 'rename', n: b.nid, name: b.name });
    this.host?.broadcast({ t: 'note', x: `${name} left. A bot took over.` });
  }

  /** Host: a friend joined mid-match; they take over a bot on the team with fewer people. Returns their roster, or null when full. */
  takeOver(peer: string, name: string, agentA: string, agentD: string): MpSetup | null {
    const m = this.m;
    const humans = (t: Team) => m.agents.filter((a) => a.team === t && (a.isPlayer || (a as Bot).peer)).length;
    const teams: Team[] = humans('attack') <= humans('defend') ? ['attack', 'defend'] : ['defend', 'attack'];
    let b: Bot | undefined;
    for (const t of teams) {
      const cands = m.bots.filter((x) => x.team === t && !x.puppet);
      b = cands.find((x) => x.alive) ?? cands[0];
      if (b) break;
    }
    if (!b) return null;
    b.puppet = new Puppet();
    b.peer = peer;
    b.name = name;
    b.onObjective = false;
    this.respawned(b);
    const r = this.setup.roster.find((x) => x.nid === b!.nid);
    if (r) { r.bot = false; r.peer = peer; r.name = name; r.agent = b.team === 'attack' ? agentA : agentD; }
    this.host?.broadcast({ t: 'rename', n: b.nid, name });
    m.hud.notice(`${name} joined and took over a bot`);
    return { ...this.setup, role: 'client', you: b.nid, host: undefined, client: undefined };
  }
}

/** Armour penetration of a gun by its display name (0.5 for anything else). */
function penFor(name: string) {
  if (name === 'Knife') return 1;
  return Object.values(GUNS).find((g) => g.name === name)?.armorPen ?? 0.5;
}
