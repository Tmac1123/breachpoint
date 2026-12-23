/**
 * The player's profile: level and XP, points, and the inventory (weapon finishes, knife finishes,
 * stickers, cases). Kept in this browser. All finishes, stickers and case names are our own.
 * Rarity odds, wear ranges and trade-up rules follow how CS2 does them.
 */
import type { GunId } from './weapons';

export type Rarity = 'milspec' | 'restricted' | 'classified' | 'covert' | 'special';
export const RARITY: Record<Rarity, { name: string; color: string; odds: number }> = {
  milspec: { name: 'Mil-spec', color: '#4b69ff', odds: 0.7992 },
  restricted: { name: 'Restricted', color: '#8847ff', odds: 0.1598 },
  classified: { name: 'Classified', color: '#d32ce6', odds: 0.032 },
  covert: { name: 'Covert', color: '#eb4b4b', odds: 0.0064 },
  special: { name: 'Rare special', color: '#e4ae39', odds: 0.0026 },
};
export const RARITY_ORDER: Rarity[] = ['milspec', 'restricted', 'classified', 'covert', 'special'];

/** CS2 wear ranges. */
export const WEARS = [
  { id: 'FN', name: 'Factory New', max: 0.07 },
  { id: 'MW', name: 'Minimal Wear', max: 0.15 },
  { id: 'FT', name: 'Field-Tested', max: 0.38 },
  { id: 'WW', name: 'Well-Worn', max: 0.45 },
  { id: 'BS', name: 'Battle-Scarred', max: 1 },
];
export const wearOf = (f: number) => WEARS.find((w) => f < w.max) ?? WEARS[4];

/** A finish design (pattern + colours), drawn by skinart.ts. */
export type Pattern = 'solid' | 'camo' | 'tiger' | 'digital' | 'fade' | 'hex' | 'waves' | 'marble' | 'stripes' | 'geo' | 'splatter' | 'circuit' | 'tile';
export interface Finish {
  id: string;
  name: string;
  gun: GunId | 'knife';
  /** Knife finishes: which knife (the karambit unless it says butterfly). */
  knife?: 'butterfly';
  rarity: Rarity;
  pattern: Pattern;
  colors: string[]; // pattern colours, darkest first
  gloss?: number; // 0 matte .. 1 glossy (roughness)
  metal?: number;
  minWear?: number; maxWear?: number;
}

export interface Collection { id: string; name: string; price: number; color: string; finishes: string[] }

