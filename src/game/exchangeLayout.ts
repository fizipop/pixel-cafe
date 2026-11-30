// Floor 7 · Bean Street Exchange: where everything stands. All positions are WORLD pixels (the floor is shifted right by FLOOR7_X).
// A sunken circular trading pit in the middle (a ring of screens around it, a gate on the south side), rows of trading desks down both
// sides and along the bottom, and the Central Jumbotron, two giant candlestick screens and the ticker ribbon on the back wall.
// Pure data and geometry (no Phaser), so the scene, the art and the tests all share it.
import { TILE, WALL_H, WORLD_H, WORLD_W } from "./constants.ts";
import { FLOOR7_X, STAIRS } from "../shared/floors.ts";
import type { Box } from "./partyLayout.ts";

export const X7 = FLOOR7_X;
export type Pt = { x: number; y: number };

/** The trading pit: its centre, the radius of the whole ring structure, and where the screens sit. */
export const PIT = { x: X7 + 512, y: 430, outer: 178, screens: 160, floor: 138 };
/** The gate into the pit: straight down (south), this wide in radians on each side. */
export const PIT_GATE = { angle: Math.PI / 2, half: 0.3 };
const angDiff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
export const inGate = (theta: number) => angDiff(theta, PIT_GATE.angle) < PIT_GATE.half;

/** The ring's wall segments (40 around, minus the gate): solid, so people walk round the pit or in through the gate. */
export function pitRingSolids(): Box[] {
  const out: Box[] = [];
  const N = 40;
  for (let i = 0; i < N; i++) {
    const th = (i / N) * Math.PI * 2;
    if (inGate(th)) continue;
    const cx = PIT.x + Math.cos(th) * PIT.screens, cy = PIT.y + Math.sin(th) * PIT.screens;
    out.push({ x: Math.round(cx - 14), y: Math.round(cy - 14), w: 28, h: 28 });
  }
  return out;
}
/** The 24 ring screens (one per ticker, in ticker order), skipping the gate: angle and centre. */
export function ringScreens(): { th: number; x: number; y: number }[] {
  const list: { th: number; x: number; y: number }[] = [];
  const N = 28;
  for (let i = 0; i < N; i++) {
    const th = ((i + 0.5) / N) * Math.PI * 2;
    if (inGate(th)) continue;
    list.push({ th, x: PIT.x + Math.cos(th) * PIT.screens, y: PIT.y + Math.sin(th) * PIT.screens });
  }
  return list;
}

/** A trading desk with three monitors. Walk up (the spot, south of it) and press E to open the Trading Terminal. */
export type Desk = { id: string; x: number; y: number; w: number; h: number; solid: Box; spot: Pt; art: string };
const desk = (id: string, x: number, y: number): Desk => ({ id, x: X7 + x, y, w: 72, h: 44, solid: { x: X7 + x + 2, y: y + 14, w: 68, h: 28 }, spot: { x: X7 + x + 36, y: y + 44 + 26 }, art: "ex_desk" });
export const DESKS: Desk[] = [
  desk("dl1", 132, 150), desk("dl2", 132, 244), desk("dl3", 132, 500), desk("dl4", 132, 594),
  desk("dr1", 820, 150), desk("dr2", 820, 244), desk("dr3", 820, 500), desk("dr4", 820, 594),
  desk("db1", 316, 636), desk("db2", 636, 636),
];
export const DESK_RANGE = 44;

/** Tiered platforms under each bank of desks (art only: a step up, no collision). */
export const TIERS: Box[] = [
  { x: X7 + 100, y: 128, w: 136, h: 186 }, { x: X7 + 100, y: 478, w: 136, h: 186 },
  { x: X7 + 788, y: 128, w: 136, h: 186 }, { x: X7 + 788, y: 478, w: 136, h: 186 },
  { x: X7 + 288, y: 612, w: 128, h: 96 }, { x: X7 + 608, y: 612, w: 128, h: 96 },
];

/** Things on the back wall (local to the floor image, i.e. drawn at X7 + x). */
export const WALL = {
  jumbo: { x: X7 + 312, y: 4, w: 400, h: 86 },
  left: { x: X7 + 96, y: 12, w: 184, h: 64 },
  right: { x: X7 + 744, y: 12, w: 184, h: 64 },
  ticker: { x: X7, y: 80, w: WORLD_W, h: 14 },
};
export const EXCHANGE_SIGN = { x: X7 + 512, y: 116, text: "BEAN STREET EXCHANGE" };

/** Where the floor traders stand in the pit (they cheer, wave and panic with the market). */
export const TRADER_HOMES: Pt[] = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
  const th = (i / 8) * Math.PI * 2 + 0.3, r = i % 2 ? 54 : 92;
  return { x: Math.round(PIT.x + Math.cos(th) * r), y: Math.round(PIT.y + Math.sin(th) * r * 0.9) };
});
export const QUILL_HOME = { x: X7 + 236, y: 392 };
export const VEE_HOME = { x: X7 + 776, y: 392 };
export const EXCHANGE_PLANTS: [number, number][] = [[X7 + 66, 738], [X7 + 958, 738], [X7 + 66, 126], [X7 + 958, 126]];
export const plantSolid = ([x, y]: [number, number]): Box => ({ x: x - 12, y: y - 14, w: 24, h: 14 });

export function floor7Solids(): Box[] {
  return [
    { x: X7, y: 0, w: WORLD_W, h: WALL_H }, { x: X7, y: 0, w: TILE, h: WORLD_H }, { x: X7 + WORLD_W - TILE, y: 0, w: TILE, h: WORLD_H }, { x: X7, y: WORLD_H - TILE, w: WORLD_W, h: TILE },
    STAIRS[7].solid, ...DESKS.map((d) => d.solid), ...pitRingSolids(), ...EXCHANGE_PLANTS.map(plantSolid),
  ];
}
