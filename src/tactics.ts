import * as THREE from 'three';
import type { Agent } from './agent';
import type { Bot, Objective } from './bot';
import { floorAt, HOLDS, LANES, NavGrid, SITES, SPAWNS, type Site } from './map';
import type { World } from './physics';

/**
 * What each team knows and what it has decided to do. Bots used to be told where the nearest
 * enemy was; now they only know what a teammate has seen or heard, and they act together on it:
 * attackers gather outside the site and go in as a group, defenders rotate when the other site is
 * called, and after the plant the attackers take cover that watches the charge.
 */
export interface TacticsView {
  readonly agents: Agent[];
  readonly bots: Bot[];
  readonly nav: NavGrid;
  readonly world: World;
  /** Seconds since the round went live, and left on the clock. */
  readonly clock: number;
  readonly timeLeft: number;
  readonly charge: { state: string; carrier: Agent | null; pos: THREE.Vector3; site: Site; progress: number; timer: number };
  clear(a: THREE.Vector3, b: THREE.Vector3): boolean;
}

interface Sighting { x: number; z: number; t: number; by: Agent }
interface Post { x: number; z: number; lx: number; lz: number; key: string }

const _e = new THREE.Vector3(), _f = new THREE.Vector3(), _dir = new THREE.Vector3();
/** How long word takes to reach the others. */
const CALLOUT = 0.7;

export class Tactics {
  private seen = new Map<Agent, Sighting>();
  private posts = new Map<Bot, Post>();
  private searched = false;
  private patrols = new Map<Bot, { x: number; z: number; t: number }>();
  private t = 0;
  private tick = 0;
  /** Attackers: the group is going in. */
  go = false;
  private goT = 0;
  private firstStage = 0;
  /** Defenders: the site being hit, and when that was last confirmed. */
  private alert: Site | null = null;
  private alertT = -99;

  constructor(private v: TacticsView) {}

  /** New round: nobody knows anything yet. */
  reset() {
    this.seen.clear(); this.posts.clear(); this.patrols.clear();
    this.go = false; this.goT = 0; this.firstStage = 0;
    this.alert = null; this.alertT = -99; this.t = 0;
  }

  /** Someone on the other team saw or heard this agent. */
  report(who: Agent, x: number, z: number, by: Agent) { this.seen.set(who, { x, z, t: this.t, by }); }

  /** The freshest enemy position this bot could know about: its own, or called out by a teammate. */
  lead(b: Bot, maxAge: number): Sighting | null {
    let best: Sighting | null = null, bs = Infinity;
    for (const [who, s] of this.seen) {
      if (who.team === b.team || !who.alive) continue;
      const age = this.t - s.t;
      if (age > maxAge || (s.by !== b && age < CALLOUT)) continue;
      const k = Math.hypot(s.x - b.pos.x, s.z - b.pos.z) + age * 3;
      if (k < bs) { bs = k; best = s; }
    }
    return best;
  }