export const FINISHES: Finish[] = [
  // ---- Harbour collection
  { id: 'glock_tidepool', name: 'Tidepool', gun: 'glock', rarity: 'milspec', pattern: 'waves', colors: ['#0f3b4a', '#1d7a8c', '#9fd8d2'] },
  { id: 'mp9_netting', name: 'Netting', gun: 'mp9', rarity: 'milspec', pattern: 'hex', colors: ['#2a2a24', '#6d6a55', '#c2b98d'] },
  { id: 'beretta_limewash', name: 'Limewash', gun: 'beretta', rarity: 'milspec', pattern: 'marble', colors: ['#c9c1b0', '#efe9dc', '#8a8070'], gloss: 0.4 },
  { id: 'm870_rust', name: 'Hull Rust', gun: 'm870', rarity: 'milspec', pattern: 'splatter', colors: ['#3a1f12', '#8c3d1c', '#c46a33'] },
  { id: 'scar_quay', name: 'Quay Camo', gun: 'scar', rarity: 'milspec', pattern: 'camo', colors: ['#2f3a40', '#5d6e74', '#a3b2b0', '#1d2427'] },
  { id: 'mp5_signal', name: 'Signal Flags', gun: 'mp5', rarity: 'milspec', pattern: 'stripes', colors: ['#f2f0e8', '#1e3f8a', '#c8281e'] },
  { id: 'deagle_lantern', name: 'Lantern', gun: 'deagle', rarity: 'restricted', pattern: 'fade', colors: ['#2b1606', '#d97a1c', '#ffd36e'], gloss: 0.7, metal: 0.6 },
  { id: 'm4_bluewater', name: 'Bluewater', gun: 'm4', rarity: 'restricted', pattern: 'waves', colors: ['#071a3a', '#1b4fa0', '#58a6e8'], gloss: 0.5 },
  { id: 'ak47_mosaic', name: 'Market Mosaic', gun: 'ak47', rarity: 'restricted', pattern: 'tile', colors: ['#1b3d6b', '#e8e2d0', '#d98a2b', '#2a7d74'] },
  { id: 'awm_gull', name: 'Gull Wing', gun: 'awm', rarity: 'restricted', pattern: 'geo', colors: ['#1c232b', '#e9ecef', '#8f9aa6'] },
  { id: 'glock_coral', name: 'Coral Bloom', gun: 'glock', rarity: 'classified', pattern: 'marble', colors: ['#5a0d2a', '#e0446e', '#ffc2cf'], gloss: 0.6 },
  { id: 'scar_lighthouse', name: 'Lighthouse', gun: 'scar', rarity: 'classified', pattern: 'stripes', colors: ['#f4f1ea', '#c4201b', '#1a1a1a'], gloss: 0.5 },
  { id: 'm4_neon_tide', name: 'Neon Tide', gun: 'm4', rarity: 'classified', pattern: 'circuit', colors: ['#06121c', '#1de9b6', '#7c4dff'], gloss: 0.6 },
  { id: 'ak47_sunhold', name: 'Sunhold', gun: 'ak47', rarity: 'covert', pattern: 'fade', colors: ['#3b0a45', '#e8573c', '#ffd86b'], gloss: 0.8, metal: 0.3 },
  { id: 'awm_abyss', name: 'Abyss', gun: 'awm', rarity: 'covert', pattern: 'marble', colors: ['#020814', '#0e3a63', '#56e1ff'], gloss: 0.85, metal: 0.4 },
  // ---- Market collection
  { id: 'beretta_saffron', name: 'Saffron', gun: 'beretta', rarity: 'milspec', pattern: 'solid', colors: ['#d79a1d', '#f2c14e'], gloss: 0.5 },
  { id: 'mp5_spice', name: 'Spice Route', gun: 'mp5', rarity: 'milspec', pattern: 'tiger', colors: ['#3a1a08', '#b5541a', '#e9a24a'] },
  { id: 'glock_tilework', name: 'Tilework', gun: 'glock', rarity: 'milspec', pattern: 'tile', colors: ['#f0ebe0', '#1f4f8f', '#3c8f7a', '#b8862b'] },
  { id: 'mp9_dune', name: 'Dune Digital', gun: 'mp9', rarity: 'milspec', pattern: 'digital', colors: ['#8a6a40', '#c79c62', '#e8cf9b', '#5c4528'] },
  { id: 'm870_awning', name: 'Awning', gun: 'm870', rarity: 'milspec', pattern: 'stripes', colors: ['#f3ede2', '#b3261e'] },
  { id: 'deagle_brass', name: 'Brass Lamp', gun: 'deagle', rarity: 'milspec', pattern: 'geo', colors: ['#5a3d12', '#b8862b', '#f0d27a'], gloss: 0.7, metal: 0.8 },
  { id: 'ak47_kilim', name: 'Kilim', gun: 'ak47', rarity: 'restricted', pattern: 'geo', colors: ['#6e1414', '#d9a441', '#1e2f5a', '#efe3c9'] },
  { id: 'scar_olive', name: 'Olive Grove', gun: 'scar', rarity: 'restricted', pattern: 'camo', colors: ['#2b3218', '#56632e', '#8f9a55', '#c5c08a'] },
  { id: 'mp9_pomegranate', name: 'Pomegranate', gun: 'mp9', rarity: 'restricted', pattern: 'splatter', colors: ['#2a0710', '#9c1a33', '#f05a5a'], gloss: 0.5 },
  { id: 'm4_indigo', name: 'Indigo Dye', gun: 'm4', rarity: 'restricted', pattern: 'marble', colors: ['#0b0f3a', '#2b3a9a', '#8fa0ff'] },
  { id: 'deagle_copper', name: 'Hammered Copper', gun: 'deagle', rarity: 'classified', pattern: 'hex', colors: ['#3b1607', '#b25a2a', '#f0a06a'], gloss: 0.75, metal: 0.9 },
  { id: 'awm_carpet', name: 'Flying Carpet', gun: 'awm', rarity: 'classified', pattern: 'tile', colors: ['#5c0f22', '#e0b24a', '#1d4f7a', '#f3e6cc'] },
  { id: 'mp5_firework', name: 'Festival', gun: 'mp5', rarity: 'classified', pattern: 'circuit', colors: ['#0b0618', '#ff4fd8', '#ffd84f'], gloss: 0.6 },
  { id: 'm4_sandstorm', name: 'Sandstorm', gun: 'm4', rarity: 'covert', pattern: 'tiger', colors: ['#1b0f05', '#c27a2c', '#ffe2a1'], gloss: 0.6 },
  { id: 'ak47_minaret', name: 'Minaret', gun: 'ak47', rarity: 'covert', pattern: 'waves', colors: ['#0a2a3a', '#2fb7a5', '#f5e9c8'], gloss: 0.7 },
  // ---- rare special: knife finishes, karambits then butterfly knives
  { id: 'knife_ember', name: 'Ember Fade', gun: 'knife', rarity: 'special', pattern: 'fade', colors: ['#2a0a00', '#ff5a1f', '#ffe27a'], gloss: 0.9, metal: 0.9 },
  { id: 'knife_lagoon', name: 'Lagoon', gun: 'knife', rarity: 'special', pattern: 'marble', colors: ['#021c24', '#0fa3b1', '#c7f9ff'], gloss: 0.9, metal: 0.8 },
  { id: 'knife_nightglass', name: 'Night Glass', gun: 'knife', rarity: 'special', pattern: 'fade', colors: ['#05030f', '#4b2bd6', '#e05cff'], gloss: 0.95, metal: 0.9 },
  { id: 'bfly_daybreak', name: 'Daybreak', gun: 'knife', knife: 'butterfly', rarity: 'special', pattern: 'fade', colors: ['#7a2ff0', '#ff4f8b', '#ffd45a'], gloss: 0.95, metal: 0.95 },
  { id: 'bfly_oilslick', name: 'Oil Slick', gun: 'knife', knife: 'butterfly', rarity: 'special', pattern: 'marble', colors: ['#0b1a2e', '#7b2fb5', '#2fd6a8'], gloss: 0.95, metal: 0.95 },
  { id: 'bfly_redtide', name: 'Red Tide', gun: 'knife', knife: 'butterfly', rarity: 'special', pattern: 'waves', colors: ['#1a0306', '#b3121f', '#ff7a5c'], gloss: 0.85, metal: 0.85 },
  { id: 'bfly_tarnish', name: 'Tarnish', gun: 'knife', knife: 'butterfly', rarity: 'special', pattern: 'splatter', colors: ['#2a2e33', '#6f7a80', '#b98a4a'], gloss: 0.6, metal: 0.8 },
];
export const FIN = Object.fromEntries(FINISHES.map((f) => [f.id, f])) as Record<string, Finish>;

