import type { Agent } from './agent';
import { canUse, DEFAULT_LOADOUT, type TeamLoadout } from './loadout';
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
 *   shotguns $900, the AWM and the taser $100, grenades $300, the knife $1,500
 */
export const START_MONEY = 800;
export const MAX_MONEY = 16000;
export const REWARD = {
  plant: 300, defuse: 300, win: 3250, objectiveWin: 3500, plantedLoss: 600, teamKill: 50,
  loss: 1400, lossStep: 500, lossMax: 3400,
};
export const KILL_REWARD: Record<string, number> = { rifle: 300, pistol: 300, smg: 600, shotgun: 900, sniper: 100, lmg: 300, taser: 100, knife: 1500, grenade: 300 };
/** Losses in a row stop counting here, so one win always lowers the next loss's pay. */
export const LOSS_CAP = 5;
/** Loss-streak pay for a team that has lost `streak` rounds in a row (streak >= 1). */
export const lossBonus = (streak: number) => Math.min(REWARD.lossMax, REWARD.loss + REWARD.lossStep * Math.max(0, streak - 1));

export type NadeId = 'flash' | 'smoke' | 'he' | 'molotov' | 'decoy';
export const NADES: NadeId[] = ['flash', 'smoke', 'he', 'molotov', 'decoy'];
export const NADE_MAX: Record<NadeId, number> = { flash: 2, smoke: 1, he: 1, molotov: 1, decoy: 1 };
export const NADE_NAME: Record<NadeId, string> = { flash: 'Flashbang', smoke: 'Smoke', he: 'HE grenade', molotov: 'Molotov', decoy: 'Decoy' };
export const MAX_NADES = 4;

export type ItemId = GunId | 'armor' | 'armorHelmet' | 'kit' | NadeId;
export type ItemCat = 'gear' | 'pistols' | 'mid' | 'rifles' | 'grenades';
export interface Item { id: ItemId; name: string; price: number; desc: string; team?: 'attack' | 'defend' }

export const CATS: { id: ItemCat; name: string }[] = [
  { id: 'gear', name: 'Equipment' },
  { id: 'pistols', name: 'Pistols' },
  { id: 'mid', name: 'Mid-tier' },
  { id: 'rifles', name: 'Rifles' },
  { id: 'grenades', name: 'Grenades' },
];

const gun = (id: GunId, price: number, desc: string): Item => ({ id, name: GUNS[id].name, price, desc });
/** Everything there is to buy. Prices follow the CS2 gun each one stands in for. */
export const ITEMS: Item[] = [
  gun('glock', 200, 'Your free sidearm, light and quick'),
  gun('usp', 200, 'Silenced and exact, 12 rounds'),
  gun('beretta', 200, '15 rounds, steady'),
  gun('p226', 300, 'Beats armor up close, cheap'),
  gun('fiveseven', 500, '20 rounds, goes through armor'),
  gun('cz75', 500, 'Fully automatic, small magazine'),
  gun('aps', 500, 'Accurate on the run, goes through armor'),
  gun('magnum', 600, 'One hit nearly kills, slow to fire'),
  gun('deagle', 700, 'One headshot kills at most ranges'),
  gun('uzi', 1050, 'Cheap and very fast up close'),
  gun('mp9', 1250, 'Very fast, made for running'),
  gun('mp7', 1400, 'Steady SMG, low recoil'),
  gun('mp5', 1400, 'Accurate SMG, low recoil'),
  gun('vector', 1200, 'Hits hard for an SMG, good against armor'),
  gun('p90', 2350, '50 rounds, easy to spray'),
  gun('bizon', 1300, '64 rounds, best against no armor'),
  gun('m870', 1050, 'Pump shotgun, deadly up close'),
  gun('m1014', 2000, 'Fires as fast as you hold it'),
  gun('sawedoff', 1100, 'Two shells, huge spread, point blank only'),
  gun('ksg', 1300, 'Tight shotgun, deadly up close'),
  gun('m249', 5200, '100 rounds, heavy and slow'),
  gun('pkm', 1700, '150 rounds, climbs then holds still. Very slow'),
  gun('galil', 1800, 'Cheap rifle, 35 rounds'),
  gun('famas', 1950, 'Cheap rifle, steady'),
  gun('ak47', 2700, 'One headshot kills, kicks hard'),
  gun('m4', 2900, 'Controllable, fast fire'),
  gun('hk416', 2900, 'Silenced, exact, 20 rounds'),
  gun('scar', 3100, 'Fast, steady spray'),
  gun('scout', 1700, 'Light sniper, accurate in the air'),
  gun('sg550', 3000, 'Scoped rifle, ignores armor'),
  gun('aug', 3300, 'Scoped rifle, easy to control'),
  gun('awm', 4750, 'One shot kills, slow and heavy'),
  gun('svd', 5000, 'Semi-automatic sniper'),
  gun('m110', 5000, 'Semi-automatic sniper'),
  { id: 'armor', name: 'Kevlar vest', price: 650, desc: 'Halves body damage' },
  { id: 'armorHelmet', name: 'Kevlar + helmet', price: 1000, desc: 'Also halves headshots' },
  { id: 'taser', name: GUNS.taser.name, price: 200, desc: 'Kills in one hit at arm\'s length. Press 3 twice' },
  { id: 'kit', name: 'Defuse kit', price: 400, desc: 'Defuse in half the time', team: 'defend' },
  { id: 'flash', name: NADE_NAME.flash, price: 200, desc: 'Blinds anyone looking at it' },
  { id: 'smoke', name: NADE_NAME.smoke, price: 300, desc: 'Blocks vision for 15 s' },
  { id: 'he', name: NADE_NAME.he, price: 300, desc: 'Explodes for up to 98 damage' },
  { id: 'molotov', name: NADE_NAME.molotov, price: 400, desc: 'Burns an area for 7 s' },
  { id: 'decoy', name: NADE_NAME.decoy, price: 50, desc: 'Sounds like your gun for 15 s' },
];
export const ITEM = Object.fromEntries(ITEMS.map((i) => [i.id, i])) as Record<ItemId, Item>;

