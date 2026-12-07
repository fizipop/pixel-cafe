/* eslint-disable @typescript-eslint/no-explicit-any */
// Bean Street Exchange: the in-game clock and its sessions, the 44 tickers, the chaos events (insider selling, sweeps, dilution,
// pump & dump, rug pulls, circuit breakers), spot long/short trading, stops, options and persistence. Everything is Cafe Beans.
import test from "node:test";
import assert from "node:assert/strict";
import { Room, type Conn } from "./room.ts";
import { MemoryRepository, sanitizeData, emptyData } from "./repository.ts";
import { sanitizeExchange } from "./exchangeData.ts";
import { STAIRS } from "../src/shared/floors.ts";
import { mulberry32 } from "../src/shared/arcade.ts";
import {
  EX, EXPIRIES, TICKERS, TICKER_BY_SYM, T_AFTER_END, T_CLOSE, T_OPEN, T_PRE, contractSize, equitySession, expiryMinutes, gameMinute, intrinsic, minuteOfDay,
  optionFair, sessionOf, tradableMinutes, strikeFor, bsPrice, quoteFor, slippage, bookFor,
} from "../src/shared/exchange.ts";

function fake(id: string): Conn & { log: { event: string; payload: any }[] } {
  const log: { event: string; payload: any }[] = [];
  return { id, log, emit: (event, payload) => void log.push({ event, payload }), emitVolatile: (event, payload) => void log.push({ event, payload }) };
}
const pixels = Array.from({ length: 1024 }, (_, i) => (i % 7 === 0 ? "#ff0000" : ""));
/** A day number (any) and a minute of the day, as a wall-clock time in ms. */
const at = (day: number, minute: number) => day * 1440 * 1000 + minute * 1000;

function setup(minute = 10 * 60, seed = 7, repo = new MemoryRepository()) {
  const now = { t: at(20000, minute) };
  const room = new Room({ now: () => now.t, schedule: () => {}, repo, rng: mulberry32(seed), exchangeRng: mulberry32(seed * 31 + 5) });
  const conns = new Map<string, ReturnType<typeof fake>>();
  const add = (id: string, beans = 2000) => {
    const c = fake(id); conns.set(id, c);
    assert.equal(room.join(c, { clientId: id, name: id, pixels, beans }).ok, true);
    room.arcade.wallets.set(id, beans);
  };
  const up = (id: string) => {
    const p = room.players.get(id)!;
    p.state.x = STAIRS[1].spot.x; p.state.y = STAIRS[1].spot.y;
    assert.equal(room.goFloor(id, { floor: 7 }).ok, true);
  };
  const ex = (id: string, ev: string, d?: any) => room.exchangeEvent(id, ev as any, d) as any;
  const beans = (id: string) => room.arcade.wallets.balance(id);
  /** Advance in-game minutes (a real second each), ticking the room as the server does. */
  const adv = (minutes: number) => { for (let i = 0; i < minutes; i++) { now.t += 1000; room.tick(); } };
  room.tick(); // starts the market (a fresh one warms up with a day and a half of history)
  return { room, add, up, ex, beans, now, adv, conns, repo, X: room.exchange };
}
const priceOf = (r: ReturnType<typeof setup>, s: string) => r.X.rec.t[s].p;

// ------------------------------------------------------------------------------------------------ the clock
test("the in-game clock: one real second is one in-game minute, a day is 24 real minutes", () => {
  assert.equal(gameMinute(5000), 5);
  assert.equal(minuteOfDay(1440 + 90), 90);
  assert.equal(minuteOfDay(-1), 1439);
});

test("sessions follow the clock: 04:00 pre, 09:30 open, 16:00 after-hours, 20:00 closed; crypto never sleeps", () => {
  assert.equal(equitySession(T_PRE - 1), "closed");
  assert.equal(equitySession(T_PRE), "pre");
  assert.equal(equitySession(T_OPEN - 1), "pre");
  assert.equal(equitySession(T_OPEN), "open");
  assert.equal(equitySession(T_CLOSE - 1), "open");
  assert.equal(equitySession(T_CLOSE), "after");
  assert.equal(equitySession(T_AFTER_END - 1), "after");
  assert.equal(equitySession(T_AFTER_END), "closed");
  assert.equal(equitySession(1440 + 2 * 60), "closed");
  for (let m = 0; m < 1440; m += 37) assert.equal(sessionOf(TICKER_BY_SYM.BBTC, m), "crypto");
});

