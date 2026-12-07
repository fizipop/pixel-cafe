import assert from "node:assert/strict";
import { test } from "node:test";
import { spyPlace } from "./spyPlace.ts";

test("spy: stands beside the thing he explains, pointing at it, and always stays on screen", () => {
  const right = spyPlace({ left: 900, top: 100, right: 980, bottom: 130 }, 1000, 700);
  assert.equal(right.side, "left"); assert.equal(right.face, 1); assert.ok(right.x + 48 <= 900);
  const left = spyPlace({ left: 20, top: 300, right: 200, bottom: 340 }, 1000, 700);
  assert.equal(left.side, "right"); assert.equal(left.face, -1); assert.ok(left.x >= 200);
  const wide = spyPlace({ left: 5, top: 300, right: 995, bottom: 340 }, 1000, 700);
  assert.equal(wide.side, "above");
  for (const p of [right, left, wide, spyPlace(null, 1000, 700), spyPlace({ left: 0, top: 0, right: 10, bottom: 10 }, 320, 480)]) assert.ok(p.x >= 0 && p.y >= 0 && p.x <= 1000 && p.y <= 700);
});