  update(dt: number) {
    this.t += dt;
    this.searched = false;
    if ((this.tick -= dt) > 0) return;
    this.tick = 0.25;
    const { agents, charge, clock } = this.v;
    // everyone calls out what's in front of them, people included
    for (const a of agents) {
      if (!a.alive) continue;
      const bot = a.isPlayer || a.puppetDriven ? null : (a as Bot);
      if (bot) { if (bot.target) this.report(bot.target, bot.target.pos.x, bot.target.pos.z, a); continue; }
      a.eye(_e);
      for (const o of agents) {
        if (o.team === a.team || !o.alive) continue;
        const dx = o.pos.x - a.pos.x, dz = o.pos.z - a.pos.z, d = Math.hypot(dx, dz) || 1;
        if (d > 48 || (-Math.sin(a.yaw) * dx - Math.cos(a.yaw) * dz) / d < 0.7) continue;
        if (this.v.clear(_e, o.chest(_f))) this.report(o, o.pos.x, o.pos.z, a);
      }
    }
    if (charge.state === 'carried' && charge.carrier && (charge.carrier.isPlayer || charge.carrier.puppetDriven) && SITES.length > 1) {
      // a person has the charge: the team goes where they go
      const p = charge.carrier.pos, d = (s: Site) => Math.hypot(s.x - p.x, s.z - p.z);
      const near = SITES.reduce((a, b) => (d(b) < d(a) ? b : a)), far = charge.site;
      if (near !== far && d(near) < 26 && d(near) < d(far) - 8) { charge.site = near; this.posts.clear(); }
    }
    // attackers: go in together
    if (!this.go && charge.state !== 'planted') {
      const site = charge.site;
      const group = this.v.bots.filter((b) => b.team === 'attack' && b.alive && !b.puppet && this.mains(b, site));
      const ready = group.filter((b) => this.posts.get(b)?.key === 'stage' || this.dist(b, site) < site.r + 4).length;
      if (ready && !this.firstStage) this.firstStage = clock;
      const contact = group.some((b) => (b.target || b.health < 70) && this.dist(b, site) < site.r + 18);
      if (contact || (ready > 0 && ready >= group.length * 0.7) || (this.firstStage && clock > this.firstStage + 8) || this.v.timeLeft < 55) { this.go = true; this.goT = clock; }
    }
    // defenders: where are they hitting?
    if (charge.state !== 'planted' && SITES.length > 1) {
      const left = agents.filter((a) => a.team === 'attack' && a.alive).length;
      for (const s of SITES) {
        let n = 0;
        for (const [who, q] of this.seen) {
          if (who.team !== 'attack' || !who.alive || this.t - q.t > 8 || this.t - q.t < CALLOUT) continue;
          if (Math.hypot(q.x - s.x, q.z - s.z) < s.r + 13) n += who.carrying ? 2 : 1;
        }
        if (n >= 2 || (n && left <= 2)) { if (this.alert !== s) this.posts.clear(); this.alert = s; this.alertT = this.t; }
      }
      if (this.alert && this.t - this.alertT > 13) { this.alert = null; this.posts.clear(); }
    }
  }

  private dist(b: Agent, s: { x: number; z: number }) { return Math.hypot(b.pos.x - s.x, b.pos.z - s.z); }
  /** Is this attacker's lane one of those that lead to the site? */
  private mains(b: Bot, s: Site) { const [x, z] = LANES[b.lane].at(-1)!; return Math.hypot(x - s.x, z - s.z) < s.r + 4; }

