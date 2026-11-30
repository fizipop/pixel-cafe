// Dr. Sketchy's back room on the client side: the live store's countdowns, what the HUD shows during a mirage, and the secret room's layout.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LiveStore } from "../net/live.ts";
import { ALLEY, MIRAGE_BEANS, shownBalance, inAlley } from "../shared/vials.ts";
import { ALLEY_CURTAIN, ALLEY_WALLS, STORE_PROPS, VENDOR_HOME, VENDOR_SPOT, VENDOR_TABLE, MART_FIXTURES, floor5Solids, plantBox, STORE_PLANTS } from "./martLayout.ts";
import { SKETCHY, STORE_CREW } from "./crowd.ts";
import { LOOKS, renderNpcPixels } from "./npcArt.ts";
import { NavGrid } from "./pathing.ts";
import { WORLD_H } from "./constants.ts";
import { FLOOR5_X, STORE_DOOR_5, WORLD_TOTAL_W } from "../shared/floors.ts";

test("live store: vials count down on the clock, restart, end with a signal, and ride along in the join snapshot", () => {
  let t = 5000;
  const live = new LiveStore("me", () => t);
  assert.deepEqual(live.vialList(), []);
  assert.ok(!live.hasVial("dizzy"));
  live.load({ king: null, happy: null, rain: null, inv: {}, fx: [], vials: [{ k: "pixel", ms: 20_000 }] });
  assert.ok(live.hasVial("pixel"));
  live.apply("vial:fx", { fx: [{ k: "dizzy", ms: 45_000 }, { k: "double", ms: 60_000 }] });
  assert.deepEqual(live.vialList().map((v) => v.k), ["dizzy", "double"], "soonest to end first; the server's list replaces ours");
  assert.ok(!live.hasVial("pixel"));
  t += 44_000;
  assert.ok(live.hasVial("dizzy"));
  assert.equal(Math.ceil((live.vialList()[0].until - t) / 1000), 1, "a one second countdown badge");
  t += 1_500;
  assert.ok(!live.hasVial("dizzy") && live.hasVial("double"), "wears off on its own");
  const ended: string[] = [];
  live.on("vial:end", (e) => ended.push(e.k));
  live.apply("vial:end", { k: "dizzy" });
  assert.deepEqual(ended, ["dizzy"]);
  const v = live.getVersion();
  live.apply("vial:fx", { fx: [] });
  assert.ok(live.getVersion() > v);
  assert.deepEqual(live.vialList(), []);
});

test("the HUD balance: a Billionaire Mirage shows 999,999,999, and snaps back to the real number when it ends", () => {
  assert.equal(MIRAGE_BEANS, 999_999_999);
  assert.equal(shownBalance(250, null, true), 999_999_999, "faked while it lasts");
  assert.equal(shownBalance(250, 200, true), 999_999_999);
  assert.equal(shownBalance(250, null, false), 250, "back to the real balance");
  assert.equal(shownBalance(250, 200, false), 200, "(a game animation still holds its pre-result number)");
  assert.equal(shownBalance(0, null, false), 0);
});

test("the effects have styles: wobble and chromatic swirl, neon invert + scanlines, floating fake wins, and reduced-motion fallbacks", () => {
  const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  for (const needle of [".vial-dizzy", "@keyframes vial-wobble", "drop-shadow(4px 0 0 rgba(255, 0, 80", ".vial-pixel", "invert(1)", ".vial-scanlines", "repeating-linear-gradient", ".vial-float", ".vial-rainbow", "prefers-reduced-motion"]) assert.ok(css.includes(needle), needle);
});

