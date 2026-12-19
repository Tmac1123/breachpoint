import * as THREE from 'three';
import { Agent, Team } from './agent';
import { Bot, BotCtx, DIFFICULTY, DifficultyId } from './bot';
import { Effects } from './effects';
import { Hud } from './hud';
import { Input } from './input';
import { BuiltMap, SPAWNS } from './map';
import { rayBox, raySphere } from './physics';
import { Player, RUN_SPEED } from './player';
import { Sfx } from './audio';
import type { Quality } from './graphics';

export interface Settings {
  difficulty: DifficultyId;
  teamSize: number;
  sensitivity: number;
  quality: Quality;
  autoRes: boolean;
  volume: number;
}

export const WIN_ROUNDS = 7;
const ROUND_TIME = 105;
const FREEZE_TIME = 4;
const END_TIME = 4.5;

const NAMES_A = ['Rook', 'Vega', 'Kilo', 'Juno', 'Mako', 'Tarn'];
const NAMES_D = ['Brask', 'Ozzy', 'Nyx', 'Dune', 'Hale', 'Quill', 'Rho'];

const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const _n = new THREE.Vector3();
const _p = new THREE.Vector3();
const _m = new THREE.Vector3();
const _h = new THREE.Vector3();
const _bmin = new THREE.Vector3();
const _bmax = new THREE.Vector3();

type State = 'freeze' | 'live' | 'end' | 'over';

function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** One offline match: you plus bot teammates against bots, first to 7 rounds. */
export class Match {
  player: Player;
  bots: Bot[] = [];
  agents: Agent[] = [];
  state: State = 'freeze';
  stateT = FREEZE_TIME;
  roundClock = 0;
  timeLeft = ROUND_TIME;
  score = { attack: 0, defend: 0 };
  round = 0;
  onOver: (won: boolean) => void = () => {};
  private spotted = new Set<Agent>();
  private spotT = 0;
  private specIdx = 0;
  private ctx: BotCtx;

  constructor(
    private scene: THREE.Scene,
    private map: BuiltMap,
    private hud: Hud,
    private fx: Effects,
    private sfx: Sfx,
    public settings: Settings,
    aspect: number,
  ) {
    this.player = new Player(aspect);
    this.player.sensitivity = settings.sensitivity;
    this.agents.push(this.player);
    const diff = DIFFICULTY[settings.difficulty];
    const n = settings.teamSize;
    for (let i = 0; i < n - 1; i++) this.addBot(new Bot(NAMES_A[i], 'attack', diff));
    for (let i = 0; i < n; i++) this.addBot(new Bot(NAMES_D[i], 'defend', diff));
    const self = this;
    this.ctx = {
      world: map.world,
      nav: map.nav,
      agents: this.agents,
      get roundClock() { return self.roundClock; },
      get live() { return self.state === 'live'; },
      fire: (a) => this.fire(a),
    };
    this.startRound();
  }

  private addBot(b: Bot) {
    this.bots.push(b);
    this.agents.push(b);
    this.scene.add(b.model.root);
  }

  dispose() {
    for (const b of this.bots) this.scene.remove(b.model.root);
  }

  startRound() {
    this.round++;
    this.state = 'freeze';
    this.stateT = FREEZE_TIME;
    this.roundClock = 0;
    this.timeLeft = ROUND_TIME;
    this.fx.clearDecals();
    this.hud.clearFeed();
    const aSpawns = shuffle(SPAWNS.attack.slice(1));
    const dSpawns = shuffle(SPAWNS.defend.slice());
    const [px, pz] = SPAWNS.attack[0];
    this.player.respawn(px, pz, -Math.PI / 2);
    const lanes = shuffle([0, 1, 2, 0, 1, 2]);
    const holds = shuffle([...Array(10).keys()]);
    let ai = 0, di = 0;
    for (const b of this.bots) {
      if (b.team === 'attack') {
        const [x, z] = aSpawns[ai % aSpawns.length];
        b.respawn(x, z, -Math.PI / 2);
        b.plan(lanes[ai]);
        ai++;
      } else {
        const [x, z] = dSpawns[di % dSpawns.length];
        b.respawn(x, z, Math.PI / 2);
        b.plan(holds[di]);
        di++;
      }
    }
    this.hud.message(`Round ${this.round}`, 'Get ready');
    this.hud.spectate(null);
  }

