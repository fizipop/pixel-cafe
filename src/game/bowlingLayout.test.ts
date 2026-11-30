// The Bowling Alley's place in the world: directly below the arcade on Floor 2, six lanes you can reach, benches you can sit on, and nothing in the way.
import test from "node:test";
import assert from "node:assert/strict";
import { LANES, PINS } from "../shared/bowling.ts";
import { ARCADE_MAIN_H, FLOOR2_H, FLOOR2_X, STAIRS, WORLD_TOTAL_H, WORLD_TOTAL_W, floorBounds, floorOfSeat } from "../shared/floors.ts";
import {
  ARCADE_H, BENCH, BOWL, BOWL_BENCHES, BOWL_LANE_BLOCK, BOWL_RETURNS, MACHINES, POKER, POOL_TABLE, ZONE_SIGNS, arcadeSeats, arcadeSolids, arcadeWalls, bowlSeats, bowlSolids, pinSpot, type Box,
} from "./arcadeLayout.ts";
import { NavGrid } from "./pathing.ts";
import { WORLD_W } from "./constants.ts";

const hit = (a: Box, x: number, y: number) => x >= a.x && x <= a.x + a.w && y >= a.y && y <= a.y + a.h;
const solids = () => [...arcadeSolids(STAIRS[2].solid), ...arcadeWalls()];

test("the alley is a wing of Floor 2, built right below the arcade's tables: the floor is taller, nothing else moved", () => {
  assert.equal(BOWL.y0, ARCADE_MAIN_H); assert.equal(FLOOR2_H, ARCADE_MAIN_H + BOWL.h); assert.equal(ARCADE_H, FLOOR2_H);
  assert.equal(floorBounds(2).h, FLOOR2_H); assert.ok(WORLD_TOTAL_H >= FLOOR2_H);
  assert.ok(POKER.y + 100 < BOWL.y0 && POOL_TABLE.y + POOL_TABLE.h < BOWL.y0, "the poker and pool tables sit directly above it");
  assert.ok(BOWL.y0 - (POOL_TABLE.y + POOL_TABLE.h) < 260, "close by: the very next zone down");
  assert.ok(ZONE_SIGNS.some((z) => /BOWLING/.test(z.text) && z.y >= BOWL.y0), "a neon sign marks it");
  for (const id of ["mines", "moon", "penguin", "fighter", "kiosk", "sportsbook", "beat-a", "beat-b", "slots-a", "slots-b", "huff", "huff-bonus", "plinko", "lottery", "wheel"]) assert.ok(MACHINES.some((m) => m.id === id), `${id} is still where it was`);
  assert.equal(MACHINES.filter((m) => m.game !== "bowling").length, MACHINES.length - LANES);
  assert.ok(WORLD_TOTAL_W > 0 && WORLD_W === 1024);
});

test("six lanes: evenly spaced inside the walls, the foul line above the pins, the pins on the lane and above the pit", () => {
  assert.equal(LANES, 6);
  for (let i = 0; i < LANES; i++) {
    const cx = BOWL.laneCx(i);
    assert.ok(cx - BOWL.half - 8 > FLOOR2_X + 32 && cx + BOWL.half + 8 < FLOOR2_X + WORLD_W - 32, `lane ${i + 1} is inside the side walls`);
    if (i) assert.equal(cx - BOWL.laneCx(i - 1), 160);
    for (const p of PINS) { const s = pinSpot(i, p); assert.ok(Math.abs(s.x - cx) <= BOWL.half, "every pin stands on the lane"); assert.ok(s.y >= BOWL.headY && s.y < BOWL.pitY, "above the pit"); }
  }
  assert.ok(BOWL.y0 < BOWL.foulY && BOWL.foulY < BOWL.headY && BOWL.headY < BOWL.pitY && BOWL.pitY < FLOOR2_H - 32);
  assert.equal(pinSpot(0, PINS[0]).y, BOWL.headY, "the head pin first");
  assert.ok(pinSpot(0, PINS[9]).y > pinSpot(0, PINS[0]).y);
});