export const CASES: Collection[] = [
  { id: 'harbour', name: 'Harbour Case', price: 250, color: '#2a7d9c', finishes: FINISHES.filter((f) => /tidepool|netting|limewash|rust|quay|signal|lantern|bluewater|mosaic|gull|coral|lighthouse|neon|_sunhold|abyss/.test(f.id)).map((f) => f.id).concat(['knife_ember', 'knife_lagoon', 'bfly_oilslick', 'bfly_tarnish']) },
  { id: 'market', name: 'Market Case', price: 250, color: '#c2772b', finishes: FINISHES.filter((f) => /saffron|spice|tilework|dune|awning|brass|kilim|olive|pomegranate|indigo|copper|carpet|firework|sandstorm|minaret/.test(f.id)).map((f) => f.id).concat(['knife_nightglass', 'knife_ember', 'bfly_daybreak', 'bfly_redtide']) },
];

export interface StickerDef { id: string; name: string; rarity: Rarity; art: string; colors: string[] }
export const STICKERS: StickerDef[] = [
  { id: 'st_pigeon', name: 'Rooftop Pigeon', rarity: 'milspec', art: 'pigeon', colors: ['#6f7684', '#f4efe6'] },
  { id: 'st_sun', name: 'High Noon', rarity: 'milspec', art: 'sun', colors: ['#e8b85c', '#c2541a'] },
  { id: 'st_anchor', name: 'Drop Anchor', rarity: 'milspec', art: 'anchor', colors: ['#1d3f6e', '#f4efe6'] },
  { id: 'st_fish', name: 'Catch of the Day', rarity: 'milspec', art: 'fish', colors: ['#2a7d9c', '#f2c14e'] },
  { id: 'st_cactus', name: 'Prickly', rarity: 'restricted', art: 'cactus', colors: ['#3f7a3a', '#e8b85c'] },
  { id: 'st_breach', name: 'Breach Team', rarity: 'restricted', art: 'word:BREACH', colors: ['#3d72d6', '#ffffff'] },
  { id: 'st_hold', name: 'Hold Team', rarity: 'restricted', art: 'word:HOLD', colors: ['#dc7a2c', '#ffffff'] },
  { id: 'st_lighthouse', name: 'Lighthouse (Holo)', rarity: 'classified', art: 'lighthouse', colors: ['#c4201b', '#f4f1ea', '#7cf3ff'] },
  { id: 'st_ace', name: 'Ace (Foil)', rarity: 'covert', art: 'word:ACE', colors: ['#e4ae39', '#2a1a00', '#fff3c4'] },
];
export const STK = Object.fromEntries(STICKERS.map((s) => [s.id, s])) as Record<string, StickerDef>;
export const STICKER_CAPSULE = { id: 'capsule', name: 'Street Sticker Capsule', price: 120, color: '#7a4dd8' };

