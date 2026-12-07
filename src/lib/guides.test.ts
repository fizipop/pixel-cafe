import assert from "node:assert/strict";
import { test } from "node:test";
import { GUIDES, Guides, type Storage } from "./guides.ts";

const mem = (): Storage & { m: Map<string, string> } => { const m = new Map<string, string>(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }; };

test("guides: every feature has at least one step, with real text", () => {
  for (const [id, g] of Object.entries(GUIDES)) { assert.ok(g.steps.length >= 1, id); for (const s of g.steps) assert.ok(s.text.length > 10); }
  for (const id of ["intro", "myroom", "exchange", "vials", "bowling", "boxing"]) assert.ok(id in GUIDES, id);
});

test("guides: steps advance, finishing marks it seen, and it never shows twice", () => {
  const st = mem(), g = new Guides(st);
  assert.equal(g.request("bowling"), true);
  assert.equal(g.current?.step, 0);
  g.next(); g.next(); assert.equal(g.current?.step, 2);
  g.back(); assert.equal(g.current?.step, 1);
  g.next(); g.next(); // past the last step: done
  assert.equal(g.current, null);
  assert.equal(g.request("bowling"), false, "already seen");
  assert.equal(new Guides(st).request("bowling"), false, "and remembered across visits");
});

test("guides: skipping counts as seen; another guide never interrupts the one on screen", () => {
  const g = new Guides(mem());
  assert.equal(g.request("intro"), true);
  assert.equal(g.request("vials"), false, "busy");
  g.finish(); // skip
  assert.equal(g.request("intro"), false);
  assert.equal(g.request("vials"), true, "the vial guide is still unseen");
});

test("guides: each feature is tracked on its own, the intro per player name, and reset brings them back", () => {
  const st = mem(), g = new Guides(st);
  g.request("intro", "intro.ann"); g.finish();
  assert.equal(g.request("intro", "intro.bob"), true, "a different player still gets the intro");
  g.finish();
  assert.equal(g.request("intro", "intro.ann"), false);
  g.reset(); assert.equal(g.request("intro", "intro.ann"), true);
});

test("guides: subscribers hear every change", () => {
  const g = new Guides(mem()); let n = 0; const off = g.subscribe(() => n++);
  g.request("exchange"); g.finish(); off(); g.request("vials");
  assert.equal(n, 2);
});
