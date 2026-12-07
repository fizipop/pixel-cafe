// Bean Street Exchange, the browser side: the Floor 7 Wall Street office layout (walkable, no overlaps, a door through the glass),
// the floor registry, the crew (traders, analyst, compliance and the Leaked Tipster), the live market mirror (candle merging,
// the unread News badge, the Tipster tallies) and the chart helpers.
import test from "node:test";
import assert from "node:assert/strict";
import {
  ALCOVE, BULL, COOLERS, DESKS, GAZETTE, DOOR, DOOR_SPOT, EXECS, EXEC_DESKS, EXCHANGE_PLANTS, PARTITION, QUILL_HOME, TIPSTER_HOME, TRADER_HOMES, VEE_HOME, WALL, X7,
  execGlass, floor7Solids,
} from "./exchangeLayout.ts";
import { DESK_IDLE, DESK_SHOUTS, exchangeCrew } from "./exchangeCrowd.ts";
import { readFileSync } from "node:fs";
import { LOOKS } from "./npcArt.ts";
import { WORLD_H, WORLD_W } from "./constants.ts";
import { FLOORS, FLOOR_NAMES, FLOOR7_X, STAIRS, WORLD_TOTAL_W, clampToFloor, floorBounds, floorOfX, isFloor } from "../shared/floors.ts";
import { ExchangeFeed } from "../net/exchangeFeed.ts";
import { SFX_NAMES } from "../lib/sfx.ts";
import { TIPS, TIPSTER_GREET, TIPSTER_LINES } from "../shared/tipster.ts";
import {
  ETF_BASKETS, INDEX_WEIGHTS, SESSION_LABEL, TECH_WEIGHTS, TICKERS, TICKER_INDEX, aggregateCandles, dayRange, type Candle, type ExTick, type ExView, type NewsItem,
} from "../shared/exchange.ts";

type Box = { x: number; y: number; w: number; h: number };
const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inBox = (p: { x: number; y: number }, b: Box) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
const solids = floor7Solids();

test("Floor 7 is on the elevator, its own world slice, and nothing else moved", () => {
  assert.ok(FLOORS.includes(7) && isFloor(7));
  assert.deepEqual(FLOORS, [1, 2, 3, 4, 5, 7, 8]); // Floor 6 stays the private rooms
  assert.equal(FLOOR_NAMES[7], "Floor 5 · Bean Street Exchange");
  assert.equal(floorBounds(7).x, FLOOR7_X);
  assert.equal(floorOfX(FLOOR7_X + 10), 7);
  assert.equal(floorOfX(FLOOR7_X - 500), 6);
  assert.equal(floorOfX(10), 1);
  assert.ok(WORLD_TOTAL_W >= FLOOR7_X + WORLD_W);
  assert.equal(floorOfX(FLOOR7_X + WORLD_W + 10), 7, "the gap before Floor 8 still counts as Floor 7");
  assert.deepEqual(clampToFloor(7, 0, -50), { x: FLOOR7_X, y: 0 });
  assert.equal(STAIRS[7].spot.x, FLOOR7_X + 72);
  assert.ok(STAIRS[7].arrive.x > FLOOR7_X);
});

test("the trading desk pods are inside the office, don't overlap anything, and you can stand at them", () => {
  assert.equal(DESKS.length, 12);
  assert.equal(new Set(DESKS.map((d) => d.id)).size, 12);
  const hall = { x: X7 + PARTITION.x - X7 + PARTITION.w, y: 0, w: WORLD_W, h: WORLD_H };
  for (const d of DESKS) {
    assert.ok(inBox(d.spot, hall) && d.spot.y < WORLD_H - 40, `${d.id} spot is on the office floor`);
    assert.ok(!solids.some((s) => inBox(d.spot, s)), `${d.id}: the spot is not inside a solid`);
    assert.ok(!solids.some((s) => inBox(d.seat, s)), `${d.id}: a trader can sit in the left chair`);
    for (const s of solids) if (s !== d.solid) assert.ok(!hit(d.solid, s), `${d.id} overlaps another solid`);
  }
});

