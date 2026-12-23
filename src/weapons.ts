export type WeaponId = 'rifle' | 'pistol' | 'taser'; // inventory slot
export type GunId =
  | 'ak47' | 'scar' | 'm4' | 'awm' | 'mp9' | 'mp5' | 'm870' | 'glock' | 'beretta' | 'deagle'
  | 'usp' | 'p226' | 'fiveseven' | 'cz75' | 'aps' | 'magnum'
  | 'uzi' | 'mp7' | 'vector' | 'p90' | 'bizon' | 'm1014' | 'sawedoff' | 'ksg' | 'm249' | 'pkm'
  | 'galil' | 'famas' | 'hk416' | 'sg550' | 'aug' | 'scout' | 'svd' | 'm110'
  | 'taser';
export type GunClass = 'pistol' | 'smg' | 'shotgun' | 'rifle' | 'sniper' | 'lmg' | 'taser';

export interface WeaponDef {
  id: WeaponId; // slot it goes in
  gun: GunId;
  name: string;
  damage: number;
  headMult: number;
  /** Share of the damage that still reaches health through armour (CS2's armour penetration). */
  armorPen: number;
  /** Damage kept per 500 CS units (about 13 m) of distance, CS2's range modifier. */
  rangeMod: number;
  interval: number; // seconds between shots
  auto: boolean;
  mag: number;
  reserve: number;
  reloadTime: number;
  baseSpread: number; // radians when standing still
  moveSpread: number; // added at full run speed
  airSpread: number;
  recoil: number[]; // vertical kick per shot index (radians)
  recoilYaw: number; // horizontal wobble amplitude
  /** Automatic guns: where the spray points after each shot, in degrees [right, up]. Fixed, so it can be learned. */
  spray?: [number, number][];
  range: number;
  cls: GunClass;
  pellets?: number; // shotguns: rays per shot (damage is per pellet)
  scope?: number[]; // vertical FOV (degrees) of each zoom step; sniper rifles are very inaccurate unscoped
  scopeSpeed?: number; // share of the gun's own speed you keep while scoped (default half)
  bolt?: boolean; // the scope drops after each shot while the bolt is worked
  quiet?: boolean; // suppressed: no tracers, a small flash, heard from half as far
  reward?: number; // money for a kill, where it isn't the class's usual
  recharge?: number; // seconds until an empty gun is loaded again by itself
  speed?: number; // movement speed while held, as a share of the knife's 250 units/s (CS2 values)
}

/** A spray pattern from a few key shots [shot, right, up] (degrees), smoothed in between. */
function spray(...keys: [number, number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 0; k < keys.length - 1; k++) {
    const [s0, x0, y0] = keys[k], [s1, x1, y1] = keys[k + 1];
    for (let s = s0; s < s1; s++) { const t = (s - s0) / (s1 - s0), e = t * t * (3 - 2 * t); out.push([x0 + (x1 - x0) * e, y0 + (y1 - y0) * t]); }
  }
  const l = keys[keys.length - 1];
  out.push([l[1], l[2]]);
  return out;
}

/** Guns (models: RETROFLESHED Arsenal 128, see CREDITS.md). Damage, armour penetration, range falloff, fire rate and movement speed follow the CS2 gun each one stands in for
 * (the closest real gun in the pack: Vector for the UMP-45, Micro Uzi for the MAC-10, Stechkin for the Tec-9,
 * P226 for the P250, HK416 for the M4A1-S, KSG for the MAG-7, PKM for the Negev, SVD and M110 for the
 * G3SG1 and SCAR-20; the SCAR-L has no counterpart and keeps the Galil's old numbers). */
