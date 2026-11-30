/* eslint-disable @typescript-eslint/no-explicit-any */
// Bean Street Exchange, the second wave: the 20 new tickers (spot, shorts, options, the order book, events, history for an old save),
// the fear gauge and the basket ETFs, and the Leaked Tipster (pay-for-tips bait with a rare ballistic hit). Everything is Cafe Beans.
import test from "node:test";
import assert from "node:assert/strict";
import { Room, type Conn } from "./room.ts";
import { MemoryRepository } from "./repository.ts";
import { sanitizeExchange } from "./exchangeData.ts";
import { STAIRS } from "../src/shared/floors.ts";
import { mulberry32 } from "../src/shared/arcade.ts";
import {
  ETF_BASKETS, TICKERS, TICKER_BY_SYM, T_OPEN, bookFor, contractSize, optionFair, strikeFor,
} from "../src/shared/exchange.ts";
import { TIPS, TIP_BAIT, TIP_DELAY, TIP_MAX_PENDING, TIP_MOON_ODDS, excuseLine, hitLine, rollOutcome, whisperLine, type TipOutcome } from "../src/shared/tipster.ts";

function fake(id: string): Conn & { log: { event: string; payload: any }[] } {
  const log: { event: string; payload: any }[] = [];
  return { id, log, emit: (event, payload) => void log.push({ event, payload }), emitVolatile: (event, payload) => void log.push({ event, payload }) };
}
const pixels = Array.from({ length: 1024 }, (_, i) => (i % 7 === 0 ? "#ff0000" : ""));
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
  const adv = (minutes: number) => { for (let i = 0; i < minutes; i++) { now.t += 1000; room.tick(); } };
  room.tick();
  return { room, add, up, ex, beans, now, adv, conns, repo, X: room.exchange };
}
type R = ReturnType<typeof setup>;
const p = (r: R, s: string) => r.X.rec.t[s].p;
const NEW = TICKERS.slice(24, 44);

// ------------------------------------------------------------------------------------------------ the 20 new tickers
test("20 new tickers are listed (from index 24) after the original 24, at the specified prices and in the right groups", () => {
  assert.equal(TICKERS.length, 54);
  assert.equal(NEW.length, 20);
  const want: Record<string, [number, string]> = {
    MSFTB: [1120, "blue"], GOOGB: [940, "blue"], TSLAX: [820, "blue"], JPMB: [610, "blue"], BRKB: [2850, "blue"],
    NKEB: [215, "mid"], NFLXB: [390, "mid"], DISB: [260, "mid"], UBERB: [175, "mid"], COINB: [340, "mid"],
    FINB: [410, "etf"], MEME: [145, "etf"], VIXB: [95, "etf"],
    QNTB: [56, "low"], DRUG: [41, "low"], SPCEB: [29, "low"],
    SHDY: [1.45, "penny"], DUST: [0.4, "penny"],
    SOLB: [680, "crypto"], PEPEB: [0.75, "crypto"],
  };
  assert.deepEqual(NEW.map((t) => t.sym), Object.keys(want));
  for (const [s, [price, group]] of Object.entries(want)) { assert.equal(TICKER_BY_SYM[s].price0, price, s); assert.equal(TICKER_BY_SYM[s].group, group, s); }
  assert.equal(NEW.filter((t) => t.kind === "crypto").length, 2);
  assert.equal(NEW.filter((t) => t.kind === "etf").length, 3);
  assert.equal(TICKER_BY_SYM.RUGZ.price0, 4.8); // the originals did not move
  assert.equal(TICKER_BY_SYM.BEAN.price0, 1450);
  assert.ok(TICKER_BY_SYM.QNTB.floatM < 10 && TICKER_BY_SYM.DRUG.floatM < 10 && TICKER_BY_SYM.SPCEB.floatM < 10, "low float");
  assert.ok(TICKER_BY_SYM.TSLAX.beta > 1.5, "high-beta mega-cap");
  assert.ok(TICKER_BY_SYM.PEPEB.vol > 0.006 && TICKER_BY_SYM.PEPEB.price0 < 1, "extreme meme volatility");
});

