import * as THREE from 'three';
import { Agent, RADIUS, Team } from './agent';
import { HOLDS, LANES, NavGrid } from './map';
import { World } from './physics';
import { buildSoldier, SoldierModel, type SoldierState } from './models';
import type { NadeId } from './economy';
import { ACCEL, accelerate, CROUCH_K, friction, GRAVITY, legSpeed, MAX_SPEED, restLegs, TICK, WALK_K } from './movement';

export type DifficultyId = 'easy' | 'normal' | 'hard' | 'expert';

export interface Difficulty {
  reaction: number; // seconds before first shot after spotting
  aimError: number; // radians of initial aim offset
  settle: number; // how fast aim error shrinks (per second)
  turnSpeed: number; // radians per second
  spreadMul: number; // extra inaccuracy multiplier
  fov: number; // radians
  headChance: number;
}

export const DIFFICULTY: Record<DifficultyId, Difficulty> = {
  easy: { reaction: 0.7, aimError: 0.12, settle: 1.2, turnSpeed: 3.5, spreadMul: 3, fov: 1.6, headChance: 0.1 },
  normal: { reaction: 0.42, aimError: 0.07, settle: 2, turnSpeed: 6, spreadMul: 1.8, fov: 2.0, headChance: 0.25 },
  hard: { reaction: 0.24, aimError: 0.035, settle: 3.2, turnSpeed: 10, spreadMul: 1.1, fov: 2.2, headChance: 0.45 },
  expert: { reaction: 0.17, aimError: 0.022, settle: 4.5, turnSpeed: 14, spreadMul: 0.95, fov: 2.4, headChance: 0.6 },
};

/** Where the objective wants a bot. r = close enough; the rest only matters around the planted charge. */
export interface Objective {
  x: number; z: number; r: number;
  /** Defenders with the charge ticking: drop the hold and play the retake. */
  retake?: boolean;
  /** This bot is the one to defuse; it can work from this far when cover blocks the way closer. */
  reach?: number;
  /** Defusing right now. */
  working?: boolean;
  /** No time (or need) to fight: finish the defuse, or get there, even with an enemy in view. */
  commit?: boolean;
  /** Time is getting short: push in while fighting. */
  hurry?: boolean;
  /** Enemies may still be around: worth a grenade on the way in. */
  contested?: boolean;
}

/** What a bot needs from the match. */
export interface BotCtx {
  world: World;
  nav: NavGrid;
  agents: Agent[];
  roundClock: number; // seconds since round went live
  live: boolean;
  fire(a: Agent): void;
  /** Line of sight (walls and smoke). */
  clear(a: THREE.Vector3, b: THREE.Vector3): boolean;
  /** Lob a grenade to land near a point; false if no arc reaches it. */
  throwNade(b: Bot, type: NadeId, at: THREE.Vector3): boolean;
  /** Centre of a fire burning at p, if any. */
  fireAt(p: THREE.Vector3): THREE.Vector3 | null;
  /** The site the attackers are going for this round. */
  attackSite(): { x: number; z: number };
  /** Knife swing in the direction the bot faces. */
  knife(b: Bot): void;
  /** Where the objective wants this bot (charge, site, defuse), if anywhere. */
  objective(b: Bot): Objective | null;
}


const _v = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();