test("expiries and candles are on the fast clock: 30m = 30 real seconds, close = next 16:00 bell (crypto: midnight)", () => {
  assert.equal(expiryMinutes("30m", TICKER_BY_SYM.BEAN, 600), 30);
  assert.equal(expiryMinutes("3h", TICKER_BY_SYM.BEAN, 600), 180);
  assert.equal(expiryMinutes("close", TICKER_BY_SYM.BEAN, 10 * 60), 6 * 60); // 10:00 -> 16:00
  assert.equal(expiryMinutes("close", TICKER_BY_SYM.BEAN, 15 * 60 + 58), 24 * 60 + 2); // too close to the bell: tomorrow's
  assert.equal(expiryMinutes("close", TICKER_BY_SYM.BBTC, 23 * 60), 60);
  assert.equal(EX.CANDLE_MIN, 15);
  assert.ok(EXPIRIES.every((e) => e.min <= 180));
});

test("tradable minutes skip the equities' overnight pause but never crypto's", () => {
  assert.equal(tradableMinutes(TICKER_BY_SYM.BEAN, 19 * 60, 19 * 60 + 90), 60); // 19:00-20:00 only
  assert.equal(tradableMinutes(TICKER_BY_SYM.BEAN, 21 * 60, 23 * 60), 0);
  assert.equal(tradableMinutes(TICKER_BY_SYM.BBTC, 21 * 60, 23 * 60), 120);
  assert.equal(tradableMinutes(TICKER_BY_SYM.BEAN, 20 * 60, 1440 + 5 * 60), 60); // 04:00-05:00 next day
});

// ------------------------------------------------------------------------------------------------ the tickers
test("the original 24 tickers are all still there, first and in order, at the specified prices", () => {
  assert.ok(TICKERS.length >= 24);
  assert.equal(TICKERS.slice(0, 24).filter((t) => t.kind === "crypto").length, 4);
  assert.equal(new Set(TICKERS.map((t) => t.sym)).size, TICKERS.length);
  const want: Record<string, number> = { BEAN: 1450, FRIL: 980, NVDAX: 1280, AAPLB: 740, AMZNX: 660, BOWL: 240, ROST: 185, PETS: 310, CRDO: 420, GAME: 275, CAFE: 520, TECHB: 460, "3XBULL": 190, "3XBEAR": 160, SKCH: 48, WVRN: 72, LAVA: 34, PENY: 2.4, RUMR: 0.85, CRMB: 0.25, BBTC: 4200, BETH: 1150, DOGEB: 1.6, RUGZ: 4.8 };
  for (const [s, p] of Object.entries(want)) assert.equal(TICKER_BY_SYM[s].price0, p, s);
  assert.deepEqual(TICKERS.slice(0, 24).map((t) => t.group), ["blue", "blue", "blue", "blue", "blue", "mid", "mid", "mid", "mid", "mid", "etf", "etf", "etf", "etf", "low", "low", "low", "penny", "penny", "penny", "crypto", "crypto", "crypto", "crypto"]);
});

test("a fresh market starts with history, news, and prices near where they belong", () => {
  const r = setup();
  const v = r.X.rec;
  for (const s of TICKERS) {
    const t = v.t[s.sym];
    assert.ok(t.candles.length > 20, `${s.sym} has candles`);
    assert.ok(t.p > s.price0 * 0.4 && t.p < s.price0 * 2.5, `${s.sym} ${t.p} stays near ${s.price0}`);
    assert.equal(t.halt, 0);
  }
  assert.ok(v.news.length > 0);
  assert.ok(v.idx > 800 && v.idx < 1300);
});

test("the market is the same for everyone: two servers with the same seed and clock agree", () => {
  const a = setup(10 * 60, 3), b = setup(10 * 60, 3);
  a.adv(90); b.adv(90);
  assert.deepEqual(a.X.tickPayload(a.now.t).prices, b.X.tickPayload(b.now.t).prices);
  const c = setup(10 * 60, 4);
  c.adv(90);
  assert.notDeepEqual(a.X.tickPayload(a.now.t).prices, c.X.tickPayload(c.now.t).prices);
});

test("equities freeze overnight while crypto keeps moving", () => {
  const r = setup(20 * 60 + 5, 11); // 20:05, closed
  const eq = TICKERS.filter((t) => t.kind !== "crypto").map((t) => priceOf(r, t.sym));
  const cr = TICKERS.filter((t) => t.kind === "crypto").map((t) => priceOf(r, t.sym));
  r.adv(120);
  assert.deepEqual(TICKERS.filter((t) => t.kind !== "crypto").map((t) => priceOf(r, t.sym)), eq);
  assert.notDeepEqual(TICKERS.filter((t) => t.kind === "crypto").map((t) => priceOf(r, t.sym)), cr);
});

test("candles are 15 in-game minutes and carry volume", () => {
  const r = setup(10 * 60, 5);
  r.adv(45);
  const c = r.X.rec.t.BEAN.candles;
  const last = c[c.length - 1], prev = c[c.length - 2];
  assert.equal(last[0] % 15, 0);
  assert.equal(last[0] - prev[0], 15);
  assert.ok(last[2] >= last[1] && last[3] <= last[1] && last[5] > 0);
});