test("every new ticker has history, trades spot long and short, and round trips lose to the spread", () => {
  const r = setup();
  r.add("a", 50_000_000); r.up("a");
  for (const s of NEW) {
    const t = r.X.rec.t[s.sym];
    assert.ok(t.candles.length > 20, `${s.sym} has candles`);
    assert.ok(t.p > s.price0 * 0.35 && t.p < s.price0 * 3, `${s.sym} ${t.p} stays near ${s.price0}`);
    const b0 = r.beans("a");
    const buy = r.ex("a", "ex:order", { sym: s.sym, side: "buy", qty: 5 });
    assert.equal(buy.ok, true, `${s.sym} buy: ${buy.reason}`);
    assert.equal(r.X.account("a").pos.find((x) => x.sym === s.sym)?.side, "long");
    assert.equal(r.ex("a", "ex:order", { sym: s.sym, side: "sell", qty: 5 }).ok, true);
    assert.ok(r.beans("a") < b0, `${s.sym} round trip loses`);
    const short = r.ex("a", "ex:order", { sym: s.sym, side: "short", qty: 3 });
    assert.equal(short.ok, true, `${s.sym} short: ${short.reason}`);
    assert.equal(r.ex("a", "ex:order", { sym: s.sym, side: "cover", qty: 3 }).ok, true);
    assert.equal(r.X.account("a").pos.length, 0);
  }
});

test("every new ticker lists calls and puts with a depth-of-book preview, and options can be sold back", () => {
  const r = setup();
  r.add("a", 50_000_000); r.up("a");
  for (const s of NEW) {
    const t = r.X.rec.t[s.sym];
    const book = bookFor(s, t.p, "open", r.X.gm, t.floatM);
    assert.equal(book.bids.length, 8); assert.equal(book.asks.length, 8);
    assert.ok(book.bids[0].price < book.asks[0].price, `${s.sym} bid below ask`);
    for (const call of [true, false]) {
      const o = r.ex("a", "ex:optbuy", { sym: s.sym, call, k: 0, expiry: "1h", qty: 1 });
      assert.equal(o.ok, true, `${s.sym} ${call ? "call" : "put"}: ${o.reason}`);
      assert.equal(o.lot.size, contractSize(s));
      assert.equal(o.lot.strike, strikeFor(s, t.p, 0));
      assert.ok(o.cost >= 1);
    }
    assert.ok(optionFair(s, t.p, strikeFor(s, t.p, 0), true, r.X.gm, r.X.gm + 60) > 0);
    for (const lot of [...r.X.account("a").opts]) assert.equal(r.ex("a", "ex:optsell", { id: lot.id }).ok, true);
  }
  assert.equal(contractSize(TICKER_BY_SYM.BRKB), 1);
  assert.equal(contractSize(TICKER_BY_SYM.DUST), 750);
});

test("a save from before the new listings gets the 20 new tickers with a believable history, and keeps every old one untouched", () => {
  const a = setup(10 * 60, 9);
  a.adv(30);
  a.X.flush();
  const raw = JSON.parse(JSON.stringify(a.repo.getExchange()));
  for (const s of NEW) delete raw.t[s.sym];
  const old = sanitizeExchange(raw);
  assert.equal(old.t.MSFTB.candles.length, 0, "an old save has no history for them");
  const oldBean = old.t.BEAN.candles.length, oldP = old.t.BEAN.p;
  const repo = new MemoryRepository();
  repo.setExchange(old);
  const b = setup(10 * 60, 9, repo);
  for (const s of NEW) {
    const t = b.X.rec.t[s.sym];
    assert.ok(t.candles.length > 20 && t.days.length >= 1, `${s.sym} got history`);
    assert.ok(t.p > s.price0 * 0.5 && t.p < s.price0 * 1.7, `${s.sym} starts near ${s.price0}`);
    assert.equal(t.halt, 0);
    assert.equal(t.floatM, s.floatM);
  }
  assert.ok(b.X.rec.t.BEAN.candles.length >= oldBean - 1);
  assert.ok(Math.abs(b.X.rec.t.BEAN.p / oldP - 1) < 0.2, "the old tickers carry on");
});

