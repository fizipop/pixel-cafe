/* eslint-disable @typescript-eslint/no-explicit-any */
// The Bean Street Gazette, Ticker Ledger (the earnings calendar, 12-year targets, catalysts, lore and the server's page) and the order-limit
// audit: realistic rules stay (whole safe quantities, sessions, halts, slippage, cover limits) and the invented caps are gone.
import test from "node:test";
import assert from "node:assert/strict";
import { Room, type Conn } from "./room.ts";
import { MemoryRepository } from "./repository.ts";
import { sanitizeExchange } from "./exchangeData.ts";
import { STAIRS } from "../src/shared/floors.ts";
import { mulberry32 } from "../src/shared/arcade.ts";
import { EX, TICKERS, TICKER_BY_SYM, T_AFTER_END, T_CLOSE, T_OPEN, T_PRE, fillPrice, impactPrice, isQty, minuteOfDay, slippage } from "../src/shared/exchange.ts";
import {
  CYCLE_MIN, HORIZON_YEARS, REPORT_LABEL, analystTargets, consensus, cycleOf, floatClass, nextReport, pastReports, reportAt, reportKind, reportResult, riskProfile,
  upcomingCatalysts, etaLabel, dateLabel, pageSyms, RUG_RATE,
} from "../src/shared/gazette.ts";
import { LORE } from "../src/shared/gazetteLore.ts";

function fake(id: string): Conn & { log: { event: string; payload: any }[] } {
  const log: { event: string; payload: any }[] = [];
  return { id, log, emit: (event, payload) => void log.push({ event, payload }), emitVolatile: (event, payload) => void log.push({ event, payload }) };
}
const pixels = Array.from({ length: 1024 }, (_, i) => (i % 7 === 0 ? "#ff0000" : ""));
const at = (day: number, minute: number) => day * 1440 * 1000 + minute * 1000;
function setup(minute = 10 * 60, seed = 7, repo = new MemoryRepository()) {
  const now = { t: at(20000, minute) };
  const room = new Room({ now: () => now.t, schedule: () => {}, repo, rng: mulberry32(seed), exchangeRng: mulberry32(seed * 31 + 5) });
  const add = (id: string, beans = 2000) => {
    assert.equal(room.join(fake(id), { clientId: id, name: id, pixels, beans }).ok, true);
    room.arcade.wallets.set(id, beans);
  };
  const up = (id: string) => {
    const p = room.players.get(id)!;
    p.state.x = STAIRS[1].spot.x; p.state.y = STAIRS[1].spot.y;
    assert.equal(room.goFloor(id, { floor: 7 }).ok, true);
  };
  const ex = (id: string, ev: string, d?: any) => room.exchangeEvent(id, ev as any, d) as any;
  const beans = (id: string) => room.arcade.wallets.balance(id);
  const adv = (minutes: number) => { for (let i = 0; i < minutes; i++) { now.t += 1000; room.tick(); } };
  room.tick();
  return { room, add, up, ex, beans, now, adv, repo, X: room.exchange };
}
const price = (r: ReturnType<typeof setup>, s: string) => r.X.rec.t[s].p;