  /** What the round plan asks of a bot before the plant, or of an attacker after it. Null: carry on by yourself. */
  order(b: Bot): Objective | null {
    const { charge: c, clock } = this.v;
    if (b.team === 'defend') {
      const s = this.alert;
      if (!s || !b.hold) return null;
      const mine = this.siteOf(b.hold.p);
      if (mine === s) return null;
      // one stays behind to watch the quiet site
      const others = this.v.bots.filter((o) => o.team === 'defend' && o.alive && !o.puppet && o.hold && this.siteOf(o.hold.p) !== s);
      if (others.length > 1 && others.reduce((q, o) => (this.dist(o, s) > this.dist(q, s) ? o : q)) === b) return null;
      const p = this.post(b, 'rotate' + s.id, () => this.watch(s, 3, s.r + 5));
      return { x: p.x, z: p.z, r: 0.9, guard: true, look: this.threatFrom(b, p) };
    }
    if (c.state === 'planted') {
      const d = this.dist(b, c.pos);
      if (c.timer < 6.5 && c.progress <= 0) {
        // it's going off: get clear
        const [x, z] = SPAWNS.attack[0];
        return d > 18 ? { x: b.pos.x, z: b.pos.z, r: 1, guard: true, look: [c.pos.x, c.pos.z] } : { x, z, r: 1.5, commit: true };
      }
      // somebody is on it: everyone who can't see them comes back in
      if (c.progress > 0.4 && !this.seesCharge(b)) return { x: c.pos.x, z: c.pos.z, r: 2.5, hurry: true };
      const p = this.post(b, 'plant', () => this.watch(c.pos, 5, 13));
      return { x: p.x, z: p.z, r: 0.8, guard: true, look: Math.sin(this.t * 0.35 + b.lane * 2) > 0.2 ? this.threatFrom(b, p) : [c.pos.x, c.pos.z], crouch: b.lane % 2 === 0 };
    }
    if (c.state !== 'carried') return null;
    const site = c.site, main = this.mains(b, site) || c.carrier === b, d = this.dist(b, site);
    if (!this.go) {
      if (!main || clock < 4) return null;
      if (this.posts.get(b)?.key !== 'stage' && d > site.r + 12) return null; // still on the way
      const p = this.post(b, 'stage', () => { _e.set(site.x, 1.9, site.z); return this.cover(b, _e, 7) ?? { x: b.pos.x, z: b.pos.z }; });
      return { x: p.x, z: p.z, r: 0.7, guard: true, look: [site.x, site.z] };
    }
    const since = clock - this.goT;
    if (c.carrier === b) {
      const mates = this.v.bots.some((o) => o !== b && o.team === 'attack' && o.alive);
      if (mates && since < 1.6 && d > site.r) return { x: b.pos.x, z: b.pos.z, r: 1, guard: true, look: [site.x, site.z] };
      return { x: site.x, z: site.z, r: 3 };
    }
    if (!main && since < 3) return null;
    if (main && d > site.r + 2 && !this.posts.has(b)) return null; // in along its own lane
    const p = this.post(b, 'site' + site.id, () => this.watch(site, 2.5, site.r + 3));
    return { x: p.x, z: p.z, r: 0.9, guard: true, look: this.threatFrom(b, p) };
  }

  private siteOf(p: readonly [number, number]) { return SITES.reduce((a, s) => (Math.hypot(s.x - p[0], s.z - p[1]) < Math.hypot(a.x - p[0], a.z - p[1]) ? s : a)); }
  private seesCharge(b: Bot) { b.eye(_e); _f.copy(this.v.charge.pos); _f.y += 0.9; return this.v.clear(_e, _f); }

  /** Which way to look from a post: at the last call, or the way the other team comes in. */
  private threatFrom(b: Bot, p: Post): [number, number] {
    const l = this.lead(b, 6);
    return l ? [l.x, l.z] : [p.lx, p.lz];
  }

  private post(b: Bot, key: string, find: () => { x: number; z: number; lx?: number; lz?: number }): Post {
    const have = this.posts.get(b);
    if (have?.key === key) return have;
    if (this.searched) return have ?? { x: b.pos.x, z: b.pos.z, lx: b.pos.x, lz: b.pos.z, key: '' }; // one search a frame is plenty
    this.searched = true;
    this.posts.delete(b);
    const f = find();
    const p: Post = { x: f.x, z: f.z, lx: f.lx ?? b.pos.x, lz: f.lz ?? b.pos.z, key };
    this.posts.set(b, p);
    return p;
  }