test("the opening and closing bells fire on the in-game clock and reach the floor", () => {
  const r = setup(9 * 60 + 28, 2);
  r.add("a"); r.up("a");
  const log = r.conns.get("a")!.log;
  r.adv(5);
  const alerts = log.filter((l) => l.event === "ex:alert").map((l) => l.payload.kind);
  assert.ok(alerts.includes("bell-open"));
  const r2 = setup(15 * 60 + 58, 2);
  r2.add("a"); r2.up("a");
  r2.adv(4);
  assert.ok(r2.conns.get("a")!.log.some((l) => l.event === "ex:alert" && l.payload.kind === "bell-close"));
  assert.ok(r2.X.rec.news.some((n) => n.kind === "bell" && /CLOSING BELL/.test(n.head)));
});

test("every player on the server gets the same news; ticks go to Floor 7 and terminal subscribers only", () => {
  const r = setup(10 * 60, 9);
  r.add("a"); r.add("b"); r.add("c");
  r.up("a");
  r.ex("b", "ex:join"); // a terminal opened from anywhere (read-only)
  r.X.force("macro-crash");
  r.adv(2);
  for (const id of ["a", "b", "c"]) assert.ok(r.conns.get(id)!.log.some((l) => l.event === "ex:news" && l.payload.kind === "macro" && l.payload.breaking), `${id} saw the wire`);
  assert.ok(r.conns.get("a")!.log.some((l) => l.event === "ex:tick"));
  assert.ok(r.conns.get("b")!.log.some((l) => l.event === "ex:tick"));
  assert.ok(!r.conns.get("c")!.log.some((l) => l.event === "ex:tick"));
});

// ------------------------------------------------------------------------------------------------ chaos events
test("insider selling dumps a high flyer and files a Form 4", () => {
  const r = setup(11 * 60, 21);
  const p0 = priceOf(r, "NVDAX");
  r.X.force("insider", "NVDAX");
  r.adv(7);
  assert.ok(priceOf(r, "NVDAX") < p0 * 0.98 || r.X.rec.t.NVDAX.p < p0, "price fell");
  const n = r.X.rec.news.find((x) => x.kind === "insider");
  assert.ok(n && /FORM 4/.test(n.head) && n.sym === "NVDAX" && n.breaking);
});

test("a liquidity sweep warns, wicks through the level, then snaps back", () => {
  const r = setup(11 * 60, 33);
  r.X.force("sweep", "BEAN");
  assert.ok(r.X.rec.news.some((n) => n.kind === "sweep" && /SWEEP WARNING/.test(n.head)));
  const ev0 = r.X.rec.t.BEAN.ev!;
  assert.equal(ev0.k, "warn");
  const lvl = ev0.lvl, dir = ev0.dir;
  let extreme = lvl;
  for (let i = 0; i < 14; i++) { r.adv(1); extreme = dir < 0 ? Math.min(extreme, priceOf(r, "BEAN")) : Math.max(extreme, priceOf(r, "BEAN")); }
  assert.ok(r.X.rec.news.some((n) => n.kind === "sweep" && /LIQUIDITY SWEEP/.test(n.head)));
  assert.ok(Math.abs(extreme / lvl - 1) >= 0.025, `wicked ${(extreme / lvl - 1) * 100}%`);
  assert.ok(Math.abs(priceOf(r, "BEAN") / lvl - 1) < Math.abs(extreme / lvl - 1) * 0.7, "snapped back most of the way");
});

test("a sweep hunts a stop: the stop-loss fills on the wick", () => {
  const r = setup(11 * 60, 35);
  r.add("a", 100_000_000); r.up("a");
  assert.equal(r.ex("a", "ex:order", { sym: "BEAN", side: "buy", qty: 10 }).ok, true);
  const p = priceOf(r, "BEAN");
  assert.equal(r.ex("a", "ex:stop", { sym: "BEAN", price: p * 0.97 }).ok, true);
  r.X.rec.t.BEAN.ev = { k: "warn", left: 1, drift: 0, lvl: p, dir: -1, mag: 0.07 }; // a hard wick down
  r.adv(2);
  assert.equal(r.X.account("a").pos.length, 0, "stopped out");
  assert.ok(r.conns.get("a")!.log.some((l) => l.event === "ex:note" && l.payload.kind === "stop"));
});

test("dilution knocks 25-45% off a rallied low-float stock and expands its float", () => {
  const r = setup(11 * 60, 41);
  const t = r.X.rec.t.SKCH;
  t.p = TICKER_BY_SYM.SKCH.price0 * 1.5;
  const p0 = t.p, f0 = t.floatM;
  r.X.force("dilution", "SKCH");
  r.adv(1);
  const drop = 1 - t.p / p0;
  assert.ok(drop > 0.2 && drop < 0.5, `drop ${drop}`);
  assert.ok(t.floatM > f0 * 1.25);
  assert.ok(r.X.rec.news.some((n) => n.kind === "dilution" && /offering/.test(n.head)));
});

