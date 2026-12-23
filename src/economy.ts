import type { Agent } from './agent';
import { GUNS, type GunId } from './weapons';

/**
 * Prices and rewards follow competitive CS2:
 * - round win $3,250, or $3,500 when the charge detonates or is defused
 * - losing pays a streak bonus: $1,400, then +$500 per further loss, capped at $3,400.
 *   Both teams start one step up (a pistol-round loss pays $1,900). A win steps the
 *   streak down by one rather than wiping it, so a team that trades rounds stays poor.
 * - attackers who lose on time without planting and are still alive get nothing
 * - attackers who plant but lose get $600 each on top of the loss bonus ($800 before May 2024)
 * - in Classic, defenders get $50 each for every attacker eliminated, win or lose (since July 2025)
 * - each half starts over at $800 (overtime halves at $10,000), see rounds.ts
 * - kill rewards depend on the weapon: rifles and pistols $300, SMGs $600,
 *   shotguns $900, the AWM $100, grenades $300, the knife $1,500
 */
export const START_MONEY = 800;
export const MAX_MONEY = 16000;
export const REWARD = {
  plant: 300, defuse: 300, win: 3250, objectiveWin: 3500, plantedLoss: 600, teamKill: 50,
  loss: 1400, lossStep: 500, lossMax: 3400,
};
export const KILL_REWARD: Record<string, number> = { rifle: 300, pistol: 300, smg: 600, shotgun: 900, sniper: 100, knife: 1500, grenade: 300 };
/** Losses in a row stop counting here, so one win always lowers the next loss's pay. */
export const LOSS_CAP = 5;
/** Loss-streak pay for a team that has lost `streak` rounds in a row (streak >= 1). */
export const lossBonus = (streak: number) => Math.min(REWARD.lossMax, REWARD.loss + REWARD.lossStep * Math.max(0, streak - 1));

export type NadeId = 'flash' | 'smoke' | 'he' | 'molotov';
export const NADES: NadeId[] = ['flash', 'smoke', 'he', 'molotov'];
export const NADE_MAX: Record<NadeId, number> = { flash: 2, smoke: 1, he: 1, molotov: 1 };
export const NADE_NAME: Record<NadeId, string> = { flash: 'Flashbang', smoke: 'Smoke', he: 'HE grenade', molotov: 'Molotov' };
export const MAX_NADES = 4;

export type ItemId = GunId | 'armor' | 'armorHelmet' | 'kit' | NadeId;
export type ItemCat = 'pistols' | 'smgs' | 'rifles' | 'gear' | 'grenades';
export interface Item { id: ItemId; name: string; price: number; cat: ItemCat; desc: string; team?: 'attack' | 'defend' }

export const CATS: { id: ItemCat; name: string }[] = [
  { id: 'pistols', name: 'Pistols' },
  { id: 'smgs', name: 'SMGs & shotguns' },
  { id: 'rifles', name: 'Rifles' },
  { id: 'gear', name: 'Gear' },
  { id: 'grenades', name: 'Grenades' },
];

export const ITEMS: Item[] = [
  { id: 'glock', name: GUNS.glock.name, price: 200, cat: 'pistols', desc: '17 rounds, light' },
  { id: 'beretta', name: GUNS.beretta.name, price: 200, cat: 'pistols', desc: '15 rounds, steady' },
  { id: 'deagle', name: GUNS.deagle.name, price: 700, cat: 'pistols', desc: 'Heavy pistol, 7 rounds' },
  { id: 'mp9', name: GUNS.mp9.name, price: 1250, cat: 'smgs', desc: 'Very fast fire, run and gun' },
  { id: 'mp5', name: GUNS.mp5.name, price: 1500, cat: 'smgs', desc: 'Accurate SMG, low recoil' },
  { id: 'm870', name: GUNS.m870.name, price: 1100, cat: 'smgs', desc: 'Pump shotgun, deadly up close' },
  { id: 'ak47', name: GUNS.ak47.name, price: 2700, cat: 'rifles', desc: 'Hard-hitting, kicks hard' },
  { id: 'm4', name: GUNS.m4.name, price: 2900, cat: 'rifles', desc: 'Controllable, fast fire' },
  { id: 'scar', name: GUNS.scar.name, price: 3100, cat: 'rifles', desc: 'Faster, steadier spray' },
  { id: 'awm', name: GUNS.awm.name, price: 4750, cat: 'rifles', desc: 'Sniper, right click to scope' },
  { id: 'armor', name: 'Body armor', price: 650, cat: 'gear', desc: 'Halves body damage' },
  { id: 'armorHelmet', name: 'Armor + helmet', price: 1000, cat: 'gear', desc: 'Also halves headshots' },
  { id: 'kit', name: 'Defuse kit', price: 400, cat: 'gear', desc: 'Defuse in half the time', team: 'defend' },
  { id: 'flash', name: NADE_NAME.flash, price: 200, cat: 'grenades', desc: 'Blinds anyone looking at it' },
  { id: 'smoke', name: NADE_NAME.smoke, price: 300, cat: 'grenades', desc: 'Blocks vision for 15 s' },
  { id: 'he', name: NADE_NAME.he, price: 300, cat: 'grenades', desc: 'Explodes for up to 98 damage' },
  { id: 'molotov', name: NADE_NAME.molotov, price: 400, cat: 'grenades', desc: 'Burns an area for 7 s' },
];