export interface Item {
  uid: string;
  kind: 'skin' | 'sticker' | 'case';
  def: string; // finish id, sticker id, or case id
  float?: number;
  seed?: number; // pattern seed 0..999
  stickers?: (string | null)[]; // up to 4 sticker ids
  at: number; // when it was added
}

export interface Profile {
  xp: number; // total
  points: number;
  items: Item[];
  equipped: Partial<Record<GunId | 'knife', string>>; // gun -> item uid
  matches: number; wins: number; kills: number; deaths: number; mvps: number;
  lastDrop: number;
  history: HistoryEntry[];
  /** Achievement id -> when it was unlocked. */
  achievements: Record<string, number>;
  opened: number; // cases opened
}

export interface HistoryEntry { at: number; mode: string; map: string; won: boolean; draw?: boolean; score: string; k: number; a: number; d: number; adr: number; hs: number; mvps: number; xp: number }

const KEY = 'breachpoint.profile.v1';
export const XP_PER_LEVEL = 1000;
export const MAX_LEVEL = 40;

export function levelOf(xp: number) {
  const lvl = Math.min(MAX_LEVEL, 1 + Math.floor(xp / XP_PER_LEVEL));
  return { level: lvl, into: lvl === MAX_LEVEL ? XP_PER_LEVEL : xp % XP_PER_LEVEL, need: XP_PER_LEVEL };
}

let uidN = 0;
const uid = () => Date.now().toString(36) + (uidN++).toString(36) + Math.random().toString(36).slice(2, 6);

export function loadProfile(): Profile {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || 'null') as Profile | null;
    if (p && Array.isArray(p.items)) return { ...freshProfile(), ...p };
  } catch { /* fall through */ }
  return freshProfile();
}
function freshProfile(): Profile {
  // a starter case so the case screen isn't empty on day one
  return { xp: 0, points: 300, items: [{ uid: uid(), kind: 'case', def: 'harbour', at: Date.now() }], equipped: {}, matches: 0, wins: 0, kills: 0, deaths: 0, mvps: 0, lastDrop: 0, history: [], achievements: {}, opened: 0 };
}
export function saveProfile(p: Profile) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage blocked */ }
}

// ------------------------------------------------------------------ rolling items

function pickRarity(rand: () => number, allowed: Rarity[]): Rarity {
  const total = allowed.reduce((s, r) => s + RARITY[r].odds, 0);
  let x = rand() * total;
  for (const r of allowed) { x -= RARITY[r].odds; if (x <= 0) return r; }
  return allowed[0];
}

export function rollFloat(f: Finish, rand = Math.random) {
  const lo = f.minWear ?? 0, hi = f.maxWear ?? (f.gun === 'knife' ? 0.38 : 1);
  // CS-like spread: most drops are Field-Tested, Factory New and Battle-Scarred are rarer
  const u = rand();
  const tier = u < 0.03 ? [0, 0.07] : u < 0.27 ? [0.07, 0.15] : u < 0.6 ? [0.15, 0.38] : u < 0.84 ? [0.38, 0.45] : [0.45, 1];
  const v = tier[0] + rand() * (tier[1] - tier[0]);
  return Math.min(hi, Math.max(lo, lo + (hi - lo) * v));
}