test("a pump sends a penny stock vertical, then the dump hands it back", () => {
  const r = setup(11 * 60, 51);
  const p0 = priceOf(r, "RUMR");
  r.X.force("pump", "RUMR");
  let top = p0;
  for (let i = 0; i < 24; i++) { r.adv(1); top = Math.max(top, priceOf(r, "RUMR")); }
  assert.ok(top > p0 * 1.4, `peak ${top / p0}`);
  assert.ok(r.X.rec.news.some((n) => n.kind === "dump" && /PUMP & DUMP/.test(n.head)));
  for (let i = 0; i < 60 && r.X.rec.t.RUMR.ev; i++) r.adv(1); // let the dump finish (a halt can pause it)
  assert.ok(priceOf(r, "RUMR") < top * 0.8, "gave it back");
});

test("a short squeeze rips a low-float stock", () => {
  const r = setup(11 * 60, 61);
  const p0 = priceOf(r, "SKCH");
  r.X.force("squeeze", "SKCH");
  let top = p0;
  for (let i = 0; i < 8; i++) { r.adv(1); top = Math.max(top, priceOf(r, "SKCH")); }
  assert.ok(top > p0 * 1.15, `peak ${top / p0}`);
});

test("a rug pull takes 85-99% off a coin, halts it and sounds the circuit-breaker alarm", () => {
  const r = setup(11 * 60, 71);
  r.add("a"); r.up("a");
  const p0 = priceOf(r, "RUGZ");
  r.X.force("rug", "RUGZ");
  const t = r.X.rec.t.RUGZ;
  const drop = 1 - t.p / p0;
  assert.ok(drop >= 0.84 && drop <= 0.995, `drop ${drop}`);
  assert.ok(t.halt > r.X.gm);
  assert.equal(r.X.mood(), "panic");
  assert.ok(r.X.rec.breaker && r.X.rec.breaker.rug && r.X.rec.breaker.sym === "RUGZ");
  assert.ok(r.conns.get("a")!.log.some((l) => l.event === "ex:alert" && l.payload.kind === "rug"));
  assert.ok(r.X.rec.news.some((n) => n.kind === "rug" && /RUG PULL/.test(n.head)));
  // halted: nobody can trade it
  const o = r.ex("a", "ex:order", { sym: "RUGZ", side: "buy", qty: 10 });
  assert.equal(o.ok, false);
  assert.match(o.reason, /HALTED/);
  r.adv(30);
  assert.equal(t.halt, 0, "trading resumes");
  assert.equal(r.ex("a", "ex:order", { sym: "RUGZ", side: "buy", qty: 10 }).ok, true);
});

test("a fast 15% fall trips the circuit breaker: a halt, a red banner and a headline", () => {
  const r = setup(11 * 60, 81);
  r.add("a"); r.up("a");
  const t = r.X.rec.t.GAME;
  t.p = Math.round(t.p * 0.8 * 10000) / 10000; // an 20% air pocket inside the 10 minute window
  r.adv(1);
  assert.ok(t.halt > r.X.gm, "halted");
  assert.ok(r.X.rec.news.some((n) => n.kind === "breaker" && /CIRCUIT BREAKER: GAME/.test(n.head)));
  assert.ok(r.conns.get("a")!.log.some((l) => l.event === "ex:alert" && l.payload.kind === "breaker"));
  assert.equal(r.X.tickPayload().breaker?.sym, "GAME");
  assert.equal(r.ex("a", "ex:order", { sym: "GAME", side: "buy", qty: 1 }).ok, false);
});

test("a market crash makes the 3x inverse ETF spike while the 3x bull ETF falls", () => {
  const r = setup(11 * 60, 91);
  const bull = priceOf(r, "3XBULL"), bear = priceOf(r, "3XBEAR"), cafe = priceOf(r, "CAFE");
  r.X.force("macro-crash");
  r.adv(16);
  assert.ok(priceOf(r, "CAFE") < cafe, "index ETF fell");
  assert.ok(priceOf(r, "3XBULL") < bull * 0.95, "3x bull fell hard");
  assert.ok(priceOf(r, "3XBEAR") > bear * 1.05, "3x inverse spiked");
});