// ------------------------------------------------------------------------------------------------ order limits
test("order limits: the invented caps are gone (no max shares, coins, positions or option lots) and the wallet is the only ceiling", () => {
  assert.equal((EX as any).MAX_QTY, undefined);
  assert.equal((EX as any).MAX_OPEN_POSITIONS, undefined);
  assert.equal((EX as any).MAX_OPTION_LOTS, undefined);
  const r = setup(10 * 60, 3);
  r.add("a", 1e13); r.up("a");
  // two billion shares: far past the old one-billion ceiling
  const big = r.ex("a", "ex:order", { sym: "DUST", side: "buy", qty: 2_000_000_000 });
  assert.equal(big.ok, true, big.reason);
  assert.equal(big.fill.qty, 2_000_000_000);
  assert.ok(big.fill.price > TICKER_BY_SYM.DUST.price0 * 2, "it paid for its size in slippage");
  assert.ok(Number.isFinite(price(r, "DUST")) && price(r, "DUST") > 0, "and moved the price, finitely");
  // a trillion coins' worth is only refused because nobody can afford it
  const broke = r.ex("a", "ex:order", { sym: "PEPEB", side: "buy", qty: 5e15 });
  assert.equal(broke.ok, false);
  assert.match(broke.reason, /needs|too large/);
  // more than 24 positions at once, and more than 60 option lots
  r.room.arcade.wallets.set("a", 1e13);
  let held = 0;
  for (const s of TICKERS) if (r.ex("a", "ex:order", { sym: s.sym, side: "buy", qty: 1 }).ok) held++;
  assert.ok(held >= 40, `held ${held} positions`);
  assert.ok(r.X.account("a").pos.length > 24);
  let lots = 0;
  for (let i = 0; i < 70; i++) if (r.ex("a", "ex:optbuy", { sym: "BEAN", call: i % 2 === 0, k: 0, expiry: "3h", qty: 1 }).ok) lots++;
  assert.equal(lots, 70);
  assert.ok(r.X.account("a").opts.length > 60);
  // and huge option orders (past the old million-contract ceiling)
  const o = r.ex("a", "ex:optbuy", { sym: "BEAN", call: true, k: 1, expiry: "1h", qty: 5_000_000 });
  assert.equal(o.ok, true, o.reason);
});

test("order accuracy rules are kept: whole, positive, safe numbers only, so NaN / Infinity / 1e300 never reach data.json", () => {
  const r = setup(10 * 60, 4);
  r.add("a", 1e12); r.up("a");
  for (const qty of [0, -1, 1.5, NaN, Infinity, -Infinity, 1e300, 2 ** 53, 2 ** 53 + 2, "5", null, undefined, {}, [3]]) {
    for (const side of ["buy", "short"]) assert.equal(r.ex("a", "ex:order", { sym: "BEAN", side, qty }).ok, false, `${side} ${String(qty)}`);
    assert.equal(r.ex("a", "ex:optbuy", { sym: "BEAN", call: true, k: 0, expiry: "1h", qty }).ok, false, `option ${String(qty)}`);
  }
  assert.equal(r.beans("a"), 1e12, "nothing was taken");
  assert.equal(r.X.account("a").pos.length, 0);
  assert.equal(isQty(7), true); assert.equal(isQty(2 ** 53 - 1), true); assert.equal(isQty(2 ** 53), false); assert.equal(isQty(0), false); assert.equal(isQty(NaN), false);
  JSON.parse(JSON.stringify(r.repo.getExchange())); // still valid JSON, no NaN turned into null surprises
  for (const t of Object.values(r.X.rec.t)) assert.ok(Number.isFinite(t.p) && t.p > 0);
});

test("realistic rules are kept: you can't cover more than the short you hold, sell more than you own, or trade when closed or halted", () => {
  const r = setup(10 * 60, 5);
  r.add("a", 1e9); r.up("a");
  assert.equal(r.ex("a", "ex:order", { sym: "BOWL", side: "short", qty: 10 }).ok, true);
  const over = r.ex("a", "ex:order", { sym: "BOWL", side: "cover", qty: 11 });
  assert.equal(over.ok, false); assert.match(over.reason, /only hold 10/);
  assert.equal(r.ex("a", "ex:order", { sym: "BOWL", side: "buy", qty: 1 }).ok, false, "close the short first");
  assert.equal(r.ex("a", "ex:order", { sym: "BOWL", side: "cover", qty: 10 }).ok, true);
  assert.equal(r.ex("a", "ex:order", { sym: "ROST", side: "sell", qty: 1 }).ok, false, "nothing to sell");
  r.X.rec.t.ROST.halt = r.X.gm + 10;
  assert.match(r.ex("a", "ex:order", { sym: "ROST", side: "buy", qty: 1 }).reason, /HALTED/);
  const night = setup(22 * 60, 5);
  night.add("a", 1e9); night.up("a");
  assert.match(night.ex("a", "ex:order", { sym: "BEAN", side: "buy", qty: 1 }).reason, /closed/);
  assert.equal(night.ex("a", "ex:order", { sym: "BBTC", side: "buy", qty: 1 }).ok, true, "crypto trades overnight");
});