// ------------------------------------------------------------------------------------------------ ETFs, the fear gauge and the crypto venue
const returns = (xs: number[]) => xs.slice(1).map((x, i) => Math.log(x / xs[i]));
function corr(a: number[], b: number[]) {
  const n = a.length, ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n;
  let c = 0, va = 0, vb = 0;
  for (let i = 0; i < n; i++) { c += (a[i] - ma) * (b[i] - mb); va += (a[i] - ma) ** 2; vb += (b[i] - mb) ** 2; }
  return c / Math.sqrt(va * vb);
}
function track(r: R, syms: string[], minutes: number) {
  const out: Record<string, number[]> = Object.fromEntries(syms.map((s) => [s, [p(r, s)]]));
  for (let i = 0; i < minutes; i++) { r.adv(1); for (const s of syms) out[s].push(p(r, s)); }
  return out;
}

test("the new basket ETFs (financials and retail degen) follow their baskets, and COINB rides the crypto tape", () => {
  const r = setup(10 * 60, 21);
  const syms = ["FINB", "JPMB", "BRKB", "COINB", "MEME", "PEPEB", "DOGEB", "RUMR", "SHDY", "CRMB", "BBTC", "BETH", "SOLB"];
  const px = track(r, syms, 400);
  const basket = (etf: string) => {
    const rs = Object.fromEntries(Object.keys(ETF_BASKETS[etf]).map((s) => [s, returns(px[s])]));
    return returns(px[etf]).map((_, i) => Object.entries(ETF_BASKETS[etf]).reduce((a, [s, w]) => a + w * rs[s][i], 0));
  };
  assert.ok(corr(returns(px.FINB), basket("FINB")) > 0.8, "FINB tracks the banks");
  assert.ok(corr(returns(px.MEME), basket("MEME")) > 0.8, "MEME tracks the degen basket");
  const tape = returns(px.BBTC).map((_, i) => (returns(px.BBTC)[i] + returns(px.BETH)[i] + returns(px.SOLB)[i]) / 3);
  assert.ok(corr(returns(px.COINB), tape) > 0.25, "COINB moves with crypto");
});

test("VIXB, the fear gauge, spikes in a crash (with the bear ETF) and then leaks back down", () => {
  const r = setup(10 * 60, 4);
  const v0 = p(r, "VIXB"), bear0 = p(r, "3XBEAR"), idx0 = r.X.rec.idx;
  r.X.force("macro-crash");
  let top = v0;
  for (let i = 0; i < 25; i++) { r.adv(1); top = Math.max(top, p(r, "VIXB")); }
  assert.ok(r.X.rec.idx < idx0, "the market fell");
  assert.ok(top > v0 * 1.12, `VIXB spiked: ${v0} -> ${top}`);
  assert.ok(p(r, "3XBEAR") > bear0, "the inverse ETF rose with it");
  // and a spiked gauge always bleeds back toward where it lives, even in a flat market
  r.X.rec.t.VIXB.p = 200;
  r.X.force("macro-bull");
  r.adv(40);
  assert.ok(p(r, "VIXB") < 190, `the panic leaks away: 200 -> ${p(r, "VIXB")}`);
  assert.ok(p(r, "VIXB") > TICKER_BY_SYM.VIXB.price0 * 0.3, "and stays on the map");
});

test("a halt jumps the fear gauge on the next minute", () => {
  const r = setup(10 * 60, 12);
  r.X.force("rug", "PEPEB");
  const v0 = p(r, "VIXB");
  r.adv(1);
  assert.ok(p(r, "VIXB") > v0 * 1.04, "a rug pull rattles the VIX");
});

// ------------------------------------------------------------------------------------------------ manipulation on the new names
test("the new names get the chaos: squeezes, FDA / launch headlines, a PEPEB rug pull and a PEPEB pump", () => {
  const r = setup(10 * 60, 33);
  const news = () => r.X.rec.news;
  r.X.force("squeeze", "QNTB");
  const q0 = p(r, "QNTB");
  r.adv(6);
  assert.ok(p(r, "QNTB") > q0 * 1.1, "QNTB squeezes");
  r.X.force("trial", "DRUG");
  assert.ok(news().some((n) => n.sym === "DRUG" && /FDA rumour/.test(n.head)), "an FDA rumour for DRUG");
  r.X.force("trial", "SPCEB");
  assert.ok(news().some((n) => n.sym === "SPCEB" && /orbital launch/.test(n.head)), "a launch for SPCEB");
  r.X.force("pump", "PEPEB");
  assert.ok(news().some((n) => n.sym === "PEPEB" && n.kind === "pump"));
  const before = p(r, "PEPEB");
  r.X.force("rug", "PEPEB");
  assert.ok(p(r, "PEPEB") <= before * 0.15, "rugged");
  assert.ok(r.X.rec.t.PEPEB.halt > r.X.gm, "and halted");
  assert.ok(news().some((n) => n.sym === "PEPEB" && n.kind === "rug"));
});

