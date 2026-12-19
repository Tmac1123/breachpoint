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
  range: number;
  cls: GunClass;
  pellets?: number; // shotguns: rays per shot (damage is per pellet)
  scope?: number; // snipers: zoomed vertical FOV (degrees); unscoped they are very inaccurate
  speed?: number; // movement speed multiplier while held (default 1)
}

/** Guns (models: RETROFLESHED Arsenal 128, see CREDITS.md). Stats are our own. */
export const GUNS: Record<GunId, WeaponDef> = {
  ak47: {
    id: 'rifle', gun: 'ak47', cls: 'rifle', speed: 0.92, name: 'AK-47', damage: 36, headMult: 4, interval: 0.1, auto: true,
    mag: 30, reserve: 90, reloadTime: 2.5,
    baseSpread: 0.0025, moveSpread: 0.08, airSpread: 0.16,
    recoil: [0.014, 0.018, 0.023, 0.026, 0.028, 0.026, 0.022, 0.018, 0.014, 0.012],
    recoilYaw: 0.015, range: 120,
  },
  scar: {
    id: 'rifle', gun: 'scar', cls: 'rifle', speed: 0.92, name: 'SCAR-L', damage: 31, headMult: 4, interval: 0.092, auto: true,
    mag: 30, reserve: 90, reloadTime: 2.2,
    baseSpread: 0.0018, moveSpread: 0.07, airSpread: 0.15,
    recoil: [0.011, 0.014, 0.017, 0.019, 0.02, 0.019, 0.017, 0.014, 0.011, 0.009],
    recoilYaw: 0.01, range: 120,
  },
  m4: {
    id: 'rifle', gun: 'm4', cls: 'rifle', speed: 0.93, name: 'M4A1', damage: 30, headMult: 4, interval: 0.088, auto: true,
    mag: 30, reserve: 90, reloadTime: 2.1,
    baseSpread: 0.0017, moveSpread: 0.068, airSpread: 0.15,
    recoil: [0.01, 0.013, 0.016, 0.018, 0.019, 0.018, 0.016, 0.013, 0.01, 0.009],
    recoilYaw: 0.009, range: 120,
  },
  awm: {
    id: 'rifle', gun: 'awm', cls: 'sniper', speed: 0.82, scope: 22, name: 'AWM', damage: 115, headMult: 2.5, interval: 1.45, auto: false,
    mag: 5, reserve: 20, reloadTime: 3.4,
    baseSpread: 0.0004, moveSpread: 0.12, airSpread: 0.25,
    recoil: [0.05], recoilYaw: 0.01, range: 200,
  },
  mp9: {
    id: 'rifle', gun: 'mp9', cls: 'smg', speed: 1.0, name: 'MP9', damage: 22, headMult: 4, interval: 0.072, auto: true,
    mag: 30, reserve: 120, reloadTime: 2.0,
    baseSpread: 0.004, moveSpread: 0.035, airSpread: 0.1,
    recoil: [0.008, 0.01, 0.012, 0.013, 0.013, 0.012, 0.011, 0.01],
    recoilYaw: 0.012, range: 70,
  },
  mp5: {
    id: 'rifle', gun: 'mp5', cls: 'smg', speed: 0.98, name: 'MP5', damage: 24, headMult: 4, interval: 0.08, auto: true,
    mag: 30, reserve: 120, reloadTime: 2.4,
    baseSpread: 0.0035, moveSpread: 0.032, airSpread: 0.1,
    recoil: [0.007, 0.009, 0.011, 0.012, 0.012, 0.011, 0.01, 0.009],
    recoilYaw: 0.009, range: 75,
  },
  m870: {
    id: 'rifle', gun: 'm870', cls: 'shotgun', speed: 0.94, pellets: 9, name: 'M870 Shotgun', damage: 22, headMult: 2, interval: 0.85, auto: false,
    mag: 7, reserve: 28, reloadTime: 3.2,
    baseSpread: 0.055, moveSpread: 0.02, airSpread: 0.06,
    recoil: [0.05], recoilYaw: 0.01, range: 30,
  },
  glock: {
    id: 'pistol', gun: 'glock', cls: 'pistol', name: 'Glock 17', damage: 25, headMult: 4, interval: 0.14, auto: false,
    mag: 17, reserve: 51, reloadTime: 1.8,
    baseSpread: 0.0045, moveSpread: 0.028, airSpread: 0.1,
    recoil: [0.02], recoilYaw: 0.006, range: 80,
  },
  beretta: {
    id: 'pistol', gun: 'beretta', cls: 'pistol', name: 'Beretta M92', damage: 28, headMult: 4, interval: 0.16, auto: false,
    mag: 15, reserve: 45, reloadTime: 1.9,
    baseSpread: 0.0038, moveSpread: 0.032, airSpread: 0.1,
    recoil: [0.023], recoilYaw: 0.006, range: 80,
  },
  deagle: {
    id: 'pistol', gun: 'deagle', cls: 'pistol', name: 'Desert Eagle', damage: 56, headMult: 4, interval: 0.32, auto: false,
    mag: 7, reserve: 28, reloadTime: 2.2,
    baseSpread: 0.003, moveSpread: 0.09, airSpread: 0.18,
    recoil: [0.06], recoilYaw: 0.012, range: 100,
  },
};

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
