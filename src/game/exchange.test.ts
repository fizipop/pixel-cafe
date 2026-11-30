// Bean Street Exchange, the browser side: the Floor 7 layout (walkable, no overlaps, a gate into the pit), the floor registry,
// the crew, the live market mirror (candle merging, the unread News badge) and the chart helpers.
import test from "node:test";
import assert from "node:assert/strict";
import { DESKS, PIT, QUILL_HOME, TIERS, TRADER_HOMES, VEE_HOME, WALL, X7, EXCHANGE_PLANTS, floor7Solids, inGate, pitRingSolids, ringScreens } from "./exchangeLayout.ts";
import { exchangeCrew, PIT_IDLE, PIT_SHOUTS } from "./exchangeCrowd.ts";
import { LOOKS } from "./npcArt.ts";
import { WORLD_H, WORLD_W } from "./constants.ts";
import { FLOORS, FLOOR_NAMES, FLOOR7_X, STAIRS, WORLD_TOTAL_W, clampToFloor, floorBounds, floorOfX, isFloor } from "../shared/floors.ts";
import { ExchangeFeed } from "../net/exchangeFeed.ts";
import { SFX_NAMES } from "../lib/sfx.ts";
import {
  INDEX_WEIGHTS, TECH_WEIGHTS, TICKERS, TICKER_INDEX, aggregateCandles, dayRange, type Candle, type ExTick, type ExView, type NewsItem,
} from "../shared/exchange.ts";

type Box = { x: number; y: number; w: number; h: number };
const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inBox = (p: { x: number; y: number }, b: Box) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
const solids = floor7Solids();

test("Floor 7 is on the elevator, its own world slice, and nothing else moved", () => {
  assert.ok(FLOORS.includes(7) && isFloor(7));
  assert.deepEqual(FLOORS, [1, 2, 3, 4, 5, 7]); // Floor 6 stays the private rooms
  assert.equal(FLOOR_NAMES[7], "Floor 7 · Bean Street Exchange");
  assert.equal(floorBounds(7).x, FLOOR7_X);
  assert.equal(floorOfX(FLOOR7_X + 10), 7);
  assert.equal(floorOfX(FLOOR7_X - 500), 6);
  assert.equal(floorOfX(10), 1);
  assert.ok(WORLD_TOTAL_W >= FLOOR7_X + WORLD_W);
  assert.deepEqual(clampToFloor(7, 0, -50), { x: FLOOR7_X, y: 0 });
  assert.equal(STAIRS[7].spot.x, FLOOR7_X + 72);
  assert.ok(STAIRS[7].arrive.x > FLOOR7_X);
});

test("the trading desks are inside the hall, don't overlap anything, and you can stand at them", () => {
  assert.equal(DESKS.length, 10);
  const hall = { x: X7, y: 0, w: WORLD_W, h: WORLD_H };
  for (const d of DESKS) {
    assert.ok(inBox(d.spot, hall) && d.spot.y < WORLD_H - 40, `${d.id} spot is on the floor`);
    assert.ok(!solids.some((s) => inBox(d.spot, s)), `${d.id}: the spot is not inside a solid`);
    for (const s of solids) if (s !== d.solid) assert.ok(!hit(d.solid, s), `${d.id} overlaps another solid`);
  }
});

test("the pit has a gate: you can walk in from the south, and the ring is closed everywhere else", () => {
  assert.ok(inGate(Math.PI / 2) && !inGate(0) && !inGate(Math.PI));
  const ring = pitRingSolids();
  assert.ok(ring.length > 30 && ring.length < 40);
  const gate = { x: PIT.x, y: PIT.y + PIT.screens };
  assert.ok(!solids.some((s) => inBox(gate, s)), "the gate is clear");
  assert.ok(!solids.some((s) => inBox({ x: PIT.x, y: PIT.y }, s)), "the middle of the pit is clear");
  for (const th of [0, Math.PI, -Math.PI / 2, Math.PI / 4, -Math.PI / 4]) assert.ok(ring.some((s) => inBox({ x: PIT.x + Math.cos(th) * PIT.screens, y: PIT.y + Math.sin(th) * PIT.screens }, s)), `ring is solid at ${th}`);
  assert.ok(ringScreens().length >= 24, "a screen for every ticker round the ring");
  assert.ok(PIT.y + PIT.outer < WORLD_H - 100, "the pit fits above the bottom desks");
});

