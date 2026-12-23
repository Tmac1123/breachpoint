import * as THREE from 'three';
import { DEFAULT_PISTOL, GUNS, GunId, WeaponId, WeaponState } from './weapons';
import type { ItemId, NadeId } from './economy';

export type Team = 'attack' | 'defend';
export type Hand = 'gun' | 'knife' | 'nade';
export const noNades = (): Record<NadeId, number> => ({ flash: 0, smoke: 0, he: 0, molotov: 0, decoy: 0 });

/**
 * Body sizes follow CS2's proportions (72 units tall, 54 crouched, eyes at 64 and 46 units, 32 wide),
 * scaled so a soldier stands 2.3 m in our world.
 */
export const STAND_H = 2.55; // soldiers are drawn at this height too (models.ts)
export const RADIUS = 0.42;
export const CROUCH_DROP = STAND_H * (18 / 72);
/** Eyes sit 8 units below the top of the head, standing or crouched. */
export const EYE_DROP = STAND_H * (8 / 72);
/** Head hitbox: a sphere this big, centred this far below the top of the head (sized to the model). */
export const HEAD_R = STAND_H * 0.085;
const HEAD_DROP = STAND_H * 0.096;
/** Body hitbox half-width and how far below the top of the head it stops (shoulders). */
const BODY_HW = STAND_H * 0.15;
const BODY_TOP = STAND_H * 0.19;

/** Shared state for the player and bots: position, health, weapons, hitboxes. */
export class Agent {
  /** Multiplayer: the same id on every machine in the match. */
  nid = 0;
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  health = 100;
  alive = true;
  crouch = 0; // 0 standing .. 1 crouched
  grounded = true;
  kills = 0;
  deaths = 0;
  // match stats for the scoreboard, MVPs and the end-of-match rewards
  assists = 0;
  damageDealt = 0; // health damage, for ADR
  headKills = 0;
  mvps = 0;
  score = 0; // deathmatch points
  /** Health damage this agent dealt this round (or this life in respawn modes), by victim. */
  roundDmg = new Map<Agent, { dmg: number; hits: number }>();
  roundKills = 0;
  bestRound = 0; // most kills in one round
  /** Arms Race: rung on the weapon ladder. */
  level = 0;
  /** Respawn modes: seconds of spawn protection left, and seconds until respawn. */
  shield = 0;
  respawnT = 0;
  /** Who blinded this agent last (for flash assists). */
  blindBy: Agent | null = null;
  weapons: Record<WeaponId, WeaponState>;
  current: WeaponId = 'pistol';
  // economy and loadout (kept between rounds if you survive)
  money = 800;
  armor = 0;
  helmet = false;
  hasRifle = false; // owns a rifle (which one: weapons.rifle.def)
  carrying = false; // holds the breach charge
  kit = false; // defuse kit (defenders)
  hasTaser = false;
  /** The free sidearm this one starts with (each side has a choice, see loadout.ts). */
  sidearm: GunId;
  nades = noNades();
  /** What was bought this round, newest last, so it can be handed back while the shop is open. */
  receipts: { id: ItemId; paid: number }[] = [];
  /** What's in hand: a gun (weapons[current]), the knife, or a grenade (nadeSel). */
  hand: Hand = 'gun';
  nadeSel: NadeId = 'he';
  blind = 0; // seconds of flashbang blindness left
  blindMax = 1;
  shotIndex = 0; // consecutive shots, drives recoil and spray
  sinceShot = 10;
  /** Distance since the last footstep, and time off the ground (for landing sounds). */
  stepDist = 0;
  airT = 0;
  // movement state (see movement.ts)
  stamina = 0;
  duckSpeed = 8;
  tag = 1;
  /** Multiplayer: the body is moved by another machine, which handles its own flinching. */
  get puppetDriven() { return false; }
  /** Seconds since touching down, for the shaky shots right after a landing. */
  landedT = 9;

  constructor(public name: string, public team: Team, public isPlayer = false) {
    this.sidearm = DEFAULT_PISTOL[team];
    this.weapons = { rifle: new WeaponState(GUNS.ak47), pistol: new WeaponState(GUNS[this.sidearm]), taser: new WeaponState(GUNS.taser) };
  }

  /** Put a gun in its slot (fresh ammo). */
  give(gun: GunId) {
    const d = GUNS[gun];
    this.weapons[d.id] = new WeaponState(d);
    if (d.id === 'rifle') this.hasRifle = true;
    if (d.id === 'taser') this.hasTaser = true;
  }

  get weapon() { return this.weapons[this.current]; }
  get height() { return STAND_H - CROUCH_DROP * this.crouch; }
  get eyeHeight() { return this.height - EYE_DROP; }

  eye(out: THREE.Vector3) { return out.set(this.pos.x, this.pos.y + this.eyeHeight, this.pos.z); }
  head(out: THREE.Vector3) { return out.set(this.pos.x, this.pos.y + this.height - HEAD_DROP, this.pos.z); }
  chest(out: THREE.Vector3) { return out.set(this.pos.x, this.pos.y + this.height * 0.65, this.pos.z); }
  bodyMin(out: THREE.Vector3) { return out.set(this.pos.x - BODY_HW, this.pos.y, this.pos.z - BODY_HW); }
  bodyMax(out: THREE.Vector3) { return out.set(this.pos.x + BODY_HW, this.pos.y + this.height - BODY_TOP, this.pos.z + BODY_HW); }

  /** Direction the agent is looking. */
  forward(out: THREE.Vector3) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  /** Called when the agent dies: the loadout is lost. */
  loseLoadout() {
    this.hasRifle = false;
    this.hasTaser = false;
    this.receipts = [];
    this.give(this.sidearm);
    this.kit = false;
    this.nades = noNades();
    this.armor = 0;
    this.helmet = false;
  }

  respawn(x: number, z: number, yaw: number) {
    this.pos.set(x, 0.01, z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
    this.health = 100;
    this.alive = true;
    this.crouch = 0;
    this.current = this.hasRifle ? 'rifle' : 'pistol';
    this.hand = 'gun';
    this.blind = 0;
    this.carrying = false;
    this.shotIndex = 0;
    this.stamina = 0; this.duckSpeed = 8; this.tag = 1; this.landedT = 9;
    this.weapons.rifle.reset();
    this.weapons.pistol.reset();
    this.weapons.taser.reset();
    this.receipts = [];
  }
}
