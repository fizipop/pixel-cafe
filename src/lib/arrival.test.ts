import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ARRIVAL_KEY, ARRIVAL_MS, BEAT1_MS, CAFE_DOOR_X, DOOR_L, DOOR_R, DOORWAY_Y, PLATFORM_Y, TRAIN_STOP_X, TRAIN_W, armArrival, arrivalFrame, takeArrival, type ArrivalStore,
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

test("arrival timeline: about 4.5s in two beats (boarding ~1.8s, then the cafe stop ~2.7s)", () => {
  assert.equal(ARRIVAL_MS, 4500);
  assert.equal(BEAT1_MS, 1800);
  assert.equal(arrivalFrame(0).scene, "depart");
  assert.equal(arrivalFrame(BEAT1_MS - 1).phase, "boarding");
  assert.equal(arrivalFrame(ARRIVAL_MS - BEAT1_MS + 1).scene, "cafe");
});

test("beat 1: the character walks up on the platform, the doors are open, they step in and the doors close", () => {
  const start = arrivalFrame(0);
  assert.ok(start.char.visible && start.char.x < 0 && start.char.y === PLATFORM_Y, "starts on the foreground platform, off the left edge");
  assert.equal(start.doors, 1, "the sliding doors are open as they arrive");
  assert.equal(start.trainX, TRAIN_STOP_X);
  const atDoor = arrivalFrame(900);
  assert.equal(atDoor.char.x, TRAIN_STOP_X + DOOR_L);
  const stepping = arrivalFrame(1100);
  assert.ok(stepping.char.y < PLATFORM_Y && stepping.char.y > DOORWAY_Y, "stepping up into the doorway");
  const inside = arrivalFrame(1400);
  assert.equal(inside.char.visible, false, "on board");
  assert.equal(arrivalFrame(1700).doors, 0, "doors shut with them inside");
});

test("beat 2: a black wipe, then the train glides in from the left and brakes at the cafe stop", () => {
  let maxCover = 0;
  for (let t = 1700; t <= 2500; t += 25) maxCover = Math.max(maxCover, arrivalFrame(t).cover);
  assert.equal(maxCover, 1, "the scene change is hidden behind a full wipe");
  assert.equal(arrivalFrame(2050).scene, "cafe");
  const glide = arrivalFrame(2300);
  assert.ok(glide.trainX < 0 - 20 && glide.trainX < TRAIN_STOP_X, "still arriving from off-screen left");
  let last = -Infinity, speed = Infinity;
  for (let t = 2150; t <= 3250; t += 50) { const x = arrivalFrame(t).trainX, dx = x - last; if (last > -Infinity) { assert.ok(dx >= 0); assert.ok(dx <= speed + 1e-9, "only ever slows down: it brakes smoothly"); speed = dx; } last = x; }
  assert.equal(arrivalFrame(3300).trainX, TRAIN_STOP_X);
  assert.equal(arrivalFrame(3300).doors < 1, true);
  assert.equal(arrivalFrame(3600).doors, 1, "doors slide open once it has stopped");
});

test("beat 2: the character steps off the right-hand door, crosses the platform and enters the cafe door", () => {
  assert.equal(arrivalFrame(3400).char.visible, false, "nobody steps out until the doors are open");
  const out = arrivalFrame(3650);
  assert.ok(out.char.visible && out.char.x === TRAIN_STOP_X + DOOR_R && out.char.y < PLATFORM_Y && out.char.y >= DOORWAY_Y);
  const walking = arrivalFrame(4050);
  assert.ok(walking.char.x > TRAIN_STOP_X + DOOR_R && walking.char.x < CAFE_DOOR_X);
  const inside = arrivalFrame(4400);
  assert.equal(inside.char.visible, false);
  assert.equal(inside.char.x, CAFE_DOOR_X);
  assert.ok(CAFE_DOOR_X > TRAIN_STOP_X + TRAIN_W, "the cafe entrance is past the nose of the stopped train");
  assert.equal(arrivalFrame(ARRIVAL_MS).phase, "done");
  assert.equal(arrivalFrame(ARRIVAL_MS).opacity, 0);
});

test("arrival timeline: never leaves its ranges, and out-of-range times are clamped", () => {
  for (let t = 0; t <= ARRIVAL_MS; t += 20) {
    const f = arrivalFrame(t);
    assert.ok(f.doors >= 0 && f.doors <= 1 && f.cover >= 0 && f.cover <= 1 && f.opacity >= 0 && f.opacity <= 1);
  }
  assert.equal(arrivalFrame(-500).phase, "boarding");
  assert.equal(arrivalFrame(99999).phase, "done");
});
