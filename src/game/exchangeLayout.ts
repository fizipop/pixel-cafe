// Floor 7 · Bean Street Exchange, a classic Wall Street institutional trading office. All positions are WORLD pixels (the floor
// is shifted right by FLOOR7_X). From the left: the lobby hallway (elevator, the brass Wall Street Bull, the Tipster's alcove),
// a glass partition with the office door, then the trading floor: rows of long multi-monitor desk pods, two glass-walled
// executive corner offices, water coolers and plants, with the wall clock, sector heatmap, candle boards and LED tickers
// along the mahogany back wall. Pure data and geometry (no Phaser), so the scene, the art and the tests all share it.
import { TILE, WALL_H, WORLD_H, WORLD_W } from "./constants.ts";
import { FLOOR7_X, STAIRS } from "../shared/floors.ts";
import type { Box } from "./partyLayout.ts";

export const X7 = FLOOR7_X;
export type Pt = { x: number; y: number };

/** The glass partition between the lobby and the trading floor, and the doorway through it. */
export const PARTITION = { x: X7 + 176, w: 12, top: WALL_H, bottom: WORLD_H - TILE };
export const DOOR = { y0: 404, y1: 472 };
/** The office door (a cleared gap in the glass) as a point to walk through. */
export const DOOR_SPOT = { x: X7 + 182, y: Math.round((DOOR.y0 + DOOR.y1) / 2) };

/** A trading desk pod: a long desk with four monitors and two chairs. Walk up (the spot is the right-hand chair) and press E to open the Trading Terminal. */
export type Desk = { id: string; x: number; y: number; w: number; h: number; solid: Box; spot: Pt; seat: Pt; art: string };
const POD_W = 136, POD_H = 48;
const pod = (id: string, x: number, y: number): Desk => ({
  id, x: X7 + x, y, w: POD_W, h: POD_H,
  solid: { x: X7 + x + 2, y: y + 22, w: POD_W - 4, h: 24 },
  spot: { x: X7 + x + 102, y: y + POD_H + 24 }, // in front of the right-hand chair
  seat: { x: X7 + x + 34, y: y + 16 }, // the left-hand chair, where a trader types
  art: "ex_desk",
});
/** Four rows of three pods (a central aisle runs from the office door to the far wall). */
export const POD_COLS = [232, 440, 648] as const;
export const POD_ROWS = [134, 254, 502, 618] as const;
export const DESKS: Desk[] = POD_ROWS.flatMap((y, r) => POD_COLS.map((x, c) => pod(`p${r * 3 + c + 1}`, x, y)));
export const DESK_RANGE = 46;

/** Things on the back wall: the sector heatmap, two candle boards, the session clock, the index board and the LED ribbons. */
export const WALL = {
  heat: { x: X7 + 204, y: 8, w: 196, h: 68 },
  candleL: { x: X7 + 410, y: 8, w: 130, h: 68 },
  clock: { x: X7 + 550, y: 6, w: 140, h: 72 },
  board: { x: X7 + 700, y: 8, w: 160, h: 68 },
  candleR: { x: X7 + 870, y: 8, w: 124, h: 68 },
  ticker: { x: X7 + 200, y: 82, w: WORLD_W - 200 - TILE, h: 12 },
  ticker2: { x: X7 + 200, y: WORLD_H - TILE + 8, w: WORLD_W - 200 - TILE, h: 12 },
};
export const EXCHANGE_SIGN = { x: X7 + 96, y: 64, text: "BEAN STREET\nEXCHANGE" };

/** The brass Wall Street Bull on its plinth, in the lobby just outside the office door. */
export const BULL = { x: X7 + 98, y: 292, w: 72, h: 84, solid: { x: X7 + 102, y: 330, w: 64, h: 44 } as Box };
/** The Leaked Tipster's alcove: a recess in the lobby wall right outside the entrance. */
export const ALCOVE = { x: X7 + 22, y: 486, w: 148, h: 96 };
export const TIPSTER_HOME = { x: X7 + 96, y: 560 };
export const ALCOVE_SOLIDS: Box[] = [{ x: X7 + 24, y: 498, w: 28, h: 22 }, { x: X7 + 140, y: 498, w: 26, h: 22 }]; // the bins either side of him