test("slippage and price impact scale with the order and are never capped, but an order never prices at or below zero", () => {
  const spread = 20, liq = 1e7;
  const f = (n: number) => slippage(spread, n, liq);
  assert.ok(f(1e6).fill < f(1e8).fill && f(1e8).fill < f(1e10).fill && f(1e10).fill < f(1e12).fill, "monotonic, no ceiling");
  assert.ok(f(1e12).fill > 8 * f(0).fill * 1000, "far past the old 8x cap");
  assert.ok(f(1e12).impact > 0.03, "far past the old 3% impact cap");
  for (const n of [0, 1e3, 1e9, 1e15]) { const s = f(n); assert.ok(s.impact < s.fill, "a round trip still loses"); }
  assert.equal(f(-5).fill, f(0).fill, "a negative notional doesn't pay you");
  for (const s of [0.001, 1, 50, 1e6]) { assert.ok(fillPrice(100, s, false) > 0 && fillPrice(100, s, false) < 100); assert.ok(fillPrice(100, s, true) > 100); }
  assert.ok(impactPrice(100, 3, false) > 0);
  assert.equal(slippage(20, 0, 1e7).fill, 20 / 2e4, "an empty order pays just the half spread");
});

test("a huge sell really crashes the price, and it halts the ticker like any other fast drop", () => {
  const r = setup(10 * 60, 6);
  r.add("a", 1e13); r.up("a");
  const p0 = price(r, "SKCH");
  const s = r.ex("a", "ex:order", { sym: "SKCH", side: "short", qty: 1_000_000_000 });
  assert.equal(s.ok, true, s.reason);
  assert.ok(price(r, "SKCH") < p0 * 0.85, `the price collapsed: ${p0} -> ${price(r, "SKCH")}`);
  assert.ok(price(r, "SKCH") >= 0.01 && Number.isFinite(price(r, "SKCH")));
  r.adv(1);
  assert.ok(r.X.rec.t.SKCH.halt > r.X.gm, "the circuit breaker halted it");
  assert.match(r.ex("a", "ex:order", { sym: "SKCH", side: "cover", qty: 1 }).reason, /HALTED/);
});

// ------------------------------------------------------------------------------------------------ the earnings calendar
test("every ticker reports once per cycle: stocks pre-market or after-hours, coins at any hour, ETFs declare a distribution", () => {
  for (const s of TICKERS) {
    for (let c = 0; c < 30; c++) {
      const at = reportAt(s, c), m = minuteOfDay(at);
      assert.equal(cycleOf(at), c, `${s.sym} cycle ${c} stays in its cycle`);
      assert.equal(reportAt(s, c), at, "deterministic");
      if (s.kind === "crypto") assert.ok(m >= 5 && m < 1440);
      else assert.ok((m >= T_PRE + 20 && m < T_OPEN - 20) || (m >= T_CLOSE + 10 && m < T_AFTER_END - 20), `${s.sym} reports in pre-market or after-hours (${m})`);
    }
    assert.equal(reportKind(s), s.kind === "etf" ? "dist" : s.kind === "crypto" ? "fees" : "eps");
  }
  assert.equal(CYCLE_MIN, 2880);
  const hasPre = new Set<boolean>(), sessions = new Set<string>();
  for (const s of TICKERS.filter((t) => t.kind === "stock")) for (let c = 0; c < 8; c++) { hasPre.add(minuteOfDay(reportAt(s, c)) < T_OPEN); sessions.add(nextReport(s, reportAt(s, c) - 1).session); }
  assert.equal(hasPre.size, 2, "some report pre-market, some after-hours");
  assert.deepEqual([...sessions].sort(), ["AFTER-HOURS", "PRE-MARKET"]);
  assert.equal(nextReport(TICKER_BY_SYM.BBTC, 1_000_000).session, "24/7 CYCLE");
});

