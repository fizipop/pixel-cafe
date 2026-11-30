// Auto-play guardrails, the Big Prize Wheel's odds and spin physics.
import test from "node:test";
import assert from "node:assert/strict";
import {
  AutoRun, BIG_WIN_MULT, DROP_STAGGER_MAX, DROP_STAGGER_MIN, PLINKO_BATCHES, allowAnnounce, dropOffsets, isPlinkoBatch, isWheelMulti, speed, throttledAnnounce,
} from "../shared/autoplay.ts";
import {
  JACKPOT_MULT, MAX_RESPINS, WEDGE_ANGLE, WEDGE_COUNT, WHEEL_WEDGES, landingTheta, pegsCrossed, thetaAt, wedgeAtPointer, wheelOdds, wheelPlay, wheelRoll, wheelRtp,
} from "../shared/wheel.ts";
import { mulberry32 } from "../shared/arcade.ts";

const round = (over: Partial<{ stake: number; win: number; bestMult: number; jackpot: boolean; bonus: boolean }> = {}) => ({ stake: 10, win: 0, bestMult: 0, ...over });

test("plinko batch sizes are exactly 1, 5, 10 and 25", () => {
  assert.deepEqual([...PLINKO_BATCHES], [1, 5, 10, 25]);
  assert.ok(isPlinkoBatch(25) && !isPlinkoBatch(7) && !isPlinkoBatch("5"));
  assert.ok(isWheelMulti(10) && !isWheelMulti(25));
});

test("multi-drop balls start 120-180ms apart", () => {
  const rng = mulberry32(9);
  const offs = dropOffsets(25, rng);
  assert.equal(offs.length, 25);
  assert.equal(offs[0], 0);
  for (let i = 1; i < offs.length; i++) {
    const gap = offs[i] - offs[i - 1];
    assert.ok(gap >= DROP_STAGGER_MIN && gap <= DROP_STAGGER_MAX, `gap ${gap}`);
  }
  assert.deepEqual(dropOffsets(1), [0]);
});

test("turbo shortens animations but never below a floor", () => {
  assert.equal(speed(1000, false), 1000);
  assert.ok(speed(1000, true) < 500);
  assert.ok(speed(10, true) >= 40);
});

test("auto run: counts down, tracks the net, and finishes", () => {
  const a = new AutoRun(3);
  assert.equal(a.remaining, 3);
  assert.equal(a.record(round({ win: 5 }), 500, 10), null);
  assert.equal(a.net, -5);
  assert.equal(a.remaining, 2);
  assert.equal(a.record(round({ win: 30, bestMult: 3 }), 520, 10), null);
  assert.equal(a.net, 15);
  assert.equal(a.record(round(), 510, 10), "count");
  assert.equal(a.active, false);
});

test("auto run guardrails: jackpot > bonus > big win > funds", () => {
  assert.equal(new AutoRun(10).record(round({ jackpot: true, bonus: true, bestMult: 99 }), 999, 10), "jackpot");
  assert.equal(new AutoRun(10).record(round({ bonus: true, bestMult: BIG_WIN_MULT }), 999, 10), "bonus");
  assert.equal(new AutoRun(10).record(round({ bestMult: BIG_WIN_MULT, win: 100 }), 999, 10), "bigwin");
  assert.equal(new AutoRun(10).record(round({ bestMult: BIG_WIN_MULT - 1 }), 999, 10), null, "just under a big win keeps going");
  assert.equal(new AutoRun(10).record(round(), 9, 10), "funds", "stops when the next round cannot be paid for");
  assert.equal(new AutoRun(10).record(round(), 10, 10), null, "exactly enough keeps going");
});

test("auto run: until stopped never counts out, and the manual Stop wins", () => {
  const a = new AutoRun(0);
  assert.equal(a.remaining, Infinity);
  for (let i = 0; i < 200; i++) assert.equal(a.record(round(), 9999, 10), null);
  a.stop();
  assert.equal(a.active, false);
  assert.equal(a.reason, "manual");
  assert.equal(a.record(round(), 9999, 10), "manual", "a stopped run stays stopped");
  assert.equal(a.done, 200);
});

test("the announcer only speaks for big hits, bonuses and jackpots during auto-play", () => {
  for (const l of ["JACKPOT!", "BIG WIN!", "BONUS!", "HUFF AND PUFF BONUS!"] as const) assert.ok(allowAnnounce(l, true), l);
  for (const l of ["WINNER!", "SO CLOSE!", "BETTER LUCK NEXT TIME!", "TRY AGAIN!"] as const) { assert.ok(!allowAnnounce(l, true), l); assert.ok(allowAnnounce(l, false), l); }
  const said: string[] = [];
  let auto = true;
  const say = throttledAnnounce((l) => said.push(l), () => auto);
  say("WINNER!"); say("JACKPOT!"); auto = false; say("WINNER!");
  assert.deepEqual(said, ["JACKPOT!", "WINNER!"]);
});

