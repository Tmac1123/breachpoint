export type WeaponId = 'rifle' | 'pistol';

export interface WeaponDef {
  id: WeaponId;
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

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  rifle: {
    id: 'rifle', name: 'VK-7 Rifle', damage: 32, headMult: 4, interval: 0.1, auto: true,
    mag: 30, reserve: 90, reloadTime: 2.3,
    baseSpread: 0.002, moveSpread: 0.07, airSpread: 0.15,
    recoil: [0.012, 0.016, 0.02, 0.022, 0.024, 0.022, 0.02, 0.016, 0.012, 0.01],
    recoilYaw: 0.012, range: 120,
  },
  pistol: {
    id: 'pistol', name: 'P-9 Sidearm', damage: 26, headMult: 4, interval: 0.15, auto: false,
    mag: 12, reserve: 36, reloadTime: 1.9,
    baseSpread: 0.004, moveSpread: 0.03, airSpread: 0.1,
    recoil: [0.022], recoilYaw: 0.006, range: 80,
  },
};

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
