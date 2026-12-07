// Pixel Mart rules, the flash-event rules, the Mart's layout on Floor 1, and the browser's live store.
import test from "node:test";
import assert from "node:assert/strict";
import { mulberry32 } from "../shared/arcade.ts";
import {
  EFFECTS, ITEMS_BY_AISLE, MART, MART_ITEMS, SCRATCH_ODDS, SCRATCH_PRICE, STACK_MAX, addItem, cleanInventory, hotbar, isEffect, packItems,
  refundFor, rollBag, rollScratch, scratchPrize, scratchRtp, takeItem, type Inventory,
} from "../shared/mart.ts";
import { HAPPY, KING_MIN_GAIN, RAIN, beanSpots, beanValue, crownHolder, happyBonus, rainTotal, type KingEntry } from "../shared/flash.ts";
import { CLERK_HOME, MART_FIXTURES, STORE_EXIT, STORE_FRONT, STORE_PROPS, STORE_PLANTS, STORE_TVS, floor1Solids, floor5Solids, plantBox } from "./martLayout.ts";
import { MART_CREW, STORE_CREW } from "./crowd.ts";
import { LOOKS, renderNpcPixels } from "./npcArt.ts";
import { NavGrid } from "./pathing.ts";
import { SPAWN, WORLD_H, WORLD_W } from "./constants.ts";
import { BOARD, GUESTBOOK_SPOT, JUKEBOX_SPOT, OUTFIT_STAND, buildSeats } from "./layout.ts";
import { FLOOR5_X, STAIRS, STORE_DOOR_1, STORE_DOOR_5, WORLD_TOTAL_W } from "../shared/floors.ts";
import { LiveStore } from "../net/live.ts";

test("the catalogue: every promised item, sensible prices, nothing wearable", () => {
  assert.equal(MART_ITEMS.length, 12);
  for (const i of MART_ITEMS) { assert.ok(Number.isInteger(MART[i].price) && MART[i].price > 0, i); assert.ok(MART[i].blurb.length > 20, i); }
  assert.deepEqual(MART_ITEMS.filter(isEffect).sort(), ["beast", "biscuit", "cookieshake", "honeybun", "popstar", "slushie", "takis"]);
  assert.equal(ITEMS_BY_AISLE("cooler").length, 3);
  assert.ok(ITEMS_BY_AISLE("register").includes("scratch") && ITEMS_BY_AISLE("register").includes("bag"));
  assert.ok(MART.beast.blurb.includes("+40%") && MART.popstar.blurb.includes("+30%"));
  for (const k of MART_ITEMS.filter(isEffect)) assert.ok(EFFECTS[k].ms >= 20_000 && EFFECTS[k].ms <= 60_000);
  const text = JSON.stringify(MART).toLowerCase();
  for (const bad of ["wearable", "hat", "outfit", "costume", "skin"]) assert.equal(text.includes(` ${bad} `), false, bad);
});

test("backpack: stacks cap at 9, overflow is reported, taking the last one removes the entry, junk is cleaned", () => {
  const inv: Inventory = {};
  assert.equal(addItem(inv, "beast", 4), 0);
  assert.equal(addItem(inv, "beast", 9), 4, "only 5 more fit");
  assert.equal(inv.beast, STACK_MAX);
  assert.ok(takeItem(inv, "beast")); assert.equal(inv.beast, 8);
  assert.equal(takeItem(inv, "bag"), false);
  inv.bag = 1; assert.ok(takeItem(inv, "bag")); assert.equal("bag" in inv, false);
  assert.deepEqual(cleanInventory({ beast: 99, popstar: -1, takis: 2.5, bogus: 3, bag: "2", slushie: 3 }), { beast: STACK_MAX, slushie: 3 });
  assert.deepEqual(cleanInventory(null), {});
  assert.deepEqual(packItems({ slushie: 2, beast: 1 }), ["beast", "slushie"]);
  assert.deepEqual(hotbar({ slushie: 2, beast: 1 }), [{ item: "beast", n: 1 }, { item: "slushie", n: 2 }]);
  assert.equal(refundFor("beast", 2), 30);
});