test("next report and past reports line up with the clock; results are deterministic, about half beats, and surprises are sized by the float", () => {
  const spec = TICKER_BY_SYM.NVDAX;
  const gm = 20000 * 1440 + 11 * 60;
  const n = nextReport(spec, gm);
  assert.ok(n.gm > gm && n.eta === n.gm - gm);
  assert.ok(n.gm - gm <= CYCLE_MIN * 2);
  const past = pastReports(spec, gm, 8);
  assert.equal(past.length, 8);
  assert.ok(past.every((p, i) => p.gm <= gm && (i === 0 || p.gm > past[i - 1].gm)), "oldest first, all completed");
  assert.ok(past[past.length - 1].gm < n.gm);
  assert.deepEqual(reportResult(spec, 5), reportResult(spec, 5));
  let beats = 0, total = 0, smallMax = 0, lowMax = 0;
  for (const s of TICKERS.filter((t) => t.kind === "stock")) for (let c = 0; c < 60; c++) {
    const r = reportResult(s, c); total++; if (r.beat) beats++;
    assert.equal(r.beat, r.actual > r.est);
    assert.ok(r.est > 0 && r.actual > 0);
    if (s.group === "blue") smallMax = Math.max(smallMax, Math.abs(r.surprise));
    if (s.group === "low") lowMax = Math.max(lowMax, Math.abs(r.surprise));
  }
  assert.ok(beats / total > 0.4 && beats / total < 0.6, `beats ${beats / total}`);
  assert.ok(lowMax > smallMax, "low-float names surprise harder");
  assert.equal(reportResult(TICKER_BY_SYM.CAFE, 3).jump, 0, "an ETF distribution doesn't move the price");
  assert.equal(REPORT_LABEL.eps.unit, "EPS");
  assert.match(etaLabel(0), /now/); assert.match(etaLabel(125), /2h 5m/); assert.match(etaLabel(3000), /2d/);
  assert.match(dateLabel(gm), /^Day 20,000 · 11:00$/);
});

test("the server fires each report at its calendar minute, with the very numbers the newspaper shows, and logs it as a catalyst", () => {
  for (const sym of ["BEAN", "SKCH", "BBTC", "CAFE"]) {
    const r = setup(10 * 60, 77);
    const spec = TICKER_BY_SYM[sym];
    const nr = nextReport(spec, r.X.gm);
    r.adv(nr.gm - r.X.gm - 1);
    const before = r.X.rec.news.length;
    assert.ok(!r.X.rec.news.some((n) => n.sym === sym && n.kind === "earnings" && n.gm >= nr.gm), "not before its time");
    r.adv(1);
    assert.equal(r.X.gm, nr.gm);
    const n = r.X.rec.news.find((x) => x.sym === sym && x.kind === "earnings" && x.gm === nr.gm);
    assert.ok(n, `${sym} reported at ${dateLabel(nr.gm)} (${r.X.rec.news.length - before} new items)`);
    const res = reportResult(spec, nr.cycle);
    if (spec.kind === "etf") assert.match(n!.head, /declares a distribution/);
    else assert.match(n!.head, res.beat ? /beats/ : /misses/);
    if (spec.kind === "stock") assert.match(n!.head, /EPS/);
    assert.ok(r.X.rec.t[sym].cat.some((c) => c.gm === nr.gm && c.kind === "earnings"), "logged for the Gazette");
    assert.equal(pastReports(spec, r.X.gm, 1)[0].cycle, nr.cycle, "and it's now the latest past report");
  }
});

