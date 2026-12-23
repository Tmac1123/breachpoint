# Breachpoint

An original, lightweight browser tactical team shooter built to run well on laptops.
Two teams (Breach vs Hold), first to 13 with a side swap after 12 rounds. Three.js + TypeScript + Vite, $0 to host on GitHub Pages.

## Play
- Live build: https://tmac1123.github.io/breachpoint/
- Local: `npm install` then `npm run dev`, open the printed URL.

## Controls
WASD move · mouse aim/shoot · Shift walk · C crouch · Space jump · R reload · 1/2/Q weapons · Tab scoreboard · Esc pause

## What's in this build (phase 1: offline vs AI)
- Map "Sunhold": sunny sandstone town, three lanes, arches, 2-3 storey houses with shutters, sidewalks, cables; box-based collision
- Rifle and pistol: hitscan, headshots x4, movement/jump inaccuracy, spray recoil you pull down against
- Bots: A* navigation, field of view + line of sight, reaction time, aim error, burst fire; Easy/Normal/Hard
- Rounds (`src/rounds.ts`): 15 s freeze, 1:55 timer, halves of 12, first to 13, one 3 + 3 overtime at 12-12; Wingman halves of 8, first to 9
- HUD: health, ammo, score, alive players, kill feed, radar, scoreboard, fps counter
- Sounds are synthesized with WebAudio; textures are drawn in code. No third-party assets yet.

## Layout
- `src/map.ts` map layout, textures, nav grid (A*)
- `src/physics.ts` AABB collision and ray tests
- `src/player.ts` first-person movement, recoil, viewmodel
- `src/bot.ts` bot AI
- `src/match.ts` rounds, shooting, damage
- `src/hud.ts`, `src/audio.ts`, `src/effects.ts`

## Next (from the plan)
Phase 2 game loop (economy/buy menu, objective), phase 3 play with friends (PeerJS host), phase 4 art (CC0 packs, Meshy models).

## Graphics
Default is **High** = level 5 from the graphics comparison: 2048px procedural textures (generated in Web Workers at load, `src/texgen.ts`),
4096 sun shadows, 1.5x render resolution, GTAO ambient occlusion, bloom, warm colour grade, SMAA, loose stones and wall grime.
Low / Medium / Ultra are in the menu. Auto resolution lowers the render scale when frames slow down (busy firefights) and raises it back.
Add `?q=low|medium|high|ultra` to the URL to force a preset.

## Models

Real models live in `public/models/` and are listed in `src/assets.ts` (`MODEL_FILES`).
To swap one (for example a new rifle), drop the `.glb` in `public/models/` and change its path there.
Guns live in `GUN_FILES` (`src/assets.ts`) with stats in `GUNS` (`src/weapons.ts`). Each gun has a `near` file
(first person) and a `far` file (bots). Files are in metres with the barrel down -Z; the asset script stores the
pack's grip and muzzle sockets in the scene extras, and the grip is moved to the origin.
Soldiers are a Mixamo character with Mixamo rifle clips packed by `tools/mixamo-asset.mjs` (convert each FBX with FBX2glTF first). Any Mixamo character works with the same clip names. See `CREDITS.md`.

## Rules

The Breach team carries a charge and plants it at site A or B (hold E inside the orange ring, 3 seconds).
Once planted it goes off after 40 seconds unless the Hold team defuses it (hold E next to it, 5 seconds).
A round also ends when one team is wiped out (after a plant, the Hold team still has to defuse) or when time runs out before a plant.

Money: $800 to start, $300 per kill, $3000 for a round win, $1400 for a loss (+$500 for each loss in a row, up to $3000).
Press B during the freeze or the first 15 seconds in spawn to buy the rifle ($2700), armor ($650) or armor with helmet ($1000).
You keep what you bought if you survive the round.
