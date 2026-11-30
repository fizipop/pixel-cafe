// Where everything is on Floor 4 (the Party Games floor). All positions are WORLD pixels (Floor 4 is shifted right by
// FLOOR4_X, see src/shared/floors.ts). Shared by the server (seats) and the Phaser scene.
//
//   back wall:  bunting, disco ball, floor sign
//   top row:    SPELLING BEE table | PIXEL UNO table | PIXEL SKETCH booth
//   middle:     elevator (left)                                          lounge couches (right)
//   bottom row: RAPID-FIRE TRIVIA | PASS THE BOMB                        DJ corner (right)
import { FLOOR4_X } from "../shared/floors.ts";
import { PARTY_INFO, PARTY_KINDS, partySeatId, type PartyKind } from "../shared/party/common.ts";
import type { Seat } from "./layout.ts";

const X0 = FLOOR4_X;

export type Box = { x: number; y: number; w: number; h: number };
/** A party table: the top-left of its table sprite ("table" is 64 wide with four seats; "table_long" is 96 wide with six). */
export type PartyTableDef = { kind: PartyKind; x: number; y: number; w: 64 | 96; sign: string; color: number; css: string };

export const PARTY_TABLES: PartyTableDef[] = [
  { kind: "spell", x: X0 + 250, y: 192, w: 64, sign: "SPELLING BEE", color: 0xf2c36b, css: "#f2c36b" },
  { kind: "uno", x: X0 + 500, y: 192, w: 64, sign: "PIXEL UNO", color: 0xff5f7a, css: "#ff5f7a" },
  { kind: "sketch", x: X0 + 730, y: 192, w: 96, sign: "PIXEL SKETCH", color: 0x58e1ff, css: "#58e1ff" },
  { kind: "trivia", x: X0 + 250, y: 480, w: 96, sign: "RAPID-FIRE TRIVIA", color: 0xc06bff, css: "#c06bff" },
  { kind: "bomb", x: X0 + 520, y: 480, w: 96, sign: "PASS THE BOMB", color: 0xff8a3a, css: "#ff8a3a" },
];
export const partyTable = (kind: PartyKind) => PARTY_TABLES.find((t) => t.kind === kind)!;
/** Number of seats at each table equals PARTY_INFO[kind].seats (4 or 6). */
export const tableSolid = (t: PartyTableDef): Box => ({ x: t.x + 6, y: t.y + 22, w: t.w - 12, h: 28 });

/** Chairs around one table: 4 seats (top, left, right, bottom) or 6 (two on top, left, right, two below). */
function chairs(t: PartyTableDef): Seat[] {
  const c = (n: number, x: number, y: number, depth: number, flipX: boolean, ex: number, ey: number): Seat => ({ id: partySeatId(t.kind, n), kind: "chair", x, y, depth, flipX, exit: { x: ex, y: ey } });
  const { x, y } = t;
  if (t.w === 64) {
    return [c(1, x + 32, y + 5, y + 11, false, x + 32, y + 8), c(2, x - 9, y + 37, y + 47, false, x - 8, y + 56), c(3, x + 73, y + 37, y + 47, true, x + 72, y + 56), c(4, x + 32, y + 58, y + 79, false, x + 32, y + 80)];
  }
  const a = t.w / 4;
  return [
    c(1, x + a, y + 5, y + 11, false, x + a, y + 8), c(2, x + 3 * a, y + 5, y + 11, false, x + 3 * a, y + 8),
    c(3, x - 9, y + 37, y + 47, false, x - 8, y + 56), c(4, x + t.w + 9, y + 37, y + 47, true, x + t.w + 8, y + 56),
    c(5, x + a, y + 58, y + 79, false, x + a, y + 80), c(6, x + 3 * a, y + 58, y + 79, false, x + 3 * a, y + 80),
  ];
}

// ---- lounge seating -------------------------------------------------------------------------------

/** Two couches and a coffee table on the right: plain lounge seats (no game), for chatting and waiting your turn. */
export const PARTY_SOFAS = [
  { id: "a", x: X0 + 800, y: 390, kind: "back" as const },
  { id: "b", x: X0 + 800, y: 540, kind: "front" as const },
];
export const PARTY_COFFEE = { x: X0 + 820, y: 458 };
export function loungeSeats(): Seat[] {
  return PARTY_SOFAS.flatMap((s) => [24, 72].map((dx, n) => {
    const front = s.kind === "front";
    return { id: `f4-lounge-${s.id}-${n + 1}`, kind: "sofa" as const, x: s.x + dx, y: front ? s.y + 12 : s.y + 30, depth: front ? s.y + 43 : s.y + 45, flipX: false, exit: { x: s.x + dx, y: front ? s.y - 12 : s.y + 52 } };
  }));
}
export const isLoungeSeat = (id: string | null | undefined) => !!id && id.startsWith("f4-lounge-");

/** Every seat on Floor 4. */
export function partySeats(): Seat[] {
  return [...PARTY_TABLES.flatMap(chairs), ...loungeSeats()];
}

// ---- decoration + collision ------------------------------------------------------------------------

/** Party plants/balloon stands, [x, y of the base]. */
export const PARTY_PLANTS: [number, number][] = [[X0 + 62, 740], [X0 + 962, 740], [X0 + 962, 150], [X0 + 62, 150], [X0 + 700, 330], [X0 + 430, 690]];
export const plantBox = ([x, y]: [number, number]): Box => ({ x: x - 8, y: y - 12, w: 16, h: 12 });
export const DJ_BOOTH = { x: X0 + 850, y: 640, w: 96, h: 52, solid: { x: X0 + 856, y: 668, w: 84, h: 22 }, spot: { x: X0 + 900, y: 716 } };
export const SPEAKERS: [number, number][] = [[X0 + 820, 624], [X0 + 960, 624]];
export const speakerBox = ([x, y]: [number, number]): Box => ({ x: x - 8, y: y - 6, w: 16, h: 6 });
export const DISCO_BALL = { x: X0 + 512, y: 62 };

export const partySolids = (elevator: Box): Box[] => [
  elevator, ...PARTY_TABLES.map(tableSolid), ...PARTY_SOFAS.map((s) => ({ x: s.x, y: s.y + (s.kind === "front" ? 0 : 4), w: 96, h: 36 })),
  { x: PARTY_COFFEE.x + 4, y: PARTY_COFFEE.y + 8, w: 48, h: 18 }, DJ_BOOTH.solid,
  ...PARTY_PLANTS.map(plantBox), ...SPEAKERS.map(speakerBox),
];

export const partyWalls = (tile = 32, wallH = 96, h = 768): Box[] => [{ x: X0, y: 0, w: 1024, h: wallH }, { x: X0, y: 0, w: tile, h }, { x: X0 + 1024 - tile, y: 0, w: tile, h }, { x: X0, y: h - tile, w: 1024, h: tile }];

export { PARTY_KINDS, PARTY_INFO };
