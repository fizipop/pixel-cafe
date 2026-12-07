// Where everything is on Floor 8 (the Fight Night Boxing Club). World pixels (Floor 8 is shifted right by FLOOR8_X). Shared by the
// server (who is standing at a corner) and the Phaser scene. The ring is a raised platform nobody can walk through: fighters wait in
// their corners at its front, and everyone else watches from the floor around it.
import { FLOOR8_X } from "../shared/floors.ts";

export const X8 = FLOOR8_X;
/** The raised ring: the canvas (where the fight is) plus a skirt along the front. */
export const RING = { x: X8 + 296, y: 214, w: 432, h: 232 };
/** The playing surface inside the ropes. */
export const CANVAS = { x: RING.x + 16, y: RING.y + 20, w: RING.w - 32, h: RING.h - 44 };
export const BOXING_REACH = 54; // how close you must be to a corner to step in (the client prompt is tighter)
/** The red (left) and blue (right) corners: `spot` is where you stand to step in (E). */
export const CORNERS = [
  { side: 0 as const, name: "RED CORNER", css: "#ff6a6a", color: 0xd9304a, post: { x: RING.x + 6, y: RING.y + RING.h - 14 }, spot: { x: RING.x - 8, y: RING.y + RING.h + 30 } },
  { side: 1 as const, name: "BLUE CORNER", css: "#6aa8ff", color: 0x2f6fd9, post: { x: RING.x + RING.w - 6, y: RING.y + RING.h - 14 }, spot: { x: RING.x + RING.w + 8, y: RING.y + RING.h + 30 } },
];
/** The things that block walking: the ring and the bleachers along the side walls. */
export const BOX_SOLIDS: { x: number; y: number; w: number; h: number }[] = [
  { x: RING.x, y: RING.y + 40, w: RING.w, h: RING.h - 30 },
  { x: X8 + 40, y: 130, w: 150, h: 300 },
  { x: X8 + 834, y: 130, w: 150, h: 300 },
];
/** The big scoreboard hanging over the ring. */
export const BOARD = { x: X8 + 512, y: 62 };
