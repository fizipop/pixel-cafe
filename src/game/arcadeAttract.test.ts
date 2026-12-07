import assert from "node:assert/strict";
import { test } from "node:test";
import { ATTRACT, type Pen } from "./arcadeAttract.ts";
import { MACHINES } from "./arcadeLayout.ts";

/** A pen that records what was painted, so two moments can be compared. */
const record = (draw: (c: Pen, t: number, w: number, h: number) => void, t: number, w: number, h: number) => {
  const ops: string[] = []; let fill = "";
  const pen: Pen = { get fillStyle() { return fill; }, set fillStyle(v) { fill = String(v); }, fillRect: (x, y, ww, hh) => { ops.push(`${fill}@${x},${y},${ww},${hh}`); } };
  draw(pen, t, w, h);
  return ops;
};

test("attract mode: every screen belongs to a real machine and fits on its cabinet", () => {
  assert.deepEqual(ATTRACT.map((a) => a.id), ["mines", "moon", "penguin", "fighter", "deco-d", "kiosk", "sportsbook"]);
  for (const a of ATTRACT) {
    const m = MACHINES.find((q) => q.id === a.id)!;
    assert.ok(m, a.id);
    assert.ok(a.ox >= 0 && a.oy >= 0 && a.ox + a.w <= m.w && a.oy + a.h <= m.h, `${a.id} sits inside its cabinet`);
  }
});

test("attract mode: every screen is alive: it paints something, stays in bounds, and looks different a moment later", () => {
  for (const a of ATTRACT) {
    const frames = [0, 0.37, 0.8, 1.3, 2.1, 3.4].map((t) => record(a.draw, t, a.w, a.h));
    for (const ops of frames) {
      assert.ok(ops.length > 5, `${a.id} paints a picture`);
      for (const o of ops) { const [, x, y, w, h] = /@(-?\d+),(-?\d+),(-?\d+),(-?\d+)/.exec(o)!.map(Number); assert.ok(x >= -2 && y >= -2 && x + w <= a.w + 2 && y + h <= a.h + 2, `${a.id} stays on its screen: ${o}`); }
    }
    assert.ok(new Set(frames.map((f) => f.join("|"))).size >= 4, `${a.id} keeps moving`);
  }
});