test("news about a closed equity becomes a gap at the pre-market open", () => {
  const r = setup(22 * 60, 101); // 22:00, closed
  const p0 = priceOf(r, "PETS");
  r.X.force("earnings", "PETS");
  assert.notEqual(r.X.rec.t.PETS.gap, 0);
  r.adv(2);
  assert.equal(priceOf(r, "PETS"), p0, "still closed, frozen");
  r.adv(5 * 60 + 57); // up to 03:59: nothing moved all night (more overnight news only piles onto the gap)
  assert.equal(priceOf(r, "PETS"), p0, "frozen right through the night");
  const gap = r.X.rec.t.PETS.gap;
  assert.notEqual(gap, 0, "the overnight news is waiting as a gap");
  r.adv(1); // the 04:00 step: the gap lands
  assert.ok(Math.abs(Math.log(priceOf(r, "PETS") / p0) - gap) < 0.03, "gapped by the overnight news");
});

// ------------------------------------------------------------------------------------------------ trading
test("you can only trade from Floor 7", () => {
  const r = setup();
  r.add("a");
  const o = r.ex("a", "ex:order", { sym: "BEAN", side: "buy", qty: 1 });
  assert.equal(o.ok, false);
  assert.match(o.reason, /Floor 5/);
  assert.equal(r.beans("a"), 2000);
  assert.equal(r.ex("a", "ex:join").ok, true); // looking is fine
});

test("buying takes beans first; selling pays them back; a round trip always loses to spread and slippage", () => {
  const r = setup(10 * 60, 13);
  r.add("a", 10_000_000); r.up("a");
  const b0 = r.beans("a");
  const buy = r.ex("a", "ex:order", { sym: "BOWL", side: "buy", qty: 100 });
  assert.equal(buy.ok, true);
  assert.equal(r.beans("a"), b0 + buy.fill.beans);
  assert.ok(buy.fill.beans < 0);
  assert.equal(r.X.account("a").pos[0].qty, 100);
  const sell = r.ex("a", "ex:order", { sym: "BOWL", side: "sell", qty: 100 });
  assert.equal(sell.ok, true);
  assert.equal(r.X.account("a").pos.length, 0);
  assert.ok(r.beans("a") < b0, "paid the spread");
  assert.ok(sell.fill.pnl < 0);
});

test("order sizes are uncapped: the wallet is the only limit", () => {
  const r = setup(10 * 60, 14);
  r.add("a", 5_000_000_000);
  r.room.arcade.wallets.set("a", 5_000_000_000);
  r.up("a");
  const o = r.ex("a", "ex:order", { sym: "CRMB", side: "buy", qty: 10_000_000 });
  assert.equal(o.ok, true);
  const poor = r.ex("a", "ex:order", { sym: "BEAN", side: "buy", qty: 900_000_000 });
  assert.equal(poor.ok, false);
  assert.match(poor.reason, /needs/);
  r.add("b", 100);
  r.up("b");
  assert.equal(r.ex("b", "ex:order", { sym: "BEAN", side: "buy", qty: 1 }).ok, false);
  assert.equal(r.beans("b"), 100);
});

test("a big order slips and moves the price, but never pays for itself", () => {
  const r = setup(10 * 60, 15);
  r.add("a", 900_000_000_000); r.room.arcade.wallets.set("a", 900_000_000_000); r.up("a");
  const p0 = priceOf(r, "LAVA");
  const b0 = r.beans("a");
  const buy = r.ex("a", "ex:order", { sym: "LAVA", side: "buy", qty: 400_000 });
  assert.equal(buy.ok, true);
  assert.ok(buy.fill.price > p0, "paid up");
  assert.ok(priceOf(r, "LAVA") > p0, "pushed the price");
  const sell = r.ex("a", "ex:order", { sym: "LAVA", side: "sell", qty: 400_000 });
  assert.equal(sell.ok, true);
  assert.ok(r.beans("a") < b0, "round trip loses");
});

test("equities can't be traded while closed (20:00-04:00), crypto always can", () => {
  const r = setup(22 * 60, 16);
  r.add("a", 10_000_000); r.up("a");
  const o = r.ex("a", "ex:order", { sym: "BEAN", side: "buy", qty: 1 });
  assert.equal(o.ok, false);
  assert.match(o.reason, /closed/);
  assert.equal(r.ex("a", "ex:order", { sym: "BBTC", side: "buy", qty: 1 }).ok, true);
  r.adv(6 * 60); // 04:00 pre-market
  assert.equal(equitySession(r.X.gm), "pre");
  assert.equal(r.ex("a", "ex:order", { sym: "BEAN", side: "buy", qty: 1 }).ok, true);
});

