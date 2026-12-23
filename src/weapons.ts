export type WeaponId = 'rifle' | 'pistol'; // inventory slot
export type GunId = 'ak47' | 'scar' | 'm4' | 'awm' | 'mp9' | 'mp5' | 'm870' | 'glock' | 'beretta' | 'deagle';
/** Buy-menu group. */
export type GunClass = 'pistol' | 'smg' | 'shotgun' | 'rifle' | 'sniper';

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
  scope?: [number, number]; // snipers: vertical FOV (degrees) of the two zoom steps; unscoped they are very inaccurate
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
 * (AK-47, M4A4, Galil AR for the SCAR-L, AWP, MP9, MP5-SD, Nova, Glock-18, P2000, Desert Eagle). */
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
    id: 'rifle', gun: 'awm', cls: 'sniper', speed: 0.8, scope: [30.5, 9], name: 'AWM', damage: 115, headMult: 4, armorPen: 0.975, rangeMod: 0.99, interval: 1.455, auto: false,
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
    id: 'pistol', gun: 'deagle', cls: 'pistol', speed: 0.92, name: 'Desert Eagle', damage: 53, headMult: 4, armorPen: 0.932, rangeMod: 0.81, interval: 0.225, auto: false,
    mag: 7, reserve: 28, reloadTime: 2.2,
    baseSpread: 0.003, moveSpread: 0.09, airSpread: 0.18,
    recoil: [0.06], recoilYaw: 0.012, range: 150,
  },
};

/** Bullet power against wood and sheet metal, by class (the Desert Eagle hits like a rifle). */
export const wallPower = (d: WeaponDef) => (d.gun === 'deagle' ? 2 : { sniper: 2.5, rifle: 2, smg: 1, pistol: 1, shotgun: 1 }[d.cls]);
/** What's left of `dmg` after going through `depth` metres of something with this `pen` (Source's penetration formula). */
export function throughWall(d: WeaponDef, dmg: number, depth: number, pen: number) {
  const units = depth / 0.0354, m = 1 / pen;
  return dmg - (dmg * 0.16 + (3.75 / wallPower(d)) * 3 * m * 0.5 + (units * units * m) / 24);
}

/** Free sidearm each team spawns with. */
export const DEFAULT_PISTOL = { attack: 'glock', defend: 'beretta' } as const satisfies Record<string, GunId>;

export class WeaponState {
  ammo: number;
  reserve: number;
  cooldown = 0;
  reloading = 0;
  constructor(public def: WeaponDef) {
    this.ammo = def.mag;
    this.reserve = def.reserve;
  }
  reset() {
    this.ammo = this.def.mag;
    this.reserve = this.def.reserve;
    this.cooldown = 0;
    this.reloading = 0;
  }
  startReload(): boolean {
    if (this.reloading > 0 || this.ammo >= this.def.mag || this.reserve <= 0) return false;
    this.reloading = this.def.reloadTime;
    return true;
  }
  update(dt: number) {
    this.cooldown = Math.max(0, this.cooldown - dt);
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
