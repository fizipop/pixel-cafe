import test from "node:test";
import assert from "node:assert/strict";
import { FLOOR7_WAYPOINTS, VISIT_CYCLE_MS, traderCrew, traderFloor } from "./traderCrew.ts";
import { NavGrid } from "./pathing.ts";
import { floor7Solids } from "./exchangeLayout.ts";
import { WORLD_H } from "./constants.ts";
import { WORLD_TOTAL_W } from "../shared/floors.ts";
import { LOOKS } from "./npcArt.ts";
import { TRADERS } from "../shared/traderNpcs.ts";

test("twelve traders: unique ids with pixel art, all wandering Floor 7", () => {
  const crew = traderCrew();
  assert.equal(crew.length, 12);
  assert.equal(new Set(crew.map((c) => c.id)).size, 12);
  for (const c of crew) { assert.ok(LOOKS[c.id], `no art for ${c.id}`); assert.equal(c.behavior, "wanderer"); assert.equal(c.floor, 7); }
});

test("they can actually walk between the desks and the door on Floor 7", () => {
  const nav = new NavGrid(WORLD_TOTAL_W, WORLD_H, floor7Solids());
  for (const w of FLOOR7_WAYPOINTS) assert.ok(nav.isFree(w.x, w.y), `blocked waypoint ${w.x},${w.y}`);
  const a = FLOOR7_WAYPOINTS[0], b = FLOOR7_WAYPOINTS[FLOOR7_WAYPOINTS.length - 1];
  assert.ok(nav.findPath(a, b), "no path from the first desk to the door");
  assert.ok(nav.findPath(FLOOR7_WAYPOINTS[11], FLOOR7_WAYPOINTS[2]));
});

test("trips to the Cafe and Arcade are staggered, brief, and the same for everybody", () => {
  const seen = new Set<number>();
  let awayMax = 0, awayMin = 12, sawCafe = false, sawArcade = false;
  for (let t = 0; t < VISIT_CYCLE_MS * 3; t += 5000) {
    const away = TRADERS.filter((_, i) => traderFloor(i, t) !== 7);
    awayMax = Math.max(awayMax, away.length); awayMin = Math.min(awayMin, away.length);
    TRADERS.forEach((_, i) => { const f = traderFloor(i, t); if (f === 1) sawCafe = true; if (f === 2) sawArcade = true; if (f !== 7) seen.add(i); });
  }
  assert.ok(awayMax <= 4 && awayMax >= 1, `max away ${awayMax}`);
  assert.ok(awayMin >= 0);
  assert.equal(seen.size, 12, "every trader takes a trip");
  assert.ok(sawCafe && sawArcade);
  assert.equal(traderFloor(3, 123456), traderFloor(3, 123456));
});