// ------------------------------------------------------------------------------------------------ the page itself
test("every ticker has a page: lore, sector, and 12-year targets at years 1, 3, 5, 8 and 12 with bear < base < bull", () => {
  assert.equal(pageSyms().length, TICKERS.length);
  assert.deepEqual([...HORIZON_YEARS], [1, 3, 5, 8, 12]);
  const gm = 20000 * 1440;
  for (const s of TICKERS) {
    const l = LORE[s.sym];
    assert.ok(l && l.sector.length > 5 && l.profile.length > 60, `${s.sym} has lore`);
    const t = analystTargets(s, s.price0, gm);
    assert.deepEqual(t.map((x) => x.year), [1, 3, 5, 8, 12]);
    for (const x of t) { assert.ok(x.bear < x.base && x.base < x.bull, `${s.sym} Y${x.year}`); assert.ok(x.bear > 0 && Number.isFinite(x.bull)); assert.equal(x.gm, gm + x.year * 365 * 1440); }
    assert.ok(t[4].bull / t[4].bear > t[0].bull / t[0].bear, "the fan widens with the years");
    const c = consensus(s, s.price0);
    assert.ok(["STRONG BUY", "BUY", "HOLD", "REDUCE", "SELL"].includes(c.rating));
    assert.equal(c.buy + c.hold + c.sell, c.analysts);
  }
  const bk = analystTargets(TICKER_BY_SYM.BRKB, 2850, gm);
  assert.ok(Math.abs(bk[0].base / 2850 - 1.075) < 0.002, "base case compounds at the ticker's outlook");
  assert.ok(analystTargets(TICKER_BY_SYM["3XBEAR"], 160, gm)[4].base < 160, "an inverse ETF decays");
  assert.equal(consensus(TICKER_BY_SYM.PENY, 2.4).speculative, true);
  assert.equal(consensus(TICKER_BY_SYM.BEAN, 1450).speculative, false);
});

test("float classes, risk and the risk notes follow the manipulation rules", () => {
  const cls = (s: string, f = TICKER_BY_SYM[s].floatM) => floatClass(TICKER_BY_SYM[s], f).label;
  assert.match(cls("SKCH"), /LOW FLOAT/);
  assert.match(cls("FARMX"), /Mid float/);
  assert.match(cls("MSFTB"), /Mega-cap/);
  assert.match(cls("BRKB"), /High float/);
  assert.match(cls("DUST"), /Penny/);
  assert.match(cls("PEPEB"), /24\/7/);
  assert.match(cls("CAFE"), /ETF/);
  assert.match(cls("SKCH", 50), /Mid float|High float|LOW/);
  assert.equal(riskProfile(TICKER_BY_SYM.BRKB).level, "Low");
  assert.equal(riskProfile(TICKER_BY_SYM.RUGZ).level, "Extreme");
  assert.ok(riskProfile(TICKER_BY_SYM.RUGZ).notes.some((n) => /RUG-PULL HAZARD/.test(n)));
  assert.ok(riskProfile(TICKER_BY_SYM.QNTB).notes.some((n) => /squeeze/i.test(n)));
  assert.ok(riskProfile(TICKER_BY_SYM.DRUG).notes.some((n) => /FDA/.test(n)));
  assert.ok(riskProfile(TICKER_BY_SYM.BEAN).notes.some((n) => /Insider/.test(n)));
  assert.ok(Object.keys(RUG_RATE).every((s) => TICKER_BY_SYM[s].kind === "crypto"));
});

test("upcoming catalysts: the scheduled report with its session, bells, live moves, and honest watch-outs", () => {
  const gm = 20000 * 1440 + 10 * 60;
  const u = upcomingCatalysts(TICKER_BY_SYM.NVDAX, 1280, 0, gm, null);
  const rep = u.find((x) => x.kind === "scheduled" && /Earnings report/.test(x.text))!;
  assert.ok(rep && rep.gm! > gm && /PRE-MARKET|AFTER-HOURS/.test(rep.text));
  assert.ok(u.some((x) => /Closing bell/.test(x.text)), "the next bell");
  assert.ok(!upcomingCatalysts(TICKER_BY_SYM.BBTC, 4200, 0, gm, null).some((x) => /bell/i.test(x.text)), "crypto has no bell");
  assert.ok(upcomingCatalysts(TICKER_BY_SYM.BBTC, 4200, 0, gm, null).some((x) => /24\/7 CYCLE/.test(x.text)));
  assert.ok(upcomingCatalysts(TICKER_BY_SYM.CAFE, 520, 0, gm, null).some((x) => /distribution/.test(x.text)));
  assert.ok(upcomingCatalysts(TICKER_BY_SYM.SKCH, 48 * 1.3, 0.1, gm, null).some((x) => x.kind === "watch" && /Dilution watch/.test(x.text)));
  assert.ok(!upcomingCatalysts(TICKER_BY_SYM.SKCH, 48, 0, gm, null).some((x) => /Dilution watch/.test(x.text)), "no dilution watch at its usual level");
  assert.ok(upcomingCatalysts(TICKER_BY_SYM.QNTB, 56, 0, gm, null).some((x) => /Squeeze watch/.test(x.text)));
  assert.ok(upcomingCatalysts(TICKER_BY_SYM.SPCEB, 29, 0, gm, null).some((x) => /Launch window/.test(x.text)));
  assert.ok(upcomingCatalysts(TICKER_BY_SYM.RUGZ, 4.8, 0, gm, null).some((x) => /Rug-pull watch/.test(x.text)));
  assert.ok(upcomingCatalysts(TICKER_BY_SYM.BEAN, 1500, 0.03, gm, null).some((x) => /Insider-selling watch/.test(x.text)));
  const live = upcomingCatalysts(TICKER_BY_SYM.PENY, 2.4, 0, gm, { pending: "pump", halt: gm + 12 });
  assert.ok(live.some((x) => x.kind === "live" && /pump/i.test(x.text)) && live.some((x) => x.kind === "live" && x.gm === gm + 12));
});

