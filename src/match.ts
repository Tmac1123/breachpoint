import * as THREE from 'three';
import { Agent, Team } from './agent';
import { Bot, BotCtx, DIFFICULTY } from './bot';
import { Effects } from './effects';
import { Hud } from './hud';
import { Input } from './input';
import { BuiltMap, LANES, SITES, SPAWNS, type Site } from './map';
import { available, botBuy, buy, teamPlan, CATS, earn, ITEMS, ItemId, type ItemCat, KILL_REWARD, lossBonus, NADE_NAME, NADES, type NadeId, REWARD } from './economy';
import type { Ambient } from './ambient';
import { Grenades, GRAV, type Thrown } from './grenades';
import { GUNS, type GunId } from './weapons';
import { rayBox, raySphere } from './physics';
import { Player, RUN_SPEED } from './player';
import { Sfx } from './audio';

import type { Settings } from './settings';
export type { Settings };

export const WIN_ROUNDS = 7;
const ROUND_TIME = 115; // CS2: 1:55
const FREEZE_TIME = 12;
const BUY_WINDOW = 20; // seconds into the live round you can still buy in spawn (CS2: 20)
const BUY_RADIUS = 11;
const PLANT_TIME = 3.2;
const DEFUSE_TIME = 10; // CS2: 10 s, 5 s with a kit
const KIT_DEFUSE_TIME = 5;
const CHARGE_TIME = 40;
const END_TIME = 4.5;

const NAMES_A = ['Rook', 'Vega', 'Kilo', 'Juno', 'Mako', 'Tarn'];
const NAMES_D = ['Brask', 'Ozzy', 'Nyx', 'Dune', 'Hale', 'Quill', 'Rho'];

const _aim = new THREE.Vector3();
const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const _n = new THREE.Vector3();
const _p = new THREE.Vector3();
const _m = new THREE.Vector3();
const _h = new THREE.Vector3();
const _bmin = new THREE.Vector3();
const _bmax = new THREE.Vector3();

type State = 'freeze' | 'live' | 'end' | 'over';

interface Charge {
  state: 'carried' | 'dropped' | 'planted' | 'defused' | 'exploded';
  carrier: Agent | null;
  pos: THREE.Vector3;
  site: Site; // the site the carrier is heading for (bots)
  timer: number;
  progress: number; // plant or defuse progress, seconds
  worker: Agent | null; // who is planting or defusing
  beepT: number;
}