test("the secret back room: tucked in the bottom-right corner, a doorway only the curtain closes, the dealer and his table inside", () => {
  assert.ok(ALLEY.x > FLOOR5_X + 800 && ALLEY.y > 560, "in the back corner");
  const nav = new NavGrid(WORLD_TOTAL_W, WORLD_H, floor5Solids());
  const from = nav.nearestFree(STORE_DOOR_5.arrive.x, STORE_DOOR_5.arrive.y)!;
  assert.ok(nav.isFree(VENDOR_SPOT.x, VENDOR_SPOT.y), "you can stand at the dealer");
  assert.ok(nav.findPath(from, VENDOR_SPOT), "and walk there from the shop door, through the curtain");
  assert.ok(inAlley(VENDOR_SPOT.x, VENDOR_SPOT.y) && inAlley(VENDOR_HOME.x, VENDOR_HOME.y), "the dealer and his spot are inside the room that sells vials");
  assert.ok(nav.isFree(VENDOR_HOME.x, VENDOR_HOME.y));
  assert.ok(Math.hypot(VENDOR_SPOT.x - VENDOR_HOME.x, VENDOR_SPOT.y - VENDOR_HOME.y) >= 24);
  for (const m of MART_FIXTURES) assert.ok(Math.hypot(m.spot.x - VENDOR_SPOT.x, m.spot.y - VENDOR_SPOT.y) >= 40, `${m.id}'s prompt does not compete with the dealer`);
  // the doorway (the curtain) is the only way in: the wall segments leave a gap exactly where it hangs
  const [north, westTop, westBottom] = ALLEY_WALLS;
  assert.ok(westTop.y + westTop.h <= ALLEY_CURTAIN.y && westBottom.y >= ALLEY_CURTAIN.y + ALLEY_CURTAIN.h, "the curtain fills the gap between the wall segments");
  assert.ok(ALLEY_CURTAIN.h >= 48, "wide enough to walk through");
  assert.ok(north.y <= ALLEY.y && westTop.x < ALLEY.x);
  for (const x of [ALLEY.x + 10, ALLEY.x + ALLEY.w - 10]) assert.equal(nav.isFree(x, north.y + 2), false, "the north wall is solid");
  // nothing overlaps the new pieces
  const boxes = [...MART_FIXTURES.map((f) => ({ n: f.id, ...f.solid })), ...STORE_PROPS.map((p) => ({ n: p.id, ...p.solid })), ...STORE_PLANTS.map((q) => ({ n: "plant", ...plantBox(q) })), ...ALLEY_WALLS.map((w, i) => ({ n: `alley-wall-${i}`, ...w })), { n: "vials", ...VENDOR_TABLE.solid }];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (a.n.startsWith("alley-wall") && b.n.startsWith("alley-wall")) continue; // (the wall pieces meet at the corner on purpose)
    assert.equal(a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y, false, `${a.n} overlaps ${b.n}`);
  }
});

test("Dr. Sketchy: a trench-coat dealer who gives nothing away about the bottles, and says it is all pretend play money", () => {
  assert.ok(STORE_CREW.includes(SKETCHY));
  assert.equal(SKETCHY.floor, 5);
  const talk = SKETCHY.lines.join(" ");
  for (const word of ["Thirteen", "Cafe Beans", "pretend", "No refunds"]) assert.match(talk, new RegExp(word), word);
  assert.doesNotMatch(talk, /\d+ seconds|percent|wobble|999|double|lose a tenth|Dizzy|Mirage|Adrenaline|Pixel Vision/i, "he never explains an effect");
  assert.ok(SKETCHY.greet!.length >= 2);
  assert.ok(LOOKS.sketchy && renderNpcPixels(LOOKS.sketchy).length === 1024);
});

test("the chaos is wired in: wavy melt, kaleidoscope and tilt on screen, muffled audio, inverted / super-speed / moonwalk movement, giant and tiny bobbleheads, goofy popups", () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  const css = read("../app/globals.css"), scene = read("./CafeScene.ts"), game = read("../components/CafeGame.tsx"), hud = read("../components/vials/VialHud.tsx");
  for (const needle of [".vial-t-tilt", ".vial-t-both", ".vial-f-kaleido", ".vial-f-neonkal", ".vial-kaleido-overlay", "conic-gradient"]) assert.ok(css.includes(needle), needle);
  assert.match(css, /prefers-reduced-motion[\s\S]*vial-kaleido-overlay/, "still reduced-motion friendly");
  for (const k of ["invert", "jitter", "slowmo", "giant", "tiny"]) assert.ok(scene.includes(`hasVial("${k}")`), `the scene reacts to ${k}`);
  assert.match(scene, /dx = -dx; dy = -dy/, "inverted controls flip both axes");
  assert.match(scene, /moonwalk/);
  assert.match(game, /setMuffled\(vfx\.muffle\)/); assert.match(game, /vfx\.kaleido/); assert.match(game, /vial-t-tilt/);
  assert.match(read("../lib/sfx.ts"), /setMuffled/); assert.match(read("../lib/lofi.ts"), /setMuffled/);
  assert.match(hud, /GOOFY/); assert.match(hud, /Hallucination/);
});