export class Bot extends Agent {
  model: SoldierModel;
  diff: Difficulty;
  private path: THREE.Vector3[] = [];
  private pathIdx = 0;
  private goal: THREE.Vector3 | null = null;
  private repath = 0;
  target: Agent | null = null;
  private react = 0;
  private perceive = Math.random() * 0.15;
  private lastSeen: THREE.Vector3 | null = null;
  private lastSeenAge = 0;
  private errYaw = 0;
  private errPitch = 0;
  private burstLeft = 4;
  private burstPause = 0;
  private strafe = 0;
  private strafeT = 0;
  /** Fight rhythm: strafing ('move') or stopped to shoot ('stop'). */
  private cPhase: 'move' | 'stop' = 'stop';
  /** Likes to crouch when shooting at range (some players do, some don't). */
  private crouchy = false;
  private route: [number, number][] = [];
  private routeIdx = 0;
  private hold: (typeof HOLDS)[number] | null = null;
  private pushed = false;
  private deadT = 0;
  private stuckT = 0;
  private stuckPos = new THREE.Vector3();
  private lookSweep = Math.random() * 6;
  private alertAge = 99; // seconds since this bot last heard or saw a fight
  private nadeCD = 3;
  private knifeCD = 0;
  private utility = 0; // site grenades thrown this round
  private reachT = 0; // seconds spent within reach of the charge without getting right up to it

  /** Practice dummy: never moves or shoots. */
  passive = false;
  /** Arms Race final level: run at the target with the knife. */
  knifeOnly = false;
  /**
   * Multiplayer: someone else drives this body (a friend, on the host; everyone but you, on a
   * friend's screen). No AI runs: the puppet moves it to where the network says it is.
   */
  puppet: { step(b: Bot, dt: number): void } | null = null;
  override get puppetDriven() { return this.puppet !== null; }
  /** Host: the friend's connection id (empty for real bots). */
  peer = '';
  /** Host: bumped on every respawn so stale position updates from before it are ignored. */
  spawnSeq = 0;

  /** Multiplayer: take the body off the field until the network says where it is. */
  vanish() { this.alive = false; this.deadT = 99; this.model.root.visible = false; }

  constructor(name: string, team: Team, diff: Difficulty, look?: { tint: [number, number, number]; band: number }) {
    super(name, team);
    this.diff = diff;
    this.model = buildSoldier(team, look);
  }

  /** Called at round start with this bot's plan. */
  lane = 0;
  /** True when standing still on an objective spot with nobody to shoot (planting, defusing). */
  onObjective = false;

  plan(laneOrHold: number) {
    this.lane = laneOrHold % LANES.length;
    this.path = [];
    this.goal = null;
    this.target = null;
    this.lastSeen = null;
    this.pushed = false;
    this.deadT = 0;
    this.nadeCD = 2 + Math.random() * 4;
    this.utility = 0;
    this.model.reset();
    if (this.team === 'attack') {
      this.route = LANES[laneOrHold % LANES.length];
      this.routeIdx = 0;
      this.hold = null;
    } else {
      this.hold = HOLDS[laneOrHold % HOLDS.length];
      this.route = [];
    }
  }

  /** Enemy gunfire nearby: go check it out if not busy. */
  hear(p: THREE.Vector3, team: Team) {
    if (!this.alive || team === this.team || this.target) return;
    if (this.pos.distanceTo(p) < 28) {
      this.alertAge = 0;
      this.lastSeen = p.clone();
      this.lastSeenAge = 0;
    }
  }

  /** Took damage from attacker: turn to face them. */
  onHurt(from: Agent) {
    if (!this.target && from.alive) {
      this.lastSeen = from.pos.clone();
      this.lastSeenAge = 0;
      // snap partially toward the threat
      const want = Math.atan2(-(from.pos.x - this.pos.x), -(from.pos.z - this.pos.z));
      this.yaw += angleDiff(want, this.yaw) * 0.6;
    }
  }

  private canSee(e: Agent, ctx: BotCtx, ignoreFov: boolean): boolean {
    if (!e.alive || e.team === this.team) return false;
    const dist = this.pos.distanceTo(e.pos);
    if (dist > 48) return false;
    if (!ignoreFov && dist > 5) {
      const want = Math.atan2(-(e.pos.x - this.pos.x), -(e.pos.z - this.pos.z));
      if (Math.abs(angleDiff(want, this.yaw)) > this.diff.fov / 2) return false;
    }
    if (this.blind > 0.6) return false;
    this.eye(_a);
    return ctx.clear(_a, e.head(_b)) || ctx.clear(_a, e.chest(_b));
  }

