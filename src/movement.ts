/**
 * Ground and air movement built the way Source-engine shooters (and CS2) do it, from the
 * publicly documented algorithm: friction first, then acceleration toward the wished
 * direction, with a tiny wished speed in the air (which is what makes air strafing work).
 * The constants are Counter-Strike's defaults, in its units converted to metres.
 */
import { STAND_H } from './agent';
/** Metres per CS unit. A soldier is 72 units tall there, so speeds and jumps keep their size relative to the body. */
export const U = STAND_H / 72;
/** sv_accelerate, sv_airaccelerate, sv_friction, sv_stopspeed (CS2 defaults). */
export const ACCEL = 5.5;
export const AIR_ACCEL = 12;
export const FRICTION = 5.2;
export const STOP_SPEED = 80 * U;
/** The air strafe cap: the wished speed in the air is at most 30 units/s. */
export const AIR_WISH = 30 * U;
/** sv_gravity 800, jump impulse 301.993 units/s: about 0.75 s in the air, like CS2. */
export const GRAVITY = 800 * U;
export const JUMP_VEL = 301.993 * U;
/** Crouching in the air pulls the feet up 9 units: a crouch-jump clears 66 units instead of 57. */
export const DUCK_LIFT = 9 * U;
/** Longest movement step (128 a second, the same feel at any frame rate). */
export const TICK = 1 / 128;
/** Knife speed (250 units/s); guns slow you by their own factor (AK-47 215/250). */
export const MAX_SPEED = 250 * U;
/** Shift-walk and crouch speed as a share of the weapon's speed. */
export const WALK_K = 0.52;
export const CROUCH_K = 0.34;

interface V { x: number; z: number }

/** Ground friction: speed drops by max(speed, stop speed) * friction * dt, so short taps stop crisply. */
export function friction(v: V, dt: number, k = 1) {
  const speed = Math.hypot(v.x, v.z);
  if (speed < 0.003) { v.x = 0; v.z = 0; return; }
  const drop = Math.max(speed, STOP_SPEED) * FRICTION * k * dt;
  const s = Math.max(0, speed - drop) / speed;
  v.x *= s; v.z *= s;
}

/** Accelerate toward the wished direction (unit x/z), never past the wished speed along it. */
export function accelerate(v: V, wx: number, wz: number, wishSpeed: number, accel: number, dt: number) {
  const current = v.x * wx + v.z * wz;
  const add = wishSpeed - current;
  if (add <= 0) return;
  const a = Math.min(accel * dt * wishSpeed, add);
  v.x += a * wx; v.z += a * wz;
}

/** Air control: the same, but the wished speed is capped at 30 units/s while the acceleration uses the full speed. */
export function airAccelerate(v: V, wx: number, wz: number, wishSpeed: number, dt: number) {
  const current = v.x * wx + v.z * wz;
  const add = Math.min(wishSpeed, AIR_WISH) - current;
  if (add <= 0) return;
  const a = Math.min(AIR_ACCEL * wishSpeed * dt, add);
  v.x += a * wx; v.z += a * wz;
}

/** What tired legs, crouching and being shot do to a body; shared by you and the bots. */
export interface Legs {
  /** Jumping and landing wear it down (sv_staminajumpcost, sv_staminalandcost); it makes you slower and the next jump lower. */
  stamina: number;
  /** How fast you can crouch right now: spamming the key slows it. */
  duckSpeed: number;
  /** 1 normally; being hit drops it and it climbs back (tagging). */
  tag: number;
}
const STAMINA_MAX = 80, STAMINA_RECOVER = 60, JUMP_COST = 0.08, LAND_COST = 0.05;
export const DUCK_SPEED = 8;

/** Recover over time. */
export function restLegs(l: Legs, dt: number) {
  l.stamina = Math.max(0, l.stamina - STAMINA_RECOVER * dt);
  l.duckSpeed = Math.min(DUCK_SPEED, l.duckSpeed + 3 * dt);
  l.tag = Math.min(1, l.tag + 0.9 * dt);
}
/** Share of the top speed the legs have left. */
export const legSpeed = (l: Legs) => (1 - l.stamina / 100) ** 2 * l.tag;
/** Take-off speed for a jump now (tired legs jump lower), and pay for it. */
export function jumpFrom(l: Legs) {
  const v = JUMP_VEL * (1 - l.stamina / 100);
  l.stamina = Math.min(STAMINA_MAX, l.stamina + (JUMP_COST * JUMP_VEL) / U);
  return v;
}
/** Hitting the ground at `fall` m/s. */
export function landAt(l: Legs, fall: number) {
  l.stamina = Math.min(STAMINA_MAX, l.stamina + (LAND_COST * Math.max(0, fall)) / U);
}