test("spreads widen and the book thins in pre-market and after-hours", () => {
  const spec = TICKER_BY_SYM.BOWL;
  const open = quoteFor(spec, 240, "open"), pre = quoteFor(spec, 240, "pre"), after = quoteFor(spec, 240, "after"), closed = quoteFor(spec, 240, "closed");
  assert.ok(pre.spreadBps > open.spreadBps * 2 && after.spreadBps > pre.spreadBps);
  assert.ok(pre.liqBeans < open.liqBeans && after.liqBeans < open.liqBeans);
  assert.equal(closed.tradable, false);
  assert.ok(slippage(pre.spreadBps, 1e9, pre.liqBeans).fill > slippage(open.spreadBps, 1e9, open.liqBeans).fill);
  const book = bookFor(spec, 240, "open", 600);
  assert.equal(book.bids.length, 8);
  assert.ok(book.bids[0].price < book.asks[0].price);
  assert.deepEqual(book, bookFor(spec, 240, "open", 600));
});

test("shorting escrows the full value; covering returns it plus profit; a squeeze gets you margin-called", () => {
  const r = setup(10 * 60, 17);
  r.add("a", 10_000_000); r.up("a");
  const b0 = r.beans("a");
  const sh = r.ex("a", "ex:order", { sym: "PENY", side: "short", qty: 1000 });
  assert.equal(sh.ok, true);
  const escrow = -sh.fill.beans;
  assert.equal(r.beans("a"), b0 - escrow);
  assert.equal(r.ex("a", "ex:order", { sym: "PENY", side: "buy", qty: 1 }).ok, false, "can't go long while short");
  r.X.rec.t.PENY.p = roundTo(r.X.rec.t.PENY.p * 0.6);
  const cov = r.ex("a", "ex:order", { sym: "PENY", side: "cover", qty: 1000 });
  assert.equal(cov.ok, true);
  assert.ok(r.beans("a") > b0, "shorting a fall made beans");
  // now a short that is squeezed: closed out, and the loss can never exceed the escrow
  const b1 = r.beans("a");
  const sh2 = r.ex("a", "ex:order", { sym: "PENY", side: "short", qty: 1000 });
  assert.equal(sh2.ok, true);
  r.X.rec.t.PENY.p = roundTo(r.X.rec.t.PENY.p * 2.5);
  r.adv(1);
  assert.equal(r.X.account("a").pos.length, 0, "liquidated");
  assert.ok(r.beans("a") >= b1 + sh2.fill.beans, "lost at most the escrow");
  assert.ok(r.conns.get("a")!.log.some((l) => l.event === "ex:note" && l.payload.kind === "liquidated"));
});
const roundTo = (p: number) => Math.round(p * 10000) / 10000;

test("stops are validated: a long's below the price, a short's above, null clears", () => {
  const r = setup(10 * 60, 18);
  r.add("a", 10_000_000); r.up("a");
  assert.equal(r.ex("a", "ex:stop", { sym: "BEAN", price: 1 }).ok, false, "no position");
  r.ex("a", "ex:order", { sym: "BEAN", side: "buy", qty: 2 });
  const p = priceOf(r, "BEAN");
  assert.equal(r.ex("a", "ex:stop", { sym: "BEAN", price: p * 1.1 }).ok, false);
  assert.equal(r.ex("a", "ex:stop", { sym: "BEAN", price: p * 0.9 }).ok, true);
  assert.ok(r.X.account("a").pos[0].stop);
  assert.equal(r.ex("a", "ex:stop", { sym: "BEAN", price: null }).ok, true);
  assert.equal(r.X.account("a").pos[0].stop, null);
});

test("orders are validated: whole positive quantities, real tickers and sides", () => {
  const r = setup(10 * 60, 19);
  r.add("a", 10_000_000); r.up("a");
  for (const bad of [{ sym: "NOPE", side: "buy", qty: 1 }, { sym: "BEAN", side: "buy", qty: 0 }, { sym: "BEAN", side: "buy", qty: 1.5 }, { sym: "BEAN", side: "buy", qty: -3 }, { sym: "BEAN", side: "buy", qty: "9" }, { sym: "BEAN", side: "lend", qty: 1 }, { sym: "BEAN", side: "buy", qty: 1e12 }, { sym: "constructor", side: "buy", qty: 1 }, { sym: "BEAN", side: "sell", qty: 1 }]) {
    assert.equal(r.ex("a", "ex:order", bad).ok, false, JSON.stringify(bad));
  }
  assert.equal(r.beans("a"), 10_000_000);
});

// ------------------------------------------------------------------------------------------------ options
test("option maths: Black-Scholes sanity, strikes, ITM/ATM/OTM and in-the-money payoff", () => {
  assert.ok(Math.abs(bsPrice(100, 100, 0.1, true) - bsPrice(100, 100, 0.1, false)) < 1e-6, "ATM call = ATM put at zero rates");
  assert.ok(bsPrice(100, 90, 0.1, true) > bsPrice(100, 110, 0.1, true));
  assert.equal(bsPrice(100, 90, 0, true), 10);
  const s = TICKER_BY_SYM.BEAN;
  assert.ok(strikeFor(s, 1000, -1) < 1000 && strikeFor(s, 1000, 1) > 1000 && strikeFor(s, 1000, 0) === 1000);
  assert.equal(intrinsic(true, 110, 100, 10), 100);
  assert.equal(intrinsic(false, 110, 100, 10), 0);
  assert.equal(contractSize(TICKER_BY_SYM.BBTC), 1);
  assert.ok(contractSize(TICKER_BY_SYM.CRMB) > 100);
  const near = optionFair(s, 1450, 1450, true, 600, 630), far = optionFair(s, 1450, 1450, true, 600, 780);
  assert.ok(far > near, "more time costs more");
});

