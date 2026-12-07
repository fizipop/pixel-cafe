// Floors of the cafe. All floors live in ONE coordinate space: each floor is the same 1024x768 room,
// shifted right by its own offset (Floor 2 by FLOOR2_X, Floor 3 by FLOOR3_X, Floor 4 by FLOOR4_X). So a position alone says
// which floor you are on, the Phaser scene needs only one world, and the server can clamp/validate
// positions per floor.
import { WORLD_H, WORLD_W } from "../game/constants.ts";

/** Floors 1-5 and 7 are on the elevator. Floor 6 is not a place you ride to: it is where every player's private room is drawn (one room per owner, see src/shared/decor.ts). */
export type Floor = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export const FLOORS: Floor[] = [1, 2, 3, 4, 5, 7, 8];
/** Floor 8 is the Fight Night Boxing Club: a real-time ring where two players box and everyone else watches ringside. */
export const BOXING_FLOOR: Floor = 8;
/** Floor 7 is Bean Street Exchange: the stock, ETF and crypto trading floor. */
export const EXCHANGE_FLOOR_NO: Floor = 7;
/** Floor 5 is the Yes Frills & Beyond superstore; Floor 6 holds the private rooms. */
export const STORE_FLOOR: Floor = 5;
export const ROOM_FLOOR: Floor = 6;
export const FLOOR2_X = 1280;
export const FLOOR3_X = 2560;
/** Floor 4 is the Party Games floor. */
export const FLOOR4_X = 3840;
export const FLOOR5_X = 5120;
export const FLOOR6_X = 6400;
/** The Arcade & Casino part of Floor 2 is 1088 tall; the Bowling Alley wing (480 more) is built directly below it, on the same floor. */
export const ARCADE_MAIN_H = 1088;
export const BOWL_WING_H = 480;
/** Floor 2 is taller than the other floors: the arcade and casino, with the bowling alley right next to them. */
export const FLOOR2_H = ARCADE_MAIN_H + BOWL_WING_H;
/** Height of a floor in world pixels. */
/** Floor 6 is one big arena shared by every private room (each is drawn only for the people inside it): room cells are 32px, the base room's top-left cell sits at (ox, oy). */
export const ROOM_ARENA = { cols: 124, rows: 120, ox: 52, oy: 56 };
export const FLOOR6_W = ROOM_ARENA.cols * 32;
export const FLOOR6_H = ROOM_ARENA.rows * 32;
/** Floor 7 sits to the right of the private-room arena (with a gap). */
export const FLOOR7_X = FLOOR6_X + FLOOR6_W + 256;
export const FLOOR8_X = FLOOR7_X + WORLD_W + 256;
export const floorH = (f: Floor) => (f === 2 ? FLOOR2_H : f === 6 ? FLOOR6_H : WORLD_H);
export const floorW = (f: Floor) => (f === 6 ? FLOOR6_W : WORLD_W);
/** The tallest floor: the physics world has to fit it. */
export const WORLD_TOTAL_H = Math.max(WORLD_H, FLOOR2_H, FLOOR6_H);

/** The number players SEE. Internal ids never change (positions, seats and saves use them), but labels run 1-7 with no gap and the Rooftop Lounge on top. */
export const FLOOR_LABEL: Record<Floor, number> = { 1: 1, 2: 2, 4: 3, 5: 4, 7: 5, 8: 6, 3: 7, 6: 0 };
/** Elevator order, bottom to top (Rooftop Lounge last). */
export const FLOORS_BOTTOM_UP: Floor[] = [1, 2, 4, 5, 7, 8, 3];
/** The floor for a number typed in the elevator (1-7). */
export const floorFromLabel = (n: number): Floor | null => FLOORS_BOTTOM_UP[n - 1] ?? null;

export const FLOOR_NAMES: Record<Floor, string> = {
  1: "Floor 1 · Main Cafe",
  2: "Floor 2 · Arcade",
  4: "Floor 3 · Party Games",
  5: "Floor 4 · Yes Frills & Beyond",
  7: "Floor 5 · Bean Street Exchange",
  8: "Floor 6 · Fight Night Boxing Club",
  3: "Floor 7 · Rooftop Lounge",
  6: "My Room",
};