export function makeSkin(finishId: string, rand = Math.random, float?: number): Item {
  const f = FIN[finishId];
  return { uid: uid(), kind: 'skin', def: finishId, float: float ?? rollFloat(f, rand), seed: Math.floor(rand() * 1000), stickers: [null, null, null, null], at: Date.now() };
}

/** What a case holds, grouped by rarity, for the case preview and the reel. */
export function caseContents(caseId: string) {
  const c = CASES.find((x) => x.id === caseId)!;
  return c.finishes.map((id) => FIN[id]);
}

/** Open a case: rarity first (CS odds), then a finish of that rarity. */
export function openCase(p: Profile, caseItem: Item): Item {
  const contents = caseContents(caseItem.def);
  const rarities = RARITY_ORDER.filter((r) => contents.some((f) => f.rarity === r));
  const r = pickRarity(Math.random, rarities);
  const pool = contents.filter((f) => f.rarity === r);
  const won = makeSkin(pool[Math.floor(Math.random() * pool.length)].id);
  p.items = p.items.filter((i) => i.uid !== caseItem.uid);
  p.items.push(won);
  p.opened = (p.opened ?? 0) + 1;
  unlock(p, 'unbox');
  if (r === 'covert') unlock(p, 'covert');
  if (r === 'special') unlock(p, 'gold');
  saveProfile(p);
  return won;
}

export function openCapsule(p: Profile): Item {
  const rarities = RARITY_ORDER.filter((r) => STICKERS.some((s) => s.rarity === r));
  const r = pickRarity(Math.random, rarities);
  const pool = STICKERS.filter((s) => s.rarity === r);
  const it: Item = { uid: uid(), kind: 'sticker', def: pool[Math.floor(Math.random() * pool.length)].id, at: Date.now() };
  p.items.push(it);
  saveProfile(p);
  return it;
}

export function buyCase(p: Profile, caseId: string): Item | null {
  const price = caseId === 'capsule' ? STICKER_CAPSULE.price : CASES.find((c) => c.id === caseId)!.price;
  if (p.points < price) return null;
  p.points -= price;
  const it: Item = { uid: uid(), kind: 'case', def: caseId, at: Date.now() };
  p.items.push(it);
  saveProfile(p);
  return it;
}

/**
 * Trade-up contract (CS2 rules): ten skins of one rarity become one skin of the next rarity,
 * drawn from the collections the inputs came from (weighted by how many came from each);
 * its wear is the average input wear mapped into the new finish's wear range.
 */
export function tradeUp(p: Profile, uids: string[]): Item | null {
  const ins = uids.map((u) => p.items.find((i) => i.uid === u)).filter((i): i is Item => !!i && i.kind === 'skin');
  if (ins.length !== 10) return null;
  const r = FIN[ins[0].def].rarity;
  if (ins.some((i) => FIN[i.def].rarity !== r)) return null;
  const next = RARITY_ORDER[RARITY_ORDER.indexOf(r) + 1];
  if (!next || next === 'special') return null;
  const pool: Finish[] = [];
  for (const i of ins) {
    const col = CASES.find((c) => c.finishes.includes(i.def));
    if (col) pool.push(...col.finishes.map((id) => FIN[id]).filter((f) => f.rarity === next));
  }
  if (!pool.length) return null;
  const f = pool[Math.floor(Math.random() * pool.length)];
  const avg = ins.reduce((s, i) => s + (i.float ?? 0.2), 0) / ins.length;
  const lo = f.minWear ?? 0, hi = f.maxWear ?? 1;
  const out = makeSkin(f.id, Math.random, lo + (hi - lo) * avg);
  p.items = p.items.filter((i) => !uids.includes(i.uid));
  for (const [g, u] of Object.entries(p.equipped)) if (uids.includes(u!)) delete p.equipped[g as GunId];
  p.items.push(out);
  unlock(p, 'tradeup');
  saveProfile(p);
  return out;
}

