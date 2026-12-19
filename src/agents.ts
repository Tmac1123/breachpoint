import type { Team } from './agent';

/**
 * Agents: the look you play as on each side. Every one is our own outfit: the side's character
 * re-dyed, with its own armband colour. Shown on your first-person sleeves and gloves, on your
 * body in the killcam, and in the agent picker.
 */
export interface AgentDef { id: string; team: Team; name: string; blurb: string; tint: [number, number, number]; band: number }

export const AGENTS: AgentDef[] = [
  { id: 'dustline', team: 'attack', name: 'Dustline', blurb: 'Standard breach kit, sand-washed', tint: [1, 1, 1], band: 0x3d72d6 },
  { id: 'ashfall', team: 'attack', name: 'Ashfall', blurb: 'Grey fatigues, cold steel mask', tint: [1.7, 1.75, 1.85], band: 0x8fa4c4 },
  { id: 'redcap', team: 'attack', name: 'Redcap', blurb: 'Rust-dyed jacket, red band', tint: [2.1, 0.85, 0.7], band: 0xd8453a },
  { id: 'nightshift', team: 'attack', name: 'Nightshift', blurb: 'Blacked-out gear for dusk raids', tint: [0.42, 0.42, 0.5], band: 0x7a55a0 },
  { id: 'sentinel', team: 'defend', name: 'Sentinel', blurb: 'Standard hold camo', tint: [1, 1, 1], band: 0xdc7a2c },
  { id: 'harbour', team: 'defend', name: 'Harbour Watch', blurb: 'Navy-washed camo, quay patrol', tint: [0.75, 1.1, 1.8], band: 0x2a7d9c },
  { id: 'olive', team: 'defend', name: 'Olive Guard', blurb: 'Hill-country greens', tint: [1.05, 1.45, 0.75], band: 0x6d8a3a },
  { id: 'snowline', team: 'defend', name: 'Snowline', blurb: 'Pale winter issue', tint: [2.4, 2.4, 2.5], band: 0xf2f2f2 },
];
export const agentDef = (id: string | undefined, team: Team) => AGENTS.find((a) => a.id === id && a.team === team) ?? AGENTS.find((a) => a.team === team)!;