const isGun = (id: ItemId): id is GunId => id in GUNS;
const isNade = (id: ItemId): id is NadeId => (NADES as string[]).includes(id);
export const nadeCount = (a: Agent) => NADES.reduce((n, k) => n + a.nades[k], 0);

export function owns(a: Agent, id: ItemId) {
  if (isGun(id)) {
    const slot = GUNS[id].id;
    return (slot === 'pistol' || a.hasRifle) && a.weapons[slot].def.gun === id;
  }
  if (isNade(id)) return a.nades[id] >= NADE_MAX[id] || nadeCount(a) >= MAX_NADES;
  if (id === 'kit') return a.kit;
  if (id === 'armor') return a.armor >= 100;
  return a.armor >= 100 && a.helmet;
}

export function available(a: Agent, id: ItemId) {
  const it = ITEMS.find((i) => i.id === id)!;
  return !it.team || it.team === a.team;
}

export function price(a: Agent, id: ItemId) {
  const base = ITEMS.find((i) => i.id === id)!.price;
  // already wearing armor: the helmet upgrade costs the difference
  if (id === 'armorHelmet' && a.armor >= 100 && !a.helmet) return 350;
  return base;
}

export function canBuy(a: Agent, id: ItemId) {
  return available(a, id) && !owns(a, id) && a.money >= price(a, id);
}

export function buy(a: Agent, id: ItemId): boolean {
  if (!canBuy(a, id)) return false;
  a.money -= price(a, id);
  if (isGun(id)) a.give(id);
  else if (isNade(id)) a.nades[id]++;
  else if (id === 'kit') a.kit = true;
  else { a.armor = 100; if (id === 'armorHelmet') a.helmet = true; }
  return true;
}

export function earn(a: Agent, amount: number) {
  a.money = Math.min(MAX_MONEY, a.money + amount);
}

/** Bots: a primary first (rifle when rich, SMG/shotgun when not), then armor, kit, grenades. */
/**
 * How a team of bots spends this round, like a CS team: a full buy when most can afford a rifle
 * and armour, an eco (save) when they can't, so the loss bonus builds a proper buy next round,
 * and a force buy when there's no next round to save for.
 */
export type BuyPlan = 'full' | 'force' | 'eco';
export function teamPlan(team: Agent[], pistolRound: boolean, mustWin: boolean): BuyPlan {
  if (pistolRound || !team.length) return 'full';
  const ready = team.filter((a) => a.hasRifle || a.money >= FULL_BUY).length;
  if (ready >= Math.ceil(team.length * 0.6)) return 'full';
  if (mustWin) return 'force';
  const avg = team.reduce((s, a) => s + a.money, 0) / team.length;
  return avg >= 2900 ? 'force' : 'eco';
}
/** Rifle plus kevlar and helmet. */
export const FULL_BUY = 3700;

export function botBuy(a: Agent, plan: BuyPlan = 'full') {
  const r = Math.random();
  if (plan === 'eco' && !a.hasRifle) {
    // save: at most a cheap upgrade, so next round is a full buy
    if (a.money >= 2400 && r < 0.3) buy(a, 'armor');
    else if (a.money >= 1600 && r < 0.25) buy(a, 'deagle');
    if (a.money >= 1200 && Math.random() < 0.3) buy(a, a.team === 'attack' ? 'flash' : 'he');
    return;
  }
  if (plan === 'force' && !a.hasRifle && a.money < 2700 + 650) {
    buy(a, r < 0.45 ? 'mp9' : r < 0.85 ? 'mp5' : 'm870');
  }
  if (!a.hasRifle) {
    const rifle: GunId = a.money >= 6200 && r < 0.18 ? 'awm' : r < (a.team === 'attack' ? 0.6 : 0.3) ? 'ak47' : r < 0.75 ? 'm4' : 'scar';
    if (!buy(a, rifle)) buy(a, 'ak47');
  }
  if (!a.hasRifle && a.money >= 2400) buy(a, r < 0.4 ? 'mp9' : r < 0.75 ? 'mp5' : 'm870');
  if (a.hasRifle || a.money >= 3700) {
    if (!buy(a, 'armorHelmet')) buy(a, 'armor');
  } else if (a.money >= 650 && Math.random() < 0.5) buy(a, 'armor');
  else if (!a.hasRifle && a.money >= 700 && Math.random() < 0.35) buy(a, 'deagle');
  if (a.team === 'defend' && a.money >= 400 && Math.random() < 0.6) buy(a, 'kit');
  // utility: attackers want a smoke and a flash for the site, defenders fire and HE for the chokes
  const wants: [NadeId, number][] = a.team === 'attack'
    ? [['flash', 0.75], ['smoke', 0.6], ['flash', 0.3], ['he', 0.3]]
    : [['molotov', 0.45], ['he', 0.4], ['flash', 0.3], ['smoke', 0.2]];
  for (const [n, p] of wants) if ((a.hasRifle || a.money >= 1800) && Math.random() < p) buy(a, n);
  if (a.hasRifle && a.money >= 1500 && Math.random() < 0.3) buy(a, 'deagle');
}