test("calls: you pay the premium, an in-the-money call pays out at expiry, an out-of-the-money one expires worthless", () => {
  const r = setup(10 * 60, 23);
  r.add("a", 100_000_000); r.up("a");
  const b0 = r.beans("a");
  const win = r.ex("a", "ex:optbuy", { sym: "BEAN", call: true, k: -1, expiry: "30m", qty: 3 });
  assert.equal(win.ok, true);
  assert.equal(r.beans("a"), b0 - win.cost);
  const lose = r.ex("a", "ex:optbuy", { sym: "BEAN", call: true, k: 3, expiry: "30m", qty: 3 });
  assert.equal(lose.ok, true);
  assert.equal(r.X.account("a").opts.length, 2);
  assert.ok(win.lot.expiry - r.X.gm === 30, "30 in-game minutes = 30 real seconds");
  const before = r.beans("a");
  r.X.rec.t.BEAN.p = roundTo(win.lot.strike * 1.08); // both finish at +8% over the ITM strike
  r.X.rec.t.BEAN.halt = 0;
  r.adv(30);
  assert.equal(r.X.account("a").opts.length, 0, "both expired");
  const itm = intrinsic(true, priceOf(r, "BEAN"), win.lot.strike, win.lot.size) * 3;
  assert.ok(itm > 0);
  assert.ok(r.beans("a") > before, "the ITM call paid");
  assert.equal(r.X.account("a").history.length, 2);
  assert.ok(r.conns.get("a")!.log.some((l) => l.event === "ex:note" && l.payload.kind === "option"));
});

test("puts pay when the price falls; the most you can lose is the premium", () => {
  const r = setup(10 * 60, 24);
  r.add("a", 100_000_000); r.up("a");
  const b0 = r.beans("a");
  const buy = r.ex("a", "ex:optbuy", { sym: "FRIL", call: false, k: 1, expiry: "1h", qty: 5 });
  assert.equal(buy.ok, true);
  r.X.rec.t.FRIL.p = roundTo(buy.lot.strike * 0.9);
  r.adv(60);
  assert.ok(r.beans("a") > b0 - buy.cost, "paid out");
  const r2 = setup(10 * 60, 25);
  r2.add("a", 100_000_000); r2.up("a");
  const c0 = r2.beans("a");
  const b2 = r2.ex("a", "ex:optbuy", { sym: "FRIL", call: false, k: -3, expiry: "30m", qty: 5 });
  assert.equal(b2.ok, true);
  r2.X.rec.t.FRIL.p = roundTo(b2.lot.strike * 1.3);
  r2.adv(30);
  assert.equal(r2.beans("a"), c0 - b2.cost, "lost exactly the premium");
});

test("options can be sold back early, once, at less than fair value", () => {
  const r = setup(10 * 60, 26);
  r.add("a", 100_000_000); r.up("a");
  const buy = r.ex("a", "ex:optbuy", { sym: "ROST", call: true, k: 0, expiry: "2h", qty: 10 });
  assert.equal(buy.ok, true);
  const sold = r.ex("a", "ex:optsell", { id: buy.lot.id });
  assert.equal(sold.ok, true);
  assert.ok(sold.payout < buy.cost, "the house keeps its markdown");
  assert.equal(r.ex("a", "ex:optsell", { id: buy.lot.id }).ok, false, "not twice");
  assert.equal(r.X.account("a").opts.length, 0);
});

test("options need a trading ticker and a listed strike and expiry; equities options pause overnight, crypto options never do", () => {
  const r = setup(22 * 60, 27);
  r.add("a", 100_000_000); r.up("a");
  assert.equal(r.ex("a", "ex:optbuy", { sym: "BEAN", call: true, k: 0, expiry: "1h", qty: 1 }).ok, false);
  const c = r.ex("a", "ex:optbuy", { sym: "BBTC", call: true, k: 0, expiry: "close", qty: 1 });
  assert.equal(c.ok, true);
  assert.equal(c.lot.expiry, r.X.gm + 120, "22:00 -> midnight close");
  for (const bad of [{ k: 9 }, { expiry: "1w" }, { qty: 0 }, { qty: 2.5 }, { call: "yes" }]) assert.equal(r.ex("a", "ex:optbuy", { sym: "BBTC", call: true, k: 0, expiry: "1h", qty: 1, ...bad }).ok, false, JSON.stringify(bad));
  const stale = r.ex("a", "ex:optbuy", { sym: "BBTC", call: true, k: 0, expiry: "1h", qty: 1, max: 1 });
  assert.equal(stale.ok, false);
  assert.match(stale.reason, /premium moved/);
});