/** Put a sticker from the inventory on a skin (it is used up, like in CS2). */
export function applySticker(p: Profile, skinUid: string, stickerUid: string, slot: number) {
  const skin = p.items.find((i) => i.uid === skinUid), st = p.items.find((i) => i.uid === stickerUid);
  if (!skin || !st || st.kind !== 'sticker' || slot < 0 || slot > 3) return false;
  skin.stickers ??= [null, null, null, null];
  skin.stickers[slot] = st.def;
  p.items = p.items.filter((i) => i.uid !== stickerUid);
  unlock(p, 'sticker');
  saveProfile(p);
  return true;
}
export function scrapeSticker(p: Profile, skinUid: string, slot: number) {
  const skin = p.items.find((i) => i.uid === skinUid);
  if (!skin?.stickers) return;
  skin.stickers[slot] = null;
  saveProfile(p);
}

// ------------------------------------------------------------------ after a match

export interface MatchResult { won: boolean; draw?: boolean; kills: number; deaths: number; assists: number; mvps: number; damage: number; rounds: number; headshots: number; mode: string; map: string; score: string; bestRound: number; events: string[]; flawless: boolean }
export interface Reward { xp: number; points: number; levelBefore: number; levelAfter: number; drop: Item | null; lines: [string, number][] }

/** XP and points for a finished match, a level-up case, and a weekly-style drop. */
export function awardMatch(p: Profile, r: MatchResult): Reward {
  const lines: [string, number][] = [
    ['Rounds played', r.rounds * 15],
    ['Kills', r.kills * 25],
    ['Assists', r.assists * 10],
    ['Round MVPs', r.mvps * 40],
    ['Damage dealt', Math.round(r.damage / 10)],
  ];
  if (r.won) lines.push(['Match win', 300]);
  else if (r.draw) lines.push(['Match draw', 150]);
  const xp = lines.reduce((s, [, v]) => s + v, 0);
  const levelBefore = levelOf(p.xp).level;
  p.xp += xp;
  const levelAfter = levelOf(p.xp).level;
  const points = Math.round(xp / 4) + (levelAfter > levelBefore ? 200 : 0);
  p.points += points;
  p.matches++; if (r.won) p.wins++;
  p.kills += r.kills; p.deaths += r.deaths; p.mvps += r.mvps;
  p.history.unshift({ at: Date.now(), mode: r.mode, map: r.map, won: r.won, draw: r.draw || undefined, score: r.score, k: r.kills, a: r.assists, d: r.deaths, adr: Math.round(r.damage / Math.max(1, r.rounds)), hs: r.kills ? Math.round((r.headshots / r.kills) * 100) : 0, mvps: r.mvps, xp });
  p.history = p.history.slice(0, 40);
  // a drop after most matches: usually a case, sometimes a skin straight away
  let drop: Item | null = null;
  if (levelAfter > levelBefore || Math.random() < 0.6) {
    const u = Math.random();
    if (u < 0.2) {
      const pool = FINISHES.filter((f) => f.rarity === 'milspec');
      drop = makeSkin(pool[Math.floor(Math.random() * pool.length)].id);
    } else if (u < 0.35) drop = { uid: uid(), kind: 'case', def: 'capsule', at: Date.now() };
    else drop = { uid: uid(), kind: 'case', def: CASES[Math.floor(Math.random() * CASES.length)].id, at: Date.now() };
    p.items.push(drop);
  }
  saveProfile(p);
  return { xp, points, levelBefore, levelAfter, drop, lines };
}

/** Full display name, like "AK-47 | Sunhold (Field-Tested)". */
export function itemName(it: Item, gunName: (g: GunId) => string): string {
  if (it.kind === 'case') return it.def === 'capsule' ? STICKER_CAPSULE.name : CASES.find((c) => c.id === it.def)?.name ?? 'Case';
  if (it.kind === 'sticker') return `Sticker | ${STK[it.def]?.name ?? it.def}`;
  const f = FIN[it.def];
  const g = f.gun === 'knife' ? (f.knife === 'butterfly' ? 'Butterfly Knife' : 'Karambit') : gunName(f.gun);
  return `${f.gun === 'knife' ? '\u2605 ' : ''}${g} | ${f.name}`;
}
export const rarityOf = (it: Item): Rarity => it.kind === 'skin' ? FIN[it.def].rarity : it.kind === 'sticker' ? STK[it.def].rarity : 'milspec';

// ------------------------------------------------------------------ achievements