export const GUNS: Record<GunId, WeaponDef> = {
  ak47: {
    id: 'rifle', gun: 'ak47', cls: 'rifle', speed: 0.86, name: 'AK-47', damage: 36, headMult: 4, armorPen: 0.775, rangeMod: 0.98, interval: 0.1, auto: true,
    mag: 30, reserve: 90, reloadTime: 2.5,
    baseSpread: 0.0025, moveSpread: 0.08, airSpread: 0.16,
    recoil: [0.014, 0.018, 0.023, 0.026, 0.028, 0.026, 0.022, 0.018, 0.014, 0.012],
    spray: spray([0, 0, 0], [2, 0.05, 1.2], [5, -0.25, 3.9], [9, 0.8, 7.4], [14, -2.3, 8.5], [17, -2.7, 8.2], [22, 2.8, 8.9], [25, 3.1, 8.6], [30, -1.6, 9.1]),
    recoilYaw: 0.015, range: 200,
  },
  scar: {
    id: 'rifle', gun: 'scar', cls: 'rifle', speed: 0.86, name: 'SCAR-L', damage: 30, headMult: 4, armorPen: 0.775, rangeMod: 0.98, interval: 0.09, auto: true,
    mag: 30, reserve: 90, reloadTime: 2.2,
    baseSpread: 0.0018, moveSpread: 0.07, airSpread: 0.15,
    recoil: [0.011, 0.014, 0.017, 0.019, 0.02, 0.019, 0.017, 0.014, 0.011, 0.009],
    spray: spray([0, 0, 0], [3, 0.1, 1.5], [8, -0.7, 4.6], [13, 1.7, 5.7], [18, 2.0, 5.5], [24, -1.8, 6.0], [30, -0.6, 6.2]),
    recoilYaw: 0.01, range: 200,
  },
  m4: {
    id: 'rifle', gun: 'm4', cls: 'rifle', speed: 0.9, name: 'M4A1', damage: 33, headMult: 4, armorPen: 0.7, rangeMod: 0.97, interval: 0.09, auto: true,
    mag: 30, reserve: 90, reloadTime: 2.1,
    baseSpread: 0.0017, moveSpread: 0.068, airSpread: 0.15,
    recoil: [0.01, 0.013, 0.016, 0.018, 0.019, 0.018, 0.016, 0.013, 0.01, 0.009],
    spray: spray([0, 0, 0], [3, -0.1, 1.5], [8, 0.6, 4.9], [12, -1.4, 6.0], [16, -1.8, 5.8], [21, 1.8, 6.2], [25, 2.1, 6.0], [30, -0.4, 6.4]),
    recoilYaw: 0.009, range: 200,
  },
  awm: {
    id: 'rifle', gun: 'awm', cls: 'sniper', speed: 0.8, scope: [30.5, 9], bolt: true, name: 'AWM', damage: 115, headMult: 4, armorPen: 0.975, rangeMod: 0.99, interval: 1.455, auto: false,
    mag: 5, reserve: 20, reloadTime: 3.4,
    baseSpread: 0.0004, moveSpread: 0.12, airSpread: 0.25,
    recoil: [0.05], recoilYaw: 0.01, range: 220,
  },
  mp9: {
    id: 'rifle', gun: 'mp9', cls: 'smg', speed: 0.96, name: 'MP9', damage: 26, headMult: 4, armorPen: 0.6, rangeMod: 0.87, interval: 0.07, auto: true,
    mag: 30, reserve: 120, reloadTime: 2.0,
    baseSpread: 0.004, moveSpread: 0.035, airSpread: 0.1,
    recoil: [0.008, 0.01, 0.012, 0.013, 0.013, 0.012, 0.011, 0.01],
    spray: spray([0, 0, 0], [4, 0.3, 1.6], [9, -1.0, 3.6], [15, 1.9, 4.3], [21, -1.6, 4.5], [30, 1.2, 4.8]),
    recoilYaw: 0.012, range: 110,
  },
  mp5: {
    id: 'rifle', gun: 'mp5', cls: 'smg', speed: 0.94, name: 'MP5', damage: 27, headMult: 4, armorPen: 0.625, rangeMod: 0.85, interval: 0.08, auto: true,
    mag: 30, reserve: 120, reloadTime: 2.4,
    baseSpread: 0.0035, moveSpread: 0.032, airSpread: 0.1,
    recoil: [0.007, 0.009, 0.011, 0.012, 0.012, 0.011, 0.01, 0.009],
    spray: spray([0, 0, 0], [4, -0.2, 1.3], [10, 0.8, 3.0], [16, -1.2, 3.5], [23, 1.3, 3.7], [30, 0.0, 3.9]),
    recoilYaw: 0.009, range: 110,
  },
  m870: {
    id: 'rifle', gun: 'm870', cls: 'shotgun', speed: 0.88, pellets: 9, name: 'M870 Shotgun', damage: 26, headMult: 4, armorPen: 0.5, rangeMod: 0.7, interval: 0.88, auto: false,
    mag: 8, reserve: 32, reloadTime: 3.2,
    baseSpread: 0.055, moveSpread: 0.02, airSpread: 0.06,
    recoil: [0.05], recoilYaw: 0.01, range: 80,
  },
  glock: {
    id: 'pistol', gun: 'glock', cls: 'pistol', speed: 0.96, name: 'Glock 17', damage: 30, headMult: 4, armorPen: 0.47, rangeMod: 0.85, interval: 0.15, auto: false,
    mag: 17, reserve: 51, reloadTime: 1.8,
    baseSpread: 0.0045, moveSpread: 0.028, airSpread: 0.1,
    recoil: [0.02], recoilYaw: 0.006, range: 110,
  },
  beretta: {
    id: 'pistol', gun: 'beretta', cls: 'pistol', speed: 0.96, name: 'Beretta M92', damage: 35, headMult: 4, armorPen: 0.505, rangeMod: 0.91, interval: 0.17, auto: false,
    mag: 15, reserve: 45, reloadTime: 1.9,
    baseSpread: 0.0038, moveSpread: 0.032, airSpread: 0.1,
    recoil: [0.023], recoilYaw: 0.006, range: 110,
  },
  deagle: {
    id: 'pistol', gun: 'deagle', cls: 'pistol', speed: 0.92, name: 'Desert Eagle', damage: 53, headMult: 3.9, armorPen: 0.932, rangeMod: 0.85, interval: 0.225, auto: false,
    mag: 7, reserve: 28, reloadTime: 2.2,
    baseSpread: 0.003, moveSpread: 0.09, airSpread: 0.18,
    recoil: [0.06], recoilYaw: 0.012, range: 150,
  },
  // ---- pistols
  usp: {
    id: 'pistol', gun: 'usp', cls: 'pistol', speed: 0.96, quiet: true, name: 'USP Tactical', damage: 35, headMult: 4, armorPen: 0.505, rangeMod: 0.91, interval: 0.17, auto: false,
    mag: 12, reserve: 24, reloadTime: 2.2,
    baseSpread: 0.0036, moveSpread: 0.032, airSpread: 0.1,
    recoil: [0.021],
    recoilYaw: 0.005, range: 110,
  },
  p226: {
    id: 'pistol', gun: 'p226', cls: 'pistol', speed: 0.96, name: 'P226', damage: 38, headMult: 4, armorPen: 0.64, rangeMod: 0.9, interval: 0.15, auto: false,
    mag: 13, reserve: 39, reloadTime: 2.2,
    baseSpread: 0.005, moveSpread: 0.035, airSpread: 0.1,
    recoil: [0.026],
    recoilYaw: 0.007, range: 110,
  },
  fiveseven: {
    id: 'pistol', gun: 'fiveseven', cls: 'pistol', speed: 0.96, name: 'Five-seveN', damage: 32, headMult: 4, armorPen: 0.9115, rangeMod: 0.81, interval: 0.15, auto: false,
    mag: 20, reserve: 40, reloadTime: 2.2,
    baseSpread: 0.005, moveSpread: 0.034, airSpread: 0.1,
    recoil: [0.021],
    recoilYaw: 0.006, range: 110,
  },
  cz75: {
    id: 'pistol', gun: 'cz75', cls: 'pistol', speed: 0.96, name: 'CZ 75 Auto', damage: 31, headMult: 4, armorPen: 0.7765, rangeMod: 0.85, interval: 0.1, auto: true,
    mag: 12, reserve: 24, reloadTime: 2.7,
    baseSpread: 0.0065, moveSpread: 0.034, airSpread: 0.1,
    recoil: [0.02],
    spray: spray([0, 0, 0], [3, 0.6, 2.6], [6, -0.9, 5.4], [9, 1.2, 7.4], [12, -0.4, 8.6]),
    recoilYaw: 0.012, range: 110,
  },
  aps: {
    id: 'pistol', gun: 'aps', cls: 'pistol', speed: 0.96, name: 'Stechkin APS', damage: 33, headMult: 4, armorPen: 0.906, rangeMod: 0.79, interval: 0.12, auto: false,
    mag: 18, reserve: 54, reloadTime: 2.5,
    baseSpread: 0.0042, moveSpread: 0.012, airSpread: 0.088,
    recoil: [0.024],
    recoilYaw: 0.009, range: 110,
  },
  magnum: {
    id: 'pistol', gun: 'magnum', cls: 'pistol', speed: 0.76, name: '.44 Magnum', damage: 86, headMult: 4, armorPen: 0.932, rangeMod: 0.94, interval: 0.5, auto: false,
    mag: 6, reserve: 18, reloadTime: 2.6,
    baseSpread: 0.0025, moveSpread: 0.085, airSpread: 0.16,
    recoil: [0.07],
    recoilYaw: 0.012, range: 170,
  },
  // ---- SMGs
  uzi: {
    id: 'rifle', gun: 'uzi', cls: 'smg', speed: 0.96, name: 'Micro Uzi', damage: 29, headMult: 4, armorPen: 0.575, rangeMod: 0.8, interval: 0.075, auto: true,
    mag: 30, reserve: 90, reloadTime: 2.6,
    baseSpread: 0.0053, moveSpread: 0.016, airSpread: 0.065,
    recoil: [0.0083, 0.0105, 0.0128, 0.0142, 0.015, 0.0142, 0.0128, 0.0105, 0.0083, 0.0067],
    spray: spray([0, 0, 0], [4, 0.2, 1.7], [9, 1.1, 3.9], [15, -1.5, 4.7], [22, 1.4, 5.0], [30, -0.6, 5.2]),
    recoilYaw: 0.012, range: 110,
  },
  mp7: {
    id: 'rifle', gun: 'mp7', cls: 'smg', speed: 0.88, name: 'MP7', damage: 30, headMult: 4, armorPen: 0.625, rangeMod: 0.87, interval: 0.08, auto: true,
    mag: 30, reserve: 90, reloadTime: 3.1,
    baseSpread: 0.004, moveSpread: 0.023, airSpread: 0.11,
    recoil: [0.0066, 0.0084, 0.0102, 0.0114, 0.012, 0.0114, 0.0102, 0.0084, 0.0066, 0.0054],
    spray: spray([0, 0, 0], [4, 0.1, 1.2], [10, -0.8, 2.9], [16, 1.1, 3.4], [23, -1.2, 3.7], [30, 0.3, 3.9]),
    recoilYaw: 0.009, range: 120,
  },
  vector: {
    id: 'rifle', gun: 'vector', cls: 'smg', speed: 0.92, name: 'Vector .45', damage: 35, headMult: 4, armorPen: 0.65, rangeMod: 0.75, interval: 0.09, auto: true,
    mag: 25, reserve: 75, reloadTime: 3.5,
    baseSpread: 0.0054, moveSpread: 0.033, airSpread: 0.07,
    recoil: [0.0083, 0.0105, 0.0128, 0.0142, 0.015, 0.0142, 0.0128, 0.0105, 0.0083, 0.0067],
    spray: spray([0, 0, 0], [4, -0.2, 1.6], [9, 0.7, 3.7], [14, -1.1, 4.4], [20, 1.2, 4.7], [25, 0.1, 4.9]),
    recoilYaw: 0.009, range: 110,
  },
  p90: {
    id: 'rifle', gun: 'p90', cls: 'smg', speed: 0.92, reward: 300, name: 'P90', damage: 26, headMult: 4, armorPen: 0.69, rangeMod: 0.86, interval: 0.07, auto: true,
    mag: 50, reserve: 100, reloadTime: 3.3,
    baseSpread: 0.0055, moveSpread: 0.036, airSpread: 0.17,
    recoil: [0.0066, 0.0084, 0.0102, 0.0114, 0.012, 0.0114, 0.0102, 0.0084, 0.0066, 0.0054],
    spray: spray([0, 0, 0], [5, 0.2, 1.5], [12, -0.9, 3.3], [20, 1.3, 3.9], [30, -1.4, 4.2], [40, 1.1, 4.4], [50, 0, 4.6]),
    recoilYaw: 0.01, range: 120,
  },
  bizon: {
    id: 'rifle', gun: 'bizon', cls: 'smg', speed: 0.96, name: 'PP-19 Bizon', damage: 27, headMult: 4, armorPen: 0.63, rangeMod: 0.8, interval: 0.08, auto: true,
    mag: 64, reserve: 128, reloadTime: 2.4,
    baseSpread: 0.0056, moveSpread: 0.032, airSpread: 0.064,
    recoil: [0.0072, 0.0091, 0.0111, 0.0123, 0.013, 0.0123, 0.0111, 0.0091, 0.0072, 0.0059],
    spray: spray([0, 0, 0], [5, -0.2, 1.7], [13, 1.0, 3.6], [22, -1.4, 4.2], [34, 1.5, 4.5], [48, -1.2, 4.7], [64, 0.4, 4.8]),
    recoilYaw: 0.01, range: 110,
  },
  // ---- shotguns and machine guns
  m1014: {
    id: 'rifle', gun: 'm1014', cls: 'shotgun', speed: 0.86, pellets: 6, reward: 600, name: 'M1014', damage: 20, headMult: 4, armorPen: 0.8, rangeMod: 0.7, interval: 0.35, auto: true,
    mag: 7, reserve: 32, reloadTime: 3.6,
    baseSpread: 0.05, moveSpread: 0.02, airSpread: 0.06,
    recoil: [0.035],
    recoilYaw: 0.01, range: 80,
  },
  sawedoff: {
    id: 'rifle', gun: 'sawedoff', cls: 'shotgun', speed: 0.84, pellets: 8, name: 'Sawed-Off', damage: 32, headMult: 4, armorPen: 0.75, rangeMod: 0.45, interval: 0.3, auto: false,
    mag: 2, reserve: 32, reloadTime: 2.3,
    baseSpread: 0.075, moveSpread: 0.01, airSpread: 0.03,
    recoil: [0.055],
    recoilYaw: 0.014, range: 60,
  },
  ksg: {
    id: 'rifle', gun: 'ksg', cls: 'shotgun', speed: 0.9, pellets: 8, name: 'KSG', damage: 30, headMult: 4, armorPen: 0.75, rangeMod: 0.45, interval: 0.85, auto: false,
    mag: 7, reserve: 28, reloadTime: 3.4,
    baseSpread: 0.052, moveSpread: 0.01, airSpread: 0.03,
    recoil: [0.055],
    recoilYaw: 0.01, range: 60,
  },
  m249: {
    id: 'rifle', gun: 'm249', cls: 'lmg', speed: 0.78, name: 'M249', damage: 32, headMult: 4, armorPen: 0.8, rangeMod: 0.97, interval: 0.08, auto: true,
    mag: 100, reserve: 200, reloadTime: 5.7,
    baseSpread: 0.0036, moveSpread: 0.075, airSpread: 0.25,
    recoil: [0.0121, 0.0154, 0.0187, 0.0209, 0.022, 0.0209, 0.0187, 0.0154, 0.0121, 0.0099],
    spray: spray([0, 0, 0], [4, 0.3, 2.2], [10, 1.6, 5.4], [18, -1.8, 6.3], [30, 2.0, 6.7], [45, -2.1, 6.9], [60, 1.7, 7.0], [80, -1.5, 7.0], [100, 0, 7.1]),
    recoilYaw: 0.012, range: 200,
  },
  pkm: {
    id: 'rifle', gun: 'pkm', cls: 'lmg', speed: 0.6, name: 'PKM', damage: 35, headMult: 4, armorPen: 0.71, rangeMod: 0.97, interval: 0.075, auto: true,
    mag: 150, reserve: 300, reloadTime: 5.7,
    baseSpread: 0.0048, moveSpread: 0.09, airSpread: 0.26,
    recoil: [0.011, 0.014, 0.017, 0.019, 0.02, 0.019, 0.017, 0.014, 0.011, 0.009],
    spray: spray([0, 0, 0], [4, 0.4, 2.6], [9, -0.7, 5.6], [14, 0.4, 7.0], [22, 0, 7.4], [60, 0.2, 7.5], [100, -0.2, 7.5], [150, 0, 7.5]),
    recoilYaw: 0.012, range: 200,
  },
  // ---- rifles
  galil: {
    id: 'rifle', gun: 'galil', cls: 'rifle', speed: 0.86, name: 'Galil ARM', damage: 30, headMult: 4, armorPen: 0.775, rangeMod: 0.98, interval: 0.09, auto: true,
    mag: 35, reserve: 140, reloadTime: 3.0,
    baseSpread: 0.0028, moveSpread: 0.058, airSpread: 0.17,
    recoil: [0.0115, 0.0147, 0.0179, 0.0199, 0.021, 0.0199, 0.0179, 0.0147, 0.0115, 0.0095],
    spray: spray([0, 0, 0], [3, 0.1, 1.5], [8, -0.8, 4.8], [13, 1.8, 6.0], [19, 2.1, 5.8], [26, -1.9, 6.3], [35, -0.4, 6.5]),
    recoilYaw: 0.011, range: 200,
  },
  famas: {
    id: 'rifle', gun: 'famas', cls: 'rifle', speed: 0.88, name: 'FAMAS', damage: 30, headMult: 4, armorPen: 0.7, rangeMod: 0.96, interval: 0.09, auto: true,
    mag: 25, reserve: 100, reloadTime: 3.3,
    baseSpread: 0.0025, moveSpread: 0.047, airSpread: 0.14,
    recoil: [0.0104, 0.0133, 0.0162, 0.0181, 0.019, 0.0181, 0.0162, 0.0133, 0.0104, 0.0085],
    spray: spray([0, 0, 0], [3, 0.0, 1.4], [8, 0.7, 4.4], [13, -1.3, 5.4], [18, -1.6, 5.3], [25, 1.2, 5.8]),
    recoilYaw: 0.01, range: 200,
  },
  hk416: {
    id: 'rifle', gun: 'hk416', cls: 'rifle', speed: 0.9, quiet: true, name: 'HK416 Silenced', damage: 38, headMult: 3.475, armorPen: 0.7, rangeMod: 0.94, interval: 0.1, auto: true,
    mag: 20, reserve: 60, reloadTime: 3.1,
    baseSpread: 0.0015, moveSpread: 0.05, airSpread: 0.15,
    recoil: [0.0099, 0.0126, 0.0153, 0.0171, 0.018, 0.0171, 0.0153, 0.0126, 0.0099, 0.0081],
    spray: spray([0, 0, 0], [3, -0.1, 1.3], [8, 0.5, 4.2], [12, -1.0, 5.0], [16, -1.2, 4.9], [20, 0.8, 5.2]),
    recoilYaw: 0.008, range: 200,
  },
  sg550: {
    id: 'rifle', gun: 'sg550', cls: 'rifle', speed: 0.84, scope: [34.5], scopeSpeed: 0.71, name: 'SG 550', damage: 30, headMult: 4, armorPen: 1, rangeMod: 0.98, interval: 0.11, auto: true,
    mag: 30, reserve: 90, reloadTime: 2.8,
    baseSpread: 0.0022, moveSpread: 0.064, airSpread: 0.16,
    recoil: [0.0126, 0.0161, 0.0196, 0.0218, 0.023, 0.0218, 0.0196, 0.0161, 0.0126, 0.0103],
    spray: spray([0, 0, 0], [4, -0.4, 2.2], [9, -1.6, 5.4], [14, -2.6, 6.8], [19, -1.4, 7.0], [25, 0.8, 7.2], [30, -0.4, 7.4]),
    recoilYaw: 0.011, range: 200,
  },
  aug: {
    id: 'rifle', gun: 'aug', cls: 'rifle', speed: 0.88, scope: [34.5], scopeSpeed: 0.68, name: 'AUG A1', damage: 28, headMult: 4, armorPen: 0.9, rangeMod: 0.98, interval: 0.1, auto: true,
    mag: 30, reserve: 90, reloadTime: 3.8,
    baseSpread: 0.0017, moveSpread: 0.064, airSpread: 0.15,
    recoil: [0.0104, 0.0133, 0.0162, 0.0181, 0.019, 0.0181, 0.0162, 0.0133, 0.0104, 0.0085],
    spray: spray([0, 0, 0], [4, 0.2, 1.9], [9, 0.9, 5.0], [14, -1.2, 5.9], [20, -1.5, 5.9], [25, 1.2, 6.2], [30, 0.2, 6.3]),
    recoilYaw: 0.009, range: 200,
  },
  // ---- sniper rifles
  scout: {
    id: 'rifle', gun: 'scout', cls: 'sniper', speed: 0.92, scope: [30.5, 11.4], scopeSpeed: 1, bolt: true, reward: 300, name: 'Steyr Scout', damage: 88, headMult: 4, armorPen: 0.85, rangeMod: 0.98, interval: 1.25, auto: false,
    mag: 10, reserve: 20, reloadTime: 3.7,
    baseSpread: 0.0005, moveSpread: 0.058, airSpread: 0.03,
    recoil: [0.035],
    recoilYaw: 0.008, range: 220,
  },
  svd: {
    id: 'rifle', gun: 'svd', cls: 'sniper', speed: 0.86, scope: [30.5, 11.4], scopeSpeed: 0.56, reward: 300, name: 'Dragunov SVD', damage: 80, headMult: 4, armorPen: 0.825, rangeMod: 0.98, interval: 0.25, auto: true,
    mag: 20, reserve: 40, reloadTime: 4.7,
    baseSpread: 0.0008, moveSpread: 0.07, airSpread: 0.25,
    recoil: [0.032],
    recoilYaw: 0.012, range: 220,
  },
  m110: {
    id: 'rifle', gun: 'm110', cls: 'sniper', speed: 0.86, scope: [30.5, 11.4], scopeSpeed: 0.56, reward: 300, name: 'M110', damage: 80, headMult: 4, armorPen: 0.825, rangeMod: 0.98, interval: 0.25, auto: true,
    mag: 20, reserve: 40, reloadTime: 3.1,
    baseSpread: 0.0008, moveSpread: 0.07, airSpread: 0.25,
    recoil: [0.033],
    recoilYaw: 0.012, range: 220,
  },
  // ---- one shot at arm's length, then half a minute to charge again
  taser: {
    id: 'taser', gun: 'taser', cls: 'taser', speed: 0.92, name: 'Taser', damage: 500, headMult: 1, armorPen: 1, rangeMod: 0.3, interval: 0.3, auto: false,
    mag: 1, reserve: 0, reloadTime: 1, recharge: 30,
    baseSpread: 0.01, moveSpread: 0.008, airSpread: 0.02,
    recoil: [0.012], recoilYaw: 0.004, range: 6.5,
  },
};