test("the ballistic catalyst: +150% to +600% over several candles, with a breaking BUYOUT headline, and ETFs can't have one", () => {
  for (const [tier, lo] of [["bronze", 1.15], ["offshore", 1.9]] as const) {
    const r = setup(10 * 60, 55);
    r.add("a", 10_000_000); r.up("a");
    const t = r.X.rec.t.SKCH, p0 = t.p;
    r.X.rec.tipper.plans.push({ id: "x1", cid: "a", sym: "SKCH", tier, outcome: "moon", fireAt: r.X.gm + 1, late: false });
    let top = p0; const start = r.X.gm;
    for (let i = 0; i < 26; i++) { r.adv(1); top = Math.max(top, t.p); }
    assert.ok(top / p0 > 1 + lo, `${tier}: ${p0} -> ${top} (x${(top / p0).toFixed(2)})`);
    const buy = r.X.rec.news.find((n) => n.kind === "buyout" && n.sym === "SKCH")!;
    assert.ok(buy && buy.breaking, "a breaking BUYOUT headline on the wire");
    assert.ok(r.X.rec.t.SKCH.candles.filter((c) => c[0] >= start - 15).length >= 2, "it spans several candles");
  }
  const r = setup(10 * 60, 5);
  const e0 = p(r, "CAFE");
  r.X.force("moon", "CAFE");
  r.adv(25);
  assert.ok(p(r, "CAFE") < e0 * 1.5, "an ETF never moons");
  assert.ok(!r.X.rec.news.some((n) => n.kind === "buyout" && n.sym === "CAFE"));
});

// ------------------------------------------------------------------------------------------------ the Leaked Tipster
test("the tipster's odds: about 17% genuine ballistic hits, the rest bait split across insider, dilution, sweep, rug and nothing", () => {
  const rng = mulberry32(2024);
  const n = 40000, count: Record<TipOutcome, number> = { moon: 0, insider: 0, dilution: 0, sweep: 0, rug: 0, dud: 0 };
  for (let i = 0; i < n; i++) count[rollOutcome(rng(), rng())]++;
  const moon = count.moon / n;
  assert.ok(moon > 0.15 && moon < 0.2, `moon ${moon}`);
  assert.ok(TIP_MOON_ODDS >= 0.15 && TIP_MOON_ODDS <= 0.2);
  assert.ok(1 - moon >= 0.8 && 1 - moon <= 0.85, "80-85% bait");
  const total = TIP_BAIT.reduce((a, b) => a + b.w, 0);
  for (const b of TIP_BAIT) assert.ok(Math.abs(count[b.outcome] / n / (1 - TIP_MOON_ODDS) - b.w / total) < 0.02, b.outcome);
  assert.ok(count.dud > 0 && count.rug > 0 && count.sweep > 0 && count.dilution > 0 && count.insider > 0);
});