test("the glass partition has an office door: you can walk from the elevator to the trading floor, and the brass Bull and the alcove are outside it", () => {
  assert.ok(DOOR.y1 - DOOR.y0 >= 48, "the doorway is wide enough for a player");
  assert.ok(!solids.some((s) => inBox(DOOR_SPOT, s)), "the door is clear");
  assert.ok(!solids.some((s) => inBox({ x: STAIRS[7].arrive.x, y: STAIRS[7].arrive.y }, s)), "you arrive in the clear");
  assert.ok(solids.some((s) => inBox({ x: PARTITION.x + 4, y: DOOR.y0 - 40 }, s)) && solids.some((s) => inBox({ x: PARTITION.x + 4, y: DOOR.y1 + 40 }, s)), "glass above and below the door");
  assert.ok(BULL.x + BULL.w < PARTITION.x, "the Bull stands in the lobby, just outside the door");
  assert.ok(Math.abs(BULL.y + BULL.h / 2 - DOOR_SPOT.y) < 140, "close to the entrance");
  assert.ok(ALCOVE.x + ALCOVE.w < PARTITION.x && Math.abs(ALCOVE.y - DOOR.y1) < 60, "the alcove is in the hallway right outside the entrance");
  assert.ok(!solids.some((s) => inBox(TIPSTER_HOME, s)));
});

test("the executive corner offices are glass boxes with a door gap, and the coolers, plants and wall boards all fit", () => {
  assert.equal(EXECS.length, 2);
  for (const e of EXECS) {
    assert.ok(e.x > PARTITION.x && e.x + e.w <= X7 + WORLD_W - 32 && e.y > 96 && e.y + e.h < WORLD_H - 32, `${e.id} on the floor`);
    const gap = { x: e.x + 2, y: (e.doorY0 + e.doorY1) / 2 };
    assert.ok(!execGlass(e).some((g) => inBox(gap, g)), "a door gap in the glass");
    for (const d of DESKS) assert.ok(!hit({ x: e.x, y: e.y, w: e.w, h: e.h }, d.solid), "no pod inside an office");
  }
  for (const d of EXEC_DESKS) assert.ok(EXECS.some((e) => inBox(d, e)));
  for (const w of [WALL.heat, WALL.candleL, WALL.clock, WALL.board, WALL.candleR, WALL.ticker]) assert.ok(w.x >= X7 + PARTITION.x - X7 && w.x + w.w <= X7 + WORLD_W && w.y >= 0 && w.y + w.h <= 96, "on the back wall");
  assert.ok(WALL.ticker.w > 700 && WALL.ticker2.w > 700, "two long LED ribbons");
  for (const p of EXCHANGE_PLANTS) assert.ok(!DESKS.some((d) => inBox({ x: p[0], y: p[1] }, d.solid)));
  for (const c of COOLERS) assert.ok(!DESKS.some((d) => inBox(c, d.solid)));
  assert.ok(!DESKS.some((d) => hit(d.solid, STAIRS[7].solid)));
  assert.ok(!solids.some((s) => inBox(QUILL_HOME, s) || inBox(VEE_HOME, s)));
});

