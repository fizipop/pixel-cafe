import assert from "node:assert/strict";
import { test } from "node:test";
import { FLOORS_BOTTOM_UP } from "../shared/floors.ts";
import { FLOOR_BLURB, KNOWLEDGE, QUICK_SEARCHES, googleUrl, headcountLabel, pctText, pnlText, quickQty, searchKnowledge } from "./phoneApps.ts";

test("google: every quick chip lands on its own card first", () => {
  assert.equal(searchKnowledge("Pixel Cafe tips")[0].id, "tips");
  assert.equal(searchKnowledge("Drink recipes")[0].id, "drinks");
  assert.equal(searchKnowledge("Bean guide")[0].id, "beans");
  assert.equal(searchKnowledge("Shortcuts")[0].id, "shortcuts");
  for (const chip of QUICK_SEARCHES) assert.ok(searchKnowledge(chip).length > 0, chip);
});

test("google: the questions the brief names each have an instant answer", () => {
  const top = (q: string) => searchKnowledge(q)[0]?.id;
  assert.equal(top("how do i earn beans"), "beans");
  assert.equal(top("floor directory"), "floors");
  assert.equal(top("my room decorate"), "myroom");
  assert.equal(top("arcade caps"), "arcade");
  assert.equal(top("pixelgram stories"), "pixelgram");
  assert.equal(top("stonks"), "stonks");
  assert.equal(top("keyboard shortcuts"), "shortcuts");
});

test("google: blank and nonsense searches show nothing (the screen then offers Open on Google), and length is capped", () => {
  assert.deepEqual(searchKnowledge("   "), []);
  assert.deepEqual(searchKnowledge("zzzqqq xyzzy"), []);
  assert.doesNotThrow(() => searchKnowledge("beans ".repeat(500)));
});

test("google: the web link is a plain google.com search, encoded, capped, never a frame", () => {
  assert.equal(googleUrl("pixel cafe"), "https://www.google.com/search?q=pixel%20cafe");
  assert.equal(googleUrl("a&b=c#d"), "https://www.google.com/search?q=a%26b%3Dc%23d", "nothing can break out of the query");
  assert.equal(googleUrl("   "), "https://www.google.com/");
  assert.ok(googleUrl("x".repeat(1000)).length < 260);
  assert.ok(googleUrl("javascript:alert(1)").startsWith("https://www.google.com/search?q="));
});

test("google: the floor card lists every floor you can ride to, and every floor has a description", () => {
  const card = KNOWLEDGE.find((k) => k.id === "floors")!;
  for (const f of FLOORS_BOTTOM_UP) { assert.ok(FLOOR_BLURB[f].length > 5); assert.ok(card.lines.some((l) => l.includes(FLOOR_BLURB[f])), `floor ${f} listed`); }
});

test("stonks: quick buy sends 1, 5 or as many as your Beans cover; quick sell never sells more than you hold", () => {
  const ctx = { price: 12.5, beans: 100, held: 3 };
  assert.equal(quickQty(1, "buy", ctx), 1);
  assert.equal(quickQty(5, "buy", ctx), 5);
  assert.equal(quickQty("max", "buy", ctx), 8, "100 / 12.5");
  assert.equal(quickQty(5, "buy", { ...ctx, beans: 30 }), 2, "can't ask for more than you can pay for");
  assert.equal(quickQty(1, "buy", { ...ctx, beans: 5 }), 0, "too poor for even one: the button is off");
  assert.equal(quickQty(1, "sell", ctx), 1);
  assert.equal(quickQty(5, "sell", ctx), 3, "only what you hold");
  assert.equal(quickQty("max", "sell", ctx), 3);
  assert.equal(quickQty("max", "sell", { ...ctx, held: 0 }), 0);
});

test("stonks: bad numbers never produce a bad order", () => {
  for (const price of [0, -1, NaN, Infinity]) assert.equal(quickQty("max", "buy", { price, beans: 100, held: 1 }), 0);
  assert.equal(quickQty("max", "buy", { price: 2, beans: -50, held: 0 }), 0);
  assert.equal(quickQty("max", "buy", { price: 2, beans: NaN, held: 0 }), 0);
  assert.equal(quickQty(5, "sell", { price: 2, beans: 0, held: 2.9 }), 2);
});

test("stonks: percent and P&L text", () => {
  assert.equal(pctText(1.234), "+1.23%"); assert.equal(pctText(-0.4), "-0.40%"); assert.equal(pctText(0), "0.00%");
  assert.equal(pnlText(1234.4), "+1,234"); assert.equal(pnlText(-50), "-50");
});

test("floor map: headcounts are numbers only", () => {
  assert.equal(headcountLabel(0), "Empty"); assert.equal(headcountLabel(1), "1 guest here"); assert.equal(headcountLabel(3), "3 guests here");
  assert.equal(headcountLabel(-4), "Empty"); assert.equal(headcountLabel(NaN), "Empty");
});
