import * as THREE from 'three';
import { Agent, RADIUS, Team } from './agent';
import { HOLDS, LANES, NavGrid } from './map';
import { World } from './physics';

export type DifficultyId = 'easy' | 'normal' | 'hard';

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
};

/** What a bot needs from the match. */
export interface BotCtx {
  world: World;
  nav: NavGrid;
  agents: Agent[];
  roundClock: number; // seconds since round went live
  live: boolean;
  fire(a: Agent): void;
}

const TEAM_COLOR: Record<Team, number> = { attack: 0x3b6fd6, defend: 0xd9772c };
const TEAM_DARK: Record<Team, number> = { attack: 0x1f3c78, defend: 0x7a3d12 };

const _v = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

const RUN = 5.0;
const GRAVITY = 18;

/** Simple blocky soldier. Built from boxes so it costs a handful of draw calls. */
function buildModel(team: Team) {
  const root = new THREE.Group();
  const body = new THREE.Group(); // moves down when crouching
  root.add(body);
  const cloth = new THREE.MeshLambertMaterial({ color: TEAM_COLOR[team] });
  const dark = new THREE.MeshLambertMaterial({ color: TEAM_DARK[team] });
  const skin = new THREE.MeshLambertMaterial({ color: 0xc99a74 });
  const gunMat = new THREE.MeshLambertMaterial({ color: 0x222222 });

  const legGeo = new THREE.BoxGeometry(0.2, 0.85, 0.22);
  legGeo.translate(0, -0.425, 0);
  const legL = new THREE.Mesh(legGeo, dark);
  const legR = new THREE.Mesh(legGeo, dark);
  legL.position.set(-0.12, 0.85, 0);
  legR.position.set(0.12, 0.85, 0);
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.3), cloth);
  torso.position.y = 1.15;
  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.36, 0.34), dark);
  vest.position.y = 1.2;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, 0.26), skin);
  head.position.y = 1.6;
  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.13, 0.3), dark);
  helmet.position.y = 1.74;
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.5), cloth);
  arm.position.set(0.18, 1.25, -0.25);
  const gun = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, 0.7), gunMat);
  gun.position.set(0.12, 1.3, -0.5);
  body.add(legL, legR, torso, vest, head, helmet, arm, gun);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0.12, 1.32, -0.88);
  body.add(muzzle);
  return { root, body, legL, legR, muzzle };
}

export class Bot extends Agent {
  model: ReturnType<typeof buildModel>;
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
  private route: [number, number][] = [];
  private routeIdx = 0;
  private hold: (typeof HOLDS)[number] | null = null;
  private pushed = false;
  private walkPhase = 0;
  private deadT = 0;
  private stuckT = 0;
  private stuckPos = new THREE.Vector3();
  private lookSweep = Math.random() * 6;

  constructor(name: string, team: Team, diff: Difficulty) {
    super(name, team);
    this.diff = diff;
    this.model = buildModel(team);
  }