/** A floor you can ride the elevator to (never a private room). */
export const isFloor = (v: unknown): v is Floor => v === 1 || v === 2 || v === 3 || v === 4 || v === 5 || v === 7 || v === 8;

/** Left edge of a floor in world pixels. */
export const floorX0 = (f: Floor) => (f === 8 ? FLOOR8_X : f === 7 ? FLOOR7_X : f === 6 ? FLOOR6_X : f === 5 ? FLOOR5_X : f === 4 ? FLOOR4_X : f === 3 ? FLOOR3_X : f === 2 ? FLOOR2_X : 0);
export const floorBounds = (f: Floor) => ({ x: floorX0(f), y: 0, w: floorW(f), h: floorH(f) });
/** Total width of the shared world (all floors side by side). */
export const WORLD_TOTAL_W = FLOOR8_X + WORLD_W;

/** The elevator: stand on `spot` and press E. `arrive` is where you land on that floor. */
export const STAIRS_REACH = 80; // the server accepts you this close (the client prompt is tighter)
export type StairsDef = { x: number; y: number; w: number; h: number; solid: { x: number; y: number; w: number; h: number }; spot: { x: number; y: number }; arrive: { x: number; y: number } };
export const STAIRS: Record<Floor, StairsDef> = {
  1: stairsAt(0),
  2: stairsAt(FLOOR2_X),
  3: stairsAt(FLOOR3_X),
  4: stairsAt(FLOOR4_X),
  5: stairsAt(FLOOR5_X),
  6: stairsAt(FLOOR6_X), // (never used: a private room has a door, not an elevator)
  7: stairsAt(FLOOR7_X),
  8: stairsAt(FLOOR8_X),
};

function stairsAt(x0: number): StairsDef {
  return {
    x: x0 + 44, y: 340, w: 56, h: 72,
    solid: { x: x0 + 46, y: 390, w: 52, h: 22 },
    spot: { x: x0 + 72, y: 436 },
    arrive: { x: x0 + 140, y: 440 },
  };
}

/** Which floor a world x belongs to. */
export const floorOfX = (x: number): Floor => (x >= FLOOR8_X - 128 ? 8 : x >= FLOOR7_X - 128 ? 7 : x >= FLOOR6_X - 128 ? 6 : x >= FLOOR5_X - 128 ? 5 : x >= FLOOR4_X - 128 ? 4 : x >= FLOOR3_X - 128 ? 3 : x >= FLOOR2_X - 128 ? 2 : 1);

/** Seat ids on Floor 2 start with "f2-" (e.g. "f2-bj0-3"), on Floor 3 with "f3-". Everything else is Floor 1. */
export const ARCADE_SEAT_PREFIX = "f2-";
export const ROOFTOP_SEAT_PREFIX = "f3-";
export const PARTY_SEAT_PREFIX = "f4-";
/** Seats of furniture in a private room: "f6|<owner socket id>|<item uid>|<n>". */
export const ROOM_SEAT_PREFIX = "f6|";
export const floorOfSeat = (seatId: string): Floor =>
  seatId.startsWith(ROOM_SEAT_PREFIX) ? 6 : seatId.startsWith(PARTY_SEAT_PREFIX) ? 4 : seatId.startsWith(ROOFTOP_SEAT_PREFIX) ? 3 : seatId.startsWith(ARCADE_SEAT_PREFIX) ? 2 : 1;

/** Keep a position inside its floor's walls-to-walls rectangle. */
export function clampToFloor(floor: Floor, x: number, y: number) {
  const x0 = floorX0(floor);
  return { x: Math.min(x0 + floorW(floor), Math.max(x0, x)), y: Math.min(floorH(floor), Math.max(0, y)) };
}

/** The glass doors of Yes Frills & Beyond: on Floor 1 (a shortcut in), and just inside the superstore on Floor 5 (the way back out). */
export const STORE_DOOR_1 = { spot: { x: 912, y: 346 }, arrive: { x: 912, y: 410 } };
export const STORE_DOOR_5 = { spot: { x: FLOOR5_X + 92, y: 668 }, arrive: { x: FLOOR5_X + 196, y: 612 } };
