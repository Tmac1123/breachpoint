import type { ModeId } from './settings';
import type { RoundFormat } from './rounds';
import type { GunId } from './weapons';

export interface ModeInfo {
  id: ModeId;
  name: string;
  blurb: string;
  /** Halves and overtime (round modes). */
  rounds?: RoundFormat;
  /** Respawn modes: match length in seconds. */
  time?: number;
  respawn: boolean;
  /** Fixed team size, if the mode has one. */
  team?: number;
}

export const MODES: ModeInfo[] = [
  { id: 'classic', name: 'Classic', blurb: 'Plant or stop the charge. First to 13, sides swap after 12, overtime at 12-12.', rounds: { half: 12, ot: 3 }, respawn: false },
  { id: 'wingman', name: 'Wingman', blurb: '2 vs 2 on a small one-site map. First to 9, sides swap after 8.', rounds: { half: 8, ot: 0 }, respawn: false, team: 2 },
  { id: 'deathmatch', name: 'Deathmatch', blurb: 'Free guns, instant respawns, 5 minutes. Top score wins.', time: 300, respawn: true },
  { id: 'armsrace', name: 'Arms Race', blurb: 'A new gun with every kill. First knife kill on the last level wins.', time: 600, respawn: true },
  { id: 'practice', name: 'Practice', blurb: 'No timer, free everything. Learn grenade throws and angles.', respawn: false, team: 1 },
];
export const modeInfo = (id: ModeId) => MODES.find((m) => m.id === id) ?? MODES[0];

/** Arms Race ladder: one kill per rung, the knife last. */
export const LADDER: (GunId | 'knife')[] = [
  'mp9', 'uzi', 'mp7', 'p90', 'm1014', 'galil', 'famas', 'm4', 'ak47', 'hk416', 'aug', 'scout', 'awm', 'deagle', 'fiveseven', 'glock', 'knife',
];

/** Deathmatch points. */
export const DM_POINTS = { kill: 10, head: 5, knife: 10 };