/** The buy menu's column for a side: gear and grenades are fixed, the guns come from the loadout. */
export function shelf(a: Agent, cat: ItemCat, lo: TeamLoadout = DEFAULT_LOADOUT[a.team]): ItemId[] {
  if (cat === 'gear') return (['armor', 'armorHelmet', 'taser', 'kit'] as ItemId[]).filter((id) => available(a, id));
  if (cat === 'grenades') return ['flash', 'smoke', 'he', 'molotov', 'decoy'];
  return lo[cat];
}
/** Defenders carry an incendiary in place of the bottle: same fire, higher price. */
export const itemName = (a: Agent, id: ItemId) => (id === 'molotov' && a.team === 'defend' ? 'Incendiary' : ITEM[id].name);

const isGun = (id: ItemId): id is GunId => id in GUNS;
const isNade = (id: ItemId): id is NadeId => (NADES as string[]).includes(id);
export const nadeCount = (a: Agent) => NADES.reduce((n, k) => n + a.nades[k], 0);

export function owns(a: Agent, id: ItemId) {
  if (isGun(id)) {
    const slot = GUNS[id].id;
    if (slot === 'taser') return a.hasTaser;
    return (slot === 'pistol' || a.hasRifle) && a.weapons[slot].def.gun === id;
  }
  if (isNade(id)) return a.nades[id] >= NADE_MAX[id] || nadeCount(a) >= MAX_NADES;
  if (id === 'kit') return a.kit;
  if (id === 'armor') return a.armor >= 100;
  return a.armor >= 100 && a.helmet;
}

export function available(a: Agent, id: ItemId) {
  const it = ITEM[id];
  if (!it) return false;
  return isGun(id) && id !== 'taser' ? canUse(a.team, id) : !it.team || it.team === a.team;
}

export function price(a: Agent, id: ItemId) {
  const base = ITEM[id].price;
  // already wearing armor: the helmet upgrade costs the difference
  if (id === 'armorHelmet' && a.armor >= 100 && !a.helmet) return 350;
  if (id === 'molotov' && a.team === 'defend') return 500;
  return base;
}

export function canBuy(a: Agent, id: ItemId) {
  return available(a, id) && !owns(a, id) && a.money >= price(a, id);
}

export function buy(a: Agent, id: ItemId): boolean {
  if (!canBuy(a, id)) return false;
  const paid = price(a, id);
  a.money -= paid;
  // one gun per slot: the receipt for the gun it replaces is void
  if (isGun(id)) a.receipts = a.receipts.filter((r) => !isGun(r.id) || GUNS[r.id].id !== GUNS[id].id);
  a.receipts.push({ id, paid });
  if (isGun(id)) a.give(id);
  else if (isNade(id)) a.nades[id]++;
  else if (id === 'kit') a.kit = true;
  else { a.armor = 100; if (id === 'armorHelmet') a.helmet = true; }
  return true;
}

/** The receipt for something bought this round and still unused, or null: that's what can be handed back. */
export function refundable(a: Agent, id: ItemId) {
  const r = [...a.receipts].reverse().find((x) => x.id === id);
  if (!r) return null;
  if (isGun(id)) {
    const w = a.weapons[GUNS[id].id];
    return owns(a, id) && w.ammo === w.def.mag && w.reserve === w.def.reserve ? r : null;
  }
  if (isNade(id)) return a.nades[id] > 0 ? r : null;
  if (id === 'kit') return a.kit ? r : null;
  // the vest can't go back while the helmet bought on top of it stays
  if (id === 'armor' && a.helmet && a.receipts.some((x) => x.id === 'armorHelmet')) return null;
  return a.armor >= 100 && (id === 'armor' || a.helmet) ? r : null;
}

