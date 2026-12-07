import assert from "node:assert/strict";
import { test } from "node:test";
import { BOARD, BOXING_REACH, BOX_SOLIDS, CANVAS, CORNERS, RING, X8 } from "./boxingLayout.ts";
import { WALL_H, WORLD_H, WORLD_W } from "./constants.ts";
import { STAIRS, WORLD_TOTAL_W, floorBounds, floorOfX, floorX0 } from "../shared/floors.ts";
import { NavGrid } from "./pathing.ts";

const inside = (p: { x: number; y: number }, r: { x: number; y: number; w: number; h: number }) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

test("Floor 8 is a real floor in its own slice of the world, with its own elevator", () => {
  assert.equal(floorX0(8), X8);
  assert.deepEqual(floorBounds(8), { x: X8, y: 0, w: WORLD_W, h: WORLD_H });
  assert.equal(floorOfX(X8 + 300), 8);
  assert.equal(STAIRS[8].spot.x, X8 + 72);
});

test("the ring and bleachers sit inside the room, below the back wall, and the corners are open floor you can reach", () => {
  assert.ok(RING.x > X8 && RING.x + RING.w < X8 + WORLD_W && RING.y > WALL_H - 20 && RING.y + RING.h < WORLD_H);
  assert.ok(CANVAS.x > RING.x && CANVAS.x + CANVAS.w < RING.x + RING.w);
  assert.ok(BOARD.y < WALL_H);
  assert.equal(CORNERS.length, 2);
  assert.ok(CORNERS[0].spot.x < CORNERS[1].spot.x, "red is on the left, blue on the right");
  for (const c of CORNERS) {
    assert.ok(c.spot.y < WORLD_H - 40, "inside the room");
    for (const s of BOX_SOLIDS) assert.equal(inside(c.spot, s), false, `${c.name} is not walled in`);
  }
  assert.ok(BOXING_REACH >= 40 && BOXING_REACH <= 80);
});

test("everything you need is reachable on foot: from the elevator to both corners", () => {
  const nav = new NavGrid(WORLD_TOTAL_W, WORLD_H, [
    { x: X8, y: 0, w: WORLD_W, h: WALL_H }, { x: X8, y: 0, w: 32, h: WORLD_H }, { x: X8 + WORLD_W - 32, y: 0, w: 32, h: WORLD_H }, { x: X8, y: WORLD_H - 32, w: WORLD_W, h: 32 },
    ...BOX_SOLIDS, STAIRS[8].solid,
  ]);
  const from = nav.nearestFree(STAIRS[8].arrive.x, STAIRS[8].arrive.y)!;
  assert.ok(from);
  for (const c of CORNERS) { const to = nav.nearestFree(c.spot.x, c.spot.y)!; assert.ok(to, c.name); assert.ok(nav.findPath(from, to), c.name + " reachable"); }
});
