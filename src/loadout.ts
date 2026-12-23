import type { Team } from './agent';
import type { GunId } from './weapons';

/**
 * What the buy menu offers each side: five pistols (the first is the free one you start with),
 * five mid-tier guns and five rifles, picked in the Loadout tab from everything that side can use.
 */
export type SlotGroup = 'pistols' | 'mid' | 'rifles';
export type TeamLoadout = Record<SlotGroup, GunId[]>;
export type Loadout = Record<Team, TeamLoadout>;
export const GROUPS: SlotGroup[] = ['pistols', 'mid', 'rifles'];
export const SLOTS = 5;

/** Sidearms a side can start with; they only fit the first pistol slot. */
export const STARTERS: Record<Team, GunId[]> = { attack: ['glock'], defend: ['usp', 'beretta'] };

/** Everything a side can buy, by group (starting pistols apart). */
export const POOL: Loadout = {
  attack: {
    pistols: ['p226', 'aps', 'cz75', 'deagle', 'magnum'],
    mid: ['uzi', 'mp7', 'mp5', 'vector', 'p90', 'bizon', 'm870', 'm1014', 'sawedoff', 'm249', 'pkm'],
    rifles: ['galil', 'ak47', 'scout', 'sg550', 'awm', 'svd'],
  },
  defend: {
    pistols: ['p226', 'fiveseven', 'cz75', 'deagle', 'magnum'],
    mid: ['mp9', 'mp7', 'mp5', 'vector', 'p90', 'bizon', 'm870', 'm1014', 'ksg', 'm249', 'pkm'],
    rifles: ['famas', 'm4', 'hk416', 'scar', 'scout', 'aug', 'awm', 'm110'],
  },
};

export const DEFAULT_LOADOUT: Loadout = {
  attack: { pistols: ['glock', 'p226', 'aps', 'cz75', 'deagle'], mid: ['uzi', 'vector', 'p90', 'sawedoff', 'm1014'], rifles: ['galil', 'ak47', 'scout', 'sg550', 'awm'] },
  defend: { pistols: ['usp', 'p226', 'fiveseven', 'cz75', 'deagle'], mid: ['mp9', 'mp7', 'p90', 'ksg', 'm1014'], rifles: ['famas', 'm4', 'scout', 'aug', 'awm'] },
};

/** Can this side buy this gun at all? */
export const canUse = (team: Team, gun: GunId) => STARTERS[team].includes(gun) || GROUPS.some((g) => POOL[team][g].includes(gun));

/** What may go in one slot. */
export const optionsFor = (team: Team, group: SlotGroup, slot: number): GunId[] =>
  group === 'pistols' && slot === 0 ? STARTERS[team] : POOL[team][group];

/** Put a gun in a slot; if it's already in another one, the two trade places. */
export function setSlot(l: Loadout, team: Team, group: SlotGroup, slot: number, gun: GunId) {
  const row = l[team][group], was = row.indexOf(gun);
  if (!optionsFor(team, group, slot).includes(gun)) return;
  if (was >= 0) row[was] = row[slot];
  row[slot] = gun;
}

/** A saved loadout, with anything missing, doubled or not allowed put back to the default. */
export function cleanLoadout(raw: unknown): Loadout {
  const out = structuredClone(DEFAULT_LOADOUT);
  const src = raw as Partial<Record<Team, Partial<Record<SlotGroup, unknown>>>> | null;
  for (const team of ['attack', 'defend'] as Team[]) for (const g of GROUPS) {
    const row = src?.[team]?.[g];
    if (!Array.isArray(row) || row.length !== SLOTS || new Set(row).size !== SLOTS) continue;
    if (row.every((id, i) => optionsFor(team, g, i).includes(id as GunId))) out[team][g] = [...row] as GunId[];
  }
  return out;
}