test("scratch-off: six squares, a prize only with exactly three of a kind, the squares themselves decide, ~88% return", () => {
  assert.ok(scratchRtp() > 0.85 && scratchRtp() < 0.92, `rtp ${scratchRtp()}`);
  assert.ok(SCRATCH_ODDS.every(([, c]) => c > 0) && SCRATCH_ODDS.reduce((s, [, c]) => s + c, 0) < 0.4);
  const rng = mulberry32(77);
  let paid = 0, wins = 0;
  const N = 100_000;
  for (let i = 0; i < N; i++) {
    const c = rollScratch(rng);
    assert.equal(c.cells.length, 6);
    assert.equal(scratchPrize(c.cells), c.prize, "prize == what the squares show");
    const counts = new Map<number, number>();
    for (const v of c.cells) counts.set(v, (counts.get(v) ?? 0) + 1);
    const triples = [...counts.values()].filter((n) => n >= 3).length;
    assert.equal(triples, c.prize > 0 ? 1 : 0, "one set of three, or none");
    assert.ok([...counts.values()].every((n) => n <= 3));
    paid += c.prize; if (c.prize) wins++;
  }
  assert.ok(Math.abs(paid / N / SCRATCH_PRICE - scratchRtp()) < 0.06, `simulated ${paid / N / SCRATCH_PRICE}`);
  assert.ok(wins / N > 0.3 && wins / N < 0.4, `win rate ${wins / N}`); // about one card in three wins something
  assert.equal(scratchPrize([5, 5, 5, 20, 20, 20]), 20, "the best set counts");
  assert.equal(scratchPrize([5, 5, 10, 10, 20, 20]), 0);
});

test("mystery bag: snacks, toys or beans, never worth more than it costs on average, never a cosmetic", () => {
  const rng = mulberry32(5);
  const kinds: Record<string, number> = { snacks: 0, toys: 0, beans: 0 };
  let value = 0;
  const N = 40_000;
  for (let i = 0; i < N; i++) {
    const b = rollBag(rng);
    kinds[b.kind]++;
    value += b.beans + b.items.reduce((s, it) => s + MART[it].price, 0);
    assert.ok(b.items.every((it) => MART_ITEMS.includes(it) && it !== "bag" && it !== "scratch"));
    if (b.kind === "beans") assert.ok(b.beans > 0 && b.items.length === 0); else assert.ok(b.items.length >= 2 && b.beans === 0);
    if (b.kind === "toys") assert.ok(b.items.every((it) => ["confetti", "airhorn", "snowball"].includes(it)));
  }
  assert.ok(Object.values(kinds).every((n) => n > N * 0.2), JSON.stringify(kinds));
  assert.ok(value / N < MART.bag.price, `average ${value / N} < ${MART.bag.price}`);
});

test("flash rules: the bean rain totals, the Happy Hour bonus, and who wears the crown", () => {
  assert.equal(RAIN.durationMs, 20_000);
  assert.ok(RAIN.minGapMs === 600_000 && RAIN.maxGapMs === 720_000);
  assert.equal(HAPPY.durationMs, 180_000);
  assert.equal(rainTotal(), Array.from({ length: RAIN.beans }, (_, i) => beanValue(i)).reduce((a, b) => a + b, 0));
  assert.ok(rainTotal() > 0 && rainTotal() < 400, "a rain is a nice bonus, not a jackpot");
  assert.equal(happyBonus(120), 120); assert.equal(happyBonus(0), 0); assert.equal(happyBonus(-5), 0); assert.equal(happyBonus(1e9), HAPPY.maxBonus);
  const e = (id: string, gain: number): KingEntry => ({ id, name: id, gain });
  assert.equal(crownHolder([], null), null);
  assert.equal(crownHolder([e("a", KING_MIN_GAIN - 1)], null), null, "needs a real lead");
  assert.equal(crownHolder([e("a", 40), e("b", 30)], null), "a");
  assert.equal(crownHolder([e("a", 40), e("b", 40)], "a"), "a", "ties keep the king");
  assert.equal(crownHolder([e("a", 40), e("b", 41)], "a"), "b", "strictly ahead takes it");
  assert.equal(crownHolder([e("a", 10), e("b", 60)], "a"), "b", "a king who fell below the minimum loses it");
  assert.equal(crownHolder([e("a", 30)], "gone"), "a");
});

test("golden beans land on open floor, all on the main floor, never inside furniture or the store", () => {
  const solids = floor1Solids();
  const spots = beanSpots(solids, mulberry32(3));
  assert.equal(spots.length, RAIN.beans);
  assert.equal(new Set(spots.map((s) => `${s.x},${s.y}`)).size, spots.length);
  const nav = new NavGrid(WORLD_W, WORLD_H, solids);
  for (const s of spots) {
    assert.ok(s.x > 64 && s.x < WORLD_W - 32 && s.y > 128 && s.y < WORLD_H - 32);
    assert.ok(solids.every((b) => !(s.x >= b.x && s.x <= b.x + b.w && s.y >= b.y && s.y <= b.y + b.h)), `${s.x},${s.y} is clear`);
    assert.ok(nav.isFree(s.x, s.y), `${s.x},${s.y} is walkable`);
  }
  assert.notDeepEqual(spots, beanSpots(solids, mulberry32(4)), "a different rain, different spots");
});