  private setGoal(x: number, z: number, ctx: BotCtx) {
    if (this.goal && Math.abs(this.goal.x - x) < 0.5 && Math.abs(this.goal.z - z) < 0.5 && this.repath > 0) return;
    this.goal = new THREE.Vector3(x, 0, z);
    this.path = ctx.nav.findPath(this.pos, this.goal);
    this.pathIdx = 0;
    this.repath = 2 + Math.random();
  }

  update(dt: number, ctx: BotCtx) {
    const m = this.model;
    if (!this.alive) {
      this.deadT += dt;
      m.die();
      m.update(dt, this.animState());
      if (this.deadT > 6) m.root.visible = false;
      return;
    }
    if (this.puppet) {
      this.sinceShot += dt;
      this.puppet.step(this, dt);
      m.root.position.copy(this.pos);
      m.root.rotation.set(0, this.yaw, 0);
      m.update(dt, this.animState());
      return;
    }
    if (this.passive) {
      // practice dummy: stands its ground, falls when shot
      this.vel.set(0, 0, 0);
      m.root.position.copy(this.pos);
      m.root.rotation.set(0, this.yaw, 0);
      m.update(dt, this.animState());
      return;
    }
    for (const w of Object.values(this.weapons)) w.update(dt);
    this.sinceShot += dt;
    this.repath -= dt;
    this.burstPause -= dt;
    this.lastSeenAge += dt;
    this.alertAge += dt;

    // perception, a few times a second
    this.perceive -= dt;
    if (this.perceive <= 0 && ctx.live) {
      this.perceive = 0.12;
      if (this.target && !this.canSee(this.target, ctx, true)) {
        this.lastSeen = this.target.pos.clone();
        this.lastSeenAge = 0;
        this.target = null;
      }
      if (!this.target) {
        let best: Agent | null = null;
        let bestD = Infinity;
        for (const e of ctx.agents) {
          if (e.team === this.team || !e.alive) continue;
          const d = this.pos.distanceToSquared(e.pos);
          if (d < bestD && this.canSee(e, ctx, false)) { best = e; bestD = d; }
        }
        if (best) {
          this.target = best;
          this.react = this.diff.reaction * (0.75 + Math.random() * 0.5);
          // holders watching an angle for a long time react slower to the first peek
          if (this.team === 'defend' && this.alertAge > 4) this.react += 0.1;
          // attackers move in expecting a fight, so they are a touch quicker on the trigger
          if (this.team === 'attack') this.react *= 0.7;
          this.alertAge = 0;
          this.errYaw = (Math.random() * 2 - 1) * this.diff.aimError;
          this.errPitch = (Math.random() * 2 - 1) * this.diff.aimError * 0.6;
          this.aimHead = Math.random() < this.diff.headChance;
          this.crouchy = Math.random() < (this.diff === DIFFICULTY.hard || this.diff === DIFFICULTY.expert ? 0.45 : 0.2);
          // first contact: stop and take the shot, then start strafing
          this.cPhase = 'stop';
          this.strafeT = this.react + 0.2 + Math.random() * 0.3;
          this.burstLeft = 2 + Math.floor(Math.random() * 3);
        }
      }
    }

    const move = _v.set(0, 0, 0);
    let wantCrouch = 0;
    // the same top speeds as the player: CS2's 250 units/s times the gun's own factor
    const RUN = MAX_SPEED * (this.weapon.def.speed ?? 1);
    const WALK = RUN * WALK_K;
    let speed = RUN;

    const og = ctx.live ? ctx.objective(this) : null;
    if (og?.retake) this.pushed = true;
    if (this.target && !og?.commit) this.onObjective = false;
    if (this.target && ctx.live && !og?.commit) {
      // aim
      const t = this.target;
      (this.aimHead ? t.head(_b) : t.chest(_b));
      this.eye(_a);
      const dx = _b.x - _a.x, dy = _b.y - _a.y, dz = _b.z - _a.z;
      const wantYaw = Math.atan2(-dx, -dz) + this.errYaw;
      const wantPitch = Math.atan2(dy, Math.hypot(dx, dz)) + this.errPitch;
      const decay = Math.exp(-this.diff.settle * dt);
      this.errYaw *= decay;
      this.errPitch *= decay;
      const dYaw = angleDiff(wantYaw, this.yaw);
      const maxTurn = this.diff.turnSpeed * dt;
      this.yaw += Math.max(-maxTurn, Math.min(maxTurn, dYaw));
      this.pitch += Math.max(-maxTurn, Math.min(maxTurn, wantPitch - this.pitch));
      this.react -= dt;

      // fight like a CS player: plant the feet and shoot in controlled bursts; every second or two take
      // one deliberate step sideways (walked at range, run up close), counter-strafe to a stop, shoot again
      const tdist = this.pos.distanceTo(t.pos);
      const vs = Math.hypot(this.vel.x, this.vel.z);
      const accurate = RUN * 0.34;
      const sniper = this.weapon.def.cls === 'sniper';
      this.strafeT -= dt;
      if (this.strafeT <= 0) {
        // defenders holding a spot mostly stay planted, as CT holders do; so do retakers with time to spare
        const holding = this.team === 'defend' && (og?.retake ? !og.hurry : this.hold && !this.pushed);
        if (this.cPhase === 'stop' && holding && Math.random() < 0.7) {
          this.strafeT = 0.8 + Math.random() * 1.2;
        } else if (this.cPhase === 'stop') {
          this.cPhase = 'move';
          // mostly keep going the same way (a re-peek), sometimes swap sides
          this.strafe = this.strafe && Math.random() < 0.6 ? this.strafe : Math.random() < 0.5 ? -1 : 1;
          this.strafeT = 0.35 + Math.random() * 0.35;
        } else {
          this.cPhase = 'stop';
          this.strafeT = (sniper ? 2.2 : tdist > 20 ? 1.6 : 1.0) + Math.random() * 1.4;
        }
      }
      // hurt or reloading: back off toward cover instead of trading
      const retreat = (this.health < 35 || this.weapon.reloading > 0) && tdist < 30 && !this.knifeOnly;
      const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw);
      if (retreat) {
        move.set(cs * this.strafe * 0.5 + sn, 0, -sn * this.strafe * 0.5 + cs);
        speed = RUN;
      } else if (this.cPhase === 'move' && !this.knifeOnly) {
        move.set(cs * this.strafe, 0, -sn * this.strafe);
        // a holder's step is a re-peek from its spot: if it has drifted off the spot, step back onto it
        if (this.team === 'defend' && this.hold && !this.pushed) {
          const hx = this.hold.p[0] - this.pos.x, hz = this.hold.p[1] - this.pos.z, hd = Math.hypot(hx, hz);
          if (hd > 1.5) move.set(hx / hd, 0, hz / hd);
        }
        speed = tdist < 10 ? RUN : WALK;
        // running out of time: use the step to gain ground on the site instead of trading from afar
        if (og?.hurry) {
          const ox = og.x - this.pos.x, oz = og.z - this.pos.z, od = Math.hypot(ox, oz);
          if (od > 5) { move.multiplyScalar(0.5); move.x += ox / od; move.z += oz / od; move.normalize(); speed = RUN; }
        }
      } else if (vs > accurate * 0.6) {
        // counter-strafe: push against the slide to stop in a few frames
        move.set(-this.vel.x / vs, 0, -this.vel.z / vs);
        speed = RUN;
      }
      const still = vs <= accurate;
      // easy bots run and gun; everyone shoots at point blank range
      const shooting = this.burstPause <= 0 && this.react <= 0 && (still || this.diff === DIFFICULTY.easy || tdist < 4);
      if (this.knifeOnly) {
        move.set(t.pos.x - this.pos.x, 0, t.pos.z - this.pos.z).normalize();
        speed = MAX_SPEED * 1.1;
      }
      if (this.crouchy && this.cPhase === 'stop' && still && tdist > 15) wantCrouch = 1;

      const w = this.weapon;
      if (w.ammo === 0 && w.reloading <= 0) {
        if (!w.startReload() && this.hasRifle) this.current = this.current === 'rifle' ? 'pistol' : 'rifle';
      }
      // point blank with an empty gun (or sometimes just because): knife them
      this.knifeCD -= dt;
      const close = this.pos.distanceTo(t.pos) < 1.7;
      if (close && this.knifeCD <= 0 && Math.abs(dYaw) < 0.3 && (w.ammo === 0 || w.reloading > 0)) {
        this.knifeCD = 0.6;
        this.model.gesture('stab');
        ctx.knife(this);
      } else if (shooting && Math.abs(dYaw) < 0.12 && w.canFire()) {
        ctx.fire(this);
        if (--this.burstLeft <= 0) {
          // short bursts at range, longer sprays up close, then a moment to let the recoil reset
          const d = this.pos.distanceTo(this.target!.pos);
          this.burstLeft = d > 25 ? 1 + Math.floor(Math.random() * 2) : d > 10 ? 2 + Math.floor(Math.random() * 3) : 4 + Math.floor(Math.random() * 5);
          this.burstPause = d > 25 ? 0.35 + Math.random() * 0.3 : 0.2 + Math.random() * 0.25;
        }
      }
    } else {
      this.pitch *= 0.9;
      // pick where to go
      this.onObjective = false;
      if (!ctx.live) {
        // freeze time: stand still
      } else if (og?.contested && !og.commit && this.useNade(dt, ctx, og)) {
        // threw a grenade at the site on the way in
      } else if (og) {
        const d = Math.hypot(this.pos.x - og.x, this.pos.z - og.z);
        const inReach = og.reach !== undefined && d < og.reach;
        this.reachT = inReach ? this.reachT + dt : 0;
        if (d > og.r && !(inReach && (og.working || this.reachT > 0.6))) this.setGoal(og.x, og.z, ctx);
        else {
          this.goal = null; this.path = []; this.onObjective = true;
          const out = Math.atan2(this.pos.x - og.x, this.pos.z - og.z); // yaw that faces the charge
          if (og.working) {
            // kneel over it and look down at the wires
            wantCrouch = 1;
            this.yaw += angleDiff(out, this.yaw) * Math.min(1, dt * 8);
            this.pitch += (-1 - this.pitch) * Math.min(1, dt * 8);
          } else if (og.retake) {
            // cover the defuser: back to the charge, sweeping the ways in
            this.lookSweep += dt * 0.9;
            this.yaw += angleDiff(out + Math.PI + Math.sin(this.lookSweep) * 1.1, this.yaw) * Math.min(1, dt * 4);
          }
        }
      } else if (this.useNade(dt, ctx)) {
        // threw a grenade this frame
      } else if (this.lastSeen && this.lastSeenAge < 7) {
        this.setGoal(this.lastSeen.x, this.lastSeen.z, ctx);
        if (this.pos.distanceTo(this.lastSeen) < 1.2) this.lastSeen = null;
      } else if (this.team === 'attack') {
        if (this.routeIdx < this.route.length) {
          const [x, z] = this.route[this.routeIdx];
          this.setGoal(x, z, ctx);
          if (Math.hypot(this.pos.x - x, this.pos.z - z) < 2) this.routeIdx++;
        } else {
          this.hunt(ctx);
        }
      } else if (this.hold) {
        if (!this.pushed && ctx.roundClock > 35 && Math.random() < dt * 0.02) {
          this.pushed = true;
        }
        if (this.pushed) {
          this.hunt(ctx);
        } else {
          this.setGoal(this.hold.p[0], this.hold.p[1], ctx);
        }
      }

      // follow path
      if (ctx.live && this.goal && this.pathIdx < this.path.length) {
        // pass corner waypoints without stopping (the last one still has to be reached)
        while (this.pathIdx < this.path.length - 1 && Math.hypot(this.path[this.pathIdx].x - this.pos.x, this.path[this.pathIdx].z - this.pos.z) < 1.1) this.pathIdx++;
        const wp = this.path[this.pathIdx];
        const dx = wp.x - this.pos.x, dz = wp.z - this.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.5) this.pathIdx++;
        else {
          move.set(dx / d, 0, dz / d);
          // round the corner: lean toward the next waypoint while closing in on this one
          const nx = this.path[this.pathIdx + 1];
          if (nx && d < 2.5) {
            const ex = nx.x - wp.x, ez = nx.z - wp.z, el = Math.hypot(ex, ez) || 1, k = (1 - d / 2.5) * 0.7;
            move.x += (ex / el) * k; move.z += (ez / el) * k;
            move.normalize();
          }
        }
        // the defender holding: walk slowly onto spot
        if (this.hold && !this.pushed && this.pathIdx >= this.path.length - 1 && d < 3) speed = WALK;
      }