  /**
   * A place to watch a spot from: in sight of it, tucked against something, seen from as few
   * other directions as possible, and not on top of a teammate.
   */
  private watch(at: { x: number; z: number }, minR: number, maxR: number) {
    const { nav, world } = this.v;
    let best = { x: at.x, z: at.z, lx: at.x, lz: at.z }, bs = -Infinity;
    _f.set(at.x, floorAt(at.x, at.z) + 1.2, at.z);
    for (let i = 0; i < 48; i++) {
      const a = Math.random() * Math.PI * 2, r = minR + Math.random() * (maxR - minR), x = at.x + Math.cos(a) * r, z = at.z + Math.sin(a) * r;
      if (!nav.freeAt(x, z)) continue;
      const y = floorAt(x, z);
      _e.set(x, y + 2.1, z);
      if (!this.v.clear(_e, _f)) continue;
      let open = 0, wall = 99, far = 0, lx = at.x, lz = at.z;
      _e.y = y + 1.5;
      for (let k = 0; k < 10; k++) {
        const q = (k / 10) * Math.PI * 2, d = Math.min(26, world.ray(_e, _dir.set(Math.cos(q), 0, Math.sin(q)), 26));
        open += d; wall = Math.min(wall, d);
        if (d > far) { far = d; lx = x + Math.cos(q) * d; lz = z + Math.sin(q) * d; }
      }
      let s = -open / 10 + (wall < 1.3 ? 5 : 0) + Math.random() * 3;
      for (const p of this.posts.values()) if (Math.hypot(p.x - x, p.z - z) < 4) s -= 12;
      if (s > bs) { bs = s; best = { x, z, lx, lz }; }
    }
    return best;
  }

  /** The nearest spot a few steps away that a threat can't see. */
  cover(b: Agent, threat: THREE.Vector3, maxR = 8): { x: number; z: number } | null {
    const { nav } = this.v, off = Math.random() * 6;
    for (let r = 1.2; r <= maxR; r += 1.3) for (let i = 0; i < 9; i++) {
      const a = off + (i / 9) * Math.PI * 2, x = b.pos.x + Math.cos(a) * r, z = b.pos.z + Math.sin(a) * r;
      if (!nav.freeAt(x, z) || !nav.walkLine(b.pos, _f.set(x, 0, z))) continue;
      const y = floorAt(x, z);
      if (!this.v.clear(threat, _f.set(x, y + 1.5, z)) && !this.v.clear(threat, _f.set(x, y + 2.2, z))) return { x, z };
    }
    return null;
  }

  /** Nothing to go on: somewhere worth checking next. */
  patrol(b: Bot): { x: number; z: number } {
    const cur = this.patrols.get(b);
    if (cur && this.t < cur.t && Math.hypot(cur.x - b.pos.x, cur.z - b.pos.z) > 2.5) return cur;
    const spots: [number, number][] = [...HOLDS.map((h) => h.p), ...LANES.flatMap((l) => l.slice(b.team === 'attack' ? 2 : 1)), ...SITES.map((s) => [s.x, s.z] as [number, number])];
    let best = spots[0], bs = Infinity;
    for (const p of spots) {
      const d = Math.hypot(p[0] - b.pos.x, p[1] - b.pos.z);
      if (d < 7) continue;
      // near enough to walk to, not straight back where it came from
      const s = Math.abs(d - 18) + Math.random() * 22 + (cur ? Math.max(0, 10 - Math.hypot(p[0] - cur.x, p[1] - cur.z)) * 2 : 0);
      if (s < bs) { bs = s; best = p; }
    }
    const n = { x: best[0], z: best[1], t: this.t + 14 };
    this.patrols.set(b, n);
    return n;
  }

  /** Deathmatch and arms race: head for the last known enemy, else roughly where the action is. */
  roam(b: Bot): { x: number; z: number } {
    const l = this.lead(b, 5);
    if (l) return l;
    const cur = this.patrols.get(b);
    if (cur && this.t < cur.t && Math.hypot(cur.x - b.pos.x, cur.z - b.pos.z) > 2.5) return cur;
    let near: Agent | null = null, bd = Infinity;
    for (const a of this.v.agents) if (a.team !== b.team && a.alive) { const d = a.pos.distanceToSquared(b.pos); if (d < bd) { bd = d; near = a; } }
    if (!near) return this.patrol(b);
    const n = { x: near.pos.x + (Math.random() - 0.5) * 14, z: near.pos.z + (Math.random() - 0.5) * 14, t: this.t + 5 };
    this.patrols.set(b, n);
    return n;
  }

  /** Who a team could call out as the site to watch (for tests). */
  get debug() { return { go: this.go, alert: this.alert?.id ?? null, posts: this.posts.size, seen: this.seen.size }; }
}
