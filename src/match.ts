import * as THREE from 'three';
import { noNades, Agent, CROUCH_DROP, EYE_DROP, HEAD_R, RADIUS, STAND_H, Team } from './agent';
import { MAX_SPEED, U } from './movement';
import { Tactics } from './tactics';
import { angleDiff, Bot, BotCtx, DIFFICULTY, type Objective } from './bot';
import { Effects } from './effects';
import { Hud } from './hud';
import { Input } from './input';
import { BuiltMap, floorAt, HOLDS, LANES, SITES, SPAWNS, type Site } from './map';
import { LOSS_CAP, botBuy, buy, canBuy, teamPlan, CATS, earn, ItemId, type ItemCat, KILL_REWARD, lossBonus, NADE_NAME, NADES, type NadeId, refundable, REWARD, sell, shelf } from './economy';
import type { Ambient } from './ambient';
import { Grenades, GRAV, predictNade, type Thrown } from './grenades';
import { GUNS, throughWall, type GunId } from './weapons';
import { Drops, type Drop } from './drops';
import { rayBox, rayExit, raySphere, STEP_HEIGHT } from './physics';
import { Player, RUN_SPEED, VIEW_PUNCH } from './player';
import { Sfx } from './audio';
import { agentDef } from './agents';
import { chatLine, type ChatEvent } from './chat';
import { DM_POINTS, LADDER, modeInfo, type ModeInfo } from './modes';
import { matchPoint, periodOf, target, verdict } from './rounds';
import { buildSoldier, type SoldierModel } from './models';
import { NetSync, Puppet, type MpSetup } from './mp';

import type { Settings } from './settings';
import type { Coach } from './coach';
export type { Settings };

const ROUND_TIME = 115; // CS2: 1:55
const WINGMAN_TIME = 90;
const RESPAWN_TIME = 2.6;
const SHIELD_TIME = 1.5;
const KILLCAM_LEN = 3.2; // seconds of replay before the kill
const KILLCAM_HOLD = 1.0; // then a moment on the kill
const SNAP_HZ = 30;
const SNAP_N = 5 * SNAP_HZ;
export const FREEZE_TIME = 15; // CS2: 15
const BUY_WINDOW = 20; // seconds into the live round you can still buy in spawn (CS2: 20)
const BUY_RADIUS = 11;
const PLANT_TIME = 3.2;
const DEFUSE_TIME = 10; // CS2: 10 s, 5 s with a kit
const KIT_DEFUSE_TIME = 5;
const DEFUSE_REACH = 1.7;
const BLAST_RADIUS = 14;
const CHARGE_TIME = 40;
const END_TIME = 7; // CS2: 7
const BREAK_TIME = 8; // half time: this much more, with the scoreboard up (CS2: 15 in all)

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

/** What the kill feed shows besides the killer, weapon and victim. */
export interface KillFlags { head: boolean; blind: boolean; smoke: boolean; noscope: boolean; air: boolean; wall: boolean; assister: Agent | null; flashAssist: boolean }

/** One killcam: positions of everyone over the last few seconds, replayed from behind the killer. */
interface Killcam { killer: Agent; weapon: string; hp: number; frames: Float32Array[]; t: number; len: number; done: boolean; died: boolean }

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

/** What survives the change of sides at half time. Your team first in `mates`; friends' matches go by nid. */
export interface HalfCarry { score: { attack: number; defend: number }; round: number; events: Set<string>; you: Partial<Agent>; mates: Partial<Agent>[]; foes: Partial<Agent>[] }
const CARRY = ['kills', 'deaths', 'assists', 'damageDealt', 'headKills', 'mvps', 'score', 'bestRound'] as const;