      // face movement, or watch the hold direction
      const vs = Math.hypot(this.vel.x, this.vel.z);
      const hunting = this.lastSeen && this.lastSeenAge < 7;
      if (hunting && !og && move.lengthSq() > 0) {
        // closing in on where an enemy was: pre-aim that spot and shift-walk the last stretch, quietly
        const want = Math.atan2(-(this.lastSeen!.x - this.pos.x), -(this.lastSeen!.z - this.pos.z));
        this.yaw += angleDiff(want, this.yaw) * Math.min(1, dt * 7);
        if (this.pos.distanceTo(this.lastSeen!) < 12) speed = WALK;
      } else if (move.lengthSq() > 0) {
        // face where the body is actually going (smooth), not where the next waypoint snaps to
        const want = vs > 0.8 ? Math.atan2(-this.vel.x, -this.vel.z) : Math.atan2(-move.x, -move.z);
        this.yaw += angleDiff(want, this.yaw) * Math.min(1, dt * 6);
      } else if (this.hold && !this.pushed) {
        this.lookSweep += dt * 0.6;
        const base = Math.atan2(-this.hold.look[0], -this.hold.look[1]);
        const want = base + Math.sin(this.lookSweep) * 0.5;
        this.yaw += angleDiff(want, this.yaw) * Math.min(1, dt * 3);
      }
    }

    // get out of fire
    const fire = ctx.fireAt(this.pos);
    if (fire) {
      _b.set(this.pos.x - fire.x, 0, this.pos.z - fire.z);
      if (_b.lengthSq() < 0.01) _b.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      move.add(_b.normalize().multiplyScalar(2));
      speed = RUN;
    }

    // separation so bots don't stack
    for (const o of ctx.agents) {
      if (o === this || !o.alive || (og?.reach && this.pos.distanceToSquared(_b.set(og.x, this.pos.y, og.z)) < og.reach * og.reach)) continue;
      const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 0.64 && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        move.x += (dx / d) * 0.8;
        move.z += (dz / d) * 0.8;
      }
    }

    // physics
    this.crouch += (wantCrouch - this.crouch) * Math.min(1, dt * 10);
    if (this.crouch > 0.5) speed = Math.min(speed, RUN * CROUCH_K);
    const ml = move.length();
    // same ground movement as the player: friction, then acceleration toward the wished direction
    restLegs(this, dt);
    if (this.grounded) {
      const n = Math.max(1, Math.ceil(dt / TICK - 1e-6)), h = dt / n, top = speed * Math.min(1, ml) * legSpeed(this);
      for (let i = 0; i < n; i++) {
        friction(this.vel, h);
        if (ml > 0.05) accelerate(this.vel, move.x / ml, move.z / ml, top, ACCEL, h);
      }
    }
    this.vel.y -= GRAVITY * dt;
    const res = ctx.world.move(this.pos, _a.set(this.vel.x * dt, this.vel.y * dt, this.vel.z * dt), RADIUS, this.height, this.grounded);
    this.grounded = res.grounded;
    if (res.grounded || res.hitCeil) this.vel.y = 0;

    // unstick: if we're trying to walk but not moving, re-plan
    this.stuckT += dt;
    if (this.stuckT > 1.2) {
      if (ml > 0.1 && this.pos.distanceTo(this.stuckPos) < 0.3) {
        this.repath = 0;
        if (this.goal) this.setGoal(this.goal.x + (Math.random() - 0.5) * 2, this.goal.z + (Math.random() - 0.5) * 2, ctx);
      }
      this.stuckPos.copy(this.pos);
      this.stuckT = 0;
    }

    // animate model
    m.root.position.copy(this.pos);
    m.root.rotation.set(0, this.yaw, 0);
    m.update(dt, this.animState());
  }

  private animState(): SoldierState {
    return {
      vx: this.vel.x, vz: this.vel.z, yaw: this.yaw, pitch: this.pitch, crouch: this.crouch,
      weapon: this.weapon.def.gun, sinceShot: this.sinceShot, reloading: this.weapon.reloading > 0, air: !this.grounded,
    };
  }

  private aimHead = false;

  /** Grenades: punish a spot an enemy just ducked behind, or smoke and flash the site on the way in (attackers, and defenders retaking). */
  private useNade(dt: number, ctx: BotCtx, retake?: Objective) {
    this.nadeCD -= dt;
    if (this.nadeCD > 0 || this.blind > 0) return false;
    this.nadeCD = 0.8;
    const has = (t: NadeId) => this.nades[t] > 0;
    if (this.lastSeen && this.lastSeenAge > 0.4 && this.lastSeenAge < 3.5) {
      const d = this.pos.distanceTo(this.lastSeen);
      const t: NadeId | null = has('molotov') ? 'molotov' : has('he') ? 'he' : has('flash') ? 'flash' : null;
      if (t && d > 6 && d < 26 && Math.random() < 0.45 && ctx.throwNade(this, t, this.lastSeen)) { this.nadeCD = 4; return true; }
    }
    if (this.utility < 2 && (retake || (this.team === 'attack' && ctx.roundClock < 70))) {
      const s = retake ?? ctx.attackSite();
      const d = Math.hypot(this.pos.x - s.x, this.pos.z - s.z);
      const t: NadeId | null = has('smoke') && this.utility === 0 ? 'smoke' : has('flash') ? 'flash' : null;
      if (t && d > 8 && d < 30) {
        // smoke the far side of the site (or the charge itself, to defuse inside it); flash just over it
        const k = t === 'smoke' && !retake ? 0.35 : 0;
        _b.set(s.x + (s.x - this.pos.x) / d * k * 6, 0, s.z + (s.z - this.pos.z) / d * k * 6);
        if (t === 'flash') _b.y = 2.5;
        if (ctx.throwNade(this, t, _b)) { this.utility++; this.nadeCD = 1.2; return true; }
      }
    }
    return false;
  }

  private hunt(ctx: BotCtx) {
    if (this.repath > 0 && this.goal) return;
    let best: Agent | null = null;
    let bd = Infinity;
    for (const e of ctx.agents) {
      if (e.team === this.team || !e.alive) continue;
      const d = this.pos.distanceToSquared(e.pos);
      if (d < bd) { bd = d; best = e; }
    }
    if (best) {
      this.repath = 0;
      this.setGoal(best.pos.x + (Math.random() - 0.5) * 4, best.pos.z + (Math.random() - 0.5) * 4, ctx);
      this.repath = 3;
    }
  }

  muzzleWorld(out: THREE.Vector3) {
    this.model.root.updateMatrixWorld();
    return this.model.muzzle.getWorldPosition(out);
  }
}

export function angleDiff(a: number, b: number) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