/** Executive corner offices: a glass box with a door gap, a desk and a chair. */
export type Exec = { id: string; x: number; y: number; w: number; h: number; doorY0: number; doorY1: number };
export const EXECS: Exec[] = [
  { id: "ne", x: X7 + 824, y: 104, w: 168, h: 148, doorY0: 164, doorY1: 214 },
  { id: "se", x: X7 + 824, y: 528, w: 168, h: 196, doorY0: 596, doorY1: 646 },
];
const GLASS = 8;
export function execGlass(e: Exec): Box[] {
  const out: Box[] = [];
  const horiz = e.id === "ne" ? e.y + e.h - GLASS : e.y; // the long wall facing the trading floor aisle
  out.push({ x: e.x, y: horiz, w: e.w, h: GLASS });
  out.push({ x: e.x, y: e.y, w: GLASS, h: e.doorY0 - e.y }); // west wall above the door
  out.push({ x: e.x, y: e.doorY1, w: GLASS, h: e.y + e.h - e.doorY1 }); // and below it
  return out;
}
export const EXEC_DESKS: Box[] = [{ x: X7 + 872, y: 124, w: 84, h: 26 }, { x: X7 + 872, y: 640, w: 84, h: 26 }];
export const EXEC_CHAIRS: Pt[] = [{ x: X7 + 914, y: 168 }, { x: X7 + 914, y: 612 }];

/** The Gazette newsstand in the lobby: walk up (the spot, south of it) and press E to read The Bean Street Gazette, Ticker Ledger. */
export const GAZETTE = { x: X7 + 74, y: 168, w: 44, h: 52, solid: { x: X7 + 78, y: 198, w: 36, h: 20 } as Box, spot: { x: X7 + 96, y: 244 } as Pt, reach: 46 };

/** Water coolers (lobby + floor), at their feet. */
export const COOLERS: Pt[] = [{ x: X7 + 40, y: 258 }, { x: X7 + 832, y: 296 }, { x: X7 + 832, y: 486 }];
export const coolerSolid = (p: Pt): Box => ({ x: p.x - 10, y: p.y - 12, w: 20, h: 12 });

/** Where the floor traders sit (typing at the left chair of eight of the twelve pods). */
export const TRADER_HOMES: Pt[] = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => DESKS[[0, 2, 3, 4, 6, 7, 9, 10][i]].seat);
export const QUILL_HOME = { x: X7 + 240, y: 392 };
export const VEE_HOME = { x: X7 + 240, y: 484 };
export const EXCHANGE_PLANTS: [number, number][] = [[X7 + 40, 150], [X7 + 150, 150], [X7 + 40, 724], [X7 + 150, 724], [X7 + 208, 160], [X7 + 796, 724], [X7 + 800, 126]];
export const plantSolid = ([x, y]: [number, number]): Box => ({ x: x - 12, y: y - 14, w: 24, h: 14 });

export function floor7Solids(): Box[] {
  const P = PARTITION;
  return [
    { x: X7, y: 0, w: WORLD_W, h: WALL_H }, { x: X7, y: 0, w: TILE, h: WORLD_H }, { x: X7 + WORLD_W - TILE, y: 0, w: TILE, h: WORLD_H }, { x: X7, y: WORLD_H - TILE, w: WORLD_W, h: TILE },
    { x: P.x, y: P.top, w: P.w, h: DOOR.y0 - P.top }, { x: P.x, y: DOOR.y1, w: P.w, h: P.bottom - DOOR.y1 },
    STAIRS[7].solid, BULL.solid, GAZETTE.solid, ...ALCOVE_SOLIDS,
    ...DESKS.map((d) => d.solid), ...EXECS.flatMap(execGlass), ...EXEC_DESKS, ...COOLERS.map(coolerSolid), ...EXCHANGE_PLANTS.map(plantSolid),
  ];
}
