import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ARRIVAL_KEY, ARRIVAL_MS, CAFE_DOOR_X, CAFE_LEFT, TRAIN_DOOR_X, armArrival, arrivalFrame, takeArrival, type ArrivalStore,
} from "./arrival.ts";

const memStore = (): ArrivalStore & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
};

test("arrival flag: plays exactly once after the studio arms it, never on a plain load", () => {
  const s = memStore();
  assert.equal(takeArrival(false, s), false, "a reload or a returning login has no flag");
  armArrival(s);
  assert.equal(s.data.get(ARRIVAL_KEY), "1");
  assert.equal(takeArrival(false, s), true);
  assert.equal(takeArrival(false, s), false, "taking it clears it: a reload does not replay the cutscene");
});

test("arrival flag: reduced-motion players skip it, and the flag is still cleared", () => {
  const s = memStore();
  armArrival(s);
  assert.equal(takeArrival(true, s), false);
  assert.equal(s.data.size, 0);
});

test("arrival flag: blocked or missing storage never throws", () => {
  const broken: ArrivalStore = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => { throw new Error("blocked"); } };
  assert.doesNotThrow(() => armArrival(broken));
  assert.equal(takeArrival(false, broken), false);
  assert.doesNotThrow(() => armArrival(null));
  assert.equal(takeArrival(false, null), false);
});

test("arrival timeline: ~3-4 seconds, boards, rides, pulls up, doors open, walks into the cafe", () => {
  assert.ok(ARRIVAL_MS >= 3000 && ARRIVAL_MS <= 4000);
  const start = arrivalFrame(0);
  assert.equal(start.phase, "boarding");
  assert.equal(start.char.mode, "walking");
  assert.ok(start.char.x < 0, "starts off the left edge of the platform");
  assert.ok(start.cafeLeft > 500, "the cafe is far down the line at first");

  const boarded = arrivalFrame(750);
  assert.deepEqual(boarded.char, { mode: "seated", x: TRAIN_DOOR_X });

  const riding = arrivalFrame(1800);
  assert.equal(riding.phase, "riding");
  assert.equal(riding.doors, 0, "doors are shut while the train moves");
  assert.equal(riding.char.mode, "seated");
  assert.ok(riding.scroll > 0 && riding.cafeLeft < start.cafeLeft);

  const stopped = arrivalFrame(2800);
  assert.equal(stopped.cafeLeft, CAFE_LEFT, "pulled up outside the cafe");
  assert.equal(arrivalFrame(3000).doors, 1);

  const stepping = arrivalFrame(3300);
  assert.equal(stepping.phase, "stepping-off");
  assert.equal(stepping.char.mode, "walking");
  assert.ok(stepping.char.x > TRAIN_DOOR_X && stepping.char.x < CAFE_DOOR_X);

  const inside = arrivalFrame(3640);
  assert.deepEqual(inside.char, { mode: "gone", x: CAFE_DOOR_X });
  assert.equal(inside.opacity, 1);
  const end = arrivalFrame(ARRIVAL_MS);
  assert.equal(end.phase, "done");
  assert.equal(end.opacity, 0);
});

test("arrival timeline: scenery only moves forward, the character never walks backwards, and out-of-range times are clamped", () => {
  let scroll = -1, x = -Infinity, op = 2;
  for (let t = 0; t <= ARRIVAL_MS; t += 25) {
    const f = arrivalFrame(t);
    assert.ok(f.scroll >= scroll); scroll = f.scroll;
    assert.ok(f.opacity <= op); op = f.opacity;
    if (f.char.mode === "walking") { assert.ok(f.char.x >= x - 1e-9 || x > TRAIN_DOOR_X); x = f.char.x; }
    assert.ok(f.doors >= 0 && f.doors <= 1);
  }
  assert.equal(arrivalFrame(-500).phase, "boarding");
  assert.equal(arrivalFrame(99999).phase, "done");
});