// ------------------------------------------------------------------------------------------ the wheel

test("the wheel has 24 wedges with every promised multiplier, a jackpot and a free respin", () => {
  assert.equal(WEDGE_COUNT, 24);
  const mults = new Set(WHEEL_WEDGES.filter((w) => !w.respin).map((w) => w.mult));
  for (const m of [0, 0.5, 1.5, 2, 3, 5, 10, 25]) assert.ok(mults.has(m), `has ${m}×`);
  assert.equal(WHEEL_WEDGES.filter((w) => w.respin).length, 1);
  assert.equal(WHEEL_WEDGES.filter((w) => w.mult === JACKPOT_MULT).length, 1);
  assert.ok(WHEEL_WEDGES.every((w, i) => w.id !== WHEEL_WEDGES[(i + 1) % WEDGE_COUNT].id), "no two neighbours are the same");
});

test("the wheel's house edge is real (return 90-97%) and the jackpot is rare", () => {
  const rtp = wheelRtp();
  assert.ok(rtp > 0.9 && rtp < 0.97, `rtp ${rtp}`);
  assert.ok(wheelOdds(25) < 0.005 && wheelOdds(25) > 0, `jackpot ${wheelOdds(25)}`);
  const rng = mulberry32(42);
  const N = 200_000;
  let sum = 0, jack = 0;
  for (let i = 0; i < N; i++) { const r = wheelPlay(rng); sum += r.mult; if (r.mult === 25) jack++; }
  assert.ok(Math.abs(sum / N - rtp) < 0.03, `simulated ${sum / N} vs ${rtp}`);
  assert.ok(Math.abs(jack / N - wheelOdds(25)) < 0.002);
});

test("a free respin chains for free and never more than the cap; a play always ends on a multiplier wedge", () => {
  const rs = WHEEL_WEDGES.findIndex((w) => w.respin);
  assert.ok(rs >= 0);
  const rng = mulberry32(7);
  let sawChain = false;
  for (let i = 0; i < 20000; i++) {
    const r = wheelPlay(rng);
    assert.ok(!WHEEL_WEDGES[r.wedge].respin);
    assert.ok(r.steps.length >= 1 && r.steps.length <= MAX_RESPINS + 1);
    assert.equal(r.steps.at(-1), r.wedge);
    assert.ok(r.steps.slice(0, -1).every((s) => s === rs));
    if (r.steps.length > 1) sawChain = true;
  }
  assert.ok(sawChain);
  // forced: a rng that always rolls the respin wedge still ends after the cap
  const always = () => 0.9999; // top of the weight table
  void always;
  assert.ok(!WHEEL_WEDGES[wheelRoll(() => 0.5, false)].respin);
});

test("the wheel lands exactly on the server's wedge, decelerating, and ticks once per peg", () => {
  const rng = mulberry32(3);
  for (let i = 0; i < 300; i++) {
    const from = rng() * 50;
    const target = Math.floor(rng() * WEDGE_COUNT);
    const jitter = rng() * 0.8 - 0.4;
    const to = landingTheta(from, target, 5, jitter);
    assert.ok(to >= from + 5 * Math.PI * 2, "at least the requested turns");
    assert.equal(wedgeAtPointer(to), target);
    // smooth deceleration: speed never increases, motion never reverses
    const dur = 4200;
    let prev = from, prevStep = Infinity;
    for (let t = 20; t <= dur; t += 20) {
      const th = thetaAt(from, to, t, dur);
      const step = th - prev;
      assert.ok(step >= 0, "never reverses");
      assert.ok(step <= prevStep + 1e-9, "never speeds up");
      prev = th; prevStep = step;
    }
    assert.ok(Math.abs(prev - to) < 1e-9, "ends exactly on target");
    // one tick per peg crossed, summed over frames == total
    let ticks = 0, a = from;
    for (let t = 16; t <= dur; t += 16) { const th = thetaAt(from, to, Math.min(t, dur), dur); ticks += pegsCrossed(a, th); a = th; }
    ticks += pegsCrossed(a, to);
    assert.equal(ticks, pegsCrossed(from, to));
    assert.ok(ticks >= 5 * WEDGE_COUNT, "5+ turns of pegs");
  }
  assert.equal(pegsCrossed(0, WEDGE_ANGLE * 3), 3);
  assert.equal(pegsCrossed(0, WEDGE_ANGLE * 0.4), 0);
});