test("Yes Frills & Beyond (Floor 5): every aisle reachable from the doors and the elevator, nothing overlapping, a clerk behind the register", () => {
  const solids = floor5Solids();
  const nav = new NavGrid(WORLD_TOTAL_W, WORLD_H, solids);
  const fromDoor = nav.nearestFree(STORE_DOOR_5.arrive.x, STORE_DOOR_5.arrive.y)!, fromLift = nav.nearestFree(STAIRS[5].arrive.x, STAIRS[5].arrive.y)!;
  assert.ok(fromDoor && fromLift);
  assert.deepEqual([...new Set(MART_FIXTURES.map((f) => f.aisle))].sort(), ["cooler", "home", "rack", "register", "slushie"]);
  assert.equal(MART_FIXTURES.filter((f) => f.aisle === "register").length, 3, "three checkout registers");
  assert.ok(MART_FIXTURES.filter((f) => f.aisle === "cooler").length >= 2 && STORE_PROPS.filter((p) => p.art === "mart_cooler").length >= 4, "a wall of glass-door coolers");
  assert.ok(STORE_PROPS.filter((p) => p.art === "mart_rack").length >= 9, "rows of grocery racks");
  assert.equal(MART_FIXTURES.filter((f) => f.aisle === "home").length, 2, "catalogue kiosks in the electronics section");
  assert.equal(STORE_TVS.length, 3);
  assert.ok(STORE_PROPS.some((p) => p.art.startsWith("store_console")), "console demos");
  for (const f of MART_FIXTURES) {
    assert.ok(nav.isFree(f.spot.x, f.spot.y), `${f.id}: its spot is open floor`);
    assert.ok(nav.findPath(fromDoor, f.spot), `${f.id}: reachable from the glass doors`);
    assert.ok(nav.findPath(fromLift, f.spot), `${f.id}: reachable from the elevator`);
  }
  for (let i = 0; i < MART_FIXTURES.length; i++) for (let j = i + 1; j < MART_FIXTURES.length; j++) {
    const a = MART_FIXTURES[i].spot, b = MART_FIXTURES[j].spot;
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 24, `${MART_FIXTURES[i].id}/${MART_FIXTURES[j].id} prompts do not compete`);
  }
  const boxes = [...MART_FIXTURES.map((f) => ({ n: f.id, ...f.solid })), ...STORE_PROPS.map((p) => ({ n: p.id, ...p.solid })), ...STORE_PLANTS.map((q) => ({ n: "plant", ...plantBox(q) }))];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    assert.equal(a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y, false, `${a.n} overlaps ${b.n}`);
  }
  for (const f of MART_FIXTURES) assert.ok(f.solid.x >= FLOOR5_X + 32 && f.solid.x + f.solid.w <= FLOOR5_X + WORLD_W - 32, `${f.id} is inside the walls`);
  assert.ok(nav.isFree(STORE_EXIT.spot.x, STORE_EXIT.spot.y) && nav.findPath(fromLift, STORE_EXIT.spot), "the way out is open");
  const reg = MART_FIXTURES.find((f) => f.aisle === "register")!;
  assert.ok(nav.isFree(CLERK_HOME.x, CLERK_HOME.y) && CLERK_HOME.y < reg.solid.y, "the clerk stands behind a register");
  assert.ok(reg.spot.y > reg.solid.y + reg.solid.h, "customers stand in front");
});

test("the Floor 1 storefront: clear of the old furniture, reachable, and nothing the cafe already had is cut off", () => {
  const solids = floor1Solids();
  const nav = new NavGrid(WORLD_W, WORLD_H, solids);
  const from = nav.nearestFree(SPAWN.x, SPAWN.y)!;
  assert.ok(nav.isFree(STORE_FRONT.spot.x, STORE_FRONT.spot.y) && nav.findPath(from, STORE_FRONT.spot), "walk up to the doors");
  assert.deepEqual(STORE_FRONT.spot, STORE_DOOR_1.spot);
  assert.ok(nav.isFree(STORE_DOOR_1.arrive.x, STORE_DOOR_1.arrive.y), "you step out onto open floor");
  const old = solids.filter((b) => b !== STORE_FRONT.solid);
  for (const o of old) {
    const hit = STORE_FRONT.solid.x < o.x + o.w && STORE_FRONT.solid.x + STORE_FRONT.solid.w > o.x && STORE_FRONT.solid.y < o.y + o.h && STORE_FRONT.solid.y + STORE_FRONT.solid.h > o.y;
    assert.equal(hit && o.w < WORLD_W / 2 && o.h < WORLD_H / 2 && !(o.x >= WORLD_W - 40), false, "the storefront overlaps old furniture");
  }
  const keep = [JUKEBOX_SPOT.spot, OUTFIT_STAND.spot, GUESTBOOK_SPOT.spot, BOARD.spot, STAIRS[1].spot, ...buildSeats().filter((s) => !s.id.startsWith("f")).map((s) => s.exit)];
  for (const k of keep) { const near = nav.nearestFree(k.x, k.y, 3); assert.ok(near, `near ${k.x},${k.y}`); assert.ok(nav.findPath(from, near!), `still reachable: ${k.x},${k.y}`); }
  for (const n of MART_CREW) assert.ok(nav.isFree(n.home.x, n.home.y), `${n.id} stands on open floor`);
});

