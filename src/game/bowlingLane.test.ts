import assert from "node:assert/strict";
import { test } from "node:test";
import { ALL_PINS, SPIN_HOOK, isSplit, rollBall } from "../shared/bowling.ts";
import { CW, HALF, MID, ballX, kindOf, previewEnd, timeline } from "./bowlingLaneArt.ts";

const bit = (...ids: number[]) => ids.reduce((m, i) => m | (1 << i), 0);
const rng = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

test("splits: head pin down and the leave is in separate groups", () => {
  assert.equal(isSplit(ALL_PINS), false);
  assert.equal(isSplit(bit(6, 9)), true, "the 7-10");
  assert.equal(isSplit(bit(1, 2)), false, "adjacent pins with the head pin up are no split");
  assert.equal(isSplit(bit(3, 6)), false, "touching pins are not a split");
  assert.equal(isSplit(bit(3, 5)), true);
  assert.equal(isSplit(bit(9)), false, "a single pin");
});
test("spin curves the ball toward that side, and zero spin changes nothing", () => {
  const avg = (spin: number) => { const r = rng(5); let t = 0; for (let i = 0; i < 2000; i++) t += rollBall(ALL_PINS, 0, 0.8, r, spin).x; return t / 2000; };
  assert.ok(avg(1) > avg(0) + SPIN_HOOK * 0.8 && avg(-1) < avg(0) - SPIN_HOOK * 0.8);
  assert.deepEqual(rollBall(ALL_PINS, 0.1, 0.8, rng(9)).knocked, rollBall(ALL_PINS, 0.1, 0.8, rng(9), 0).knocked);
});
test("the ball path starts on the aim line and ends where the roll ended, hooking late", () => {
  const end = previewEnd(0.1, 0.8);
  assert.ok(Math.abs(ballX(1, 0.1, 0.8, end) - end) < 1e-9);
  const straight = ballX(0.5, 0.1, 0, MID + 0.1 * HALF);
  assert.ok(Math.abs(ballX(0.5, 0.1, 0.8, end) - straight) < 0.3 * HALF, "most of the hook happens late");
  for (let q = 0; q <= 1; q += 0.1) assert.ok(ballX(q, 0, 1, previewEnd(0, 1)) < CW);
});
test("timeline: roll, fall, pause, sweep, then a rack (longer) or a set-down", () => {
  const res = { roll: { delays: [0, 120], gutter: false, count: 2, knocked: [0, 1], x: 0 }, strike: false, spare: false, split: false } as never;
  const a = timeline({ res, reset: false }), b = timeline({ res, reset: true });
  assert.ok(a.fallEnd > 1300 && a.sweepStart > a.fallEnd && a.sweepEnd > a.sweepStart && b.end > a.end);
  assert.equal(kindOf({ roll: { gutter: true, count: 0 }, strike: false, spare: false, split: false } as never), "gutter");
  assert.equal(kindOf({ roll: { gutter: false, count: 8 }, strike: false, spare: false, split: true } as never), "split");
});