function chargeMesh() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.22), new THREE.MeshStandardMaterial({ color: 0x2e3326, roughness: 0.7 }));
  body.position.y = 0.06;
  const pad = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.02, 0.1), new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.4 }));
  pad.position.set(-0.05, 0.13, 0);
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), new THREE.MeshStandardMaterial({ color: 0xff2a1a, emissive: 0xff2a1a, emissiveIntensity: 0 }));
  led.position.set(0.1, 0.13, 0.04);
  led.name = 'led';
  g.add(body, pad, led);
  g.traverse((o) => (o.castShadow = true));
  g.visible = false;
  return g;
}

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
  charge: Charge = { state: 'carried', carrier: null, pos: new THREE.Vector3(), site: SITES[0], timer: 0, progress: 0, worker: null, beepT: 0 };
  private chargeObj = chargeMesh();
  /** Outline of the buy zone on the ground, shown during buy time. */
  private zoneObj = buyZoneMesh();
  private buyCur = { x: 0, y: 0 };
  /** CS2 rules: both teams start one loss up, so the pistol-round loser gets $1,900. */
  private lossStreak = { attack: 1, defend: 1 };
  /** Was the charge planted this round (attackers' consolation money). */
  private plantedThisRound = false;
  buyOpen = false;
  buyCat: ItemCat | null = null;
  /** Birds, cloth, breakables and the sound bed (owned by the map, shared across matches). */
  ambient: Ambient | null = null;
  nades: Grenades;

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
    this.player.setKnifeSkin(settings.knifeSkin);
    this.applySettings(settings);
    this.nades = new Grenades(scene, fx.particles);
    this.nades.onPop = (n) => this.pop(n);
    fx.onTink = () => this.sfx.tink();
    this.nades.onBounce = (n) => this.sfx.bounce(this.player.camera, n.pos, n.type === 'molotov');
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
      clear: (a, b) => this.sightClear(a, b),
      throwNade: (b, type, at) => this.botThrow(b, type, at),
      fireAt: (p) => this.nades.fireAt(p)?.pos ?? null,
      attackSite: () => this.charge.site,
      knife: (b) => this.knife(b, false),
      objective: (b) => this.objectiveFor(b),
    };
    scene.add(this.chargeObj);
    this.zoneObj.position.set(SPAWNS.attack[0][0], 0.025, SPAWNS.attack[0][1]);
    scene.add(this.zoneObj);
    this.startRound();
  }

  private addBot(b: Bot) {
    this.bots.push(b);
    this.agents.push(b);
    this.scene.add(b.model.root);
  }

  private pxPerTan() { return innerHeight / 2 / Math.tan((this.player.camera.fov * Math.PI) / 360); }

  /** Mouse, view and crosshair settings can change mid-match from the pause menu. */
  applySettings(st: Settings) {
    this.settings = st;
    const p = this.player;
    p.sensitivity = st.sensitivity;
    p.zoomRatio = st.zoomRatio;
    p.invertY = st.invertY;
    p.setFov(st.fov);
    p.setViewmodel(st.vmFov, st.vmX, st.vmY, st.vmZ, st.vmLeft, st.vmBob);
    this.hud.applySettings(st);
  }

  dispose() {
    for (const b of this.bots) this.scene.remove(b.model.root);
    this.scene.remove(this.chargeObj);
    this.scene.remove(this.zoneObj);
  }

  /** Can the player open the buy menu right now? */
  canShop() {
    const p = this.player;
    if (!p.alive) return false;
    if (this.state === 'freeze') return true;
    return this.state === 'live' && this.roundClock < BUY_WINDOW && Math.hypot(p.pos.x - SPAWNS.attack[0][0], p.pos.z - SPAWNS.attack[0][1]) < BUY_RADIUS;
  }

  /** Seconds of buy time left this round (freeze time counts). */
  buyTimeLeft() {
    return this.state === 'freeze' ? this.stateT + BUY_WINDOW : this.state === 'live' ? BUY_WINDOW - this.roundClock : 0;
  }

  private openBuy(open: boolean) {
    this.buyOpen = open;
    if (open) this.buyCur = { x: innerWidth / 2, y: innerHeight / 2 };
  }

  playerBuy(id: ItemId) {
    if (!this.canShop()) return false;
    const ok = buy(this.player, id);
    if (ok) {
      this.sfx.buy();
      if (id in GUNS) this.player.switchTo(GUNS[id as GunId].id, true);
    } else this.sfx.click();
    return ok;
  }

  private objectiveFor(b: Bot): { x: number; z: number; r: number } | null {
    const c = this.charge;
    if (b.team === 'attack') {
      if (c.state === 'carried' && c.carrier === b) return this.roundClock > 5 ? { x: c.site.x, z: c.site.z, r: 2.2 } : null;
      if (c.state === 'dropped') {
        // nearest living attacker fetches it
        let best: Agent | null = null, bd = Infinity;
        for (const a of this.agents) if (a.team === 'attack' && a.alive && !a.isPlayer) { const d = a.pos.distanceToSquared(c.pos); if (d < bd) { bd = d; best = a; } }
        return best === b ? { x: c.pos.x, z: c.pos.z, r: 0.4 } : null;
      }
      if (c.state === 'planted') {
        const k = this.bots.indexOf(b);
        return { x: c.pos.x + Math.cos(k * 2.1) * 4, z: c.pos.z + Math.sin(k * 2.1) * 4, r: 1.5 };
      }
      return null;
    }
    if (c.state === 'planted') {
      let best: Agent | null = null, bd = Infinity;
      for (const a of this.agents) if (a.team === 'defend' && a.alive && !a.isPlayer) { const d = a.pos.distanceToSquared(c.pos); if (d < bd) { bd = d; best = a; } }
      return best === b ? { x: c.pos.x, z: c.pos.z, r: 0.8 } : { x: c.pos.x, z: c.pos.z, r: 6 };
    }
    return null;
  }

  private inSite(a: Agent): Site | null {
    for (const s of SITES) if (Math.hypot(a.pos.x - s.x, a.pos.z - s.z) < s.r) return s;
    return null;
  }

  private updateCharge(dt: number, input: Input) {
    const c = this.charge;
    const p = this.player;
    const holdE = input.down('KeyE');
    if (c.state === 'carried' && c.carrier && !c.carrier.alive) {
      c.carrier.carrying = false;
      c.pos.set(c.carrier.pos.x, 0, c.carrier.pos.z);
      c.carrier = null;
      c.state = 'dropped';
      if (p.team === 'attack') this.hud.notice('The charge was dropped');
    }
    if (c.state === 'dropped') {
      for (const a of this.agents) {
        if (a.team !== 'attack' || !a.alive || a.pos.distanceTo(c.pos) > 1.1) continue;
        c.state = 'carried'; c.carrier = a; a.carrying = true;
        if (a.isPlayer) this.hud.notice('You picked up the charge');
        break;
      }
    }
    // planting
    if (c.state === 'carried' && c.carrier) {
      const a = c.carrier;
      const site = this.inSite(a);
      const still = Math.hypot(a.vel.x, a.vel.z) < 1 && a.grounded;
      const trying = site && still && (a.isPlayer ? holdE : (a as Bot).onObjective);
      if (trying) {
        c.worker = a;
        c.progress += dt;
        if (c.progress >= PLANT_TIME) {
          c.state = 'planted'; c.carrier = null; a.carrying = false;
          c.pos.set(a.pos.x, 0, a.pos.z);
          c.timer = CHARGE_TIME; c.progress = 0; c.worker = null; c.beepT = 0;
          earn(a, REWARD.plant);
          this.plantedThisRound = true;
          this.sfx.planted();
          this.hud.notice(`Charge planted at site ${site!.id}`);
          for (const b of this.bots) if (b.team === 'defend') b.hear(c.pos, 'attack');
        }
      } else if (c.worker === a) { c.progress = 0; c.worker = null; }
    }
    // ticking and defusing
    if (c.state === 'planted') {
      c.timer -= dt;
      c.beepT -= dt;
      const led = this.chargeObj.getObjectByName('led') as THREE.Mesh;
      const rate = c.timer > 10 ? 1 : c.timer > 4 ? 0.5 : 0.2;
      if (c.beepT <= 0) { c.beepT = rate; this.sfx.chargeBeep(); }
      (led.material as THREE.MeshStandardMaterial).emissiveIntensity = c.beepT > rate - 0.08 ? 6 : 0.3;
      let defuser: Agent | null = null;
      for (const a of this.agents) {
        if (a.team !== 'defend' || !a.alive || a.pos.distanceTo(c.pos) > 1.4) continue;
        const still = Math.hypot(a.vel.x, a.vel.z) < 1;
        if (still && (a.isPlayer ? holdE : (a as Bot).onObjective)) { defuser = a; break; }
      }
      if (defuser) {
        if (c.worker !== defuser) { c.worker = defuser; c.progress = 0; }
        c.progress += dt;
        if (c.progress >= (defuser.kit ? KIT_DEFUSE_TIME : DEFUSE_TIME)) {
          c.state = 'defused';
          earn(defuser, REWARD.defuse);
          this.endRound('defend', 'Charge defused');
        }
      } else { c.worker = null; c.progress = 0; }
      if (c.state === 'planted' && c.timer <= 0) this.detonate();
    }
    this.chargeObj.visible = c.state === 'dropped' || c.state === 'planted' || c.state === 'defused';
    this.chargeObj.position.copy(c.pos);
    // HUD: progress bar and hints for the player
    const working = c.worker === p && c.progress > 0;
    const total = c.state === 'planted' ? (p.kit ? KIT_DEFUSE_TIME : DEFUSE_TIME) : PLANT_TIME;
    this.hud.progress(working ? (c.state === 'planted' ? 'Defusing' : 'Planting') : null, c.progress / total);
    let hint = '';
    if (p.alive && this.state === 'live') {
      if (p.carrying) hint = this.inSite(p) ? 'Hold E to plant the charge' : 'You carry the charge: plant it at site A or B';
      else if (c.state === 'planted' && p.team === 'defend' && p.pos.distanceTo(c.pos) < 1.4) hint = p.kit ? 'Hold E to defuse (kit: 5 s)' : 'Hold E to defuse';
    }
    this.hud.hint(hint);
  }

  private detonate() {
    const c = this.charge;
    c.state = 'exploded';
    this.sfx.explosion();
    this.fx.blast(c.pos, 2.6);
    this.nades.clearSmoke(c.pos, 8);
    this.ambient?.blast(c.pos, 14);
    for (const a of this.agents) {
      if (!a.alive) continue;
      const d = a.pos.distanceTo(c.pos);
      if (d < 14) {
        a.health -= 220 * (1 - d / 14);
        if (a.health <= 0) { a.health = 0; a.alive = false; a.deaths++; a.loseLoadout(); if (a.isPlayer) this.specIdx = 0; }
      }
    }
    this.endRound('attack', 'Charge detonated');
  }

  startRound() {
    this.round++;
    this.plantedThisRound = false;
    this.state = 'freeze';
    this.stateT = FREEZE_TIME;
    this.roundClock = 0;
    this.timeLeft = ROUND_TIME;
    this.fx.clearDecals();
    this.ambient?.reset();
    this.nades.clear();
    this.fx.setFire(null);
    this.hud.clearFeed();
    const aSpawns = shuffle(SPAWNS.attack.slice(1));
    const dSpawns = shuffle(SPAWNS.defend.slice());
    const [px, pz] = SPAWNS.attack[0];
    this.player.respawn(px, pz, -Math.PI / 2);
    for (const team of ['attack', 'defend'] as const) {
      const mates = this.bots.filter((b) => b.team === team);
      const them = team === 'attack' ? 'defend' : 'attack';
      const plan = teamPlan(mates, this.round === 1, this.score[them] === WIN_ROUNDS - 1);
      for (const b of mates) botBuy(b, plan);
    }
    // attackers push one site together, with one player on another route
    const site = SITES[Math.random() < 0.5 ? 0 : 1];
    const toSite = LANES.map((l) => Math.min(...l.map(([x, z]) => Math.hypot(x - site.x, z - site.z))) < site.r + 4);
    const mainL = shuffle(LANES.map((_, i) => i).filter((i) => toSite[i]));
    const otherL = shuffle(LANES.map((_, i) => i).filter((i) => !toSite[i]));
    const main = mainL[0];
    const lanes = [mainL[0], mainL[1 % mainL.length], otherL[0] ?? main, mainL[0], mainL[1 % mainL.length], otherL[1 % Math.max(1, otherL.length)] ?? main];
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
    // hand the charge to one attacker
    const attackers = this.agents.filter((a) => a.team === 'attack');
    const onMain = attackers.filter((a) => !(a instanceof Bot) || toSite[a.lane]);
    const carrier = onMain[Math.floor(Math.random() * onMain.length)];
    carrier.carrying = true;
    const c = this.charge;
    c.state = 'carried'; c.carrier = carrier; c.progress = 0; c.worker = null; c.timer = 0;
    c.site = site;
    // first round: open the shop so new players see where buying happens
    this.openBuy(this.round === 1);
    this.hud.message(`Round ${this.round}`, 'Buy time');
    this.hud.spectate(null);
    if (carrier.isPlayer) this.hud.notice('You carry the charge: plant it at site A or B');
  }

  /** Resolve one shot from any agent. Hitscan against map boxes and enemy hitboxes. */
  fire(a: Agent) {
    const w = a.weapon;
    if (!w.canFire()) return;
    w.ammo--;
    w.cooldown = w.def.interval;
    a.eye(_o);
    if (a instanceof Player) a.aimDir(_aim);
    else a.forward(_aim);

    // inaccuracy
    const def = w.def;
    const speed = Math.hypot(a.vel.x, a.vel.z);
    let spread = def.baseSpread + def.moveSpread * Math.min(1, speed / RUN_SPEED) ** 1.5;
    if (!a.grounded) spread += def.airSpread;
    spread += Math.min(a.shotIndex, 10) * 0.0025;
    if (a.crouch > 0.5) spread *= 0.75;
    if (def.scope) {
      const scoped = a instanceof Player ? a.scoped : true; // bots always "scope"
      if (!scoped) spread += 0.09; // no-scopes are a gamble
    }
    if (a instanceof Bot) spread = spread * a.diff.spreadMul + 0.004;

    // visuals and sound (once per trigger pull)
    if (a instanceof Player) {
      a.onFired();
      if (def.scope) a.scoped = false;
      a.muzzleWorld(_m);
      this.fx.muzzleLight(_m);
      this.fx.casing(_m, _h.set(Math.cos(a.yaw), 0, -Math.sin(a.yaw)), a.pos.y);
      this.sfx.shot(def.gun);
    } else {
      a.shotIndex++;
      (a as Bot).muzzleWorld(_m);
      this.fx.flash(_m);
      this.sfx.shot(def.gun, this.player.camera, _m);
    }
    a.sinceShot = 0;
    for (const b of this.bots) b.hear(a.pos, a.team);
    this.ambient?.disturb(a.pos, 32);

    const pellets = def.pellets ?? 1;
    const dmg = new Map<Agent, { amount: number; head: boolean }>();
    for (let k = 0; k < pellets; k++) {
      _d.copy(_aim);
      const sp = pellets > 1 ? def.baseSpread : spread; // shotgun cone is fixed; moving adds to the centre
      const centre = pellets > 1 ? spread - def.baseSpread : 0;
      for (const [r0, amt] of [[centre, 1], [sp, 1]] as const) {
        if (r0 <= 0 || amt <= 0) continue;
        const ang = Math.random() * Math.PI * 2;
        const r = r0 * Math.sqrt(Math.random());
        const up = Math.abs(_d.y) > 0.99 ? _n.set(1, 0, 0) : _n.set(0, 1, 0);
        const right = _p.crossVectors(_d, up).normalize();
        const up2 = _n.crossVectors(right, _d).normalize();
        _d.addScaledVector(right, Math.cos(ang) * r).addScaledVector(up2, Math.sin(ang) * r).normalize();
      }
      const range = def.range;
      const tMap = this.map.world.ray(_o, _d, range * (pellets > 1 ? 1.5 : 1), _n);
      let best = tMap === Infinity ? range : tMap;
      let victim: Agent | null = null;
      let head = false;
      for (const e of this.agents) {
        if (!e.alive || e.team === a.team) continue;
        const th = raySphere(_o, _d, e.head(_h), 0.19, best);
        if (th < best) { best = th; victim = e; head = true; }
        const tb = rayBox(_o, _d, e.bodyMin(_bmin), e.bodyMax(_bmax), best).t;
        if (tb < best) { best = tb; victim = e; head = false; }
      }
      _p.copy(_o).addScaledVector(_d, best);
      // tracers: every third player bullet (cleaner view), most bot bullets, a few shotgun pellets
      const tracer = pellets > 1 ? k < 3 : a instanceof Player ? a.shotIndex % 3 === 1 : Math.random() < 0.6;
      if (tracer) this.fx.tracer(_m, _p);
      if (this.nades.clouds.length) this.nades.cut(_o, _p);
      this.ambient?.shoot(_o, _d, best);
      if (victim) {
        this.fx.puff(_p, true);
        const falloff = pellets > 1 ? THREE.MathUtils.clamp(1.25 - best / range, 0.25, 1) : 1;
        const d0 = dmg.get(victim) ?? { amount: 0, head: false };
        d0.amount += def.damage * (head ? def.headMult : 1) * falloff;
        d0.head ||= head;
        dmg.set(victim, d0);
      } else if (tMap !== Infinity) {
        this.fx.impact(_p, _n);
        if (!(a instanceof Player)) this.ambient?.disturb(_p, 8);
      }
    }
    for (const [victim, d0] of dmg) if (victim.alive) this.damage(a, victim, d0.amount, d0.head);
  }

  private damage(from: Agent, to: Agent, amount: number, head: boolean, weapon = from.weapon.def.name, armorPierce = false) {
    if (armorPierce) { to.health -= amount; amount = 0; }
    if (to.armor > 0 && (!head || to.helmet)) {
      const absorbed = amount * 0.5;
      to.armor = Math.max(0, to.armor - absorbed * 0.5);
      amount -= absorbed;
    }
    to.health -= amount;
    const killedNow = to.health <= 0;
    if (from.isPlayer && from !== to) {
      this.hud.hit(head, killedNow);
      this.sfx.hit(head);
    }
    if (to.isPlayer && from !== to) {
      // angle to the shooter relative to where the player looks (0 ahead, + right)
      const ang = Math.atan2(-(from.pos.x - to.pos.x), -(from.pos.z - to.pos.z)) - to.yaw;
      this.hud.hurt(-Math.atan2(Math.sin(ang), Math.cos(ang)));
      this.sfx.hurt();
    }
    if (to.isPlayer && from === to) this.hud.hurt();
    if (to instanceof Bot && from !== to) to.onHurt(from);
    if (killedNow) {
      to.alive = false;
      to.health = 0;
      to.deaths++;
      if (from !== to && from.team !== to.team) { from.kills++; earn(from, killReward(weapon)); }
      to.loseLoadout();
      this.hud.kill(from, to, head, weapon);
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
    const loser: Team = winner === 'attack' ? 'defend' : 'attack';
    // CS2 economy (see economy.ts)
    this.lossStreak[loser]++;
    this.lossStreak[winner] = Math.max(0, this.lossStreak[winner] - 1);
    const lossPay = lossBonus(this.lossStreak[loser]);
    const objective = reason === 'Charge detonated' || reason === 'Charge defused';
    const timeout = reason === 'Time ran out';
    for (const a of this.agents) {
      if (a.team === winner) earn(a, objective ? REWARD.objectiveWin : REWARD.win);
      else if (timeout && a.team === 'attack' && a.alive) continue; // saved instead of playing for the plant
      else earn(a, lossPay + (a.team === 'attack' && this.plantedThisRound ? REWARD.plantedLoss : 0));
    }
    const won = winner === this.player.team;
    this.sfx.roundEnd(won);
    const over = this.score[winner] >= WIN_ROUNDS;
    this.hud.message(`${winner === 'attack' ? 'Breach' : 'Hold'} wins the round`, `${reason}. Breach ${this.score.attack}, Hold ${this.score.defend}`, winner);
    if (over) {
      this.state = 'over';
      setTimeout(() => this.onOver(won), 2500);
    }
  }

  update(dt: number, input: Input) {
    const p = this.player;
    // buy menu: B toggles, number keys buy (and don't switch weapons while it's open)
    if (input.pressed.has('KeyB')) this.openBuy(!this.buyOpen && this.canShop());
    if (!this.buyOpen) this.buyCat = null;
    else {
      // the mouse drives the menu cursor instead of the view, and clicks buy instead of firing
      const c = this.buyCur;
      c.x = Math.min(innerWidth - 2, Math.max(0, c.x + input.dx));
      c.y = Math.min(innerHeight - 2, Math.max(0, c.y + input.dy));
      input.dx = 0; input.dy = 0;
      if (input.mouseClicked && this.hud.buyHovered) this.playerBuy(this.hud.buyHovered);
      input.mouseClicked = false; input.mouseDown = false;
      // two levels: digit picks a category, then a digit buys an item in it; Backspace goes back
      if (input.raw.has('Backspace') || input.raw.has('Escape')) { input.consume('Backspace'); this.buyCat = null; }
      for (let i = 1; i <= 9; i++) {
        const k = 'Digit' + i;
        if (!input.raw.has(k)) continue;
        input.consume(k);
        if (!this.buyCat) { if (CATS[i - 1]) this.buyCat = CATS[i - 1].id; }
        else {
          const list = ITEMS.filter((it) => it.cat === this.buyCat && available(p, it.id));
          if (list[i - 1]) this.playerBuy(list[i - 1].id);
        }
      }
    }
    // state machine
    if (this.state === 'freeze') {
      this.stateT -= dt;
      this.hud.message(`Round ${this.round}`, `Starts in ${Math.ceil(this.stateT)}. Press B to buy`);
      if (this.stateT <= 0) {
        this.state = 'live';
        this.hud.message('', '');
        this.sfx.roundStart();
      }
    } else if (this.state === 'live') {
      this.roundClock += dt;
      this.timeLeft -= dt;
      const planted = this.charge.state === 'planted';
      if (this.aliveCount('defend') === 0) this.endRound('attack', 'Hold eliminated');
      else if (!planted && this.aliveCount('attack') === 0) this.endRound('defend', 'Breach eliminated');
      else if (!planted && this.timeLeft <= 0) this.endRound('defend', 'Time ran out');
    } else if (this.state === 'end') {
      this.stateT -= dt;
      if (this.stateT <= 0) this.startRound();
    }

    const frozen = this.state === 'freeze';
    if (p.alive) {
      p.update(dt, input, this.map.world, frozen, () => this.sfx.reload());
      if (p.fireRequest && this.state !== 'over') this.fire(p);
      if (p.knifeRequest) this.knife(p, p.knifeRequest === 'heavy');
      if (p.throwRequest) {
        p.aimDir(_d);
        const far = p.throwRequest === 'far';
        _h.copy(_d).multiplyScalar(far ? 17 : 7).add(_n.set(0, far ? 1.5 : 1.2, 0)).addScaledVector(p.vel, 0.8);
        this.throwNade(p, p.nadeSel, _h);
      }
      else if (input.mouseClicked && p.weapon.ammo === 0 && p.weapon.reloading <= 0) this.sfx.click();
      this.hud.spectate(null);
    } else {
      this.spectate(input);
    }

    for (const b of this.bots) b.update(dt, this.ctx);
    this.footsteps(dt);
    this.updateNades(dt);
    if (this.state === 'live') this.updateCharge(dt, input);
    else { this.hud.progress(null, 0); this.hud.hint(''); }
    if (this.buyOpen && !this.canShop()) this.buyOpen = false;

    // radar: enemies the player can see, or that just fired
    this.spotT -= dt;
    if (this.spotT <= 0) {
      this.spotT = 0.2;
      this.spotted.clear();
      const eye = p.alive ? p.eye(_o) : null;
      for (const e of this.agents) {
        if (e.team === p.team || !e.alive) continue;
        if (e.sinceShot < 0.6) { this.spotted.add(e); continue; }
        if (eye && this.sightClear(eye, e.chest(_h))) this.spotted.add(e);
        for (const ally of this.bots) if (ally.team === p.team && ally.target === e) this.spotted.add(e);
      }
    }

    // HUD
    const viewer = p.alive ? p : this.spectateTarget() ?? p;
    this.hud.setStats(viewer);
    const planted = this.charge.state === 'planted';
    this.hud.setRound(planted ? this.charge.timer : this.timeLeft, this.score.attack, this.score.defend, this.agents, planted);
    this.hud.setLoadout(p, viewer);
    this.hud.buyMenu(this.buyOpen ? p : null, this.buyCat, this.buyCur, this.buyTimeLeft());
    const shop = this.canShop();
    this.hud.buyZone(shop && !this.buyOpen ? this.buyTimeLeft() : null);
    this.zoneObj.visible = this.state === 'freeze' || (this.state === 'live' && this.roundClock < BUY_WINDOW);
    const w = p.weapon.def;
    const sp = p.speed();
    this.hud.scope(p.alive && p.scoped);
    this.hud.blind(p.alive ? p.blind : 0);
    this.hud.smoke(this.nades.smokeAt(this.player.camera.position));
    const kick = p.sinceShot < 0.06 ? 3 + w.recoil[0] * 60 : 0; // brief bloom on each shot
    this.hud.crosshair((w.moveSpread * Math.min(1, sp / RUN_SPEED) + (p.grounded ? 0 : w.airSpread) + Math.min(p.shotIndex, 10) * 0.0025) * 300 + kick, dt,
      // follow recoil: the view shows 60% of the kick, the shots go where the other 40% points
      this.settings.xRecoil ? -Math.tan(p.recoilYaw * 0.4) * this.pxPerTan() : 0,
      this.settings.xRecoil ? -Math.tan(p.recoilPitch * 0.4) * this.pxPerTan() : 0);
    this.hud.drawRadar(viewer.pos.x, viewer.pos.z, viewer.yaw, this.agents, this.spotted, p.team);
    this.hud.scoreboard(input.down('Tab'), this.agents);
  }

  /** Line of sight for people (walls and smoke). Bullets ignore smoke. */
  sightClear(a: THREE.Vector3, b: THREE.Vector3) {
    return this.map.world.clear(a, b) && !this.nades.blocks(a, b);
  }

  /** Knife: short reach, light slash or heavy stab; from behind it hits much harder. */
  private knife(a: Agent, heavy: boolean) {
    a.eye(_o);
    if (a instanceof Player) a.aimDir(_aim); else a.forward(_aim);
    const reach = heavy ? 1.7 : 2.0;
    const tMap = this.map.world.ray(_o, _aim, reach, _n);
    let best = tMap === Infinity ? reach : tMap;
    let victim: Agent | null = null;
    for (const e of this.agents) {
      if (!e.alive || e.team === a.team) continue;
      const th = raySphere(_o, _aim, e.head(_h), 0.28, best);
      if (th < best) { best = th; victim = e; }
      const tb = rayBox(_o, _aim, e.bodyMin(_bmin).subScalar(0.12), e.bodyMax(_bmax).addScalar(0.12), best).t;
      if (tb < best) { best = tb; victim = e; }
    }
    if (a.isPlayer) this.sfx.knifeSwing(heavy);
    if (victim) {
      // behind: the victim faces the same way the attacker is swinging
      victim.forward(_d);
      const behind = _d.x * _aim.x + _d.z * _aim.z > 0.45;
      const dmg = heavy ? (behind ? 180 : 65) : behind ? 90 : 34;
      _p.copy(_o).addScaledVector(_aim, best);
      this.fx.puff(_p, true);
      this.sfx.knifeHit(this.player.camera, _p);
      this.damage(a, victim, dmg, false, 'Knife');
      for (const b of this.bots) b.hear(a.pos, a.team);
    } else if (tMap !== Infinity) {
      _p.copy(_o).addScaledVector(_aim, tMap);
      this.fx.impact(_p, _n);
      this.sfx.knifeWall();
    }
  }

  /** Launch a grenade from an agent's eyes with the given velocity. */
  private throwNade(a: Agent, type: NadeId, vel: THREE.Vector3) {
    if (a.nades[type] <= 0 || !a.alive) return;
    a.nades[type]--;
    a.eye(_o);
    a.forward(_d);
    _p.copy(_o).addScaledVector(_d, 0.45).add(_n.set(0, -0.15, 0));
    if (!this.map.world.clear(_o, _p)) _p.copy(_o);
    this.nades.throw(a, type, _p, vel);
    if (a.isPlayer) this.sfx.throwNade();
    else this.sfx.throwNade(this.player.camera, _p);
  }

  /** Bots lob a grenade to land at a point: solve a ballistic arc. */
  private botThrow(b: Bot, type: NadeId, at: THREE.Vector3) {
    b.eye(_o);
    const dx = at.x - _o.x, dz = at.z - _o.z;
    const dist = Math.hypot(dx, dz) * (type === 'molotov' ? 1 : 0.85); // the others bounce on a bit
    const h = at.y - _o.y;
    for (const ang of [0.6, 0.85, 1.05]) {
      const c = Math.cos(ang);
      const den = 2 * c * c * (dist * Math.tan(ang) - h);
      if (den <= 0) continue;
      const v = Math.sqrt((GRAV * dist * dist) / den);
      if (v > 22) continue;
      const hd = Math.hypot(dx, dz) || 1;
      b.yaw = Math.atan2(-dx, -dz);
      _m.set((dx / hd) * v * c, v * Math.sin(ang), (dz / hd) * v * c);
      b.model.gesture('throw');
      this.throwNade(b, type, _m);
      return true;
    }
    return false;
  }

  /**
   * Running is loud, walking (Shift) and crouching are silent, like CS. Enemies' steps are
   * placed in the world so you can hear where they are; bots hear running players nearby.
   */
  private footsteps(dt: number) {
    const cam = this.player.camera;
    for (const a of this.agents) {
      if (!a.alive) { a.stepDist = 0; continue; }
      if (!a.grounded) { a.airT += dt; continue; }
      const surf = this.ambient?.surface(a.pos) ?? 'sand';
      const far = !a.isPlayer && a.pos.distanceToSquared(cam.position) > 34 * 34;
      if (a.airT > 0.35 && !far) {
        if (a.isPlayer) this.sfx.land(surf); else this.sfx.land(surf, cam, a.pos);
      }
      a.airT = 0;
      const hs = Math.hypot(a.vel.x, a.vel.z);
      if (hs < 3.3 || a.crouch > 0.5) { a.stepDist = Math.min(a.stepDist, 1.2); continue; }
      a.stepDist += hs * dt;
      if (a.stepDist < 2.3) continue;
      a.stepDist = 0;
      if (!far) { if (a.isPlayer) this.sfx.step(surf); else this.sfx.step(surf, cam, a.pos); }
      for (const b of this.bots) if (b.team !== a.team && b.pos.distanceToSquared(a.pos) < 16 * 16) b.hear(a.pos, a.team);
    }
  }

  /** A grenade went off. */
  private pop(n: Thrown) {
    const cam = this.player.camera;
    const at = n.pos;
    for (const b of this.bots) b.hear(at, n.owner.team);
    if (n.type === 'he') {
      this.fx.blast(at);
      this.nades.clearSmoke(at, 3.6);
      this.ambient?.blast(at, 6);
      this.sfx.blast(cam, at);
      _o.copy(at).setY(at.y + 0.3);
      for (const a of this.agents) {
        if (!a.alive || (a.team === n.owner.team && a !== n.owner)) continue;
        const d = a.chest(_h).distanceTo(_o);
        if (d > 8 || !this.map.world.clear(_o, _h)) continue;
        this.damage(n.owner, a, 98 * Math.pow(1 - d / 8, 1.3), false, NADE_NAME.he);
      }
    } else if (n.type === 'flash') {
      this.fx.flashPop(at);
      this.ambient?.disturb(at, 30);
      this.sfx.flashPop(cam, at);
      for (const a of this.agents) {
        if (!a.alive || (a === n.owner && !a.isPlayer)) continue;
        a.eye(_o);
        const d = _o.distanceTo(at);
        if (d > 40 || !this.sightClear(at, _o)) continue;
        a.forward(_d);
        _h.subVectors(at, _o).normalize();
        const dot = _d.dot(_h);
        const facing = dot > 0.6 ? 1 : dot > 0.1 ? 0.6 : 0.18;
        let dur = 4.2 * facing * (0.35 + 0.65 * (1 - d / 40));
        // bots throw for their team and look away; a player's flash still catches teammates
        if (a.team === n.owner.team && a !== n.owner) dur *= n.owner.isPlayer ? 0.5 : 0;
        if (dur < 0.25) continue;
        a.blind = Math.max(a.blind, dur);
        a.blindMax = a.blind;
        if (a instanceof Bot) a.target = null;
        if (a.isPlayer) this.sfx.ring(dur);
      }
    } else if (n.type === 'smoke') {
      const { extinguished } = this.nades.addCloud(_p.set(at.x, Math.max(0, at.y - 0.07), at.z), this.map.world);
      this.sfx.smokePop(cam, at);
      if (extinguished) this.sfx.extinguish(cam, at);
    } else {
      // molotov: burn on the floor below where it broke
      const t = this.map.world.ray(at, _d.set(0, -1, 0), 12);
      const floorY = Math.max(0, t === Infinity ? 0 : at.y - t);
      const f = this.nades.addFire(_p.set(at.x, floorY, at.z), n.owner, this.map.world);
      if (f) { this.sfx.ignite(cam, _p); this.fx.flash(_p.setY(floorY + 0.4)); }
      else { this.sfx.extinguish(cam, _p); this.fx.puff(_p, false); }
    }
  }

  private updateNades(dt: number) {
    this.nades.update(dt, this.map.world);
    for (const a of this.agents) a.blind = Math.max(0, a.blind - dt);
    let newest: THREE.Vector3 | null = null, left = 0;
    for (const f of this.nades.fires) {
      if (f.t > left) { newest = f.pos; left = f.t; } // the light follows the newest fire
      f.tick -= dt;
      if (f.tick <= 0) {
        f.tick = 0.25;
        for (const a of this.agents) {
          if (!a.alive || (a.team === f.owner.team && a !== f.owner)) continue;
          if (this.nades.fireAt(a.pos)) this.damage(f.owner, a, 10, false, NADE_NAME.molotov, true);
        }
      }
      if (Math.random() < dt * 7) this.sfx.crackle(this.player.camera, f.pos);
    }
    this.fx.setFire(newest);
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

/** Buy-zone outline: a thin green ring laid on the ground. */
function buyZoneMesh() {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.RingGeometry(BUY_RADIUS - 0.2, BUY_RADIUS, 120), new THREE.MeshBasicMaterial({ color: 0x7fe07a, transparent: true, opacity: 0.75, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.renderOrder = 2;
  g.add(ring);
  return g;
}

/** Money for a kill, by what it was made with (CS2 values). */
function killReward(weapon: string) {
  if (weapon === 'Knife') return KILL_REWARD.knife;
  if ((NADES as string[]).some((n) => NADE_NAME[n as NadeId] === weapon)) return KILL_REWARD.grenade;
  const g = Object.values(GUNS).find((d) => d.name === weapon);
  return g ? KILL_REWARD[g.cls] ?? 300 : 300;
}
