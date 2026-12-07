import assert from "node:assert/strict";
import { test } from "node:test";
import { BTN, MAX_HP, newBout, stepBout, STEP_MS, type Bout } from "./boxing.ts";
import { BOT_LEVELS, botBits, newBrain, type BotLevel } from "./boxingBot.ts";

/** Bot (blue) against a human-ish dummy (red) who just stands and jabs now and then. */
function spar(level: BotLevel, seed: number, ms = 60_000, dummy: (t: number) => number = () => 0) {
  const b: Bout = newBout(), brain = newBrain(level, seed);
  let hurtDealt = 0, t = 0;
  while (b.phase !== "over" && t < ms) {
    const bits = botBits(b, 1, brain, STEP_MS);
    stepBout(b, [dummy(t), bits], STEP_MS);
    t += STEP_MS;
  }
  hurtDealt = b.f[1].dealt;
  return { b, dealt: hurtDealt, t };
}

test("bots: every level walks up and lands punches on a passive target", () => {
  for (const lv of BOT_LEVELS) { const r = spar(lv, 3, 20_000); assert.ok(r.dealt > 0, `${lv} landed something`); }
});

test("bots: higher levels hurt more than the rookie", () => {
  const avg = (lv: BotLevel) => { let s = 0; for (let i = 1; i <= 6; i++) s += spar(lv, i * 11, 25_000).dealt; return s / 6; };
  assert.ok(avg("champ") > avg("rookie"), "champ out-damages rookie");
});

test("bots: a champ defends: against a steady jabber it blocks or dodges a share of swings", () => {
  const jabber = (t: number) => (Math.floor(t / 400) % 2 === 0 ? BTN.JAB : 0) | BTN.RIGHT;
  let defended = 0, rookieDef = 0;
  for (let i = 1; i <= 5; i++) {
    for (const lv of ["champ", "rookie"] as const) {
      const b = newBout(), br = newBrain(lv, i * 5);
      for (let t = 0; t < 30_000 && b.phase !== "over"; t += STEP_MS) {
        stepBout(b, [jabber(t), botBits(b, 1, br, STEP_MS)], STEP_MS);
        for (const e of b.events) if (e.side === 1 && (e.k === "block" || e.k === "dodge")) { if (lv === "champ") defended++; else rookieDef++; }
        b.events = [];
      }
    }
  }
  assert.ok(defended > rookieDef, `champ ${defended} vs rookie ${rookieDef}`);
});

test("bots: a bot on the canvas mashes to get back up, and a full bout always ends fairly", () => {
  for (const lv of BOT_LEVELS) {
    const r = spar(lv, 9, 120_000, (t) => (Math.floor(t / 300) % 2 === 0 ? BTN.HEAVY : 0) | BTN.RIGHT);
    assert.equal(r.b.phase, "over", `${lv} bout finished`);
    assert.ok(r.b.f[0].hp <= MAX_HP && r.b.f[1].hp >= 0);
  }
});