/** Long guns too short for a handguard: both hands go round the grip. */
export const ONE_GRIP: ReadonlySet<GunId> = new Set<GunId>(['uzi']);

/** Bullet power against wood and sheet metal, by class (the Desert Eagle and the Magnum hit like a rifle). */
export const wallPower = (d: WeaponDef) => (d.gun === 'deagle' || d.gun === 'magnum' ? 2 : { sniper: 2.5, rifle: 2, lmg: 2, smg: 1, pistol: 1, shotgun: 1, taser: 0.01 }[d.cls]);
/** What's left of `dmg` after going through `depth` metres of something with this `pen` (Source's penetration formula). */
export function throughWall(d: WeaponDef, dmg: number, depth: number, pen: number) {
  const units = depth / 0.0354, m = 1 / pen;
  return dmg - (dmg * 0.16 + (3.75 / wallPower(d)) * 3 * m * 0.5 + (units * units * m) / 24);
}

/** Free sidearm each team spawns with. */
export const DEFAULT_PISTOL = { attack: 'glock', defend: 'usp' } as const satisfies Record<string, GunId>;

export class WeaponState {
  ammo: number;
  reserve: number;
  cooldown = 0;
  reloading = 0;
  private charge = 0;
  constructor(public def: WeaponDef) {
    this.ammo = def.mag;
    this.reserve = def.reserve;
  }
  reset() {
    this.ammo = this.def.mag;
    this.reserve = this.def.reserve;
    this.cooldown = 0;
    this.reloading = 0;
    this.charge = 0;
  }
  startReload(): boolean {
    if (this.reloading > 0 || this.ammo >= this.def.mag || this.reserve <= 0) return false;
    this.reloading = this.def.reloadTime;
    return true;
  }
  update(dt: number) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.def.recharge && this.ammo < this.def.mag && (this.charge += dt) >= this.def.recharge) { this.charge = 0; this.ammo = this.def.mag; }
    if (this.reloading > 0) {
      this.reloading -= dt;
      if (this.reloading <= 0) {
        this.reloading = 0;
        const take = Math.min(this.def.mag - this.ammo, this.reserve);
        this.ammo += take;
        this.reserve -= take;
      }
    }
  }
  canFire() { return this.cooldown <= 0 && this.reloading <= 0 && this.ammo > 0; }
}