  /** Resolve one shot from any agent. Hitscan against map boxes and enemy hitboxes. */
  fire(a: Agent) {
    const w = a.weapon;
    if (!w.canFire()) return;
    w.ammo--;
    w.cooldown = w.def.interval;
    a.eye(_o);
    if (a instanceof Player) a.aimDir(_d);
    else a.forward(_d);

    // inaccuracy
    const speed = Math.hypot(a.vel.x, a.vel.z);
    let spread = w.def.baseSpread + w.def.moveSpread * Math.min(1, speed / RUN_SPEED) ** 1.5;
    if (!a.grounded) spread += w.def.airSpread;
    spread += Math.min(a.shotIndex, 10) * 0.0025;
    if (a.crouch > 0.5) spread *= 0.75;
    if (a instanceof Bot) spread = spread * a.diff.spreadMul + 0.004;
    if (spread > 0) {
      const ang = Math.random() * Math.PI * 2;
      const r = spread * Math.sqrt(Math.random());
      const up = Math.abs(_d.y) > 0.99 ? _n.set(1, 0, 0) : _n.set(0, 1, 0);
      const right = _p.crossVectors(_d, up).normalize();
      const up2 = _n.crossVectors(right, _d).normalize();
      _d.addScaledVector(right, Math.cos(ang) * r).addScaledVector(up2, Math.sin(ang) * r).normalize();
    }

    const range = w.def.range;
    const tMap = this.map.world.ray(_o, _d, range, _n);
    let best = tMap === Infinity ? range : tMap;
    let victim: Agent | null = null;
    let head = false;
    for (const e of this.agents) {
      if (!e.alive || e.team === a.team) continue;
      const th = raySphere(_o, _d, e.head(_h), 0.17, best);
      if (th < best) { best = th; victim = e; head = true; }
      const tb = rayBox(_o, _d, e.bodyMin(_bmin), e.bodyMax(_bmax), best).t;
      if (tb < best) { best = tb; victim = e; head = false; }
    }
    _p.copy(_o).addScaledVector(_d, best);

    // visuals and sound
    if (a instanceof Player) {
      a.onFired();
      a.muzzleWorld(_m);
      this.fx.muzzleLight(_m);
      this.fx.casing(_m, _h.set(Math.cos(a.yaw), 0, -Math.sin(a.yaw)));
      this.sfx.shot(w.def.id);
    } else {
      a.shotIndex++;
      (a as Bot).muzzleWorld(_m);
      this.fx.flash(_m);
      this.sfx.shot(w.def.id, this.player.camera, _m);
    }
    a.sinceShot = 0;
    if (Math.random() < 0.6) this.fx.tracer(_m, _p);
    for (const b of this.bots) b.hear(a.pos, a.team);

    if (victim) {
      this.fx.puff(_p, true);
      this.damage(a, victim, w.def.damage * (head ? w.def.headMult : 1), head);
    } else if (tMap !== Infinity) {
      this.fx.impact(_p, _n);
    }
  }

  private damage(from: Agent, to: Agent, amount: number, head: boolean) {
    to.health -= amount;
    const killed = to.health <= 0;
    if (from.isPlayer) {
      this.hud.hit(head, killed);
      this.sfx.hit(head);
    }
    if (to.isPlayer) {
      this.hud.hurt();
      this.sfx.hurt();
    }
    if (to instanceof Bot) to.onHurt(from);
    if (killed) {
      to.alive = false;
      to.health = 0;
      to.deaths++;
      from.kills++;
      this.hud.kill(from, to, head);
      if (to.isPlayer) this.specIdx = 0;
    }
  }

  private aliveCount(t: Team) {
    let n = 0;
    for (const a of this.agents) if (a.team === t && a.alive) n++;
    return n;
  }

  private endRound(winner: Team, reason: string) {
    this.state = 'end';
    this.stateT = END_TIME;
    this.score[winner]++;
    const won = winner === this.player.team;
    this.sfx.roundEnd(won);
    const over = this.score[winner] >= WIN_ROUNDS;
    this.hud.message(won ? 'Round won' : 'Round lost', `${reason} · ${this.score.attack} – ${this.score.defend}`);
    if (over) {
      this.state = 'over';
      setTimeout(() => this.onOver(won), 2500);
    }
  }

