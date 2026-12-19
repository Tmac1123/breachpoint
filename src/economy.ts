import type { Agent } from './agent';
import { GUNS, type GunId } from './weapons';

/** Prices and rewards. Original numbers, tuned for 7-round halves. */
export const START_MONEY = 800;
export const MAX_MONEY = 12000;
export const REWARD = { kill: 300, plant: 300, defuse: 300, win: 3000, loss: 1400, lossStep: 500, lossMax: 3000 };

export type ItemId = GunId | 'armor' | 'armorHelmet';
export const ITEMS: { id: ItemId; name: string; price: number; key: string; desc: string }[] = [
  { id: 'ak47', name: GUNS.ak47.name, price: 2700, key: '1', desc: 'Hard-hitting, kicks hard' },
  { id: 'scar', name: GUNS.scar.name, price: 3100, key: '2', desc: 'Faster, steadier spray' },
  { id: 'deagle', name: GUNS.deagle.name, price: 700, key: '3', desc: 'Heavy pistol, 7 rounds' },
  { id: 'armor', name: 'Body armor', price: 650, key: '4', desc: 'Halves body damage' },
  { id: 'armorHelmet', name: 'Armor + helmet', price: 1000, key: '5', desc: 'Also halves headshots' },
];

const isGun = (id: ItemId): id is GunId => id in GUNS;

export function owns(a: Agent, id: ItemId) {
  if (isGun(id)) {
    const slot = GUNS[id].id;
    return (slot === 'pistol' || a.hasRifle) && a.weapons[slot].def.gun === id;
  }
  if (id === 'armor') return a.armor >= 100;
  return a.armor >= 100 && a.helmet;
}

export function price(a: Agent, id: ItemId) {
  const base = ITEMS.find((i) => i.id === id)!.price;
  // already wearing armor: the helmet upgrade costs the difference
  if (id === 'armorHelmet' && a.armor >= 100 && !a.helmet) return 350;
  return base;
}

export function canBuy(a: Agent, id: ItemId) {
  return !owns(a, id) && a.money >= price(a, id);
}

export function buy(a: Agent, id: ItemId): boolean {
  if (!canBuy(a, id)) return false;
  a.money -= price(a, id);
  if (isGun(id)) a.give(id);
  else { a.armor = 100; if (id === 'armorHelmet') a.helmet = true; }
  return true;
}

export function earn(a: Agent, amount: number) {
  a.money = Math.min(MAX_MONEY, a.money + amount);
}

/** Bots: a rifle first (attackers lean AK, defenders SCAR), then armor, then a heavy pistol on spare cash. */
export function botBuy(a: Agent) {
  const pick: GunId = Math.random() < (a.team === 'attack' ? 0.7 : 0.3) ? 'ak47' : 'scar';
  if (!a.hasRifle && a.money >= 3100) buy(a, pick);
  if (!a.hasRifle && a.money >= 2700) buy(a, 'ak47');
  if (a.hasRifle || a.money >= 3700) {
    if (!buy(a, 'armorHelmet')) buy(a, 'armor');
  } else if (a.money >= 650 && Math.random() < 0.5) buy(a, 'armor');
  else if (!a.hasRifle && a.money >= 700 && Math.random() < 0.35) buy(a, 'deagle');
  if (a.hasRifle && a.money >= 1500 && Math.random() < 0.3) buy(a, 'deagle');
}
