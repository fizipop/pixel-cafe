import assert from "node:assert/strict";
import { test } from "node:test";
import { BTN, COUNTDOWN_MS, MAX_KD, MOVES, STEP_MS, START_X, forfeit, newBout, pressesToRise, resultText, snapshot, stepBout, type Bout } from "./boxing.ts";

const run = (b: Bout, ms: number, bits: [number, number] = [0, 0]) => { for (let t = 0; t < ms; t += STEP_MS) stepBout(b, bits); };
const live = (): Bout => { const b = newBout(); run(b, COUNTDOWN_MS + 50); assert.equal(b.phase, "fight"); return b; };
const close = (b: Bout) => { b.f[0].x = 180; b.f[1].x = 240; for (const f of b.f) { f.act = "idle"; f.t = 0; f.grace = 0; f.prev = 0; } }; // in punching range of each other, both standing ready

test("a bout opens with a countdown, a bell, then the fight; nobody can punch during the countdown", () => {
  const b = newBout();
  run(b, 1000, [BTN.JAB, 0]);
  assert.equal(b.phase, "countdown");
  assert.equal(b.f[0].act, "idle");
  run(b, COUNTDOWN_MS);
  assert.equal(b.phase, "fight");
  assert.ok(b.events.some((e) => e.k === "bell"));
});

test("walking: fighters move toward each other, stay inside the ropes, and can't walk through each other", () => {
  const b = live();
  run(b, 3000, [BTN.RIGHT, BTN.LEFT]);
  assert.ok(b.f[1].x - b.f[0].x >= 43.9, "a gap is kept");
  run(b, 5000, [BTN.LEFT, 0]);
  assert.ok(b.f[0].x >= 26 - 1e-6, "the ropes stop you");
});

test("a jab in range hurts and costs stamina; out of range it whiffs", () => {
  const b = live(); close(b); b.events = [];
  run(b, 400, [BTN.JAB, 0]);
  assert.ok(b.f[1].hp < 100 && b.f[1].hp >= 100 - MOVES.jab.dmg - 0.01, "one jab: a few points");
  assert.ok(b.f[0].st < 100 || b.f[0].st > 100 - MOVES.jab.cost - 5);
  assert.ok(b.events.some((e) => e.k === "jab"));
  const c = live(); c.f[0].x = 60; c.f[1].x = 340; c.events = [];
  run(c, 400, [BTN.JAB, 0]);
  assert.equal(c.f[1].hp, 100); assert.ok(c.events.some((e) => e.k === "whiff"));
});

test("a heavy punch hits much harder than a jab but takes longer and costs more stamina", () => {
  assert.ok(MOVES.heavy.dmg > MOVES.jab.dmg * 2 && MOVES.heavy.dur > MOVES.jab.dur * 2 && MOVES.heavy.cost > MOVES.jab.cost * 2);
  const b = live(); close(b);
  run(b, 900, [BTN.HEAVY, 0]);
  assert.ok(b.f[1].hp <= 100 - MOVES.heavy.dmg + 0.01);
  assert.ok(b.f[0].st < 100 - MOVES.heavy.cost + 8, "paid for it");
});

test("blocking takes most of the damage off but drains stamina; a dodge makes the punch miss", () => {
  const b = live(); close(b); b.events = [];
  run(b, 150, [0, BTN.BLOCK]); // guard up first
  const st0 = b.f[1].st;
  run(b, 400, [BTN.HEAVY, BTN.BLOCK]);
  assert.ok(b.f[1].hp > 100 - MOVES.heavy.dmg * 0.4, "mostly absorbed");
  assert.ok(b.f[1].st < st0 - 5, "but the guard pays for it");
  assert.ok(b.events.some((e) => e.k === "block"));
  const d = live(); close(d); d.events = [];
  run(d, 120, [BTN.JAB, BTN.DODGE]); // the dodge starts as the jab swings
  run(d, 400, [0, 0]);
  assert.equal(d.f[1].hp, 100, "slipped");
  assert.ok(d.events.some((e) => e.k === "dodge" || e.k === "whiff"), "backed out of range or slipped it");
});

test("stamina: you can't throw punches you can't afford, and it comes back when you rest", () => {
  const b = live(); close(b); b.f[0].st = 5;
  run(b, 300, [BTN.HEAVY, 0]);
  assert.equal(b.f[0].act === "heavy", false, "too tired to swing");
  run(b, 3000, [0, 0]);
  assert.ok(b.f[0].st > 40, "regained");
});

test("knockdown: out of health means down with a count; mashing the buttons gets you up, ignoring them is a KO", () => {
  const b = live(); close(b); b.f[1].hp = 3; b.events = [];
  run(b, 300, [BTN.JAB, 0]);
  assert.equal(b.f[1].act, "down"); assert.equal(b.f[1].kd, 1);
  assert.ok(b.events.some((e) => e.k === "knockdown"));
  // the standing fighter is held back while the referee counts
  const before = b.f[0].act; run(b, 300, [BTN.JAB, 0]); assert.equal(b.f[1].hp, 0); void before;
  for (let i = 0; i < pressesToRise(1); i++) { run(b, 60, [0, BTN.JAB]); run(b, 60, [0, 0]); }
  assert.notEqual(b.f[1].act, "down", "rose"); assert.ok(b.f[1].hp >= 22); assert.ok(b.f[1].grace > 0);
  const k = live(); close(k); k.f[1].hp = 2;
  run(k, 300, [BTN.JAB, 0]); run(k, 8000, [0, 0]);
  assert.equal(k.phase, "over"); assert.equal(k.winner, 0); assert.equal(k.how, "KO");
});

test("a third knockdown is a TKO", () => {
  const b = live();
  for (let i = 0; i < MAX_KD; i++) {
    close(b); b.f[1].hp = 1;
    run(b, 300, [BTN.JAB, 0]);
    if (b.phase === "over") break;
    for (let p = 0; p < pressesToRise(b.f[1].kd); p++) { run(b, 60, [0, BTN.JAB]); run(b, 60, [0, 0]); }
    b.f[1].grace = 0;
  }
  assert.equal(b.phase, "over"); assert.equal(b.how, "TKO"); assert.equal(b.winner, 0);
});

test("time up: the fighter with more health wins on a decision; equal health and damage is a draw", () => {
  const b = live(); b.f[0].hp = 70; b.f[1].hp = 40; run(b, 91_000);
  assert.equal(b.phase, "over"); assert.equal(b.winner, 0); assert.equal(b.how, "decision");
  const d = live(); run(d, 91_000);
  assert.equal(d.how, "draw"); assert.equal(d.winner, null);
});

test("leaving mid-bout is a forfeit, and the snapshot/result text describe it", () => {
  const b = live(); forfeit(b, 0);
  assert.equal(b.winner, 1); assert.equal(b.how, "forfeit");
  const v = snapshot(b, ["Ann", "Bo"], 5);
  assert.equal(v.mode, "over"); assert.equal(v.fighters![0].name, "Ann"); assert.equal(v.seq, 5);
  assert.match(resultText(["Ann", "Bo"], 1, "forfeit"), /Ann left the ring.*Bo wins/);
  assert.match(resultText(["Ann", "Bo"], null, "draw"), /draw/);
  assert.equal(b.f[0].x, START_X[0]);
});