export interface Achievement { id: string; name: string; desc: string; test?: (p: Profile, r: MatchResult) => boolean }
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first_win', name: 'First Victory', desc: 'Win a match.', test: (_p, r) => r.won },
  { id: 'ten_wins', name: 'Veteran', desc: 'Win 10 matches.', test: (p) => p.wins >= 10 },
  { id: 'fifty_matches', name: 'Regular', desc: 'Finish 50 matches.', test: (p) => p.matches >= 50 },
  { id: 'ace', name: 'Ace', desc: 'Kill five enemies in one round.', test: (_p, r) => r.events.includes('ace') },
  { id: 'clutch', name: 'Last One Standing', desc: 'Win a round as the only one left alive on your team.', test: (_p, r) => r.events.includes('clutch') },
  { id: 'headhunter', name: 'Headhunter', desc: 'Get 10 headshot kills in one match.', test: (_p, r) => r.headshots >= 10 },
  { id: 'heavy', name: 'Heavy Hitter', desc: 'Deal 3,000 damage in one match.', test: (_p, r) => r.damage >= 3000 },
  { id: 'star', name: 'Star Player', desc: 'Earn 5 round MVPs in one match.', test: (_p, r) => r.mvps >= 5 },
  { id: 'flawless', name: 'Flawless', desc: 'Win a Classic or Wingman match without losing a round.', test: (_p, r) => r.won && r.flawless },
  { id: 'knife', name: 'Up Close', desc: 'Kill an enemy with the knife.', test: (_p, r) => r.events.includes('knife') },
  { id: 'nade', name: 'Fragged', desc: 'Kill an enemy with a grenade.', test: (_p, r) => r.events.includes('nade') },
  { id: 'noscope', name: 'Who Needs a Scope', desc: 'Kill an enemy with an unscoped AWM.', test: (_p, r) => r.events.includes('noscope') },
  { id: 'blindkill', name: 'Blind Luck', desc: 'Get a kill while flashed.', test: (_p, r) => r.events.includes('blindkill') },
  { id: 'smokekill', name: 'Through the Haze', desc: 'Get a kill through a smoke.', test: (_p, r) => r.events.includes('smokekill') },
  { id: 'plant', name: 'Demolition', desc: 'Plant the charge.', test: (_p, r) => r.events.includes('plant') },
  { id: 'defuse', name: 'Wire Cutter', desc: 'Defuse the charge.', test: (_p, r) => r.events.includes('defuse') },
  { id: 'dm_win', name: 'Top Fragger', desc: 'Finish first in Deathmatch.', test: (_p, r) => r.mode === 'deathmatch' && r.won },
  { id: 'ar_win', name: 'Last Blade', desc: 'Win Arms Race.', test: (_p, r) => r.mode === 'armsrace' && r.won },
  { id: 'wingman_win', name: 'Good Wingman', desc: 'Win a Wingman match.', test: (_p, r) => r.mode === 'wingman' && r.won },
  { id: 'level5', name: 'Rising', desc: 'Reach level 5.', test: (p) => levelOf(p.xp).level >= 5 },
  { id: 'level10', name: 'Established', desc: 'Reach level 10.', test: (p) => levelOf(p.xp).level >= 10 },
  { id: 'unbox', name: 'Unboxed', desc: 'Open a case.' },
  { id: 'covert', name: 'Red Letter Day', desc: 'Unbox a Covert finish.' },
  { id: 'gold', name: 'Something Shiny', desc: 'Unbox a rare special knife finish.' },
  { id: 'tradeup', name: 'Contractor', desc: 'Complete a trade-up contract.' },
  { id: 'sticker', name: 'Decorated', desc: 'Put a sticker on a weapon.' },
];

/** Unlock one achievement; true if it is new. */
export function unlock(p: Profile, id: string): boolean {
  if (p.achievements[id]) return false;
  p.achievements[id] = Date.now();
  saveProfile(p);
  return true;
}

/** Check the match-based achievements after a match; returns the new ones. */
export function checkAchievements(p: Profile, r: MatchResult): Achievement[] {
  const got: Achievement[] = [];
  for (const a of ACHIEVEMENTS) if (a.test && !p.achievements[a.id] && a.test(p, r)) { p.achievements[a.id] = Date.now(); got.push(a); }
  saveProfile(p);
  return got;
}