/** One match (or, in round modes, the part of it played on one side): you and bots or friends. */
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
  mode: ModeInfo;
  /** Halves and overtime. Modes without rounds never look at it. */
  private get fmt() { return this.mode.rounds ?? { half: 12, ot: 0 }; }
  /** Half time: the game sets up the next part with the sides changed. */
  onHalf: ((c: HalfCarry) => void) | null = null;
  /** Who planted / defused this round (for the MVP). */
  planter: Agent | null = null;
  defuser: Agent | null = null;
  /** Round MVP, shown in the round banner. */
  lastMvp: { a: Agent; why: string } | null = null;
  private shotNoscope = false;
  /** The shot being resolved went through something on its way. */
  private shotWall = false;
  /** Main guns lying around. */
  drops: Drops;
  private dropHint = '';
  chatQ: { t: number; a: Agent; text: string }[] = [];
  private chatCD = 0;
  // killcam
  private snaps: Float32Array[] = [];
  private snapAcc = 0;
  private kc: Killcam | null = null;
  private kcCam = new THREE.PerspectiveCamera(70, 1, 0.05, 500);
  private ghost: SoldierModel | null = null;
  // practice
  private lastThrow: { type: NadeId; pos: THREE.Vector3; vel: THREE.Vector3 } | null = null;
  private dummiesOn = true;
  private path: THREE.InstancedMesh;
  private pathBuf = new Float32Array(3 * 400);
  private landMark: THREE.Mesh;
  /** First-time training, when it is running in this (practice) match. */
  coach: Coach | null = null;
  /** Deathmatch: the gun you last picked keeps coming back on respawn. */
  dmPick: GunId | null = null;
  /** How the match ended, for the results screen. */
  result = { won: false, reason: '', draw: false };
  spotted = new Set<Agent>();
  private spotT = 0;
  specIdx = 0;
  ctx: BotCtx;
  charge: Charge = { state: 'carried', carrier: null, pos: new THREE.Vector3(), site: SITES[0], timer: 0, progress: 0, worker: null, beepT: 0 };
  chargeObj = chargeMesh();
  /** Outline of the buy zone on the ground, shown during buy time. */
  private zoneObj = buyZoneMesh();
  private buyCur = { x: 0, y: 0 };
  /** CS2 rules: both teams start one loss up, so the pistol-round loser gets $1,900. */
  lossStreak = { attack: 1, defend: 1 };
  /** Was the charge planted this round (attackers' consolation money). */
  plantedThisRound = false;
  buyOpen = false;
  buyCat: ItemCat | null = null;
  /** Birds, cloth, breakables and the sound bed (owned by the map, shared across matches). */
  ambient: Ambient | null = null;
  nades: Grenades;
  /** Multiplayer link (null offline). */
  net: NetSync | null = null;

  constructor(
    public scene: THREE.Scene,
    public map: BuiltMap,
    public hud: Hud,
    public fx: Effects,
    public sfx: Sfx,
    public settings: Settings,
    aspect: number,
    mp?: MpSetup,
    half?: HalfCarry,
  ) {
    this.mode = modeInfo(settings.mode);
    const me = mp?.roster.find((r) => r.nid === mp.you);
    const side = me ? me.team : this.mode.id === 'practice' ? 'attack' : settings.side;
    const look = agentDef(side === 'attack' ? settings.agentA : settings.agentD, side);
    this.player = new Player(aspect, side, look.gloves);
    this.player.setKnifeSkin(settings.knifeSkin, settings.knifeType);
    this.player.sidearm = settings.loadout[side].pistols[0];
    this.player.give(this.player.sidearm);
    this.applySettings(settings);
    this.nades = new Grenades(scene, fx.particles);
    this.drops = new Drops(scene, map.world);
    this.nades.onPop = (n) => this.pop(n);
    this.nades.onDecoy = (d, end) => {
      if (end) { this.fx.flash(_p.copy(d.pos).setY(d.pos.y + 0.1)); this.fx.puff(_p, false); this.sfx.bounce(this.player.camera, d.pos, false); return; }
      this.sfx.shot(d.gun, this.player.camera, d.pos, 'decoy' + d.owner.name);
      this.noise(d.owner, GUNS[d.gun].quiet ? QUIET_RANGE : SHOT_RANGE, d.pos);
    };
    this.player.onClack(() => this.sfx.tink());
    fx.onTink = () => this.sfx.tink();
    // sounds behind walls come through muffled
    sfx.occluded = (a, b) => !this.map.world.clear(a, b);
    this.nades.onBounce = (n) => this.sfx.bounce(this.player.camera, n.pos, n.type === 'molotov');
    this.agents.push(this.player);
    const diff = DIFFICULTY[settings.difficulty] ?? DIFFICULTY.normal;
    const n = this.mode.team ?? settings.teamSize;
    const other = side === 'attack' ? 'defend' : 'attack';
    const names = (t: Team) => (t === 'attack' ? NAMES_A : NAMES_D);
    if (mp) {
      // multiplayer: everyone from the host's roster; friends (and, on a friend's screen, everyone) are puppets
      this.player.nid = mp.you;
      for (const r of mp.roster) {
        if (r.nid === mp.you) continue;
        const b = new Bot(r.name, r.team, diff, r.bot ? undefined : agentDef(r.agent, r.team));
        b.nid = r.nid;
        if (mp.role === 'client' || !r.bot) b.puppet = new Puppet();
        if (mp.role === 'host' && r.peer) b.peer = r.peer;
        this.addBot(b);
      }
    } else for (let i = 0; i < n - 1; i++) this.addBot(new Bot(names(side)[i], side, diff));
    if (mp) { /* roster done */ } else if (this.mode.id === 'practice') {
      // target dummies at the defenders' spots
      for (let i = 0; i < 5; i++) { const b = new Bot(NAMES_D[i], 'defend', diff); b.passive = true; this.addBot(b); }
    } else for (let i = 0; i < n; i++) this.addBot(new Bot(names(other)[i], other, diff));
    if (half) {
      // sides changed: everyone keeps their numbers
      this.score = { ...half.score };
      this.round = half.round;
      this.events = half.events;
      if (mp) {
        const all = [half.you, ...half.mates, ...half.foes];
        for (const a of this.agents) { const { name: _name, ...stats } = all.find((x) => x.nid === a.nid) ?? {}; Object.assign(a, stats); }
      } else {
        const mates = this.bots.filter((b) => b.team === side), foes = this.bots.filter((b) => b.team !== side);
        Object.assign(this.player, half.you);
        mates.forEach((b, i) => Object.assign(b, half.mates[i]));
        foes.forEach((b, i) => Object.assign(b, half.foes[i]));
      }
    }
    this.hud.notice('');
    this.ghost = buildSoldier(side, look);
    this.ghost.root.visible = false;
    scene.add(this.ghost.root);
    // practice: the grenade path preview and where it lands
    // a dotted arc: small beads every few steps, drawn over walls so you can line throws up
    this.path = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 8, 6), new THREE.MeshBasicMaterial({ color: 0x7fe0ff, transparent: true, opacity: 0.9, depthTest: false }), 140);
    this.path.frustumCulled = false;
    this.path.count = 0;
    this.path.renderOrder = 5;
    this.path.visible = false;
    this.landMark = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.36, 32), new THREE.MeshBasicMaterial({ color: 0x7fe0ff, transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide }));
    this.landMark.rotation.x = -Math.PI / 2;
    this.landMark.renderOrder = 5;
    this.landMark.visible = false;
    scene.add(this.path, this.landMark);
    const self = this;
    this.ctx = {
      world: map.world,
      nav: map.nav,
      agents: this.agents,
      get roundClock() { return self.roundClock; },
      get live() { return self.state === 'live'; },
      get hot() { return self.state === 'live' || self.state === 'end'; },
      fire: (a) => this.fire(a),
      clear: (a, b) => this.sightClear(a, b),
      throwNade: (b, type, at) => this.botThrow(b, type, at),
      fireAt: (p) => this.nades.fireAt(p)?.pos ?? null,
      attackSite: () => this.charge.site,
      knife: (b) => this.knife(b, false),
      objective: (b) => this.objectiveFor(b),
      lead: (b, age) => this.tactics.lead(b, age),
      patrol: (b) => this.tactics.patrol(b),
      cover: (b, threat) => this.tactics.cover(b, threat),
    };
    this.tactics = new Tactics({
      agents: this.agents, bots: this.bots, nav: map.nav, world: map.world, charge: this.charge,
      get clock() { return self.roundClock; }, get timeLeft() { return self.timeLeft; },
      clear: (a, b) => this.sightClear(a, b),
    });
    scene.add(this.chargeObj);
    this.zoneObj.position.set(SPAWNS[side][0][0], 0.025, SPAWNS[side][0][1]);
    scene.add(this.zoneObj);
    if (mp) this.net = new NetSync(this, mp);
    if (mp?.role === 'client') this.net!.clientInit();
    else if (this.mode.respawn || this.mode.id === 'practice') this.startFree();
    else this.startRound();
    if (this.mode.id !== 'practice' && !half) this.sayLater(1.5 + Math.random() * 2, 'matchStart', 0.8);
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
    this.coach?.dispose();
    this.coach = null;
    this.drops.clear();
    for (const b of this.bots) this.scene.remove(b.model.root);
    if (this.ghost) this.scene.remove(this.ghost.root);
    this.scene.remove(this.path, this.landMark);
    this.hud.killcam(null);
    this.hud.practice(null);
    this.hud.damageReport(null);
    this.scene.remove(this.chargeObj);
    this.scene.remove(this.zoneObj);
  }

  /** Can the player open the buy menu right now? */
  canShop() { return this.canShopFor(this.player); }

  canShopFor(p: Agent) {
    if (!p.alive) return false;
    if (this.mode.id === 'practice' || this.mode.id === 'deathmatch') return this.state !== 'over';
    if (this.mode.id === 'armsrace') return false;
    if (this.state === 'freeze') return true;
    return this.state === 'live' && this.roundClock < BUY_WINDOW && Math.hypot(p.pos.x - SPAWNS[p.team][0][0], p.pos.z - SPAWNS[p.team][0][1]) < BUY_RADIUS;
  }

  /** Seconds of buy time left this round (freeze time counts). */
  buyTimeLeft() {
    if (this.mode.id === 'practice' || this.mode.id === 'deathmatch') return 99;
    return this.state === 'freeze' ? this.stateT + BUY_WINDOW : this.state === 'live' ? BUY_WINDOW - this.roundClock : 0;
  }

  openBuy(open: boolean) {
    this.buyOpen = open;
    if (open) this.buyCur = { x: innerWidth / 2, y: innerHeight / 2 };
  }

  playerBuy(id: ItemId) {
    if (!this.canShop()) return false;
    // a new main gun: the old one goes on the ground for a teammate
    if (id in GUNS && GUNS[id as GunId].id === 'rifle' && this.player.hasRifle && canBuy(this.player, id) && !this.mode.respawn && this.mode.id !== 'practice' && !this.net?.isClient) this.drops.drop(this.player, true);
    const ok = buy(this.player, id);
    if (ok) this.net?.buy(id);
    if (ok) {
      this.sfx.buy();
      if (id in GUNS && id !== 'taser') { this.player.switchTo(GUNS[id as GunId].id, true); if (GUNS[id as GunId].id === 'rifle') this.dmPick = id as GunId; }
    } else this.sfx.click();
    return ok;
  }

  /** Hand back something bought this round, unused, for what it cost. */
  playerSell(id: ItemId) {
    const p = this.player;
    if (!this.canShop() || !refundable(p, id)) { this.sfx.click(); return; }
    const had = p.weapon;
    sell(p, id);
    this.net?.sell(id);
    if (p.weapon !== had || (p.hand === 'nade' && p.nades[p.nadeSel] <= 0)) p.switchTo(p.current, true);
    if (id === this.dmPick) this.dmPick = null;
    this.sfx.buy();
  }

  readonly tactics: Tactics;

  private objectiveFor(b: Bot): Objective | null {
    if (this.mode.respawn) {
      // respawn modes: head for the action
      const g = this.tactics.roam(b);
      return { x: g.x, z: g.z, r: 2 };
    }
    if (this.mode.id === 'practice') return null;
    const c = this.charge;
    // only a pistol, and a real gun lies close by: get it first
    if (!b.hasRifle && !b.carrying && c.state !== 'planted') {
      const d = this.drops.near(b, 13);
      if (d) return { x: d.pos.x, z: d.pos.z, r: 0.3 };
    }
    if (b.team === 'attack') {
      if (c.state === 'dropped') {
        // nearest living attacker fetches it
        let best: Agent | null = null, bd = Infinity;
        for (const a of this.agents) if (a.team === 'attack' && a.alive && !a.isPlayer && !(a as Bot).puppet) { const d = a.pos.distanceToSquared(c.pos); if (d < bd) { bd = d; best = a; } }
        return best === b ? { x: c.pos.x, z: c.pos.z, r: 0.4 } : null;
      }
      return this.tactics.order(b);
    }
    if (c.state === 'planted') {
      return this.retakeFor(b);
    }
    return this.tactics.order(b);
  }

  /** Close enough to work on the planted charge (also when it sits on a crate). */
  private canReachCharge(a: Agent) {
    const c = this.charge;
    return Math.hypot(a.pos.x - c.pos.x, a.pos.z - c.pos.z) < DEFUSE_REACH && Math.abs(a.pos.y - c.pos.y) < 1.8;
  }

  /** The bot picked to defuse; kept until it dies or someone is clearly better placed. */
  private defuseBot: Bot | null = null;

  /** The charge is ticking: one defender defuses, the rest cover, and everyone clears out when it can't be done in time. */
  private retakeFor(b: Bot): Objective {
    const c = this.charge;
    const RUN = MAX_SPEED * 0.8; // m/s on the way there, corners included
    const time = (a: Agent) => (a.kit ? KIT_DEFUSE_TIME : DEFUSE_TIME);
    const travel = (a: Agent) => Math.max(0, Math.hypot(a.pos.x - c.pos.x, a.pos.z - c.pos.z) - DEFUSE_REACH) / RUN;
    const w = c.worker?.team === 'defend' && c.worker.alive ? c.worker : null;
    const contested = this.aliveCount('attack') > 0;
    let hopeless = false;
    if (w && time(w) - c.progress < c.timer) {
      // someone is on it (a bot, you or a friend) and will make it
      this.defuseBot = w instanceof Bot && !w.puppet ? w : null;
    } else {
      const cost = (a: Bot) => (a.alive && !a.puppet ? travel(a) + time(a) + (a.target ? 2 : 0) : Infinity);
      let best: Bot | null = null, bc = Infinity;
      for (const a of this.bots) if (a.team === 'defend') { const k = cost(a); if (k < bc) { bc = k; best = a; } }
      const cur = this.defuseBot;
      if (!cur || cost(cur) > bc + 1.5) this.defuseBot = best;
      hopeless = !best || travel(best) + time(best) > c.timer;
    }
    if (hopeless) {
      // not enough time left for anyone: save, get out of the blast and stay out
      const [x, z] = SPAWNS.defend[0];
      return Math.hypot(b.pos.x - c.pos.x, b.pos.z - c.pos.z) > BLAST_RADIUS + 3
        ? { x: b.pos.x, z: b.pos.z, r: 1, retake: true }
        : { x, z, r: 1.5, retake: true, commit: true };
    }
    if (this.defuseBot !== b) return { x: c.pos.x, z: c.pos.z, r: 5, retake: true, contested, hurry: c.timer < 18 };
    const working = w === b;
    const left = time(b) - (working ? c.progress : 0);
    // spare = how long a fight could last and still leave time to start the defuse over
    const spare = c.timer - time(b) - travel(b);
    const near = b.target ? b.target.pos.distanceTo(b.pos) : 99;
    const covered = this.agents.some((a) => a !== b && a.team === 'defend' && a.alive && a.pos.distanceToSquared(c.pos) < 15 * 15);
    const commit = working ? left < 1.5 || spare < 2 || (covered && near > 9 && b.health > 40) : spare < 1.5;
    return { x: c.pos.x, z: c.pos.z, r: 0.8, reach: DEFUSE_REACH, retake: true, working, commit, contested, hurry: spare < 10 };
  }

  private inSite(a: Agent): Site | null {
    for (const s of SITES) if (Math.hypot(a.pos.x - s.x, a.pos.z - s.z) < s.r && Math.abs(a.pos.y - floorAt(s.x, s.z)) < 2.8) return s;
    return null;
  }

  private updateCharge(dt: number, input: Input) {
    const c = this.charge;
    const p = this.player;
    const holdE = input.down('KeyE');
    if (c.state === 'carried' && c.carrier && !c.carrier.alive) {
      c.carrier.carrying = false;
      c.pos.set(c.carrier.pos.x, floorAt(c.carrier.pos.x, c.carrier.pos.z), c.carrier.pos.z);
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
          const g = floorAt(a.pos.x, a.pos.z);
          c.pos.set(a.pos.x, a.pos.y < g + 0.2 ? g : a.pos.y, a.pos.z); // on top of a crate, not inside it
          c.timer = CHARGE_TIME; c.progress = 0; c.worker = null; c.beepT = 0;
          earn(a, REWARD.plant);
          this.planter = a;
          if (a.isPlayer) this.onEvent('plant');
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
      let defuser: Agent | null = null;
      for (const a of this.agents) {
        if (!(a.team === 'defend' || (a.isPlayer && this.coach?.canDefuse)) || !a.alive || !this.canReachCharge(a)) continue;
        const still = Math.hypot(a.vel.x, a.vel.z) < 1;
        const on = still && (a.isPlayer ? holdE : (a as Bot).onObjective && ((a as Bot).puppet !== null || a === this.defuseBot));
        if (on && (!defuser || a === c.worker)) defuser = a; // whoever started keeps going
      }
      if (defuser) {
        if (c.worker !== defuser) { c.worker = defuser; c.progress = 0; }
        c.progress += dt;
        if (c.progress >= (defuser.kit ? KIT_DEFUSE_TIME : DEFUSE_TIME)) {
          c.state = 'defused';
          earn(defuser, REWARD.defuse);
          this.defuser = defuser;
          if (defuser.isPlayer) this.onEvent('defuse');
          if (this.coach) this.sfx.roundEnd(true);
          else this.endRound('defend', 'Charge defused');
        }
      } else { c.worker = null; c.progress = 0; }
      if (c.state === 'planted' && c.timer <= 0) this.detonate();
    }
    this.chargeView(dt);
  }

  private heardDefuse: Agent | null = null;

  /** The charge as everyone sees it: the blinking light and beeps, the model, your progress bar and hints. */
  chargeView(dt: number) {
    const c = this.charge;
    const p = this.player;
    if (c.state === 'planted') {
      c.beepT -= dt;
      const led = this.chargeObj.getObjectByName('led') as THREE.Mesh;
      const rate = c.timer > 10 ? 1 : c.timer > 4 ? 0.5 : 0.2;
      if (c.beepT <= 0) { c.beepT = rate; this.sfx.chargeBeep(); }
      (led.material as THREE.MeshStandardMaterial).emissiveIntensity = c.beepT > rate - 0.08 ? 6 : 0.3;
    }
    // the defuse starting: everyone hears it, the defenders are told who's on it
    const on = c.state === 'planted' && c.progress > 0 ? c.worker : null;
    if (on !== this.heardDefuse) {
      this.heardDefuse = on;
      if (on) {
        if (on.pos.distanceToSquared(p.camera.position) < 40 * 40) this.sfx.defusing();
        if (p.team === 'defend' && on !== p) this.hud.notice(`${on.name} is defusing${on.kit ? ' (kit)' : ''}`);
      }
    }
    this.chargeObj.visible = c.state === 'dropped' || c.state === 'planted' || c.state === 'defused';
    this.chargeObj.position.copy(c.pos);
    // HUD: progress bar and hints for the player
    const working = c.worker === p && c.progress > 0;
    const total = c.state === 'planted' ? (p.kit ? KIT_DEFUSE_TIME : DEFUSE_TIME) : PLANT_TIME;
    this.hud.progress(working ? (c.state === 'planted' ? 'Defusing' : 'Planting') : null, c.progress / total);
    let hint = '';
    if (p.alive && this.state === 'live') {
      if (p.carrying) hint = this.inSite(p) ? 'Hold E to plant the charge' : SITES.length > 1 ? 'You carry the charge: plant it at site A or B' : 'You carry the charge: plant it at the site';
      else if (c.state === 'planted' && p.team === 'defend' && this.canReachCharge(p)) hint = p.kit ? 'Hold E to defuse (kit: 5 s)' : 'Hold E to defuse';
    }
    this.hud.hint(hint || this.dropHint);
  }

  /** The charge going off, as everyone sees and hears it. */
  boomFx() {
    const c = this.charge;
    this.sfx.explosion();
    this.fx.blast(c.pos, 2.6);
    this.nades.clearSmoke(c.pos, 8);
    this.ambient?.blast(c.pos, 14);
  }

  private detonate() {
    const c = this.charge;
    c.state = 'exploded';
    this.boomFx();
    for (const a of this.agents) {
      if (!a.alive) continue;
      const d = a.pos.distanceTo(c.pos);
      if (d < BLAST_RADIUS) {
        a.health -= 220 * (1 - d / BLAST_RADIUS);
        if (a.health <= 0) { a.health = 0; a.alive = false; a.deaths++; this.drops.drop(a, false); a.loseLoadout(); if (a.isPlayer) { this.specIdx = 0; this.showDamageReport(null, 'The charge'); } }
      }
    }
    this.endRound('attack', 'Charge detonated');
  }

  startRound() {
    this.round++;
    const part = periodOf(this.fmt, this.round), fresh = this.round === part.start;
    if (fresh) {
      // every half starts over: same money for all, nothing kept
      this.lossStreak = { attack: 1, defend: 1 };
      for (const a of this.agents) { a.loseLoadout(); a.money = part.money; }
    }
    this.plantedThisRound = false;
    this.planter = this.defuser = this.defuseBot = null;
    this.endKillcam();
    this.hud.damageReport(null);
    for (const a of this.agents) { a.roundDmg.clear(); a.roundKills = 0; }
    this.state = 'freeze';
    this.stateT = FREEZE_TIME;
    this.roundClock = 0;
    this.timeLeft = this.mode.id === 'wingman' ? WINGMAN_TIME : ROUND_TIME;
    this.fx.clearDecals();
    this.ambient?.reset();
    this.nades.clear();
    this.drops.clear();
    this.fx.setFire(null);
    this.hud.clearFeed();
    const pt = this.player.team;
    const aSpawns = shuffle(SPAWNS.attack.slice(pt === 'attack' ? 1 : 0));
    const dSpawns = shuffle(SPAWNS.defend.slice(pt === 'defend' ? 1 : 0));
    const [px, pz] = SPAWNS[pt][0];
    this.player.respawn(px, pz, pt === 'attack' ? -Math.PI / 2 : Math.PI / 2);
    for (const team of ['attack', 'defend'] as const) {
      const mates = this.bots.filter((b) => b.team === team && !b.puppet);
      const them = team === 'attack' ? 'defend' : 'attack';
      const plan = teamPlan(mates, fresh, matchPoint(this.fmt, this.score, them) || this.round === part.end);
      for (const b of mates) botBuy(b, plan);
    }
    // attackers push one site together, with one player on another route
    const site = SITES[Math.floor(Math.random() * SITES.length)];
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
    this.tactics.reset();
    const attackers = this.agents.filter((a) => a.team === 'attack');
    const onMain = attackers.filter((a) => !(a instanceof Bot) || toSite[a.lane]);
    const carrier = onMain[Math.floor(Math.random() * onMain.length)];
    carrier.carrying = true;
    const c = this.charge;
    c.state = 'carried'; c.carrier = carrier; c.progress = 0; c.worker = null; c.timer = 0;
    c.site = site;
    // first round: open the shop so new players see where buying happens
    this.openBuy(fresh);
    this.hud.message(this.roundTitle(), 'Buy time');
    this.hud.spectate(null);
    if (fresh && this.round > 1) this.freshNotice();
    else if (carrier.isPlayer) this.hud.notice(SITES.length > 1 ? 'You carry the charge: plant it at site A or B' : 'You carry the charge: plant it at the site');
    this.net?.roundStarted();
  }

  /** Guns on the ground: G drops yours, walking over one with empty hands takes it, E swaps. */
  private updateDrops(dt: number, input: Input) {
    this.dropHint = '';
    if (this.mode.respawn) return;
    const p = this.player, client = !!this.net?.isClient;
    if (!client) this.drops.update(dt);
    if (p.alive && this.state !== 'over') {
      const near = this.drops.near(p, 1.7, p);
      if (input.pressed.has('KeyG') && p.hand === 'gun' && p.current === 'rifle' && p.hasRifle) this.dropGun(p);
      else if (near && p.hasRifle && !p.carrying && !(this.charge.state === 'planted' && this.canReachCharge(p))) {
        this.dropHint = `E: swap for the ${GUNS[near.gun].name}`;
        if (input.pressed.has('KeyE')) { if (client) this.net!.swap(); else this.swapGun(p); }
      }
    }
    if (client) return;
    for (const a of this.agents) {
      if (!a.alive || a.hasRifle || (a as Bot).passive) continue;
      const d = this.drops.near(a, 1.1, a);
      if (d) this.takeGun(a, d);
    }
  }

  /** Throw your main gun in front of you. */
  dropGun(a: Agent) {
    if (!a.hasRifle) return;
    if (a.isPlayer && this.net?.isClient) { this.net.dropGun(); a.hasRifle = false; } else this.drops.drop(a, true);
    if (a.isPlayer) { this.player.switchTo('pistol', true); this.sfx.throwNade(); }
  }

  /** Swap the gun in your hands for the one at your feet. */
  swapGun(a: Agent) {
    const d = this.drops.near(a, 1.8, a);
    if (!d) return;
    this.drops.drop(a, true);
    this.takeGun(a, d);
  }

  /** Gunfire or running feet: enemies close enough to hear it turn to it, and tell the others. */
  private noise(a: Agent, range: number, at = a.pos) {
    let heard: Bot | null = null;
    for (const b of this.bots) {
      if (b.team === a.team || !b.alive || b.pos.distanceToSquared(at) > range * range) continue;
      b.hear(at, a.team);
      heard = b;
    }
    if (heard) this.tactics.report(a, at.x, at.z, heard);
  }

  private takeGun(a: Agent, d: Drop) {
    this.drops.take(a, d);
    if (a.isPlayer) { this.player.switchTo('rifle', true); this.sfx.buy(); } else if (!(a as Bot).puppet) a.current = 'rifle';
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
    let spread = def.baseSpread + def.moveSpread * moveInacc(speed, def.speed);
    if (!a.grounded) spread += def.airSpread;
    spread += sprayInacc(a.shotIndex) + landInacc(a) * def.airSpread;
    if (a.crouch > 0.5) spread *= 0.75;
    if (def.scope) {
      const scoped = a instanceof Player ? a.scoped : true; // bots always "scope"
      if (def.cls !== 'sniper') { if (scoped) spread *= 0.7; } // rifles with a sight shoot fine without it
      else if (!scoped) spread += 0.09; // no-scopes are a gamble
      else if (a instanceof Player) spread += 0.05 * Math.max(0, 1 - a.scopedT / 0.16); // the scope settles for a moment
    }
    if (a instanceof Bot) spread = spread * a.diff.spreadMul + 0.004;

    // visuals and sound (once per trigger pull)
    this.shotNoscope = def.cls === 'sniper' && a instanceof Player && !a.scoped;
    if (a instanceof Player) {
      a.onFired();
      if (def.bolt) a.scoped = false;
      a.muzzleWorld(_m);
      if (!def.quiet) this.fx.muzzleLight(_m);
      if (def.cls !== 'taser') this.fx.casing(_m, _h.set(Math.cos(a.yaw), 0, -Math.sin(a.yaw)), a.pos.y);
      this.sfx.shot(def.gun);
    } else {
      a.shotIndex++;
      (a as Bot).muzzleWorld(_m);
      if (!def.quiet) this.fx.flash(_m);
      this.sfx.shot(def.gun, this.player.camera, _m, a.name);
    }
    a.sinceShot = 0;
    this.noise(a, def.quiet || def.cls === 'taser' ? QUIET_RANGE : SHOT_RANGE);
    this.ambient?.disturb(a.pos, def.quiet ? 12 : 32);

    const pellets = def.pellets ?? 1;
    const dmg = new Map<Agent, { amount: number; head: boolean; legs: number }>();
    const ends: number[] = []; // multiplayer: where each pellet went (x, y, z, 0 air / 1 wall / 2 body)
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
      const reach = range * (pellets > 1 ? 1.5 : 1);
      let tMap = this.map.world.ray(_o, _d, reach, _n);
      let best = tMap === Infinity ? range : tMap;
      let victim: Agent | null = null;
      let head = false;
      let power = 1, through = false; // share of the damage left after wood and sheet metal
      for (;;) {
        for (const e of this.agents) {
          if (!e.alive || e.team === a.team) continue;
          const th = raySphere(_o, _d, e.head(_h), HEAD_R, best);
          if (th < best) { best = th; victim = e; head = true; }
          const tb = rayBox(_o, _d, e.bodyMin(_bmin), e.bodyMax(_bmax), best).t;
          if (tb < best) { best = tb; victim = e; head = false; }
        }
        // nobody before the wall: carry on behind it if it's thin or soft enough
        const wall = this.map.world.hitBox;
        if (victim || tMap === Infinity || !wall?.pen) break;
        const out = rayExit(_o, _d, wall) + 0.01;
        const dmg = def.damage * power * Math.pow(def.rangeMod, best / U / 500);
        const left = throughWall(def, dmg, out - tMap, wall.pen) / Math.max(1, dmg);
        if (left * dmg < 1) break;
        _p.copy(_o).addScaledVector(_d, tMap);
        this.fx.impact(_p, _n);
        power *= left; through = true;
        _p.copy(_o).addScaledVector(_d, out);
        const more = this.map.world.ray(_p, _d, reach - out, _n);
        this.fx.impact(_p, _h.copy(_d)); // splinters on the far side
        tMap = more === Infinity ? Infinity : out + more;
        best = tMap === Infinity ? range : tMap;
      }
      _p.copy(_o).addScaledVector(_d, best);
      ends.push(_p.x, _p.y, _p.z, victim ? 2 : tMap !== Infinity ? 1 : 0);
      // tracers: every third player bullet (cleaner view), most bot bullets, a few shotgun pellets
      const tracer = def.quiet ? false : def.cls === 'taser' ? true : pellets > 1 ? k < 3 : a instanceof Player ? Math.floor(a.shotIndex) % 3 === 1 : Math.random() < 0.6;
      if (tracer) this.fx.tracer(_m, _p);
      if (this.nades.clouds.length) this.nades.cut(_o, _p);
      this.ambient?.shoot(_o, _d, best);
      if (victim) {
        this.fx.puff(_p, true);
        // CS2 damage: range falloff per 500 units, then the hit group (head 4x, stomach 1.25x, legs 0.75x)
        const falloff = Math.pow(def.rangeMod, best / U / 500);
        const zone = head ? 'head' : hitZone(victim, _p.y);
        const d0 = dmg.get(victim) ?? { amount: 0, head: false, legs: 0 };
        const amt = power * def.damage * falloff * (head ? def.headMult : ZONE_MULT[zone]);
        d0.amount += amt;
        if (zone === 'legs') d0.legs += amt;
        d0.head ||= head && def.cls !== 'taser';
        dmg.set(victim, d0);
        this.shotWall = through;
      } else if (tMap !== Infinity) {
        this.fx.impact(_p, _n);
        if (k === 0 && _p.distanceToSquared(this.player.camera.position) < 28 * 28) this.sfx.impact(_n.y > 0.6 ? this.groundHit(_p) : 'stone', this.player.camera, _p);
        if (!(a instanceof Player)) this.ambient?.disturb(_p, 8);
      }
    }
    if (this.net) this.net.shot(a, _o, ends);
    if (this.net?.isClient) { for (const [victim, d0] of dmg) if (victim.alive) this.net.hit(victim, d0.amount, d0.head, def.name, d0.legs); }
    else for (const [victim, d0] of dmg) if (victim.alive) this.damage(a, victim, d0.amount, d0.head, def.name, false, def.armorPen, d0.legs);
    this.shotNoscope = this.shotWall = false;
  }

  /** Multiplayer: someone else's shot, as you see and hear it (muzzle flash, tracers, impacts). */
  shotFx(a: Agent, o: THREE.Vector3, ends: number[]) {
    if (!a.alive) return;
    const def = a.weapon.def;
    a.shotIndex++;
    a.sinceShot = 0;
    if (a instanceof Bot) a.muzzleWorld(_m); else a.eye(_m);
    if (!def.quiet) this.fx.flash(_m);
    this.sfx.shot(def.gun, this.player.camera, _m, a.name);
    this.noise(a, def.quiet || def.cls === 'taser' ? QUIET_RANGE : SHOT_RANGE);
    this.ambient?.disturb(a.pos, def.quiet ? 12 : 32);
    for (let i = 0; i + 3 < ends.length; i += 4) {
      _p.set(ends[i], ends[i + 1], ends[i + 2]);
      const kind = ends[i + 3];
      if (i < 12 && !def.quiet && Math.random() < 0.7) this.fx.tracer(_m, _p);
      if (this.nades.clouds.length) this.nades.cut(o, _p);
      if (kind === 2) this.fx.puff(_p, true);
      else if (kind === 1) {
        _d.subVectors(_p, o);
        const len = _d.length();
        if (len < 1e-3) continue;
        _d.divideScalar(len);
        const t = this.map.world.ray(o, _d, len + 0.5, _n);
        if (t === Infinity) continue;
        _p.copy(o).addScaledVector(_d, t);
        this.fx.impact(_p, _n);
        if (i === 0 && _p.distanceToSquared(this.player.camera.position) < 28 * 28) this.sfx.impact(_n.y > 0.6 ? this.groundHit(_p) : 'stone', this.player.camera, _p);
      }
    }
  }

  /**
   * Apply damage the CS2 way. `legs` is the part of `amount` that hit the legs (armour never covers them).
   * Armour lets `pen` of the damage through to health and loses half of what it stopped; when it runs out,
   * the rest goes to health.
   */
  damage(from: Agent, to: Agent, amount: number, head: boolean, weapon = from.weapon.def.name, armorPierce = false, pen = 0.5, legs = 0) {
    if (to.shield > 0 && from !== to) return; // spawn protection (respawn modes)
    const before = Math.max(0, to.health);
    if (armorPierce) { to.health -= amount; amount = 0; }
    const covered = Math.max(0, amount - legs);
    if (to.armor > 0 && covered > 0 && (!head || to.helmet)) {
      let toHealth = covered * pen;
      let armorLoss = (covered - toHealth) * 0.5;
      if (armorLoss > to.armor) { armorLoss = to.armor; toHealth = covered - to.armor * 2; }
      to.armor = Math.max(0, to.armor - armorLoss);
      amount = toHealth + legs;
    }
    to.health -= amount;
    if (from !== to && !to.puppetDriven) this.flinch(from, to, head, weapon);
    const killedNow = to.health <= 0;
    // stats: health damage only (overkill doesn't count), like CS's ADR
    const dealt = before - Math.max(0, to.health);
    if (from !== to && from.team !== to.team && dealt > 0) {
      from.damageDealt += dealt;
      const r = from.roundDmg.get(to) ?? { dmg: 0, hits: 0 };
      r.dmg += dealt; r.hits++;
      from.roundDmg.set(to, r);
    }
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
    if (to instanceof Bot && to.peer) this.net?.hurt(to, from, dealt);
    if (killedNow) this.kill(from, to, head, weapon);
  }

  /** Being shot slows you for a moment (tagging) and, without armour there, jolts your aim. */
  flinch(from: Agent, to: Agent, head: boolean, weapon: string) {
    const cls = Object.values(GUNS).find((d) => d.name === weapon)?.cls;
    to.tag = Math.min(to.tag, cls === 'sniper' || cls === 'rifle' || cls === 'lmg' ? 0.45 : cls === 'smg' ? 0.55 : cls ? 0.6 : 0.75);
    if (to instanceof Player) {
      const bare = head ? !to.helmet : to.armor <= 0;
      to.punch(bare ? (head ? 0.05 : 0.022) : 0.006, from);
    }
  }

  private lastKillAt = -99;
  private combo = 0;
  /** Your own kill: red crosshair, burst and sound. Quick kills in a row sound higher each time. */
  killPop(head: boolean) {
    const now = performance.now() / 1000;
    this.combo = now - this.lastKillAt < 6 ? this.combo + 1 : 0;
    this.lastKillAt = now;
    this.hud.killPop(head);
    this.sfx.kill(head, this.combo, this.settings.killSound);
  }

  /** Bookkeeping for a death: score, money, assists, the kill feed, killcam and chat. */
  kill(from: Agent, to: Agent, head: boolean, weapon: string) {
    to.alive = false;
    to.health = 0;
    to.deaths++;
    const enemy = from !== to && from.team !== to.team;
    const gun = Object.values(GUNS).some((d) => d.name === weapon);
    const flags: KillFlags = {
      head: head && from !== to,
      blind: enemy && from.blind > 0.4,
      smoke: enemy && gun && this.nades.blocks(from.eye(_o), to.chest(_h)),
      noscope: enemy && this.shotNoscope,
      air: enemy && gun && !from.grounded,
      wall: enemy && gun && this.shotWall,
      assister: null, flashAssist: false,
    };
    if (enemy) {
      from.kills++;
      from.roundKills++;
      from.bestRound = Math.max(from.bestRound, from.roundKills);
      if (head) from.headKills++;
      if (this.mode.id === 'classic' || this.mode.id === 'wingman') earn(from, killReward(weapon));
      if (this.mode.id === 'deathmatch') from.score += DM_POINTS.kill + (head ? DM_POINTS.head : 0) + (weapon === 'Knife' ? DM_POINTS.knife : 0);
      if (this.mode.respawn) this.score[from.team]++;
      // assists: 41+ damage to the victim this life, or the flash that blinded them
      for (const x of this.agents) {
        if (x === from || x.team === to.team) continue;
        const d = x.roundDmg.get(to);
        if (d && d.dmg >= 41) { x.assists++; flags.assister ??= x; }
      }
      const fb = to.blindBy;
      if (!flags.assister && fb && to.blind > 0 && fb !== from && fb.team !== to.team) { fb.assists++; flags.assister = fb; flags.flashAssist = true; }
      if (from.isPlayer) {
        if (weapon === 'Knife') this.onEvent('knife');
        if (!gun && weapon !== 'Knife') this.onEvent('nade');
        if (flags.noscope) this.onEvent('noscope');
        if (flags.blind) this.onEvent('blindkill');
        if (flags.smoke) this.onEvent('smokekill');
        if (from.roundKills >= 5 && !this.mode.respawn) this.onEvent('ace');
      }
    }
    if (!this.mode.respawn && !(to as Bot).passive) this.drops.drop(to, false);
    to.loseLoadout();
    to.blindBy = null;
    this.hud.kill(from, to, weapon, flags);
    if (enemy && from.isPlayer) this.killPop(flags.head);
    this.net?.killed(from, to, weapon, flags);
    if (this.mode.respawn) to.respawnT = RESPAWN_TIME;
    if (this.mode.id === 'practice' && !to.isPlayer) to.respawnT = 2.5;
    if (this.mode.id === 'practice' && to.isPlayer) to.respawnT = 2;
    if (this.mode.id === 'armsrace') this.arKill(from, to, weapon);
    if (to.isPlayer) {
      this.specIdx = 0;
      this.showDamageReport(from !== to ? from : null, weapon);
      if (enemy && this.settings.killcam && this.mode.id !== 'practice') this.startKillcam(from, weapon);
    }
    // chat
    if (to.isPlayer && enemy && from instanceof Bot) this.sayLater(0.8 + Math.random(), 'killYou', 0.3, from);
    else if (from.isPlayer && enemy && to instanceof Bot) {
      this.sayLater(0.6 + Math.random(), 'diedToYou', 0.15, to);
      const mate = this.bots.find((b) => b.team === from.team && b.alive);
      if (mate) this.sayLater(1 + Math.random(), 'teamKill', 0.08, mate);
    }
  }

  private aliveCount(t: Team) {
    let n = 0;
    for (const a of this.agents) if (a.team === t && a.alive) n++;
    return n;
  }

  private endRound(winner: Team, reason: string) {
    this.state = 'end';
    this.score[winner]++;
    this.stateT = END_TIME + (this.breakNext() ? BREAK_TIME : 0);
    const loser: Team = winner === 'attack' ? 'defend' : 'attack';
    // CS2 economy (see economy.ts)
    this.lossStreak[loser] = Math.min(LOSS_CAP, this.lossStreak[loser] + 1);
    this.lossStreak[winner] = Math.max(0, this.lossStreak[winner] - 1);
    const lossPay = lossBonus(this.lossStreak[loser]);
    const objective = reason === 'Charge detonated' || reason === 'Charge defused';
    const timeout = reason === 'Time ran out';
    for (const a of this.agents) {
      if (a.team === winner) earn(a, objective ? REWARD.objectiveWin : REWARD.win);
      else if (timeout && a.team === 'attack' && a.alive) continue; // saved instead of playing for the plant
      else earn(a, lossPay + (a.team === 'attack' && this.plantedThisRound ? REWARD.plantedLoss : 0));
    }
    if (this.mode.id === 'classic') {
      let down = 0;
      for (const a of this.agents) if (a.team === 'defend') down += a.roundKills;
      for (const a of this.agents) if (a.team === 'defend') earn(a, REWARD.teamKill * down);
    }
    const won = winner === this.player.team;
    this.sfx.roundEnd(won);
    // round MVP: whoever won it with the charge, else the most kills (then damage) on the winning side
    let mvp: Agent | null = null, why = '';
    if (reason === 'Charge detonated' && this.planter?.team === winner) { mvp = this.planter; why = 'for planting the charge'; }
    else if (reason === 'Charge defused' && this.defuser) { mvp = this.defuser; why = 'for defusing the charge'; }
    else {
      const dmgOf = (a: Agent) => [...a.roundDmg.values()].reduce((t, d) => t + d.dmg, 0);
      for (const a of this.agents) if (a.team === winner && a.roundKills > 0 && (!mvp || a.roundKills > mvp.roundKills || (a.roundKills === mvp.roundKills && dmgOf(a) > dmgOf(mvp)))) mvp = a;
      why = 'for most eliminations';
    }
    if (mvp) mvp.mvps++;
    this.lastMvp = mvp ? { a: mvp, why } : null;
    this.net?.roundEnded(winner, reason, mvp, why);
    // last one standing: won a round as the only one alive on your team, with more than one teammate
    const p = this.player;
    if (won && p.alive && this.agents.filter((a) => a.team === p.team).length > 1 && this.aliveCount(p.team) === 1) this.onEvent('clutch');
    const end = verdict(this.fmt, this.score), over = !!end;
    this.roundBanner(winner, reason, mvp, why);
    // chat
    const talker = (t: Team) => { const l = this.bots.filter((b) => b.team === t); return l[Math.floor(Math.random() * l.length)]; };
    if (!over) {
      this.sayLater(1 + Math.random(), 'wonRound', 0.25, talker(winner));
      this.sayLater(1.5 + Math.random(), 'lostRound', 0.15, talker(loser));
    }
    if (end) this.finish(end === this.player.team, end === 'draw' ? `Level after ${this.round} rounds` : reason, end === 'draw');
  }

  /** The half that starts after this round, if this was the last one of its half. */
  private breakNext() {
    if (!this.mode.rounds || this.round !== periodOf(this.fmt, this.round).end || verdict(this.fmt, this.score)) return null;
    return periodOf(this.fmt, this.round + 1);
  }

  /** The end of a half: once the round banner has been up, the score and what comes next. Null while it isn't showing. */
  private halfBreak(): string | null {
    if (this.state !== 'end' || this.stateT > BREAK_TIME) return null;
    const next = this.breakNext();
    if (!next) return null;
    const p = this.player.team, side = (p === 'attack') === next.swap ? 'Hold' : 'Breach';
    this.hud.message('', '');
    return `${next.kind === 'ot1' ? 'Overtime' : 'Half time'}. ${next.swap ? `Sides swap: you play ${side} next` : `First to ${target(this.fmt, this.round)}, you stay on ${side}`}`;
  }

  /** First round of a half. */
  freshRound() { return !this.mode.rounds || this.round === periodOf(this.fmt, this.round).start; }

  /** A new half: which side you are on now, and that the money started over. */
  freshNotice() {
    const p = this.player;
    this.hud.notice(`You play ${p.team === 'attack' ? 'Breach' : 'Hold'}${p.carrying ? ' and carry the charge' : ''}. Everyone starts over with $${periodOf(this.fmt, this.round).money.toLocaleString('en-US')}`);
  }

  /** Heading while everyone buys: which round it is, and what hangs on it. */
  roundTitle() {
    if (!this.mode.rounds) return `Round ${this.round}`;
    const part = periodOf(this.fmt, this.round), a = matchPoint(this.fmt, this.score, 'attack'), d = matchPoint(this.fmt, this.score, 'defend');
    if (a || d) return `Match point for ${a ? 'Breach' : 'Hold'}`;
    if (this.round === part.end) return 'Last round of the half';
    if (this.round === part.start && this.round > 1) return `${part.kind === 'second' ? 'Second half' : part.kind === 'ot1' ? 'Overtime' : 'Overtime, second half'}: you play ${this.player.team === 'attack' ? 'Breach' : 'Hold'}`;
    return `Round ${this.round}`;
  }


  private carryOver(): HalfCarry {
    const pick = (a: Agent) => ({ ...Object.fromEntries(CARRY.map((k) => [k, a[k]])), ...(a.isPlayer ? {} : { name: a.name }), nid: a.nid }) as Partial<Agent>;
    return {
      score: { attack: this.score.defend, defend: this.score.attack }, round: this.round, events: this.events, you: pick(this.player),
      mates: this.bots.filter((b) => b.team === this.player.team).map(pick), foes: this.bots.filter((b) => b.team !== this.player.team).map(pick),
    };
  }

  /** "Breach wins the round", the reason, the score and the MVP. */
  roundBanner(winner: Team, reason: string, mvp: Agent | null, why: string) {
    const mvpLine = mvp ? ` MVP: ${mvp.isPlayer ? 'You' : mvp.name}, ${why}.` : '';
    this.hud.message(`${winner === 'attack' ? 'Breach' : 'Hold'} wins the round`, `${reason}. Breach ${this.score.attack}, Hold ${this.score.defend}.${mvpLine}`, winner);
  }

  update(dt: number, input: Input) {
    const p = this.player;
    this.net?.pre(dt);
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
      if (input.pressed.has('Mouse2') && this.hud.buyHovered) this.playerSell(this.hud.buyHovered);
      input.mouseClicked = false; input.mouseDown = false; input.pressed.delete('Mouse2');
      // two levels: digit picks a category, then a digit buys an item in it; Backspace goes back
      if (input.raw.has('Backspace') || input.raw.has('Escape')) { input.consume('Backspace'); this.buyCat = null; }
      for (let i = 1; i <= 9; i++) {
        const k = 'Digit' + i;
        if (!input.raw.has(k)) continue;
        input.consume(k);
        if (!this.buyCat) { if (CATS[i - 1]) this.buyCat = CATS[i - 1].id; }
        else {
          const list = shelf(p, this.buyCat, this.settings.loadout[p.team]);
          if (list[i - 1]) this.playerBuy(list[i - 1]);
        }
      }
    }
    // state machine (a friend's screen follows the host's)
    if (this.net?.isClient) this.net.clientState(dt);
    else if (this.mode.respawn) this.updateFree(dt);
    else if (this.mode.id === 'practice') this.updatePractice(dt, input);
    else if (this.state === 'freeze') {
      this.stateT -= dt;
      this.hud.message(this.roundTitle(), `Starts in ${Math.ceil(this.stateT)}. Press B to buy`);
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
      if (this.stateT <= 0) {
        if (this.breakNext()?.swap && this.onHalf) { this.onHalf(this.carryOver()); return; }
        this.startRound();
      }
    }

    const frozen = this.state === 'freeze';
    if (p.alive) {
      const hand0 = p.hand;
      p.update(dt, input, this.map.world, frozen, () => this.sfx.reload(p.weapon.def.gun, p.weapon.def.reloadTime));
      if (p.hand === 'knife' && hand0 !== 'knife') this.sfx.knifeDraw();
      if (this.mode.id === 'armsrace') this.arHold(p);
      // nobody can hurt anyone during freeze time (CS rule): no shots, swings or throws until the round is live.
      // Once it is decided the shooting goes on until the next one starts: survivors can still lose their guns
      const armed = this.state === 'live' || this.state === 'end' || this.mode.respawn || this.mode.id === 'practice';
      if (p.fireRequest && armed) this.fire(p);
      if (p.knifeRequest && armed) this.knife(p, p.knifeRequest === 'heavy');
      if (p.throwRequest && armed) {
        p.aimDir(_d);
        const far = p.throwRequest === 'far';
        _h.copy(_d).multiplyScalar(far ? 17 : 7).add(_n.set(0, far ? 1.5 : 1.2, 0)).addScaledVector(p.vel, 0.8);
        this.throwNade(p, p.nadeSel, _h);
      }
      else if (input.mouseClicked && p.weapon.ammo === 0 && p.weapon.reloading <= 0) this.sfx.click();
      this.hud.spectate(null);
    } else if (this.kc) {
      this.updateKillcam(dt, input);
    } else {
      this.spectate(input);
    }

    if (!this.net?.isClient && this.state === 'live') this.tactics.update(dt);
    for (const b of this.bots) {
      const was = b.weapon.reloading > 0;
      b.update(dt, this.ctx);
      // enemies reloading are a sound cue, as in CS
      if (!was && b.alive && b.weapon.reloading > 0 && b.pos.distanceToSquared(this.player.camera.position) < 30 * 30) this.sfx.reload(b.weapon.def.gun, b.weapon.def.reloadTime, this.player.camera, b.pos);
    }
    for (const a of this.agents) a.shield = Math.max(0, a.shield - dt);
    this.updateDrops(dt, input);
    this.record(dt);
    this.tickChat(dt);
    this.footsteps(dt);
    this.updateNades(dt);
    if (this.state === 'live' && !this.mode.respawn && (this.mode.id !== 'practice' || this.coach?.charge)) { if (this.net?.isClient) this.chargeView(dt); else this.updateCharge(dt, input); }
    else { this.hud.progress(null, 0); this.hud.hint(''); if (this.net?.isClient && !this.mode.respawn) this.chargeView(0); }
    if (this.buyOpen && !this.canShop()) this.buyOpen = false;

    if (p.zoomClick) { p.zoomClick = false; this.sfx.click(); }

    // radar: enemies the player can see, or that just fired
    this.spotT -= dt;
    if (this.spotT <= 0) {
      this.spotT = 0.2;
      this.spotted.clear();
      const eye = p.alive ? p.eye(_o) : null;
      for (const e of this.agents) {
        if (e.team === p.team || !e.alive) continue;
        if (e.sinceShot < 0.6 && !e.weapon.def.quiet) { this.spotted.add(e); continue; }
        if (eye && this.sightClear(eye, e.chest(_h))) this.spotted.add(e);
        for (const ally of this.bots) if (ally.team === p.team && ally.target === e) this.spotted.add(e);
      }
    }

    // HUD
    const viewer = p.alive ? p : this.spectateTarget() ?? p;
    this.hud.setStats(viewer);
    const planted = this.charge.state === 'planted' && !this.mode.respawn;
    this.hud.setRound(planted ? this.charge.timer : this.timeLeft, this.score.attack, this.score.defend, this.agents, planted);
    this.hud.modeLine(this.modeLine());
    this.hud.inspect(p.alive && p.inspecting ? this.skinLabels[p.hand === 'knife' ? 'knife' : p.weapon.def.gun] ?? null : null);
    this.hud.setLoadout(p, viewer);
    this.hud.buyMenu(this.buyOpen ? p : null, this.settings.loadout[p.team], this.buyCat, this.buyCur, this.buyTimeLeft());
    const shop = this.canShop();
    this.hud.buyZone(shop && !this.buyOpen && !this.mode.respawn && this.mode.id !== 'practice' ? this.buyTimeLeft() : null);
    this.zoneObj.visible = !this.mode.respawn && this.mode.id !== 'practice' && (this.state === 'freeze' || (this.state === 'live' && this.roundClock < BUY_WINDOW));
    const w = p.weapon.def;
    const sp = p.speed();
    this.hud.scope(p.alive && p.scoped, w.cls !== 'sniper');
    this.hud.blind(p.alive ? p.blind : 0);
    this.hud.smoke(this.nades.smokeAt(this.player.camera.position));
    const kick = p.sinceShot < 0.06 ? 3 + w.recoil[0] * 60 : 0; // brief bloom on each shot
    this.hud.crosshair((w.moveSpread * moveInacc(sp, w.speed) + (p.grounded ? landInacc(p) * w.airSpread : w.airSpread) + sprayInacc(p.shotIndex)) * 300 + kick, dt,
      // follow recoil: the view shows part of the kick, the shots go where the rest points
      this.settings.xRecoil ? -Math.tan(p.recoilYaw * (1 - VIEW_PUNCH)) * this.pxPerTan() : 0,
      this.settings.xRecoil ? -Math.tan(p.recoilPitch * (1 - VIEW_PUNCH)) * this.pxPerTan() : 0);
    this.hud.drawRadar(viewer.pos.x, viewer.pos.z, viewer.yaw, this.agents, this.spotted, p.team);
    const brk = this.halfBreak();
    this.hud.scoreboard(!!brk || input.down('Tab'), this.agents, { mode: this.mode.id, rounds: Math.max(1, this.round - (this.state === 'live' || this.state === 'freeze' ? 1 : 0)), score: this.score, map: '', title: brk ?? undefined });
    this.net?.post(dt, input);
  }

  // ------------------------------------------------------------------ modes

  /** Item labels shown while inspecting (F), by gun or 'knife': set by the game from the inventory. */
  skinLabels: Partial<Record<string, string>> = {};
  /** Things the player did this match (for achievements). */
  events = new Set<string>();
  private lastGun: GunId = 'glock';
  onEvent(id: string) { this.events.add(id); }

  finish(won: boolean, reason: string, draw = false) {
    if (this.state === 'over') return;
    this.state = 'over';
    this.result = { won, reason, draw };
    this.net?.matchOver(reason);
    this.endKillcam();
    this.hud.practice(null);
    if (!draw) for (const b of this.bots) this.sayLater(0.6 + Math.random() * 2, b.team === this.player.team ? (won ? 'matchWon' : 'matchLost') : (won ? 'matchLost' : 'matchWon'), 0.35, b);
    setTimeout(() => this.onOver(won), 2500);
  }

  /** Respawn modes and practice: one long round. */
  private startFree() {
    this.round = 1;
    this.state = this.mode.respawn ? 'freeze' : 'live';
    this.stateT = 3;
    this.roundClock = 0;
    this.timeLeft = this.mode.time ?? Infinity;
    this.charge.state = 'exploded';
    this.charge.carrier = null;
    this.fx.clearDecals();
    this.ambient?.reset();
    this.nades.clear();
    this.hud.clearFeed();
    this.hud.spectate(null);
    if (this.mode.id === 'practice') {
      const [px, pz] = SPAWNS.attack[0];
      this.player.respawn(px, pz, -Math.PI / 2);
      this.player.money = 16000;
      this.bots.forEach((b, i) => this.placeDummy(b, i));
      this.hud.message('Practice', 'Buy anything with B. Grenades and ammo never run out.');
      this.hud.practice(this.practiceText());
      return;
    }
    for (const a of this.agents) this.respawnAgent(a);
    this.hud.message(this.mode.name, this.mode.blurb);
  }

  private practiceText() {
    const k = (id: string) => (this.settings.binds[id as keyof Settings['binds']] ?? [])[0]?.replace(/^Key|^Digit/, '') ?? '?';
    return [
      ['B', 'Buy anything, free'],
      [k('rethrow'), 'Throw your last grenade again'],
      [k('dummies'), `Target bots ${this.dummiesOn ? 'on' : 'off'}`],
      ['Hold a grenade', 'See where it will land (right click for a short throw)'],
    ];
  }

  private placeDummy(b: Bot, i: number) {
    const h = HOLDS[i % HOLDS.length];
    b.respawn(h.p[0], h.p[1], Math.atan2(-h.look[0], -h.look[1]));
    this.stand(b);
    b.plan(i);
    b.model.root.visible = true;
    if (!this.dummiesOn) { b.alive = false; b.model.root.visible = false; }
  }

  /** Training: put a target at a spot, or take it away. */
  standTarget(b: Bot, x: number, z: number, yaw: number) {
    b.respawn(x, z, yaw);
    b.model.reset();
    this.stand(b);
  }
  hideTarget(b: Bot) { b.vanish(); }
  /** Training: hand the player the charge, or put it down planted. */
  giveCharge() {
    const c = this.charge, p = this.player;
    c.state = 'carried'; c.carrier = p; c.site = SITES[0]; c.progress = 0; c.worker = null;
    p.carrying = true;
  }
  plantAt(x: number, z: number) {
    const c = this.charge, p = this.player;
    c.state = 'planted'; c.carrier = null; c.progress = 0; c.worker = null; c.beepT = 0; c.timer = CHARGE_TIME;
    c.pos.set(x, floorAt(x, z), z);
    p.carrying = false;
  }

  private updatePractice(dt: number, input: Input) {
    const p = this.player;
    this.state = 'live';
    if (this.coach && p.alive) p.health = 100;
    if (!this.coach) p.money = 16000;
    for (const w of Object.values(p.weapons)) w.reserve = w.def.reserve;
    if (!this.coach && input.pressed.has('KeyN') && this.lastThrow && p.alive) {
      const t = this.lastThrow;
      this.nades.throw(p, t.type, t.pos.clone(), t.vel.clone());
      this.sfx.throwNade();
    }
    if (!this.coach && input.pressed.has('KeyJ')) {
      this.dummiesOn = !this.dummiesOn;
      this.bots.forEach((b, i) => this.placeDummy(b, i));
      this.hud.notice(this.dummiesOn ? 'Target bots on' : 'Target bots off');
      this.hud.practice(this.practiceText());
    }
    this.bots.forEach((b, i) => {
      if (b.alive || !this.dummiesOn || this.coach) return;
      b.respawnT -= dt;
      if (b.respawnT <= 0) this.placeDummy(b, i);
    });
    this.coach?.update(dt, input);
    if (!p.alive) {
      p.respawnT -= dt;
      if (p.respawnT <= 0) { const [x, z] = SPAWNS.attack[0]; p.respawn(x, z, -Math.PI / 2); this.hud.damageReport(null); }
    }
    // where the grenade in hand would land
    const show = p.alive && p.hand === 'nade' && p.nades[p.nadeSel] > 0;
    this.path.visible = this.landMark.visible = show;
    if (show) {
      p.aimDir(_d);
      const far = !input.down('Mouse2');
      _h.copy(_d).multiplyScalar(far ? 17 : 7).add(_n.set(0, far ? 1.5 : 1.2, 0)).addScaledVector(p.vel, 0.8);
      p.eye(_o);
      p.forward(_m);
      _p.copy(_o).addScaledVector(_m, 0.45).add(_n.set(0, -0.15, 0));
      if (!this.map.world.clear(_o, _p)) _p.copy(_o);
      const n = predictNade(this.map.world, p.nadeSel, _p, _h, this.pathBuf);
      const mtx = new THREE.Matrix4();
      let k = 0;
      for (let j = 3; j < n && k < 140; j += 3, k++) this.path.setMatrixAt(k, mtx.makeTranslation(this.pathBuf[j * 3], this.pathBuf[j * 3 + 1], this.pathBuf[j * 3 + 2]));
      this.path.count = k;
      this.path.instanceMatrix.needsUpdate = true;
      const i = (n - 1) * 3;
      this.landMark.position.set(this.pathBuf[i], this.pathBuf[i + 1] + 0.03, this.pathBuf[i + 2]);
    }
  }

  private updateFree(dt: number) {
    if (this.state === 'freeze') {
      this.stateT -= dt;
      this.hud.message(this.mode.name, `Starts in ${Math.ceil(this.stateT)}`);
      if (this.stateT <= 0) { this.state = 'live'; this.hud.message('', ''); this.sfx.roundStart(); }
      return;
    }
    if (this.state !== 'live') return;
    this.roundClock += dt;
    this.timeLeft -= dt;
    for (const a of this.agents) {
      if (a.alive) continue;
      a.respawnT -= dt;
      if (a.respawnT <= 0 && !(a.isPlayer && this.kc)) this.respawnAgent(a);
    }
    if (this.timeLeft <= 0) {
      const p = this.player;
      const key = (a: Agent) => (this.mode.id === 'armsrace' ? a.level * 1000 + a.kills : a.score);
      const best = this.agents.reduce((m, a) => (key(a) > key(m) ? a : m), p);
      this.finish(best === p || key(best) === key(p), 'Time is up');
    }
  }

  /** A spot away from enemies, ideally out of their sight. */
  private respawnSpot(a: Agent): [number, number, number] {
    const cands: [number, number][] = [...SPAWNS.attack, ...SPAWNS.defend, ...HOLDS.map((h) => h.p), ...LANES.flat()];
    let best = cands[0], bestScore = -Infinity;
    for (let k = 0; k < 14; k++) {
      const c = cands[Math.floor(Math.random() * cands.length)];
      let near = Infinity, seen = false;
      _o.set(c[0], floorAt(c[0], c[1]) + 1.9, c[1]);
      for (const e of this.agents) {
        if (e === a || !e.alive || e.team === a.team) continue;
        const d = Math.hypot(e.pos.x - c[0], e.pos.z - c[1]);
        near = Math.min(near, d);
        if (d < 34 && this.map.world.clear(_o, e.chest(_h))) seen = true;
      }
      const score = Math.min(near, 40) - (seen ? 60 : 0) + Math.random() * 5;
      if (score > bestScore) { bestScore = score; best = c; }
    }
    let jx = (Math.random() - 0.5) * 1.2, jz = (Math.random() - 0.5) * 1.2;
    if (!this.map.nav.freeAt(best[0] + jx, best[1] + jz)) jx = jz = 0;
    return [best[0] + jx, best[1] + jz, Math.atan2(best[0], best[1])];
  }

  /** Feet on whatever the ground is where someone appears: the street, a towpath, a low platform. */
  stand(a: Agent) {
    const p = a.pos, w = this.map.world;
    p.y = floorAt(p.x, p.z) + 0.01;
    for (let i = 0; i < 4; i++) {
      const b = w.overlap(p.x, p.y, p.z, RADIUS, STAND_H);
      if (!b || b.max.y - p.y > STEP_HEIGHT) return;
      p.y = b.max.y + 0.01;
    }
  }

  private respawnAgent(a: Agent) {
    const [x, z, yaw] = this.respawnSpot(a);
    a.respawn(x, z, yaw);
    this.stand(a);
    if (a instanceof Bot) a.plan(Math.floor(Math.random() * 10));
    a.shield = SHIELD_TIME;
    a.armor = 100;
    a.helmet = true;
    for (const o of this.agents) o.roundDmg.delete(a);
    if (a instanceof Bot && a.puppet) { a.money = 16000; this.net?.respawned(a); }
    else if (this.mode.id === 'armsrace') this.arGive(a);
    else if (a instanceof Bot) {
      const g = DM_GUNS[Math.floor(Math.random() * DM_GUNS.length)];
      a.give(g);
      a.current = GUNS[g].id;
    } else if (this.dmPick) { a.give(this.dmPick); this.player.switchTo('rifle', true); }
    else this.player.switchTo('pistol', true);
    if (a.isPlayer) { this.hud.damageReport(null); this.player.money = 16000; }
  }

  private arGive(a: Agent) {
    const g = LADDER[Math.min(a.level, LADDER.length - 1)];
    a.nades = noNades();
    if (g === 'knife') {
      a.hasRifle = false;
      a.weapons.pistol.ammo = 0;
      a.weapons.pistol.reserve = 0;
      if (a instanceof Bot) a.knifeOnly = true;
      if (a.isPlayer) this.player.equip('knife');
      return;
    }
    if (a instanceof Bot) a.knifeOnly = false;
    a.give(g);
    const slot = GUNS[g].id;
    if (slot === 'pistol') a.hasRifle = false;
    a.current = slot;
    if (a.isPlayer) this.player.switchTo(slot, true);
  }

  private arKill(from: Agent, to: Agent, weapon: string) {
    if (from === to || from.team === to.team) return;
    const final = LADDER[from.level] === 'knife';
    if (weapon === 'Knife' && to.level > 0) {
      to.level--; // a knife kill knocks the victim down a level
      if (to.isPlayer) this.hud.notice('Knifed: you lost a level');
    }
    if (final) {
      if (weapon !== 'Knife') return;
      from.level = LADDER.length;
      this.finish(from.isPlayer, `${from.isPlayer ? 'You' : from.name} got the final knife kill`);
      return;
    }
    from.level++;
    if (from.alive) this.arGive(from);
    if (from.isPlayer) {
      const g = LADDER[from.level];
      this.hud.notice(`Level ${from.level + 1} of ${LADDER.length}: ${g === 'knife' ? 'Knife (final)' : GUNS[g].name}`);
      this.sfx.buy();
    }
  }

  /** Arms Race: the gun of your level, or the knife. */
  private arHold(p: Player) {
    const g = LADDER[Math.min(p.level, LADDER.length - 1)];
    if (g === 'knife') { if (p.hand !== 'knife') p.equip('knife'); return; }
    const slot = GUNS[g].id;
    if (p.hand === 'gun' && p.current !== slot) p.switchTo(slot, true);
    if (p.hand === 'nade') p.switchTo(slot, true);
  }

  private modeLine(): string | null {
    const p = this.player;
    const others = this.agents.filter((a) => a !== p);
    if (this.mode.id === 'deathmatch') {
      const lead = others.reduce<Agent | null>((m, a) => (!m || a.score > m.score ? a : m), null);
      return `Your score ${p.score}` + (lead ? `, best bot ${lead.name} ${lead.score}` : '');
    }
    if (this.mode.id === 'armsrace') {
      const g = LADDER[Math.min(p.level, LADDER.length - 1)];
      const lead = others.reduce<Agent | null>((m, a) => (!m || a.level > m.level ? a : m), null);
      return `Level ${Math.min(p.level + 1, LADDER.length)} of ${LADDER.length}: ${g === 'knife' ? 'Knife' : GUNS[g].name}` + (lead ? `. Leader bot: ${lead.name}, level ${lead.level + 1}` : '');
    }
    return null;
  }

  // ------------------------------------------------------------------ chat

  private sayLater(delay: number, ev: ChatEvent, chance: number, who?: Agent) {
    if (!this.settings.botChat || Math.random() > chance || this.net?.isClient) return;
    const a = who ?? this.bots[Math.floor(Math.random() * this.bots.length)];
    if (!a || a.isPlayer || (a as Bot).passive || (a as Bot).puppet) return;
    this.chatQ.push({ t: delay, a, text: chatLine(ev) });
  }

  private tickChat(dt: number) {
    this.chatCD -= dt;
    for (const q of this.chatQ) q.t -= dt;
    const i = this.chatQ.findIndex((q) => q.t <= 0);
    if (i >= 0 && this.chatCD <= 0) {
      const q = this.chatQ.splice(i, 1)[0];
      this.hud.chat(q.a.name, q.a.team, q.text, q.a.alive);
      this.net?.chat(q.a, q.text);
      this.chatCD = 1.1;
    }
    this.chatQ = this.chatQ.filter((q) => q.t > -5);
  }

  // ------------------------------------------------------------------ after death

  showDamageReport(killer: Agent | null, weapon: string) {
    const p = this.player;
    const rows = this.agents.filter((e) => e.team !== p.team).map((e) => {
      const g = p.roundDmg.get(e), t = e.roundDmg.get(p);
      return { name: e.name, team: e.team, given: g ? Math.round(g.dmg) : 0, givenHits: g?.hits ?? 0, taken: t ? Math.round(t.dmg) : 0, takenHits: t?.hits ?? 0 };
    }).filter((r) => r.givenHits || r.takenHits);
    this.hud.damageReport({ killer: killer ? killer.name : null, team: killer?.team ?? null, weapon, hp: killer ? Math.max(0, Math.ceil(killer.health)) : 0, rows });
  }

  private record(dt: number) {
    if (this.player.alive) this.lastGun = this.player.weapon.def.gun;
    this.snapAcc += dt;
    if (this.snapAcc < 1 / SNAP_HZ || this.kc) return;
    this.snapAcc = 0;
    this.snap();
  }

  private snap() {
    const f = this.snaps.length >= SNAP_N ? this.snaps.shift()! : new Float32Array(this.agents.length * 7);
    this.agents.forEach((a, i) => {
      const o = i * 7;
      f[o] = a.pos.x; f[o + 1] = a.pos.y; f[o + 2] = a.pos.z; f[o + 3] = a.yaw; f[o + 4] = a.pitch; f[o + 5] = a.crouch; f[o + 6] = a.alive || a.isPlayer ? 1 : 0;
    });
    this.snaps.push(f);
  }

  private startKillcam(killer: Agent, weapon: string) {
    this.snap();
    const n = Math.min(this.snaps.length, Math.round((this.mode.respawn ? 2 : KILLCAM_LEN) * SNAP_HZ));
    if (n < 4 || !this.ghost) return;
    this.kc = { killer, weapon, hp: Math.max(0, Math.ceil(killer.health)), frames: this.snaps.slice(-n).map((f) => f.slice()), t: 0, len: (n - 1) / SNAP_HZ, done: false, died: false };
    this.ghost.reset();
    this.hud.killcam({ killer: killer.name, team: killer.team, weapon, hp: this.kc.hp });
  }

  private updateKillcam(dt: number, input: Input) {
    const k = this.kc!;
    k.t += dt;
    this.hud.spectate(null);
    if (input.pressed.has('Space') || k.t > k.len + (this.mode.respawn ? 0.5 : KILLCAM_HOLD)) { this.endKillcam(); return; }
    const t = Math.min(k.t, k.len) * SNAP_HZ;
    const i0 = Math.min(Math.floor(t), k.frames.length - 1), i1 = Math.min(i0 + 1, k.frames.length - 1);
    const A = k.frames[i0], B = k.frames[i1];
    const vx = (B[0] - A[0]) * SNAP_HZ, vz = (B[2] - A[2]) * SNAP_HZ;
    if (k.t >= k.len && !k.died) { k.died = true; this.ghost!.die(); }
    this.ghost!.update(dt, { vx, vz, yaw: A[3], pitch: A[4], crouch: A[5], weapon: this.lastGun, sinceShot: 10, reloading: false });
  }

  endKillcam() {
    if (!this.kc) return;
    this.kc = null;
    this.hud.killcam(null);
    if (this.ghost) this.ghost.root.visible = false;
  }

  private restore: [THREE.Object3D, boolean, number, number, number, number][] = [];
  /** The camera to draw with (the killcam has its own), with everyone posed for the replay. */
  view(): { camera: THREE.PerspectiveCamera; vm: boolean } {
    const k = this.kc;
    if (!k) return { camera: this.player.camera, vm: this.player.alive };
    const t = Math.min(k.t, k.len) * SNAP_HZ;
    const i0 = Math.min(Math.floor(t), k.frames.length - 1), i1 = Math.min(i0 + 1, k.frames.length - 1), u = t - i0;
    const A = k.frames[i0], B = k.frames[i1];
    const lerp = (i: number, o: number) => A[i * 7 + o] + (B[i * 7 + o] - A[i * 7 + o]) * u;
    const yawAt = (i: number) => A[i * 7 + 3] + angleDiff(B[i * 7 + 3], A[i * 7 + 3]) * u;
    this.restore.length = 0;
    this.agents.forEach((a, i) => {
      const root = a.isPlayer ? this.ghost!.root : (a as Bot).model.root;
      this.restore.push([root, root.visible, root.position.x, root.position.y, root.position.z, root.rotation.y]);
      root.visible = A[i * 7 + 6] > 0.5;
      root.position.set(lerp(i, 0), lerp(i, 1), lerp(i, 2));
      root.rotation.set(0, yawAt(i), 0);
    });
    // over the killer's shoulder, looking where they aimed
    const ki = this.agents.indexOf(k.killer);
    const yaw = yawAt(ki), pitch = lerp(ki, 4), crouch = lerp(ki, 5);
    _o.set(lerp(ki, 0), lerp(ki, 1) + STAND_H - CROUCH_DROP * crouch - EYE_DROP, lerp(ki, 2));
    const cp = Math.cos(pitch);
    _d.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
    _n.set(Math.cos(yaw), 0, -Math.sin(yaw)); // right
    _p.copy(_o).addScaledVector(_n, 0.45).add(_m.set(0, 0.3, 0));
    _h.set(-Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(-1);
    const back = this.map.world.ray(_p, _h, 2.2);
    _p.addScaledVector(_h, back === Infinity ? 2.2 : Math.max(0.2, back - 0.25));
    const cam = this.kcCam;
    cam.aspect = innerWidth / innerHeight;
    cam.fov = this.player.baseFov;
    cam.updateProjectionMatrix();
    cam.position.copy(_p);
    cam.lookAt(_m.copy(_o).addScaledVector(_d, 12));
    return { camera: cam, vm: false };
  }

  /** Put everyone back after drawing the killcam. */
  afterRender() {
    for (const [o, vis, x, y, z, ry] of this.restore) { o.visible = vis; o.position.set(x, y, z); o.rotation.y = ry; }
    this.restore.length = 0;
    if (this.ghost && !this.kc) this.ghost.root.visible = false;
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
    this.net?.swing(a, heavy, !!victim);
    if (victim) {
      // every knife hit is a kill (Tyler's rule; CS2 itself only one-shots from behind)
      const dmg = 200;
      _p.copy(_o).addScaledVector(_aim, best);
      this.fx.puff(_p, true);
      this.sfx.knifeHit(this.player.camera, _p);
      if (this.net?.isClient) this.net.hit(victim, dmg, false, 'Knife');
      else this.damage(a, victim, dmg, false, 'Knife', true);
      this.noise(a, 28);
    } else if (tMap !== Infinity) {
      _p.copy(_o).addScaledVector(_aim, tMap);
      this.fx.impact(_p, _n);
      this.sfx.knifeWall();
    }
  }

  /** Launch a grenade from an agent's eyes with the given velocity. */
  private throwNade(a: Agent, type: NadeId, vel: THREE.Vector3) {
    if (a.nades[type] <= 0 || !a.alive) return;
    if (!(this.mode.id === 'practice' && a.isPlayer)) a.nades[type]--;
    if (a.isPlayer) this.coach?.event('throw');
    a.eye(_o);
    a.forward(_d);
    _p.copy(_o).addScaledVector(_d, 0.45).add(_n.set(0, -0.15, 0));
    if (!this.map.world.clear(_o, _p)) _p.copy(_o);
    this.nades.throw(a, type, _p, vel);
    this.net?.thrown(a, type, _p, vel);
    if (a.isPlayer) this.lastThrow = { type, pos: _p.clone(), vel: vel.clone() };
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
  private groundHit(p: THREE.Vector3) { const s = this.ambient?.surface(p) ?? 'sand'; return s === 'water' ? 'stone' : s; }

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
      if (hs < 135 * U || a.crouch > 0.5) { a.stepDist = Math.min(a.stepDist, 1.2); continue; }
      a.stepDist += hs * dt;
      if (a.stepDist < 2.75) continue;
      a.stepDist = 0;
      if (!far) { if (a.isPlayer) this.sfx.step(surf); else this.sfx.step(surf, cam, a.pos); }
      this.noise(a, 16);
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
        if (d > 8 || !this.map.world.clear(_o, _h) || this.net?.isClient) continue;
        this.damage(n.owner, a, 98 * Math.pow(1 - d / 8, 1.3), false, NADE_NAME.he, false, 0.575);
      }
    } else if (n.type === 'flash') {
      this.fx.flashPop(at);
      this.ambient?.disturb(at, 30);
      this.sfx.flashPop(cam, at);
      for (const a of this.agents) {
        if (!a.alive || (a === n.owner && !a.isPlayer)) continue;
        if (this.net?.isClient && !a.isPlayer) continue; // the host works out everyone else's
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
        if (dur > a.blind) a.blindBy = n.owner;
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
      const floorY = Math.max(this.map.world.bottom, t === Infinity ? this.map.world.bottom : at.y - t);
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
      if (f.tick <= 0 && !this.net?.isClient) {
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

/** How far off a shot turns heads; silenced guns and the taser only nearby. */
const SHOT_RANGE = 28, QUIET_RANGE = 13;
/** What bots carry in Deathmatch. */
const DM_GUNS: GunId[] = ['ak47', 'ak47', 'ak47', 'm4', 'm4', 'm4', 'hk416', 'hk416', 'sg550', 'aug', 'galil', 'famas', 'scar', 'awm', 'scout', 'mp9', 'mp7', 'mp5', 'uzi', 'vector', 'p90', 'bizon', 'm870', 'm1014', 'm249', 'deagle', 'fiveseven', 'aps'];

/** Money for a kill, by what it was made with (CS2 values). */
function killReward(weapon: string) {
  if (weapon === 'Knife') return KILL_REWARD.knife;
  if ((NADES as string[]).some((n) => NADE_NAME[n as NadeId] === weapon)) return KILL_REWARD.grenade;
  const g = Object.values(GUNS).find((d) => d.name === weapon);
  return g ? g.reward ?? KILL_REWARD[g.cls] ?? 300 : 300;
}

/** CS2 hit group damage multipliers (head uses the gun's own). */
const ZONE_MULT = { head: 4, chest: 1, stomach: 1.25, legs: 0.75 } as const;
/** Which part of the body a hit at height y lands on: legs below the belt, stomach just above, chest and arms higher. */
function hitZone(e: Agent, y: number): keyof typeof ZONE_MULT {
  const h = (y - e.pos.y) / e.height;
  return h < 0.45 ? 'legs' : h < 0.6 ? 'stomach' : 'chest';
}

/** CS2-style moving inaccuracy: none below 34% of the gun's top speed (so counter-strafing works), full at top speed. */
/** Extra spread from holding the trigger. */
const sprayInacc = (shot: number) => Math.min(shot, 10) * 0.0018;
/** Shots right after a landing are shaky for a quarter of a second. */
const landInacc = (a: Agent) => Math.max(0, 1 - a.landedT / 0.25) * 0.35;

function moveInacc(speed: number, gunSpeed = 1) {
  const top = RUN_SPEED * gunSpeed;
  return THREE.MathUtils.clamp((speed - top * 0.34) / (top * 0.66), 0, 1);
}