test("the wall screens, tiers, plants and the elevator all fit on the floor without colliding with the desks", () => {
  for (const w of [WALL.jumbo, WALL.left, WALL.right, WALL.ticker]) assert.ok(w.x >= X7 && w.x + w.w <= X7 + WORLD_W && w.y >= 0 && w.y + w.h <= 100, "on the back wall");
  assert.ok(WALL.jumbo.w >= 400, "a massive jumbotron");
  for (const t of TIERS) assert.ok(t.x >= X7 && t.x + t.w <= X7 + WORLD_W && t.y + t.h < WORLD_H);
  for (const p of EXCHANGE_PLANTS) assert.ok(!DESKS.some((d) => inBox({ x: p[0], y: p[1] }, d.solid)));
  assert.ok(!DESKS.some((d) => hit(d.solid, STAIRS[7].solid)));
});

test("the crew: eight floor traders in the pit, plus the analyst and compliance, all drawn and all on Floor 7", () => {
  const crew = exchangeCrew();
  assert.equal(crew.length, 10);
  assert.equal(new Set(crew.map((c) => c.id)).size, 10);
  for (const c of crew) { assert.equal(c.floor, 7); assert.ok(LOOKS[c.id], `${c.id} has pixel art`); assert.ok(c.lines.length >= 2); }
  const traders = crew.filter((c) => c.id.startsWith("tr_"));
  assert.equal(traders.length, 8);
  for (const t of traders) { assert.ok(Math.hypot(t.home.x - PIT.x, t.home.y - PIT.y) < PIT.floor - 20, `${t.id} stands in the pit`); assert.ok(!solids.some((s) => inBox(t.home, s))); }
  assert.deepEqual(TRADER_HOMES.length, 8);
  assert.ok(!solids.some((s) => inBox(QUILL_HOME, s) || inBox(VEE_HOME, s)));
  const vee = crew.find((c) => c.id === "vee")!;
  assert.ok(vee.lines.some((l) => /can't be bought with real money, cashed out or traded/.test(l)), "compliance states the play-money rule");
  for (const m of ["bull", "bear", "panic", "calm", "sleep"] as const) { assert.ok(PIT_SHOUTS[m].length >= 3); assert.ok(PIT_IDLE[m]); }
  assert.equal(PIT_IDLE.bull, "hype");
  assert.equal(PIT_IDLE.panic, "hype");
});

test("the index and tech baskets use real tickers and sum to one; the new bell and alarm sounds exist", () => {
  const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum(INDEX_WEIGHTS) - 1) < 1e-9);
  assert.ok(Math.abs(sum(TECH_WEIGHTS) - 1) < 1e-9);
  for (const s of [...Object.keys(INDEX_WEIGHTS), ...Object.keys(TECH_WEIGHTS)]) assert.ok(s in TICKER_INDEX);
  for (const n of ["bellOpen", "bellClose", "alarm", "bullRise", "register", "arenaHorn", "crowdRoar"]) assert.ok((SFX_NAMES as string[]).includes(n), n); // (the arena announcer's sounds are all still there)
});

test("candles aggregate on the in-game clock: 1h = four 15m, 2h = eight, and the day range", () => {
  const cs: Candle[] = Array.from({ length: 16 }, (_, i) => [i * 15, 100 + i, 105 + i, 95 + i, 101 + i, 10]);
  const h = aggregateCandles(cs, 60);
  assert.equal(h.length, 4);
  assert.deepEqual(h[0], [0, 100, 108, 95, 104, 40]);
  assert.equal(aggregateCandles(cs, 120).length, 2);
  assert.equal(aggregateCandles(cs, 15), cs);
  const r = dayRange(cs, 100)!;
  assert.equal(r.open, 100); assert.equal(r.lo, 95); assert.equal(r.hi, 120);
  assert.equal(dayRange([], 5), null);
});