test("the server's Gazette page: logged catalysts, what is in progress, readable from any floor, and bad tickers refused", () => {
  const r = setup(10 * 60, 41);
  r.add("a", 1000); // (not on Floor 7: reading is fine)
  assert.equal(r.ex("a", "ex:gazette", { sym: "NOPE" }).ok, false);
  assert.equal(r.ex("a", "ex:gazette", { sym: "__proto__" }).ok, false);
  assert.equal(r.ex("a", "ex:gazette", {}).ok, false);
  r.X.force("insider", "BEAN");
  r.X.force("sweep", "PENY");
  const bean = r.ex("a", "ex:gazette", { sym: "BEAN" }).page, peny = r.ex("a", "ex:gazette", { sym: "PENY" }).page;
  assert.equal(bean.sym, "BEAN");
  assert.ok(bean.cat.length >= 1 && bean.cat[0].kind === "insider" && /FORM 4/.test(bean.cat[0].head), "newest first");
  assert.equal(bean.pending, "insider");
  assert.equal(peny.pending, "warn");
  assert.ok(peny.cat.some((c: any) => c.kind === "sweep"));
  assert.ok(bean.cat.every((c: any, i: number, a: any[]) => i === 0 || a[i - 1].gm >= c.gm));
  r.X.force("rug", "RUGZ");
  const rug = r.ex("a", "ex:gazette", { sym: "RUGZ" }).page;
  assert.ok(rug.halt > r.X.gm && rug.rugAt === r.X.gm && rug.cat.some((c: any) => c.kind === "rug"));
  for (let i = 0; i < 40; i++) { r.X.force("insider", "BEAN"); r.X.rec.t.BEAN.ev = null; }
  assert.ok(r.ex("a", "ex:gazette", { sym: "BEAN" }).page.cat.length <= EX.CATALYSTS_KEEP, "the log is bounded");
});

test("catalysts persist through a restart and a damaged file can't corrupt them", () => {
  const r = setup(10 * 60, 42);
  r.X.force("insider", "BEAN");
  r.X.flush();
  const saved = JSON.parse(JSON.stringify(r.repo.getExchange()));
  const again = sanitizeExchange(saved);
  assert.ok(again.t.BEAN.cat.length >= 1);
  const bad = sanitizeExchange({ t: { BEAN: { p: 1450, cat: [{ gm: 5, kind: "insider", head: "ok" }, { gm: "x", kind: "insider", head: "bad" }, { gm: 6, kind: "nonsense", head: "bad" }, { gm: 7, kind: "rug", head: 9 }, 4, null] } } });
  assert.deepEqual(bad.t.BEAN.cat, [{ gm: 5, kind: "insider", head: "ok" }]);
  assert.deepEqual(sanitizeExchange({ t: { BEAN: { p: 1450, cat: "nope" } } }).t.BEAN.cat, []);
  const repo = new MemoryRepository(); repo.setExchange(again);
  const b = setup(10 * 60, 42, repo);
  assert.ok(b.X.rec.t.BEAN.cat.length >= 1);
});
