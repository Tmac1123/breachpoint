export type WeaponId = 'rifle' | 'pistol'; // inventory slot
export type GunId = 'ak47' | 'scar' | 'glock' | 'beretta' | 'deagle';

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
}

/** Guns (models: RETROFLESHED Arsenal 128, see CREDITS.md). Stats are our own. */
export const GUNS: Record<GunId, WeaponDef> = {
  ak47: {
    id: 'rifle', gun: 'ak47', name: 'AK-47', damage: 36, headMult: 4, interval: 0.1, auto: true,
    mag: 30, reserve: 90, reloadTime: 2.5,
    baseSpread: 0.0025, moveSpread: 0.08, airSpread: 0.16,
    recoil: [0.014, 0.018, 0.023, 0.026, 0.028, 0.026, 0.022, 0.018, 0.014, 0.012],
    recoilYaw: 0.015, range: 120,
  },
  scar: {
    id: 'rifle', gun: 'scar', name: 'SCAR-L', damage: 31, headMult: 4, interval: 0.092, auto: true,
    mag: 30, reserve: 90, reloadTime: 2.2,
    baseSpread: 0.0018, moveSpread: 0.07, airSpread: 0.15,
    recoil: [0.011, 0.014, 0.017, 0.019, 0.02, 0.019, 0.017, 0.014, 0.011, 0.009],
    recoilYaw: 0.01, range: 120,
  },
  glock: {
    id: 'pistol', gun: 'glock', name: 'Glock 17', damage: 25, headMult: 4, interval: 0.14, auto: false,
    mag: 17, reserve: 51, reloadTime: 1.8,
    baseSpread: 0.0045, moveSpread: 0.028, airSpread: 0.1,
    recoil: [0.02], recoilYaw: 0.006, range: 80,
  },
  beretta: {
    id: 'pistol', gun: 'beretta', name: 'Beretta M92', damage: 28, headMult: 4, interval: 0.16, auto: false,
    mag: 15, reserve: 45, reloadTime: 1.9,
    baseSpread: 0.0038, moveSpread: 0.032, airSpread: 0.1,
    recoil: [0.023], recoilYaw: 0.006, range: 80,
  },
  deagle: {
    id: 'pistol', gun: 'deagle', name: 'Desert Eagle', damage: 56, headMult: 4, interval: 0.32, auto: false,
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
