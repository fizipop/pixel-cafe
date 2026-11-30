// The bet number box: typing a new number must replace the old one (no stuck leading 5), and there is no maximum but your balance.
import test from "node:test";
import assert from "node:assert/strict";
import { BEANS_MAX, MAX_BET, MIN_BET, validBet } from "../shared/arcade.ts";
import { QUICK_CHIPS, betFromText, commitBet, halfBet, maxBet, parseBeanAmount, sanitizeBetText } from "../shared/betInput.ts";

/** The same logic the BetPicker component runs, as a tiny state machine: focus, type, blur. */
function box(initial: number, balance: number) {
  let value = initial, editing: string | null = null;
  return {
    get shown() { return editing ?? String(value); },
    get value() { return value; },
    focus() { editing = String(value); },
    type(raw: string) { const t = sanitizeBetText(raw); editing = t; const n = betFromText(t); if (n !== null) value = n; },
    blur() { const v = commitBet(editing ?? "", value, balance); editing = null; value = v; },
  };
}

test("typing 200 or 2500 replaces the old number: the box can be empty on the way, nothing snaps to 5", () => {
  for (const [start, typed] of [[10, "200"], [10, "2500"], [500, "200"], [5, "5200"], [100, "1"]] as const) {
    const b = box(start, 1_000_000);
    b.focus();
    let acc = "";
    b.type(""); // select-all + backspace
    assert.equal(b.shown, "", "the box is allowed to be empty while you type");
    assert.equal(b.value, start, "and the bet stays at the last good number meanwhile");
    for (const ch of typed) { acc += ch; b.type(acc); assert.equal(b.shown, acc, `shows exactly what you typed (${acc})`); }
    b.blur();
    assert.equal(b.value, Number(typed));
    assert.equal(b.shown, typed);
  }
});

test("deleting digit by digit works from either end, with no minimum snapping in the middle of an edit", () => {
  const b = box(2500, 1e9);
  b.focus();
  for (const t of ["250", "25", "2", ""]) { b.type(t); assert.equal(b.shown, t); }
  b.type("7"); b.type("75"); b.blur();
  assert.equal(b.value, 75);
  // the old bug: clearing a 10 produced 1 then 5, so typing 200 gave 5200 / 500
  const old = box(10, 1000); old.focus(); old.type("1"); old.type("");
  old.type("2"); old.type("20"); old.type("200"); old.blur();
  assert.equal(old.value, 200);
});

test("leaving the box settles the bet: an empty box restores your last bet, zero is not a bet, too much comes down to your balance", () => {
  const e = box(50, 1000); e.focus(); e.type(""); e.blur();
  assert.equal(e.value, 50); assert.equal(e.shown, "50");
  const z = box(50, 1000); z.focus(); z.type("0"); z.blur(); assert.equal(z.value, 50);
  const z2 = box(50, 1000); z2.focus(); z2.type("000"); assert.equal(z2.shown, "0"); z2.blur(); assert.equal(z2.value, 50);
  const big = box(10, 800); big.focus(); big.type("99999"); big.blur();
  assert.equal(big.value, 800, "you can't bet more than you have");
  const broke = box(10, 0); broke.focus(); broke.type("500"); broke.blur();
  assert.equal(broke.value, 500, "with nothing to bet with, the box doesn't invent a number for you (the server refuses)");
  const one = box(10, 1000); one.focus(); one.type("1"); one.blur(); assert.equal(one.value, MIN_BET);
});

test("only digits get in: letters, signs, spaces and leading zeros are dropped, and a huge paste stops at the wallet ceiling", () => {
  assert.equal(sanitizeBetText("abc12x3"), "123");
  assert.equal(sanitizeBetText("-5"), "5");
  assert.equal(sanitizeBetText("1 000"), "1000");
  assert.equal(sanitizeBetText("0042"), "42");
  assert.equal(sanitizeBetText("00"), "0");
  assert.equal(sanitizeBetText("1.5"), "15");
  assert.equal(sanitizeBetText(""), "");
  const huge = sanitizeBetText("9".repeat(40));
  assert.ok(huge.length <= String(BEANS_MAX).length);
  assert.equal(betFromText(huge), BEANS_MAX);
  assert.equal(betFromText(""), null); assert.equal(betFromText("0"), null); assert.equal(betFromText("1"), 1);
});

test("there is no 500 cap: any whole number from 1 up to the wallet ceiling is a valid bet", () => {
  assert.equal(MIN_BET, 1);
  assert.equal(MAX_BET, BEANS_MAX);
  for (const ok of [1, 5, 500, 501, 2500, 50_000, 1_000_000, BEANS_MAX]) assert.ok(validBet(ok), String(ok));
  for (const bad of [0, -1, 1.5, BEANS_MAX + 1, Number.MAX_SAFE_INTEGER, 1e300, NaN, "5", null]) assert.ok(!validBet(bad), String(bad));
});

test("quick-bet chips: 10, 50, 100, 500, 1K, 5K, half, and MAX", () => {
  assert.deepEqual(QUICK_CHIPS.map((c) => c.label), ["10", "50", "100", "500", "1K", "5K"]);
  assert.deepEqual(QUICK_CHIPS.map((c) => c.amount), [10, 50, 100, 500, 1000, 5000]);
  assert.equal(halfBet(200), 100); assert.equal(halfBet(7), 3); assert.equal(halfBet(1), 1);
  assert.equal(maxBet(12345), 12345); assert.equal(maxBet(0), 1); assert.equal(maxBet(BEANS_MAX * 5), BEANS_MAX);
});

test("test-command amounts: plain numbers and k / m suffixes", () => {
  assert.equal(parseBeanAmount("50000"), 50000);
  assert.equal(parseBeanAmount("50k"), 50000);
  assert.equal(parseBeanAmount("2.5M"), 2_500_000);
  assert.equal(parseBeanAmount(" 10 "), 10);
  for (const bad of ["", "abc", "-5", "1e9", "10x", "0x10", "1,000", "5 000"]) assert.equal(parseBeanAmount(bad), null, bad);
});