test("the three tiers are priced Bronze < Executive < Offshore, all equally sketchy, and the dialogue is full of contradictory disclaimers", () => {
  assert.deepEqual(TIPS.map((t) => t.name), ["Bronze Tip", "Executive Leak", "Offshore Wire"]);
  assert.ok(TIPS[0].price < TIPS[1].price && TIPS[1].price < TIPS[2].price);
  assert.ok(TIPS.every((t) => t.moon[0] >= 1.5 && t.moon[1] <= 6.5 && t.moon[0] < t.moon[1]), "+150% to +650%");
  assert.match(whisperLine("PENY", 0), /\$PENY/);
  const all = Array.from({ length: 12 }, (_, i) => whisperLine("DUST", i / 12));
  assert.ok(all.every((l) => l.includes("$DUST")) && new Set(all).size >= 5);
  assert.ok(all.some((l) => /trust me bro|mortgage your room|not financial advice/i.test(l)));
  for (const o of ["insider", "dilution", "sweep", "rug", "dud"] as const) {
    for (const x of [0, 0.5, 0.99]) { const l = excuseLine(o, "RUGZ", x); assert.match(l, /\$RUGZ/); assert.match(l, /No refunds/); }
  }
  assert.ok(Array.from({ length: 10 }, (_, i) => excuseLine("insider", "BEAN", i / 10)).some((l) => /cousin's Uber driver/.test(l)));
  assert.match(hitLine("DUST", 0.3), /\$DUST/);
});

test("buying a leak: Floor 7 only, tiers cost Cafe Beans up front, no ETFs, a six-leak limit, and the wallet is the only other limit", () => {
  const r = setup(10 * 60, 17);
  r.add("a", 3000);
  const off = r.ex("a", "ex:tip", { tier: "bronze" });
  assert.equal(off.ok, false); assert.match(off.reason, /Floor 7/);
  assert.equal(r.beans("a"), 3000);
  r.up("a");
  assert.equal(r.ex("a", "ex:tip", { tier: "platinum" }).ok, false);
  assert.equal(r.ex("a", "ex:tip", {}).ok, false);
  const b = r.ex("a", "ex:tip", { tier: "bronze" });
  assert.equal(b.ok, true);
  assert.equal(r.beans("a"), 3000 - TIPS[0].price);
  assert.ok(TICKER_BY_SYM[b.sym] && TICKER_BY_SYM[b.sym].kind !== "etf");
  assert.ok(b.whisper.includes(`$${b.sym}`));
  assert.ok(b.fireAt - r.X.gm >= TIP_DELAY[0] && b.fireAt - r.X.gm <= TIP_DELAY[1]);
  assert.equal(b.tips.length, 1);
  assert.equal(b.mine.spent, TIPS[0].price);
  assert.equal(r.X.tipStats().sold, 1);
  // too poor for the Offshore Wire: refused, nothing taken, nothing cooking
  r.room.arcade.wallets.set("a", 2400);
  const no = r.ex("a", "ex:tip", { tier: "offshore" });
  assert.equal(no.ok, false); assert.match(no.reason, /2,500/);
  assert.equal(r.beans("a"), 2400);
  // six at once, then the limit
  r.room.arcade.wallets.set("a", 1_000_000);
  r.X.rec.tipper.plans = [];
  for (let i = 0; i < TIP_MAX_PENDING; i++) assert.equal(r.ex("a", "ex:tip", { tier: "bronze" }).ok, true);
  const seventh = r.ex("a", "ex:tip", { tier: "bronze" });
  assert.equal(seventh.ok, false); assert.match(seventh.reason, /cooking/);
  assert.equal(r.beans("a"), 1_000_000 - TIP_MAX_PENDING * TIPS[0].price);
});

test("the beans only ever leave your wallet: a leak never pays out, and the exchange still has no deposit, cash-out or transfer", () => {
  const r = setup(10 * 60, 18);
  r.add("a", 10_000); r.up("a");
  const before = r.beans("a");
  for (let i = 0; i < 3; i++) assert.equal(r.ex("a", "ex:tip", { tier: "executive" }).ok, true);
  r.adv(60);
  assert.equal(r.beans("a"), before - 3 * TIPS[1].price, "no refunds and no winnings, ever");
  for (const ev of ["ex:deposit", "ex:cashout", "ex:withdraw", "ex:transfer", "ex:refund", "ex:buybeans"]) assert.equal(r.ex("a", ev, { amount: 1000 }).ok, false, ev);
});

test("each bait outcome does what it says on the market, counts as a burn, and he sends an excuse; the genuine hit counts as a lucky hit", () => {
  const cases: { outcome: TipOutcome; sym: string; check: (r: R, p0: number) => void }[] = [
    { outcome: "insider", sym: "PENY", check: (r) => assert.ok(r.X.rec.news.some((n) => n.kind === "insider" && n.sym === "PENY")) },
    { outcome: "dilution", sym: "SKCH", check: (r) => { assert.ok(r.X.rec.news.some((n) => n.kind === "dilution" && n.sym === "SKCH")); assert.ok(r.X.rec.t.SKCH.floatM > TICKER_BY_SYM.SKCH.floatM); } },
    { outcome: "sweep", sym: "GAME", check: (r) => assert.ok(r.X.rec.news.some((n) => n.kind === "sweep" && n.sym === "GAME")) },
    { outcome: "rug", sym: "RUGZ", check: (r, p0) => { assert.ok(p(r, "RUGZ") < p0 * 0.2); assert.ok(r.X.rec.news.some((n) => n.kind === "rug" && n.sym === "RUGZ")); } },
    { outcome: "rug", sym: "RUMR", check: (r) => assert.ok(r.X.rec.news.some((n) => n.kind === "pump" && n.sym === "RUMR"), "a stock can't be rugged: it gets pumped, then dumped") },
    { outcome: "dud", sym: "BOWL", check: (r) => assert.equal(r.X.rec.t.BOWL.halt, 0) },
    { outcome: "moon", sym: "LAVA", check: (r) => assert.ok(r.X.rec.news.some((n) => n.kind === "buyout" && n.sym === "LAVA")) },
  ];
  for (const c of cases) {
    const r = setup(10 * 60, 71);
    r.add("a", 100_000); r.up("a");
    const ok = r.ex("a", "ex:tip", { tier: "bronze" });
    assert.equal(ok.ok, true);
    const plan = r.X.rec.tipper.plans[0];
    plan.outcome = c.outcome; plan.sym = c.sym; // (rig the roll)
    const p0 = p(r, c.sym);
    r.conns.get("a")!.log.length = 0;
    r.adv(TIP_DELAY[1] + 1);
    c.check(r, p0);
    const s = r.X.tipStats();
    assert.equal(s.burns + s.hits, 1, `${c.outcome}/${c.sym} resolved once`);
    assert.equal(s.hits, c.outcome === "moon" ? 1 : 0);
    assert.equal(r.X.tipMine("a").hits, c.outcome === "moon" ? 1 : 0);
    assert.equal(r.X.tipMine("a").burns, c.outcome === "moon" ? 0 : 1);
    const note = r.conns.get("a")!.log.map((l) => l.payload).find((x) => x && x.kind === "tip");
    assert.ok(note, `${c.outcome}: a private note`);
    assert.equal(note.hit, c.outcome === "moon");
    assert.ok(note.text.includes(`$${c.sym}`));
    if (c.outcome !== "moon") assert.match(note.text, /No refunds/);
    assert.deepEqual(note.mine, r.X.tipMine("a"));
    assert.equal(r.X.rec.tipper.plans.length, 0);
    assert.equal(r.ex("a", "ex:join").view.tips.length, 0);
  }
});

test("a tip can't be cashed in on a halted or closed ticker: it waits one grace period, then it's a dud", () => {
  const r = setup(10 * 60, 90);
  r.add("a", 100_000); r.up("a");
  assert.equal(r.ex("a", "ex:tip", { tier: "bronze" }).ok, true);
  const plan = r.X.rec.tipper.plans[0];
  plan.outcome = "moon"; plan.sym = "PENY";
  r.X.rec.t.PENY.halt = plan.fireAt + 8; // halted when the "buyout" is due
  r.adv(plan.fireAt - r.X.gm + 1);
  assert.equal(r.X.tipStats().hits, 0, "not fired while halted");
  assert.equal(r.X.rec.tipper.plans.length, 1);
  assert.equal(r.X.rec.tipper.plans[0].late, true);
  r.adv(20);
  assert.equal(r.X.tipStats().hits, 1, "fires right after the halt lifts");
  // closed: a second one that is still blocked after its grace period just dies
  assert.equal(r.ex("a", "ex:tip", { tier: "bronze" }).ok, true);
  const p2 = r.X.rec.tipper.plans[0];
  p2.outcome = "moon"; p2.sym = "PENY"; p2.late = true; p2.fireAt = r.X.gm + 1;
  r.X.rec.t.PENY.halt = r.X.gm + 100;
  r.adv(3);
  assert.equal(r.X.tipStats().hits, 1, "no second hit");
  assert.equal(r.X.tipStats().burns, 1, "burned: nothing happened");
});

test("over many leaks the books balance: every leak is exactly one burn or one lucky hit, and most are burns", () => {
  const r = setup(T_OPEN, 123);
  r.add("a", 100_000_000); r.up("a");
  let bought = 0;
  const syms = new Set<string>();
  for (let round = 0; round < 14; round++) {
    for (let i = 0; i < TIP_MAX_PENDING; i++) { const b = r.ex("a", "ex:tip", { tier: TIPS[i % 3].id }); if (b.ok) { bought++; syms.add(b.sym); } }
    r.adv(46);
  }
  r.adv(120);
  const s = r.X.tipStats();
  assert.ok(bought >= 60, `bought ${bought}`);
  assert.equal(s.sold, bought);
  assert.equal(s.burns + s.hits, bought, "every leak resolved");
  assert.equal(r.X.tipMine("a").burns + r.X.tipMine("a").hits, bought);
  assert.ok(s.hits < s.burns, "mostly bait");
  assert.ok(syms.size >= 8, "he whispers about a variety of tickers");
  for (const sym of syms) assert.notEqual(TICKER_BY_SYM[sym].kind, "etf");
});

test("the tipster's tallies and cooking leaks survive a restart, and a damaged file can't invent plans", () => {
  const a = setup(10 * 60, 30);
  a.add("a", 5000); a.up("a");
  const b = a.ex("a", "ex:tip", { tier: "executive" });
  assert.equal(b.ok, true);
  a.X.rec.tipper.burns = 4; a.X.rec.tipper.hits = 1;
  a.X.flush();
  const saved = JSON.parse(JSON.stringify(a.repo.getExchange()));
  assert.equal(saved.tipper.plans.length, 1);
  const again = sanitizeExchange(saved);
  assert.equal(again.tipper.burns, 4); assert.equal(again.tipper.hits, 1); assert.equal(again.tipper.sold, 1);
  assert.equal(again.tipper.plans[0].sym, b.sym);
  assert.equal(again.tipper.by.a.spent, TIPS[1].price);
  const junk = sanitizeExchange({
    tipper: {
      burns: -5, hits: "lots", sold: 1.5, by: { a: { burns: -1, hits: "x", spent: 1e999 }, ["x".repeat(80)]: { burns: 9, hits: 9, spent: 9 } },
      plans: [
        { id: "p1", cid: "a", sym: "__proto__", tier: "bronze", outcome: "moon", fireAt: 5 },
        { id: "p2", cid: "a", sym: "PENY", tier: "gold", outcome: "moon", fireAt: 5 },
        { id: "p3", cid: "a", sym: "PENY", tier: "bronze", outcome: "jackpot", fireAt: 5 },
        { id: "p4", cid: "a", sym: "PENY", tier: "bronze", outcome: "moon", fireAt: "soon" },
        7, null, { id: "p5", cid: "a", sym: "DUST", tier: "offshore", outcome: "dud", fireAt: 99 },
      ],
    },
  });
  assert.equal(junk.tipper.burns, 0); assert.equal(junk.tipper.hits, 0); assert.equal(junk.tipper.sold, 0);
  assert.deepEqual(junk.tipper.by.a, { burns: 0, hits: 0, spent: 0 });
  assert.equal(Object.keys(junk.tipper.by).length, 1);
  assert.deepEqual(junk.tipper.plans.map((x) => x.id), ["p5"]);
  assert.equal(sanitizeExchange(null).tipper.plans.length, 0);
  // a restart picks the plan back up and still pays it off
  const repo = new MemoryRepository();
  repo.setExchange(again);
  const c = setup(10 * 60, 31, repo);
  assert.equal(c.X.tipsOf("a").length, 1);
  c.X.rec.tipper.plans[0].outcome = "dud";
  c.adv(Math.max(0, c.X.rec.tipper.plans[0].fireAt - c.X.gm) + 2);
  assert.equal(c.X.tipStats().burns, 5);
});

test("the tipster's view and tick carry the Burn Count and Lucky Hits for everybody, and your own tallies only for you", () => {
  const r = setup(10 * 60, 41);
  r.add("a", 5000); r.add("b", 5000); r.up("a"); r.up("b");
  r.X.rec.tipper.burns = 12; r.X.rec.tipper.hits = 3;
  r.X.rec.tipper.by.a = { burns: 2, hits: 1, spent: 700 };
  const va = r.ex("a", "ex:join").view, vb = r.ex("b", "ex:join").view;
  assert.deepEqual(va.tip, { burns: 12, hits: 3, sold: 0 });
  assert.deepEqual(vb.tip, va.tip);
  assert.deepEqual(va.mine, { burns: 2, hits: 1, spent: 700 });
  assert.deepEqual(vb.mine, { burns: 0, hits: 0, spent: 0 });
  assert.deepEqual(r.X.tickPayload().tip, va.tip);
});