// ------------------------------------------------------------------------------------------------ persistence
test("the market, portfolios and news survive a restart", () => {
  const repo = new MemoryRepository();
  const r = setup(10 * 60, 29, repo);
  r.add("a", 10_000_000); r.up("a");
  r.ex("a", "ex:order", { sym: "BEAN", side: "buy", qty: 3 });
  r.ex("a", "ex:optbuy", { sym: "BBTC", call: true, k: 0, expiry: "1h", qty: 2 });
  r.adv(40);
  r.X.flush();
  const saved = JSON.parse(JSON.stringify(repo.getExchange()));
  const reloaded = sanitizeData({ ...JSON.parse(JSON.stringify(emptyData())), exchange: saved }).exchange;
  assert.deepEqual(reloaded.t.BEAN.p, repo.getExchange().t.BEAN.p);
  assert.equal(reloaded.accts.a.pos[0].qty, 3);
  assert.equal(reloaded.accts.a.opts.length, 1);
  assert.equal(reloaded.news.length, repo.getExchange().news.length);
  assert.equal(reloaded.t.BEAN.candles.length, repo.getExchange().t.BEAN.candles.length);
  // a second server on the same data resumes the same market and fast-forwards the missed minutes
  const room2 = new Room({ now: () => r.now.t + 5000, schedule: () => {}, repo: new MemoryRepository(sanitizeData({ ...JSON.parse(JSON.stringify(emptyData())), exchange: saved })), rng: mulberry32(1), exchangeRng: mulberry32(2) });
  room2.tick();
  assert.equal(room2.exchange.gm, gameMinute(r.now.t + 5000));
  assert.equal(room2.exchange.account("a").pos[0].qty, 3);
});

test("a damaged data file can never mint beans: bad positions, options and tickers are dropped or rebuilt", () => {
  const rec = sanitizeExchange({
    gm: "soon", t: { BEAN: { p: -5 }, FRIL: { p: 900, candles: [[1, 2, 3], "x"] }, constructor: { p: 1 } },
    accts: {
      a: {
        pos: [{ sym: "BEAN", side: "long", qty: 1.5, cost: 10 }, { sym: "NOPE", side: "long", qty: 1, cost: 1 }, { sym: "BEAN", side: "long", qty: 4, cost: 99 }, { sym: "constructor", side: "short", qty: 1, cost: 1 }],
        opts: [{ id: "x", sym: "BEAN", call: true, strike: -1, qty: 1, size: 1, paid: 1, expiry: 5 }, { id: "y", sym: "BEAN", call: true, strike: 10, qty: 1, size: 1, paid: 1, expiry: 5 }],
        realized: "lots",
      },
      b: "junk",
    },
    news: [{ id: 1 }, { id: "n1", gm: 1, kind: "rug", head: "RUG" }],
  });
  assert.equal(rec.gm, 0);
  assert.equal(rec.t.BEAN.p, TICKER_BY_SYM.BEAN.price0, "a broken ticker is rebuilt");
  assert.equal(rec.t.FRIL.p, 900);
  assert.equal(rec.t.FRIL.candles.length, 0);
  assert.equal(rec.accts.a.pos.length, 1);
  assert.equal(rec.accts.a.opts.length, 1);
  assert.equal(rec.accts.a.realized, 0);
  assert.deepEqual(rec.accts.b, { pos: [], opts: [], realized: 0, trades: 0, history: [] });
  assert.equal(rec.news.length, 1);
  assert.equal(Object.keys(rec.t).length, TICKERS.length);
  assert.equal(sanitizeExchange(null).t.BEAN.p, 1450);
  assert.equal(sanitizeData({ exchange: 17 }).exchange.news.length, 0);
});

test("Cafe Beans stay play money: there is no way to buy, cash out or transfer beans through the exchange", () => {
  const r = setup();
  r.add("a", 1000); r.add("b", 1000); r.up("a"); r.up("b");
  for (const ev of ["ex:cashout", "ex:deposit", "ex:transfer", "ex:withdraw"]) assert.equal(r.ex("a", ev, { to: "b", amount: 500 }).ok, false);
  assert.equal(r.beans("a"), 1000);
  assert.equal(r.beans("b"), 1000);
  // two players trade against the market, never each other: one's buy cannot credit the other
  r.ex("a", "ex:order", { sym: "BEAN", side: "buy", qty: 1 });
  assert.equal(r.beans("b"), 1000);
});
