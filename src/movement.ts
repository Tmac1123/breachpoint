/**
 * Ground and air movement built the way Source-engine shooters (and CS2) do it, from the
 * publicly documented algorithm: friction first, then acceleration toward the wished
 * direction, with a tiny wished speed in the air (which is what makes air strafing work).
 * The constants are CS2's defaults, in CS units converted to metres.
 */
/** Metres per CS unit for speeds and gravity (1 unit is about an inch). */
export const U = 0.026;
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