  update(dt: number, input: Input) {
    const p = this.player;
    // state machine
    if (this.state === 'freeze') {
      this.stateT -= dt;
      this.hud.message(`Round ${this.round}`, `Starts in ${Math.ceil(this.stateT)}`);
      if (this.stateT <= 0) {
        this.state = 'live';
        this.hud.message('', '');
        this.sfx.roundStart();
      }
    } else if (this.state === 'live') {
      this.roundClock += dt;
      this.timeLeft -= dt;
      if (this.aliveCount('defend') === 0) this.endRound('attack', 'Hold eliminated');
      else if (this.aliveCount('attack') === 0) this.endRound('defend', 'Breach eliminated');
      else if (this.timeLeft <= 0) this.endRound('defend', 'Time ran out');
    } else if (this.state === 'end') {
      this.stateT -= dt;
      if (this.stateT <= 0) this.startRound();
    }

    const frozen = this.state === 'freeze';
    if (p.alive) {
      p.update(dt, input, this.map.world, frozen, () => this.sfx.reload());
      if (p.fireRequest && this.state !== 'over') this.fire(p);
      else if (input.mouseClicked && p.weapon.ammo === 0 && p.weapon.reloading <= 0) this.sfx.click();
      this.hud.spectate(null);
    } else {
      this.spectate(input);
    }

    for (const b of this.bots) b.update(dt, this.ctx);

    // radar: enemies the player can see, or that just fired
    this.spotT -= dt;
    if (this.spotT <= 0) {
      this.spotT = 0.2;
      this.spotted.clear();
      const eye = p.alive ? p.eye(_o) : null;
      for (const e of this.agents) {
        if (e.team === p.team || !e.alive) continue;
        if (e.sinceShot < 0.6) { this.spotted.add(e); continue; }
        if (eye && this.map.world.clear(eye, e.chest(_h))) this.spotted.add(e);
        for (const ally of this.bots) if (ally.team === p.team && ally.target === e) this.spotted.add(e);
      }
    }

    // HUD
    const viewer = p.alive ? p : this.spectateTarget() ?? p;
    this.hud.setStats(viewer);
    this.hud.setRound(this.timeLeft, this.score.attack, this.score.defend, this.agents);
    const w = p.weapon.def;
    const sp = p.speed();
    this.hud.crosshair((w.moveSpread * Math.min(1, sp / RUN_SPEED) + (p.grounded ? 0 : w.airSpread) + Math.min(p.shotIndex, 10) * 0.0025) * 300);
    this.hud.drawRadar(viewer.pos.x, viewer.pos.z, viewer.yaw, this.agents, this.spotted, p.team);
    this.hud.scoreboard(input.down('Tab'), this.agents);
  }

  private spectateTarget(): Agent | null {
    const allies = this.bots.filter((b) => b.team === this.player.team && b.alive);
    if (!allies.length) return null;
    return allies[this.specIdx % allies.length];
  }

  private spectate(input: Input) {
    if (input.mouseClicked) this.specIdx++;
    const t = this.spectateTarget();
    const cam = this.player.camera;
    if (!t) {
      // nobody left: slow overhead view of the action
      cam.position.lerp(_p.set(this.player.pos.x, 14, this.player.pos.z + 6), 0.05);
      cam.lookAt(this.player.pos);
      this.hud.spectate(null);
      return;
    }
    t.eye(_o);
    t.forward(_d);
    _d.y = 0;
    _d.normalize();
    const want = _p.copy(_o).addScaledVector(_d, -2.6).add(_n.set(0, 0.7, 0));
    // keep camera out of walls
    const back = _m.subVectors(want, _o);
    const len = back.length();
    back.divideScalar(len);
    const hit = this.map.world.ray(_o, back, len);
    if (hit !== Infinity) want.copy(_o).addScaledVector(back, Math.max(0.3, hit - 0.25));
    cam.position.lerp(want, 0.25);
    cam.lookAt(_o.addScaledVector(_d, 4));
    this.hud.spectate(t.name);
  }
}
