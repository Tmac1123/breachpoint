import type * as THREE from 'three';
import type { World } from '../physics';
import type { PropFacade } from '../props';
import type { Terrain } from './grid';
import type { Look } from '../graphics';

export type Mat = 'outer' | 'quay' | 'brick' | 'concrete' | 'wood' | 'contBlue' | 'contRed' | 'contGreen' | 'metal' | 'house' | 'stall';
/** A block by centre (x, z), size (w along x, d along z), height h, and what it looks like. */
export interface BoxDef { x: number; z: number; w: number; d: number; h: number; m: Mat; y?: number; c?: number }
export const B = (x: number, z: number, w: number, d: number, h: number, m: Mat, y = 0, c?: number): BoxDef => ({ x, z, w, d, h, m, y, c });

export interface Site { id: 'A' | 'B'; x: number; z: number; r: number }
export type XZ = [number, number];

/** Map-specific placement of the shared props (see props.ts). */
export interface PropLayout {
  planters: XZ[];
  trees: XZ[];
  lamps: [number, 1 | -1][]; // x along a curb, north (1) or south (-1)
  cars: ['car1' | 'car2', number, number, number][];
  palms: [number, number, number][];
  /** Trees growing straight out of the ground (x, z, size), and bushes and tufts of grass. */
  grove?: [number, number, number][];
  bushes?: [number, number, number][];
  tufts?: [number, number, number][];
}

export type MatKey = 'sand' | 'sandDark' | 'cream' | 'red' | 'floor' | 'crate' | 'shutter' | 'door' | 'metal' | 'awning'
  | 'glass' | 'window' | 'iron' | 'beam' | 'lamp' | 'pot' | 'leaf' | 'bulb' | 'awningB' | 'awningG' | 'water' | 'white' | 'blueDoor' | 'tile'
  | 'bricks' | 'ashlar' | 'grass' | 'gravel' | 'slate' | 'bed' | 'asphalt' | 'paintRed' | 'paintWhite' | 'grey' | 'ochre' | 'band' | 'mud' | 'kit' | 'mark';

export interface Facade { axis: 'x' | 'z'; face: number; out: 1 | -1; a0: number; a1: number; base: number; h: number; m: MatKey; floors: number }

/** Builder helpers handed to a map's own decorations. */
export interface Kit {
  root: THREE.Group;
  phys: World;
  extra: boolean;
  facades: Facade[];
  box(m: MatKey, x: number, y: number, z: number, w: number, h: number, d: number): void;
  boxC(m: MatKey, cx: number, cy: number, cz: number, w: number, h: number, d: number, rotY?: number): void;
  cyl(m: MatKey, x: number, y0: number, z: number, r: number, h: number, seg: number, dir?: 'y' | 'x' | 'z'): void;
  push(m: MatKey, g: THREE.BufferGeometry): void;
  block(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, pen?: number): void;
  /** Pieces merged into one thing that turns slowly about the x axis at x, y, z. */
  spin(m: MatKey, parts: THREE.BufferGeometry[], x: number, y: number, z: number, speed: number): void;
  /** A flat piece of ground at height y. */
  ground(m: MatKey, r: { x0: number; z0: number; x1: number; z1: number }, y: number, sx?: number, sz?: number): void;
  windowAt(f: Facade, s: number, y: number, w?: number, h?: number, isDoor?: boolean): void;
  dressFacade(f: Facade, k: number): void;
}

export interface MapDef {
  id: string;
  name: string;
  blurb: string;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** The south edge is open water (a quay) instead of a row of houses. */
  harbor?: boolean;
  defs: BoxDef[];
  barrels: [number, number, number][];
  spawns: { attack: XZ[]; defend: XZ[] };
  sites: Site[];
  /** Attack routes, west to east. */
  lanes: XZ[][];
  /** Defender hold spots and the direction each watches. */
  holds: { p: XZ; look: XZ }[];
  /** Overhead cables: from [x, y, z] to [x, y, z], sag, string lights on/off. */
  cables: [number, number, number, number, number, number, number, 0 | 1][];
  /** House plaster colours used along the outer rows, in order. */
  houseMats: MatKey[];
  /** Area names for the HUD (name, x, z, radius), like the location line above a CS radar. */
  callouts?: [string, number, number, number][];
  /** Asphalt streets: x0, z0, x1, z1, and which long sides get a painted curb (1 low side, 2 high side, 3 both). */
  roads?: [number, number, number, number, number][];
  /** Sunken ground: a canal and the stairs down to it. Without it the whole map is level. */
  terrain?: Terrain;
  /** Changes to the shared light and sky on this map. */
  look?: Partial<Look>;
  tint?: Partial<Record<MatKey, number>>;
  /** Blown sand over the paving, 0..1 (default 0.6). */
  dust?: number;
  props: PropLayout;
  decor?: (k: Kit) => void;
  skyline: { tower?: XZ; dome?: XZ };
  /** Where ambient sounds come from: a fountain in a square, a bell tower, a foghorn out at sea. */
  ambience?: { fountain?: XZ; bell?: [number, number, number]; horn?: [number, number, number] };
  /** Map-select and loading screen accent. */
  accent: string;
  /** Small one-site map for Wingman (2 vs 2). */
  wingman?: boolean;
}

/** Facade type re-exported for props. */
export type { PropFacade };