  /** Called at round start with this bot's plan. */
  plan(laneOrHold: number) {
    this.path = [];
    this.goal = null;
    this.target = null;
    this.lastSeen = null;
    this.pushed = false;
    this.deadT = 0;
    this.model.root.rotation.set(0, 0, 0);
    this.model.root.visible = true;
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
    if (dist > 70) return false;
    if (!ignoreFov && dist > 5) {
      const want = Math.atan2(-(e.pos.x - this.pos.x), -(e.pos.z - this.pos.z));
      if (Math.abs(angleDiff(want, this.yaw)) > this.diff.fov / 2) return false;
    }
    this.eye(_a);
    return ctx.world.clear(_a, e.head(_b)) || ctx.world.clear(_a, e.chest(_b));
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
      m.root.rotation.x = Math.min(Math.PI / 2, this.deadT * 6) * -1;
      m.root.position.y = this.pos.y - Math.min(0.2, this.deadT);
      if (this.deadT > 6) m.root.visible = false;
      return;
    }
    for (const w of Object.values(this.weapons)) w.update(dt);
    this.sinceShot += dt;
    this.repath -= dt;
    this.burstPause -= dt;
    this.lastSeenAge += dt;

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
          this.errYaw = (Math.random() * 2 - 1) * this.diff.aimError;
          this.errPitch = (Math.random() * 2 - 1) * this.diff.aimError * 0.6;
          this.aimHead = Math.random() < this.diff.headChance;
        }
      }
    }

    const move = _v.set(0, 0, 0);
    let wantCrouch = 0;
    let speed = RUN;

    if (this.target && ctx.live) {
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

      // strafe a little between bursts, stand still while shooting
      this.strafeT -= dt;
      if (this.strafeT <= 0) {
        this.strafeT = 0.4 + Math.random() * 0.8;
        this.strafe = Math.random() < 0.35 ? 0 : Math.random() < 0.5 ? -1 : 1;
      }
      const shooting = this.burstPause <= 0 && this.react <= 0;
      if (!shooting && this.strafe) {
        move.set(Math.cos(this.yaw) * this.strafe, 0, -Math.sin(this.yaw) * this.strafe);
        speed = 2.6;
      }
      if (this.diff === DIFFICULTY.hard && shooting && this.pos.distanceTo(t.pos) > 15) wantCrouch = 1;

      const w = this.weapon;
      if (w.ammo === 0 && w.reloading <= 0) {
        if (!w.startReload()) this.current = this.current === 'rifle' ? 'pistol' : 'rifle';
      }
      if (shooting && Math.abs(dYaw) < 0.12 && w.canFire()) {
        ctx.fire(this);
        if (--this.burstLeft <= 0) {
          this.burstLeft = 3 + Math.floor(Math.random() * 5);
          this.burstPause = 0.2 + Math.random() * 0.35;
        }
      }
    } else {
      this.pitch *= 0.9;
      // pick where to go
      if (!ctx.live) {
        // freeze time: stand still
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
        const wp = this.path[this.pathIdx];
        const dx = wp.x - this.pos.x, dz = wp.z - this.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.5) this.pathIdx++;
        else move.set(dx / d, 0, dz / d);
        // the defender holding: walk slowly onto spot
        if (this.hold && !this.pushed && this.pathIdx >= this.path.length - 1 && d < 3) speed = 2.6;
      }

      // face movement, or watch the hold direction
      if (move.lengthSq() > 0) {
        const want = Math.atan2(-move.x, -move.z);
        this.yaw += angleDiff(want, this.yaw) * Math.min(1, dt * 8);
      } else if (this.hold && !this.pushed) {
        this.lookSweep += dt * 0.6;
        const base = Math.atan2(-this.hold.look[0], -this.hold.look[1]);
        const want = base + Math.sin(this.lookSweep) * 0.5;
        this.yaw += angleDiff(want, this.yaw) * Math.min(1, dt * 3);
      }
    }

    // separation so bots don't stack
    for (const o of ctx.agents) {
      if (o === this || !o.alive) continue;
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
    if (this.crouch > 0.5) speed = Math.min(speed, 2);
    const ml = move.length();
    if (ml > 1) move.divideScalar(ml);
    const k = Math.min(1, dt * 12);
    this.vel.x += (move.x * speed - this.vel.x) * k;
    this.vel.z += (move.z * speed - this.vel.z) * k;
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
    const spd = Math.hypot(this.vel.x, this.vel.z);
    this.walkPhase += spd * dt * 2.2;
    const swing = Math.sin(this.walkPhase) * Math.min(1, spd / 3) * 0.6;
    m.legL.rotation.x = swing;
    m.legR.rotation.x = -swing;
    m.root.position.copy(this.pos);
    m.root.rotation.y = this.yaw;
    m.body.position.y = -this.crouch * 0.5;
  }

  private aimHead = false;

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