/** Hand something back for the full price. */
export function sell(a: Agent, id: ItemId): boolean {
  const r = refundable(a, id);
  if (!r) return false;
  a.receipts.splice(a.receipts.lastIndexOf(r), 1);
  a.money = Math.min(MAX_MONEY, a.money + r.paid);
  if (isGun(id)) {
    const slot = GUNS[id].id;
    if (slot === 'rifle') a.hasRifle = false;
    else if (slot === 'taser') a.hasTaser = false;
    else a.give(a.sidearm);
    if (slot !== 'pistol' && a.current === slot) a.current = 'pistol';
  } else if (isNade(id)) a.nades[id]--;
  else if (id === 'kit') a.kit = false;
  else {
    // a helmet bought on top of a vest goes back alone
    const upgrade = id === 'armorHelmet' && r.paid === 350;
    if (id === 'armorHelmet') a.helmet = false;
    if (!upgrade) a.armor = 0;
  }
  return true;
}

export function earn(a: Agent, amount: number) {
  a.money = Math.min(MAX_MONEY, a.money + amount);
}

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

/** One of these at random, by weight. */
function pick(table: [GunId, number][]): GunId {
  let r = Math.random() * table.reduce((n, [, w]) => n + w, 0);
  for (const [id, w] of table) if ((r -= w) < 0) return id;
  return table[0][0];
}
/** What bots like to buy: rifles when rich, a cheap rifle or an SMG when not. */
const BOT_RIFLE: Record<Agent['team'], [GunId, number][]> = {
  attack: [['ak47', 70], ['sg550', 14], ['galil', 10], ['scout', 6]],
  defend: [['m4', 44], ['hk416', 26], ['aug', 14], ['famas', 10], ['scar', 6]],
};
const BOT_FORCE: Record<Agent['team'], [GunId, number][]> = {
  attack: [['galil', 34], ['uzi', 24], ['vector', 14], ['mp7', 8], ['sawedoff', 6], ['m870', 6], ['scout', 8]],
  defend: [['famas', 32], ['mp9', 26], ['mp7', 10], ['vector', 8], ['ksg', 8], ['mp5', 8], ['scout', 8]],
};
const BOT_PISTOL: Record<Agent['team'], [GunId, number][]> = {
  attack: [['deagle', 45], ['aps', 25], ['p226', 20], ['cz75', 10]],
  defend: [['deagle', 40], ['fiveseven', 30], ['p226', 20], ['cz75', 10]],
};

/** Bots: a main gun first, then armour, kit and grenades. */
export function botBuy(a: Agent, plan: BuyPlan = 'full') {
  const r = Math.random(), side = () => buy(a, pick(BOT_PISTOL[a.team]));
  if (plan === 'eco' && !a.hasRifle) {
    // save: at most a cheap upgrade, so next round is a full buy
    if (a.money >= 2400 && r < 0.3) buy(a, 'armor');
    else if (a.money >= 1600 && r < 0.25) side();
    if (a.money >= 1200 && Math.random() < 0.3) buy(a, a.team === 'attack' ? 'flash' : 'he');
    return;
  }
  if (plan === 'force' && !a.hasRifle && a.money < 2700 + 650) buy(a, pick(BOT_FORCE[a.team]));
  if (!a.hasRifle) {
    const best: GunId = a.team === 'attack' ? 'ak47' : 'm4';
    const main = a.money >= 6200 && r < 0.18 ? 'awm' : a.money >= 9000 && r > 0.97 ? 'm249' : pick(BOT_RIFLE[a.team]);
    if (!buy(a, main)) buy(a, best);
  }
  if (!a.hasRifle && a.money >= 2400) buy(a, pick(BOT_FORCE[a.team]));
  if (a.hasRifle || a.money >= 3700) {
    if (!buy(a, 'armorHelmet')) buy(a, 'armor');
  } else if (a.money >= 650 && Math.random() < 0.5) buy(a, 'armor');
  else if (!a.hasRifle && a.money >= 300 && Math.random() < 0.4) side();
  if (a.team === 'defend' && a.money >= 400 && Math.random() < 0.6) buy(a, 'kit');
  // utility: attackers want a smoke and a flash for the site, defenders fire and HE for the chokes
  const wants: [NadeId, number][] = a.team === 'attack'
    ? [['flash', 0.75], ['smoke', 0.6], ['flash', 0.3], ['he', 0.3]]
    : [['molotov', 0.45], ['he', 0.4], ['flash', 0.3], ['smoke', 0.2]];
  for (const [n, p] of wants) if ((a.hasRifle || a.money >= 1800) && Math.random() < p) buy(a, n);
  if (a.hasRifle && a.money >= 1500 && Math.random() < 0.3) side();
}
