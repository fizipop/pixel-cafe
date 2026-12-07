// The private room's geometry and art coverage: the walkable floor, the door, the grid, and every decor item having a picture.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CELL, DECOR, DOOR, FLOOR_TOP, FLOORS_STYLE, LANDING, ROOM, SCENERIES, WALLS, cellX, floorCellY, itemRect, roomX0, standPoint, wallCellY, type Placed } from "../shared/decor.ts";
import { FLOOR6_H, FLOOR6_W, FLOOR6_X, FLOOR7_X, FLOOR8_X, ROOM_ARENA, WORLD_TOTAL_W, clampToFloor, floorBounds, floorOfSeat, floorOfX, floorX0 } from "../shared/floors.ts";
import { WORLD_H, WORLD_W } from "./constants.ts";
import { NavGrid } from "./pathing.ts";

test("floor 6 holds the private rooms: past the store, outside the elevator, with a walkable floor you cannot leave", () => {
  assert.equal(floorX0(6), FLOOR6_X);
  assert.equal(WORLD_TOTAL_W, FLOOR8_X + WORLD_W, "Floor 8 (the boxing club) is the last room, past the exchange");
  assert.ok(FLOOR7_X > FLOOR6_X + FLOOR6_W, "with a gap, so the two never overlap");
  assert.equal(floorOfX(FLOOR6_X + 300), 6);
  assert.equal(floorOfSeat("f6|abc|u1|2"), 6);
  assert.deepEqual(floorBounds(6), { x: FLOOR6_X, y: 0, w: FLOOR6_W, h: FLOOR6_H });
  assert.ok(FLOOR6_H > WORLD_H && FLOOR6_W > 3000, "Floor 6 is a big arena that fits a starter room plus eight wings");
  const lo = clampToFloor(6, FLOOR6_X - 500, -500), hi = clampToFloor(6, FLOOR6_X + 9999, 9999);
  assert.equal(lo.x, FLOOR6_X); assert.equal(lo.y, 0);
  assert.equal(hi.x, FLOOR6_X + FLOOR6_W); assert.equal(hi.y, FLOOR6_H);
  assert.ok(roomX0() > FLOOR6_X + 40 * CELL && FLOOR_TOP > 40 * CELL, "the starter room sits well inside the arena, with space on every side for wings");
  const mid = clampToFloor(6, FLOOR6_X + 500, 400);
  assert.deepEqual(mid, { x: FLOOR6_X + 500, y: 400 }, "the inside is untouched");
});

test("the grid and the door: the door is on the left wall inside the doorway, you arrive on open floor, and wall items never reach the floor", () => {
  assert.equal(ROOM.cols, 18); assert.equal(ROOM.rows, 9); assert.equal(ROOM.wallRows, 3); assert.equal(FLOOR_TOP, floorCellY(0)); assert.equal(FLOOR_TOP, ROOM_ARENA.oy * CELL);
  assert.ok(DOOR.spot.x < DOOR.arrive.x && DOOR.arrive.x < roomX0() + 3 * CELL, "you arrive a few steps inside the door, within the clear landing");
  assert.ok(DOOR.arrive.y >= floorCellY(LANDING.y) && DOOR.arrive.y <= floorCellY(LANDING.y + LANDING.h));
  const nav = new NavGrid(WORLD_TOTAL_W, FLOOR6_H, []);
  assert.ok(nav.isFree(DOOR.arrive.x, DOOR.arrive.y));
  assert.equal(cellX(0), roomX0()); assert.equal(wallCellY(0, 3), floorCellY(0)); assert.equal(wallCellY(0, 0), floorCellY(0) - 3 * CELL);
  for (const d of DECOR.filter((x) => x.kind === "wall")) { const r = itemRect({ uid: "t", id: d.id, x: 0, y: 0, st: 0 } as Placed); assert.ok(r.y + r.h <= FLOOR_TOP, `${d.id} hangs on the wall`); }
  for (const d of DECOR.filter((x) => x.kind !== "wall")) { const p: Placed = { uid: "t", id: d.id, x: 2, y: 2, st: 0 }; const u = standPoint(p, [p]), r = itemRect(p); assert.ok(u.y >= r.y + r.h, `${d.id}: you stand in front`); }
});

test("wall paint and flooring: free options exist, paid ones cost real tiers, every style is distinct", () => {
  assert.ok(WALLS.filter((w) => w.price === 0).length >= 3 && WALLS.some((w) => w.price >= 500));
  for (const id of ["hardwood", "carpet", "tile", "marble", "herringbone", "diner", "velvet", "obsidian", "arcadecarpet", "tatami", "terracotta"]) assert.ok(FLOORS_STYLE.some((f) => f.id === id), `${id} flooring`);
  assert.equal(FLOORS_STYLE[0].price, 0);
  assert.equal(new Set(WALLS.map((w) => w.id)).size, WALLS.length);
  assert.equal(new Set(WALLS.map((w) => w.color + w.pattern)).size, WALLS.length);
  for (const id of ["brick", "concrete", "wood", "marblewall", "hexgrid", "mint", "shoji", "stars"]) assert.ok(WALLS.some((w) => w.id === id), `${id} wall`);
  assert.equal(new Set(FLOORS_STYLE.map((f) => f.a + f.b + f.pattern)).size, FLOORS_STYLE.length);
  assert.equal(SCENERIES.length, 13);
});

test("every decor item has art, and every animated or interactive one is handled by the room scene", () => {
  const art = readFileSync(new URL("./roomArt.ts", import.meta.url), "utf8") + readFileSync(new URL("./roomShell.ts", import.meta.url), "utf8");
  const world = readFileSync(new URL("./roomWorld.ts", import.meta.url), "utf8");
  const dynamic = new Set(["tv65", "ledstrip", "neon_pixel", "neon_gg", "neon_palm", "neon_bolt", "ultrawide", "mural", "cloudceiling"]);
  for (const d of DECOR) {
    if (dynamic.has(d.id)) assert.ok(world.includes(`"${d.id}"`), `${d.id} is drawn live by the room scene`);
    else assert.ok(art.includes(`  ${d.id}(c`) || art.includes(`RUGS.${d.id}`), `${d.id} has a sprite`);
    if (d.act === "cycle") assert.ok(d.states >= 2, `${d.id} has states to cycle`);
  }
  for (const id of ["aquarium", "dj", "lamp", "koipond", "laser", "lavalamp", "recordplayer", "streamrig", "hologram", "soundbar", "crtgc"]) assert.ok(world.includes(`"${id}"`) || world.includes(`case "${id}"`), `${id} has a live animation`);
  for (const feature of ["SWISH", "Brick", "HIGH SCORE", "pointerdown", "placementError", "KeyH", "KeyV"]) assert.ok(world.includes(feature), `the room scene handles ${feature}`);
});
