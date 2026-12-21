import type { Team } from './agent';
import type { GloveLook } from './gloves';

/**
 * Agents: the look you play as on each side. Every one is our own outfit: the side's character
 * re-dyed, with its own armband colour. Shown on your first-person sleeves and gloves, on your
 * body in the killcam, and in the agent picker.
 */
export interface AgentDef { id: string; team: Team; name: string; blurb: string; tint: [number, number, number]; band: number; gloves: GloveLook }

export const AGENTS: AgentDef[] = [
  { id: 'dustline', team: 'attack', name: 'Dustline', blurb: 'Standard breach kit, sand-washed', tint: [1, 1, 1], band: 0x3d72d6, gloves: { leather: 0x8a6a42, fabric: 0x3b342b, rubber: 0x1c1c1e, trim: 0x2b2824, sleeve: 0x5b5340 } },
  { id: 'ashfall', team: 'attack', name: 'Ashfall', blurb: 'Grey fatigues, cold steel mask', tint: [1.7, 1.75, 1.85], band: 0x8fa4c4, gloves: { leather: 0x4a4e55, fabric: 0x2b2e33, rubber: 0x16171a, trim: 0x202226, sleeve: 0x5c626b } },
  { id: 'redcap', team: 'attack', name: 'Redcap', blurb: 'Rust-dyed jacket, red band', tint: [2.1, 0.85, 0.7], band: 0xd8453a, gloves: { leather: 0x3a2c26, fabric: 0x231d1b, rubber: 0x7c241c, trim: 0x221c1a, sleeve: 0x6b3026 } },
  { id: 'nightshift', team: 'attack', name: 'Nightshift', blurb: 'Blacked-out gear for dusk raids', tint: [0.42, 0.42, 0.5], band: 0x7a55a0, gloves: { leather: 0x26262a, fabric: 0x1b1b1f, rubber: 0x121214, trim: 0x19191c, sleeve: 0x26262e } },
  { id: 'sentinel', team: 'defend', name: 'Sentinel', blurb: 'Standard hold camo', tint: [1, 1, 1], band: 0xdc7a2c, gloves: { leather: 0x9a7c50, fabric: 0x4a4234, rubber: 0x1f1f20, trim: 0x302c26, sleeve: 0x6a6b50 } },
  { id: 'harbour', team: 'defend', name: 'Harbour Watch', blurb: 'Navy-washed camo, quay patrol', tint: [0.75, 1.1, 1.8], band: 0x2a7d9c, gloves: { leather: 0x39424c, fabric: 0x252c35, rubber: 0x16181b, trim: 0x1e2329, sleeve: 0x2e4157 } },
  { id: 'olive', team: 'defend', name: 'Olive Guard', blurb: 'Hill-country greens', tint: [1.05, 1.45, 0.75], band: 0x6d8a3a, gloves: { leather: 0x565a38, fabric: 0x34372a, rubber: 0x1b1c1a, trim: 0x292b22, sleeve: 0x515a37 } },
  { id: 'snowline', team: 'defend', name: 'Snowline', blurb: 'Pale winter issue', tint: [2.4, 2.4, 2.5], band: 0xf2f2f2, gloves: { leather: 0xb4b2ab, fabric: 0x70726f, rubber: 0x2a2c2e, trim: 0x4b4d4e, sleeve: 0xa9abad } },
];
export const agentDef = (id: string | undefined, team: Team) => AGENTS.find((a) => a.id === id && a.team === team) ?? AGENTS.find((a) => a.team === team)!;
