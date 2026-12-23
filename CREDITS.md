# Credits

Third-party art in Breachpoint is CC0 (public domain) unless the table says otherwise. Credit isn't always required, but it's deserved.

| File | What | Source | License |
|---|---|---|---|
| `public/models/soldier.glb` | Soldier character and rifle animations (idle, eight-way walk, run and crouch, jump, fire, reload, death), simplified and packed by `tools/mixamo-asset.mjs` | Mixamo (Adobe), [mixamo.com](https://www.mixamo.com) | Mixamo terms: royalty-free use in games; not for redistribution as standalone assets |
| `public/models/gun_*.glb` (all 34 guns: pistols, SMGs, shotguns, machine guns, rifles, snipers) | From the "Arsenal 128" gun pack; LOD0 (first person) and LOD2 (bots) with textures resized to 1024px / 256px WebP. The suppressors and the taser are our own, built in code | RETROFLESHED, "Arsenal: 128 FREE 3D Guns" on itch.io | Free for commercial and personal games (royalty free, per the pack page and its LICENSE.txt) |
| `public/models/acunit.glb`, `planter.glb`, `railplanter.glb` | AC unit and stone planters, "Downtown City MegaKit" | Quaternius | CC0 |
| `public/models/lamp.glb` | Street lamp, "Low Poly Modular Street" | Quaternius | CC0 |
| `public/models/tree.glb`, `bush.glb`, `grass.glb` | Tree, flowering bush, tall grass, "Stylized Nature MegaKit" | Quaternius | CC0 |
| `public/models/palm.glb` | Palm tree, "150 Low Poly Nature Models" | Quaternius | CC0 |
| `public/models/car1.glb`, `car2.glb` | Sedan and hatchback, "Low Poly Cars" | Quaternius | CC0 |
| `public/textures/cream_*`, `red_*` | Plaster001, weathered with white_plaster_rough_01 | [ambientCG](https://ambientcg.com), [Poly Haven](https://polyhaven.com) | CC0 |
| `public/textures/sand_*` | sandstone_blocks_04 | Poly Haven | CC0 |
| `public/textures/sandDark_*` | concrete_floor_worn_001 (tinted) | Poly Haven | CC0 |
| `public/textures/floor_*` | cobblestone_floor_04 (moss removed, joints filled with dirt_floor, toned) | Poly Haven | CC0 |
| `public/textures/metal_*` | rusty_metal_02 (normal and roughness derived) | Poly Haven | CC0 |

Models were trimmed and compressed with gltf-transform; textures were resized to 1K and colour-levelled.

The first-person gloves and sleeves (`public/models/gloves.glb`, modelled by `tools/gloves-asset.py`), the grenades, windows, the town, textures, sky and sounds are generated in code.

## Karambit knife
- Model and its five finish textures: supplied by Tyler (karambit.zip, author "Ilias" per the file metadata). No license file was included; finish names in game are our own (Standard, Woodland, Jade, Fang, Dusk).
- Converted with `tools/knife-asset.mjs` (simplified to ~13k triangles, textures as 1K webp).

## Extra Mixamo animations
- Rifle 8-way locomotion pack, pistol idle, Stabbing, Throw (Mixamo, Adobe). Packed into `soldier.glb` with `tools/mixamo-asset.mjs`.

## Sound
- Gunshots and gun handling: **The Free Firearm Sound Library** by Ben Jaszczak, Brian Nelson, Kevin Heras and Matthew Nanney, CC0 (mirror: github.com/buddingmonkey/FreeFirearmsSFXLibrary). Cut with `tools/sfx-prep.py`.
- Footsteps, impacts, knife, cloth: **Kenney** Impact Sounds, RPG Audio and Foley Sounds (kenney.nl), CC0.
- Everything else (grenades, ambience, UI) is synthesized in code.