test("each lane has a scoreboard stand that opens the game on that lane, and you can stand at its spot without being inside anything", () => {
  const stands = MACHINES.filter((m) => m.game === "bowling");
  assert.equal(stands.length, LANES);
  stands.forEach((m, i) => {
    assert.equal(m.id, `bowl-${i}`); assert.ok(/lane/i.test(m.label));
    assert.ok(Math.abs(m.spot.x - BOWL.laneCx(i)) < 1, "the spot is in front of the lane's centre line");
    assert.ok(m.spot.y > BOWL.y0 && m.spot.y < BOWL.foulY, "on the approach, before the foul line");
    for (const s of solids()) assert.ok(!hit(s, m.spot.x, m.spot.y), `lane ${i + 1}'s spot is not inside furniture`);
  });
  for (const s of [BOWL_LANE_BLOCK, ...bowlSolids()]) assert.ok(s.x >= FLOOR2_X && s.x + s.w <= FLOOR2_X + WORLD_W && s.y + s.h <= FLOOR2_H, "everything fits the floor");
  for (const i of [0, 3, 5]) assert.ok(hit(BOWL_LANE_BLOCK, BOWL.laneCx(i), BOWL.headY), "the lanes themselves are not walkable: you bowl from the approach");
});

test("you can walk from the elevator to every lane (and from the poker table), and nothing blocks the way", () => {
  const nav = new NavGrid(WORLD_TOTAL_W, ARCADE_H, solids());
  const from = nav.nearestFree(STAIRS[2].arrive.x, STAIRS[2].arrive.y)!;
  for (const m of MACHINES.filter((q) => q.game === "bowling")) {
    const to = nav.nearestFree(m.spot.x, m.spot.y)!;
    const path = nav.findPath(from, to);
    assert.ok(path && path.length > 1, `a route to ${m.label}`);
    assert.ok(Math.hypot(to.x - m.spot.x, to.y - m.spot.y) < 24, "the walkable spot is right by the stand");
  }
  const poker = nav.nearestFree(POKER.x + 120, POKER.y + 160)!;
  assert.ok(nav.findPath(poker, nav.nearestFree(BOWL.laneCx(5), 1238)!), "straight down from the card table");
});

test("benches and ball returns: three benches with three seats each, valid Floor 2 seats, with exits you can reach", () => {
  assert.equal(BOWL_BENCHES.length, 3); assert.equal(bowlSeats().length, 9); assert.equal(BOWL_RETURNS.length, LANES - 1);
  const all = arcadeSeats(); const ids = new Set(all.map((s) => s.id));
  assert.equal(ids.size, all.length, "seat ids are unique");
  const nav = new NavGrid(WORLD_TOTAL_W, ARCADE_H, solids());
  for (const s of bowlSeats()) {
    assert.ok(ids.has(s.id)); assert.equal(floorOfSeat(s.id), 2); assert.equal(s.kind, "sofa");
    assert.ok(s.y >= BOWL.y0 && s.y < BOWL.foulY, "in the alley");
    assert.ok(nav.nearestFree(s.exit.x, s.exit.y, 4), "you can stand up and walk away");
  }
  for (const b of BOWL_BENCHES) assert.ok(b.x >= FLOOR2_X + 32 && b.x + BENCH.w <= FLOOR2_X + WORLD_W - 32);
  // ball returns sit between lanes, not on them
  BOWL_RETURNS.forEach((r, k) => { const mid = r.x + r.w / 2; assert.ok(Math.abs(mid - (BOWL.laneCx(k) + BOWL.laneCx(k + 1)) / 2) < 1, "centred between two lanes"); });
});

test("the alley's art and scene are wired up: textures, lighting, pins and a shared scoreboard", async () => {
  const { readFileSync } = await import("node:fs");
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  const art = read("./bowlingArt.ts"), floor = read("./bowlingFloor.ts"), arcadeFloor = read("./arcadeFloor.ts"), scene = read("./CafeScene.ts");
  for (const key of ["bowl_bg", "bowl_pin", "bowl_ball", "bowl_stand", "bowl_return", "bowl_bench"]) assert.ok(art.includes(`"${key}"`), `${key} texture`);
  for (const needle of ["foul line", "gutter", "pin deck", "arrows", "ball return", "neon"]) assert.match(art, new RegExp(needle, "i"), needle);
  assert.match(floor, /bowl:lanes/); assert.match(floor, /bowl:callout/); assert.match(floor, /angle/, "pins are thrown aside when they fall");
  assert.match(floor, /alpha/); assert.match(floor, /bowl_stand/);
  assert.match(arcadeFloor, /buildBowlingAlley/); assert.match(scene, /buildBowlingTextures/); assert.match(scene, /onOpenArcade\(t\.machine\.game, t\.machine\.id\)/);
});
