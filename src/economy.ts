import type { Agent } from './agent';

/** Prices and rewards. Original numbers, tuned for 7-round halves. */
export const START_MONEY = 800;
export const MAX_MONEY = 12000;
export const REWARD = { kill: 300, plant: 300, defuse: 300, win: 3000, loss: 1400, lossStep: 500, lossMax: 3000 };

export type ItemId = 'rifle' | 'armor' | 'armorHelmet';
export const ITEMS: { id: ItemId; name: string; price: number; key: string; desc: string }[] = [
  { id: 'rifle', name: 'VK-7 Rifle', price: 2700, key: '1', desc: 'Automatic, 30 rounds' },
  { id: 'armor', name: 'Body armor', price: 650, key: '2', desc: 'Halves body damage' },
  { id: 'armorHelmet', name: 'Armor + helmet', price: 1000, key: '3', desc: 'Also halves headshots' },
];

export function owns(a: Agent, id: ItemId) {
  if (id === 'rifle') return a.hasRifle;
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
  if (id === 'rifle') a.hasRifle = true;
  else { a.armor = 100; if (id === 'armorHelmet') a.helmet = true; }
  return true;
}

export function earn(a: Agent, amount: number) {
  a.money = Math.min(MAX_MONEY, a.money + amount);
}

/** Bots: rifle first, then armor, saving when they can't afford a rifle round. */
export function botBuy(a: Agent) {
  if (!a.hasRifle && a.money >= 2700) buy(a, 'rifle');
  if (a.hasRifle || a.money >= 3700) {
    if (!buy(a, 'armorHelmet')) buy(a, 'armor');
  } else if (a.money >= 650 && Math.random() < 0.5) buy(a, 'armor');
}