// ---- the browser's mirror of the market
const view = (): ExView => ({
  now: 100_000, gm: 100, prices: TICKERS.map((t) => t.price0), halts: TICKERS.map(() => 0), day: TICKERS.map(() => 0), vol: TICKERS.map(() => 0), floats: TICKERS.map((t) => t.floatM),
  candles: TICKERS.map((t) => [[90, t.price0, t.price0, t.price0, t.price0, 5] as Candle]), days: TICKERS.map(() => []),
  idx: 1000, idxChg: 0, mood: "calm", breaker: null, news: [], account: { pos: [], opts: [], realized: 0, trades: 0, history: [] }, beans: 500,
});
const tick = (gm: number, p = 1): ExTick => ({
  now: gm * 1000, gm, prices: TICKERS.map((t) => t.price0 * p), halts: TICKERS.map(() => 0), day: TICKERS.map(() => p - 1), vol: TICKERS.map(() => 1), floats: TICKERS.map((t) => t.floatM),
  cur: TICKERS.map((t) => [gm - (gm % 15), t.price0, t.price0 * p, t.price0, t.price0 * p, 3] as Candle), idx: 1000 * p, idxChg: p - 1, mood: "bull", breaker: null,
});
const item = (id: string, breaking: boolean): NewsItem => ({ id, gm: 100, kind: "insider", head: "FORM 4", breaking, sym: "BEAN" });

test("the mirror merges ticks into the forming candle and starts a new one on the next 15 minutes", () => {
  const f = new ExchangeFeed();
  f.applyTick(tick(100)); // before the full view: ignored
  assert.equal(f.ready, false);
  f.applyView(view());
  assert.equal(f.candles[0].length, 1);
  f.applyTick(tick(95, 1.01)); // same 15m bucket as 90? (95 - 95%15 = 90)
  assert.equal(f.candles[0].length, 1);
  assert.ok(Math.abs(f.candles[0][0][4] - TICKERS[0].price0 * 1.01) < 1e-6);
  f.applyTick(tick(105, 1.02)); // bucket 105
  assert.equal(f.candles[0].length, 2);
  assert.equal(f.mood, "bull");
  assert.equal(f.gm, 105);
  assert.ok(f.days[0].length >= 1);
});

test("the clock between pushes is smooth and follows the server's, not this browser's", () => {
  const f = new ExchangeFeed();
  const real = Date.now;
  Date.now = () => 1_000_000;
  f.applyView({ ...view(), now: 5_000_000, gm: 5000 });
  assert.equal(f.nowGm(), 5000);
  Date.now = () => 1_003_500; // 3.5 real seconds later
  assert.equal(f.nowGm(), 5003);
  Date.now = real;
});

test("the News badge counts unread BREAKING headlines only, and clears when the wire is opened", () => {
  const f = new ExchangeFeed();
  f.applyView(view());
  f.applyNews(item("a", false));
  assert.equal(f.unread, 0);
  f.applyNews(item("b", true)); f.applyNews(item("c", true));
  assert.equal(f.unread, 2);
  f.applyNews(item("c", true)); // a duplicate delivery does not double count
  assert.equal(f.unread, 2);
  f.setDrawer(true);
  assert.equal(f.unread, 0);
  f.applyNews(item("d", true)); // already reading the wire
  assert.equal(f.unread, 0);
  f.setDrawer(false);
  f.applyNews(item("e", true));
  assert.equal(f.unread, 1);
  assert.deepEqual(f.news.map((n) => n.id).slice(0, 2), ["e", "d"]);
});

test("a re-sent view keeps the headlines you've already seen and doesn't re-badge old news", () => {
  const f = new ExchangeFeed();
  f.applyView({ ...view(), news: [item("x", true)] });
  assert.equal(f.unread, 0);
  f.applyNews(item("y", true));
  f.markRead();
  f.applyView({ ...view(), news: [item("x", true), item("y", true), item("z", true)] });
  assert.equal(f.news.length, 3);
  assert.equal(f.unread, 0);
});
