import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseDock, guideParts, plainGuide } from "./guideText.ts";
import { GUIDES } from "./guides.ts";

test("keycaps: [[W]] becomes a key, everything else stays text", () => {
  assert.deepEqual(guideParts("Walk with [[W]][[A]][[S]][[D]] or press [[E]]."), [
    { kind: "text", text: "Walk with " }, { kind: "key", text: "W" }, { kind: "key", text: "A" }, { kind: "key", text: "S" }, { kind: "key", text: "D" },
    { kind: "text", text: " or press " }, { kind: "key", text: "E" }, { kind: "text", text: "." },
  ]);
  assert.deepEqual(guideParts("no keys"), [{ kind: "text", text: "no keys" }]);
  assert.deepEqual(guideParts("[[Esc]]"), [{ kind: "key", text: "Esc" }]);
  assert.equal(plainGuide("Press [[P]] now"), "Press P now");
});

test("keycaps: broken markers are plain text, never an error", () => {
  assert.equal(plainGuide("a [[ b"), "a [[ b"); assert.equal(plainGuide("a [[]] b"), "a [[]] b");
  assert.equal(plainGuide("[[a[[b]]"), "[[ab", "a stray opener stays text");
  assert.doesNotThrow(() => guideParts("[[".repeat(500)));
});

test("dock: the bubble lives at the bottom, and hops to the top only when it would cover what it points at", () => {
  assert.equal(chooseDock(null, 1000, 700), "bottom");
  assert.equal(chooseDock({ left: 900, top: 20, right: 980, bottom: 50 }, 1000, 700), "bottom", "a top-right button is nowhere near it");
  assert.equal(chooseDock({ left: 300, top: 600, right: 700, bottom: 640 }, 1000, 700), "top", "the chat bar is where it would sit");
  assert.equal(chooseDock({ left: 300, top: 300, right: 400, bottom: 360 }, 1000, 700), "bottom", "something mid-screen is fine");
});

test("tutorial: every step is short and scannable (two sentences at most), and the Pocket Phone is introduced", () => {
  let steps = 0;
  for (const [id, g] of Object.entries(GUIDES)) for (const [i, s] of g.steps.entries()) {
    steps++;
    const t = plainGuide(s.text);
    const sentences = t.replace(/\bDr\./g, "Dr").split(/(?<=[.!?])\s+/).filter(Boolean).length;
    assert.ok(sentences <= 2, `${id}[${i}] has ${sentences} sentences: ${t}`);
    assert.ok(t.length <= 150, `${id}[${i}] is ${t.length} characters: ${t}`);
    assert.ok(guideParts(s.text).every((p) => p.text.length > 0));
  }
  assert.ok(steps > 40);
  const intro = GUIDES.intro.steps.map((s) => s.text).join(" ");
  assert.match(intro, /\[\[P\]\]/, "P is shown as a keycap");
  assert.match(plainGuide(intro), /Pocket Phone/);
  for (const w of ["Pixelgram", "Google", "Stonks", "Floor Map"]) assert.ok(plainGuide(intro).includes(w), w);
  assert.match(intro, /\[\[W\]\]/); assert.match(intro, /\[\[E\]\]/);
});