test("the store crew: a chill clerk who knows the stock, a shopper and a home advisor; the greeters outside; all with looks and chatter", () => {
  const marty = STORE_CREW.find((n) => n.id === "marty")!;
  assert.ok(marty && STORE_CREW.find((n) => n.id === "bea") && STORE_CREW.find((n) => n.id === "greta"));
  assert.equal(marty.tag, "Store Clerk");
  const talk = marty.lines.join(" ");
  for (const word of ["Beast Mode", "Popstar", "biscuit", "Scratch|scratch", "mystery bag", "Cafe Beans", "Home & Electronics"]) assert.match(talk, new RegExp(word), word);
  assert.match(STORE_CREW.find((n) => n.id === "greta")!.lines.join(" "), /private room|invite/i);
  const nav = new NavGrid(WORLD_TOTAL_W, WORLD_H, floor5Solids());
  for (const n of STORE_CREW) { assert.equal(n.floor, 5); assert.ok(nav.isFree(n.home.x, n.home.y), `${n.id} stands on open floor`); assert.ok(n.lines.length >= 4 && new Set(n.lines).size === n.lines.length); }
  for (const n of [...STORE_CREW, ...MART_CREW]) { assert.ok(LOOKS[n.id], n.id); assert.equal(renderNpcPixels(LOOKS[n.id]).length, 1024); }
});

test("live store: effects expire on the clock, the best speed wins, the crown and rain follow the server's events", () => {
  let t = 1000;
  const live = new LiveStore("me", () => t);
  assert.equal(live.speedMult(), 1);
  live.apply("player:fx", { id: "me", fx: [{ k: "popstar", ms: 60_000 }, { k: "beast", ms: 30_000 }] });
  assert.equal(live.speedMult(), 1.4);
  t += 31_000; assert.equal(live.speedMult(), 1.3, "Beast Mode wore off, Popstar remains");
  t += 30_000; assert.equal(live.speedMult(), 1);
  assert.deepEqual(live.activeFx("me"), []);
  live.apply("player:fx", { id: "x", fx: [{ k: "slushie", ms: 5000 }] });
  assert.equal(live.activeFx("x")[0].k, "slushie");
  live.forgetPlayer("x"); assert.deepEqual(live.activeFx("x"), []);
  const seen: string[] = [];
  live.on("flash:king", (k) => seen.push(k.name));
  live.apply("flash:king", { sock: "me", name: "Me", gain: 80, prev: null });
  assert.ok(live.isKing("me") && !live.isKing("x"));
  live.apply("flash:king", { sock: "x", name: "X", gain: 90, prev: "Me" });
  assert.ok(!live.isKing("me") && live.isKing("x"));
  live.apply("flash:king", { sock: null, name: "", gain: 0, prev: "X" });
  assert.equal(live.king, null);
  assert.deepEqual(seen, ["Me", "X", ""]);
  live.apply("flash:rain", { phase: "countdown", ms: 7000 });
  assert.equal(live.rain!.phase, "countdown");
  live.apply("flash:rain", { phase: "go", ms: 20_000, beans: [{ id: 1, x: 1, y: 1, v: 3 }, { id: 2, x: 2, y: 2, v: 10 }] });
  live.apply("beans:taken", { id: 1, by: "me", v: 3 });
  assert.deepEqual(live.rain!.beans.map((b) => b.id), [2]);
  live.apply("flash:rain", { phase: "end" });
  assert.equal(live.rain, null);
  live.apply("flash:happy", { venue: "plinko", ms: 180_000 });
  assert.equal(live.happy!.venue, "plinko"); assert.equal(live.happy!.until, t + 180_000);
  live.apply("flash:happy", null); assert.equal(live.happy, null);
  const v = live.getVersion(); live.apply("mart:inv", { beast: 2 }); assert.ok(live.getVersion() > v); assert.equal(live.inv.beast, 2);
});

test("Prime Cookies n Cream Shake: sold from the cooler as a short speed + sparkle drink", () => {
  assert.equal(MART.cookieshake.name, "Prime Cookies n Cream Shake");
  assert.equal(MART.cookieshake.aisle, "cooler");
  assert.ok(isEffect("cookieshake"));
});