test("the crew: eight traders typing at their pods, the analyst, compliance and the Leaked Tipster, all drawn and all on Floor 7", () => {
  const crew = exchangeCrew();
  assert.equal(crew.length, 11);
  assert.equal(new Set(crew.map((c) => c.id)).size, 11);
  for (const c of crew) { assert.equal(c.floor, 7); assert.ok(LOOKS[c.id], `${c.id} has pixel art`); assert.ok(c.lines.length >= 2); }
  const traders = crew.filter((c) => c.id.startsWith("tr_"));
  assert.equal(traders.length, 8);
  for (const t of traders) { assert.equal(t.idle, "type"); assert.ok(DESKS.some((d) => d.seat.x === t.home.x && d.seat.y === t.home.y), `${t.id} sits at a pod`); assert.ok(!solids.some((s) => inBox(t.home, s))); }
  assert.deepEqual(TRADER_HOMES.length, 8);
  assert.equal(new Set(TRADER_HOMES.map((p) => `${p.x},${p.y}`)).size, 8, "no two traders share a chair");
  const vee = crew.find((c) => c.id === "vee")!;
  assert.ok(vee.lines.some((l) => /can't be bought with real money, cashed out or traded/.test(l)), "compliance states the play-money rule");
  for (const m of ["bull", "bear", "panic", "calm", "sleep"] as const) { assert.ok(DESK_SHOUTS[m].length >= 3); assert.ok(DESK_IDLE[m]); }
  assert.equal(DESK_IDLE.bull, "hype");
  assert.equal(DESK_IDLE.calm, "type");
});

test("the trench-coated Leaked Tipster lurks in the alcove outside the entrance with sketchy patter and a trench-coat sprite", () => {
  const eddie = exchangeCrew().find((c) => c.id === "shade")!;
  assert.ok(eddie);
  assert.equal(eddie.tag, "Leaked Tipster");
  assert.deepEqual(eddie.home, TIPSTER_HOME);
  assert.ok(inBox(eddie.home, ALCOVE), "he stands in the alcove");
  assert.deepEqual(eddie.greet, TIPSTER_GREET);
  assert.deepEqual(eddie.lines, TIPSTER_LINES);
  assert.ok(eddie.lines.some((l) => /refund/i.test(l)) && eddie.lines.some((l) => /not financial advice/i.test(eddie.greet!.join(" ") + l)));
  const look = LOOKS.shade;
  assert.ok(look && look.pal.G && look.overlays.some(([row, , pat]) => row === 4 && /G{4,}/.test(pat)), "sunglasses on the eye row");
  assert.ok(look.overlays.some(([row]) => row === 0 || row === 1), "a hat");
  assert.ok(TIPS.length === 3 && TIPS[0].price < TIPS[1].price && TIPS[1].price < TIPS[2].price);
});

test("the market now lists 54 tickers, the baskets use real tickers and sum to one; the bell and alarm sounds still exist", () => {
  const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
  assert.equal(TICKERS.length, 54);
  assert.ok(Math.abs(sum(INDEX_WEIGHTS) - 1) < 1e-9);
  assert.ok(Math.abs(sum(TECH_WEIGHTS) - 1) < 1e-9);
  for (const [etf, basket] of Object.entries(ETF_BASKETS)) {
    assert.ok(Math.abs(sum(basket) - 1) < 1e-9, etf);
    assert.equal(TICKERS[TICKER_INDEX[etf]].kind, "etf");
    for (const m of Object.keys(basket)) assert.notEqual(TICKERS[TICKER_INDEX[m]].kind, "etf", `${etf} holds ${m}`);
  }
  for (const s of [...Object.keys(INDEX_WEIGHTS), ...Object.keys(TECH_WEIGHTS)]) assert.ok(s in TICKER_INDEX);
  assert.equal(SESSION_LABEL.closed, "OVERNIGHT");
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
  now: 100_000, gm: 100, prices: TICKERS.map((t) => t.price0), halts: TICKERS.map(() => 0), day: TICKERS.map(() => 0), vol: TICKERS.map(() => 0), floats: TICKERS.map((t) => t.floatM), tiers: TICKERS.map((t) => t.group),
  candles: TICKERS.map((t) => [[90, t.price0, t.price0, t.price0, t.price0, 5] as Candle]), days: TICKERS.map(() => []),
  idx: 1000, idxChg: 0, mood: "calm", breaker: null, news: [], account: { pos: [], opts: [], realized: 0, trades: 0, history: [] }, beans: 500,
  tip: { burns: 3, hits: 1, sold: 4 }, mine: { burns: 1, hits: 0, spent: 100 }, tips: [{ id: "t1", sym: "PENY", tier: "bronze", fireAt: 130 }],
});
const tick = (gm: number, p = 1): ExTick => ({
  now: gm * 1000, gm, prices: TICKERS.map((t) => t.price0 * p), halts: TICKERS.map(() => 0), day: TICKERS.map(() => p - 1), vol: TICKERS.map(() => 1), floats: TICKERS.map((t) => t.floatM), tiers: TICKERS.map((t) => t.group),
  cur: TICKERS.map((t) => [gm - (gm % 15), t.price0, t.price0 * p, t.price0, t.price0 * p, 3] as Candle), idx: 1000 * p, idxChg: p - 1, mood: "bull", breaker: null, tip: { burns: 5, hits: 2, sold: 7 },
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

test("the Tipster tallies and the cooking leaks come with the view, tick forward, and a resolved leak updates your burns and hits", () => {
  const f = new ExchangeFeed();
  f.applyView(view());
  assert.deepEqual(f.tip, { burns: 3, hits: 1, sold: 4 });
  assert.equal(f.tips.length, 1);
  f.applyTick(tick(120)); // not yet due
  assert.equal(f.tips.length, 1);
  assert.deepEqual(f.tip, { burns: 5, hits: 2, sold: 7 });
  f.applyTick(tick(131)); // the "buyout" time has passed
  assert.equal(f.tips.length, 0);
  let seen = 0;
  f.onNote(() => { seen++; });
  f.note({ kind: "tip", text: "No refunds.", beans: 0, mine: { burns: 2, hits: 0, spent: 100 }, tip: { burns: 6, hits: 2, sold: 7 }, hit: false });
  assert.equal(seen, 1);
  assert.deepEqual(f.mine, { burns: 2, hits: 0, spent: 100 });
  assert.equal(f.tip.burns, 6);
  f.applyTip({ beans: 77, mine: { burns: 2, hits: 0, spent: 600 }, tip: { burns: 6, hits: 2, sold: 8 }, tips: [{ id: "t2", sym: "DUST", tier: "executive", fireAt: 170 }] });
  assert.equal(f.beans, 77);
  assert.equal(f.tips[0].sym, "DUST");
});

test("the Gazette newsstand is in the lobby: solid, reachable from its spot, and clear of everything else", () => {
  assert.ok(GAZETTE.x + GAZETTE.w < PARTITION.x, "in the lobby, outside the glass");
  assert.ok(GAZETTE.x > X7 && GAZETTE.y > 96);
  assert.ok(!solids.some((s) => inBox(GAZETTE.spot, s)), "you can stand at it");
  assert.ok(solids.some((s) => s.x === GAZETTE.solid.x && s.y === GAZETTE.solid.y), "it is solid");
  for (const s of solids) if (s !== GAZETTE.solid) assert.ok(!hit(GAZETTE.solid, s), "overlaps nothing");
  assert.ok(Math.hypot(GAZETTE.spot.x - (GAZETTE.x + GAZETTE.w / 2), GAZETTE.spot.y - (GAZETTE.y + GAZETTE.h)) < 60);
  for (const c of COOLERS) assert.ok(Math.hypot(c.x - GAZETTE.spot.x, c.y - GAZETTE.spot.y) > GAZETTE.reach, "the cooler's prompt is not the newsstand's");
});

test("the Gazette is a flippable newspaper: page buttons, a ticker jump, left/right arrow keys, a page for each of the 54 tickers, and it opens from the floor and the Terminal", () => {
  const g = readFileSync(new URL("../components/exchange/Gazette.tsx", import.meta.url), "utf8");
  for (const needle of ["ArrowRight", "ArrowLeft", "gz-prev", "gz-next", "gz-select", "gz-jump", "ex:gazette", "gz-flip-next", "12-year analyst targets", "Upcoming catalysts", "Past catalysts", "On the Wire", "gz-next-report", "earn-chart"]) assert.ok(g.includes(needle), needle);
  assert.ok(readFileSync(new URL("../components/exchange/Terminal.tsx", import.meta.url), "utf8").includes("open-gazette"), "a button in the Terminal");
  assert.ok(readFileSync(new URL("./CafeScene.ts", import.meta.url), "utf8").includes("onOpenGazette"), "the newsstand on the floor");
  assert.ok(readFileSync(new URL("../app/globals.css", import.meta.url), "utf8").includes("gz-flip-prev"), "the page-turn animation");
  assert.equal(TICKERS.length, 54);
});
