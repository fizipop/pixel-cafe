/* eslint-disable @typescript-eslint/no-explicit-any */
// Graduation and demotion (multi-day by default, rare intraday re-ratings for business-driven names), grounded lore for ordinary
// low-priced companies, and the ten newest tickers.
import test from "node:test";
import assert from "node:assert/strict";
import { Room, type Conn } from "./room.ts";
import { MemoryRepository } from "./repository.ts";
import { sanitizeExchange } from "./exchangeData.ts";
import { STAIRS } from "../src/shared/floors.ts";
import { mulberry32 } from "../src/shared/arcade.ts";
import { TICKERS, TICKER_BY_SYM, T_CLOSE, bookFor, contractSize, quoteFor, sessionOf, slippage } from "../src/shared/exchange.ts";
import { INTRADAY, LADDER, MERIT, TIER, TIER_PROFILE, dailyMerit, effective, rankOf, reviewVerdict, stepTier } from "../src/shared/tiers.ts";
import { PUMPERS, RUG_RATE, reportResult, SKETCHY, analystTargets, consensus, floatClass, outlookOf, riskProfile, upcomingCatalysts } from "../src/shared/gazette.ts";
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
  const add = (id: string, beans = 2000) => { assert.equal(room.join(fake(id), { clientId: id, name: id, pixels, beans }).ok, true); room.arcade.wallets.set(id, beans); };
  const up = (id: string) => { const p = room.players.get(id)!; p.state.x = STAIRS[1].spot.x; p.state.y = STAIRS[1].spot.y; assert.equal(room.goFloor(id, { floor: 7 }).ok, true); };
  const ex = (id: string, ev: string, d?: any) => room.exchangeEvent(id, ev as any, d) as any;
  const adv = (minutes: number) => { for (let i = 0; i < minutes; i++) { now.t += 1000; room.tick(); } };
  room.tick();
  return { room, add, up, ex, now, adv, repo, X: room.exchange };
}
type R = ReturnType<typeof setup>;
const DAY = 1440;
/** Put a stock in the position to graduate (or be demoted) at the next closing bell. */
function rig(r: R, sym: string, o: { merit: number; entryMul: number; days: number }) {
  const t = r.X.rec.t[sym];
  t.merit = o.merit; t.entryP = t.p / o.entryMul; t.tierGm = r.X.gm - o.days * DAY; t.lastP = t.p;
  return t;
}
const toClose = (r: R) => { const m = r.X.gm % DAY; r.adv(((T_CLOSE - m + DAY) % DAY) + 1); };

// ------------------------------------------------------------------------------------------------ the rules
test("the tier ladder: penny, small cap / low float, mid cap, blue chip, one rung at a time", () => {
  assert.deepEqual(LADDER, ["penny", "low", "mid", "blue"]);
  assert.equal(stepTier("penny", "up"), "low"); assert.equal(stepTier("low", "up"), "mid"); assert.equal(stepTier("mid", "up"), "blue");
  assert.equal(stepTier("blue", "up"), "blue", "no tier above blue chip");
  assert.equal(stepTier("penny", "down"), "penny", "no tier below penny");
  assert.equal(stepTier("blue", "down"), "mid");
  assert.ok(rankOf("blue") > rankOf("mid") && rankOf("mid") > rankOf("low") && rankOf("low") > rankOf("penny"));
});

test("a move needs sustained momentum, a durable price and at least three in-game days in the tier", () => {
  assert.equal(TIER.MIN_DAYS, 3);
  assert.equal(reviewVerdict("penny", 3.5, 130, 100, 5), "up");
  assert.equal(reviewVerdict("penny", 3.5, 130, 100, 2), null, "too soon: never overnight");
  assert.equal(reviewVerdict("penny", 2.9, 130, 100, 5), null, "not enough momentum");
  assert.equal(reviewVerdict("penny", 3.5, 120, 100, 5), null, "the price hasn't held up");
  assert.equal(reviewVerdict("blue", 9, 500, 100, 9), null, "nothing above blue chip");
  assert.equal(reviewVerdict("mid", -3.5, 70, 100, 5), "down");
  assert.equal(reviewVerdict("mid", -3.5, 70, 100, 1), null, "a bad day doesn't demote");
  assert.equal(reviewVerdict("mid", -2, 70, 100, 5), null);
  assert.equal(reviewVerdict("mid", -3.5, 90, 100, 5), null, "price still holding");
  assert.equal(reviewVerdict("penny", -9, 1, 100, 9), null, "nothing below penny");
  assert.equal(reviewVerdict("etf", 9, 500, 100, 9), null, "ETFs and coins aren't on the ladder");
  // a single great day can never reach the bar on its own, and momentum fades
  const bestDay = dailyMerit(Math.log(2), Math.log(3), 1);
  assert.ok(bestDay < TIER.PROMOTE_MERIT && bestDay > 0);
  assert.ok(MERIT.beat < TIER.PROMOTE_MERIT && MERIT.buyout < TIER.PROMOTE_MERIT && MERIT.trialGood < TIER.PROMOTE_MERIT, "no one catalyst is enough");
  assert.ok(TIER.DECAY < 1 && TIER.DECAY > 0.5);
  assert.ok(dailyMerit(0, 0, 2) < 0, "heavy dilution counts against a company");
});

test("a tier changes the ticker's trading character: volatility, spread and turnover scale to the new tier", () => {
  const s = TICKER_BY_SYM.FARMX; // home: small cap
  assert.equal(effective(s, "low"), s, "unchanged at home");
  assert.equal(effective(s, undefined), s);
  const mid = effective(s, "mid"), pen = effective(s, "penny");
  assert.equal(mid.group, "mid"); assert.equal(pen.group, "penny");
  assert.ok(mid.vol < s.vol && s.vol < pen.vol, "a bigger company is calmer");
  assert.ok(mid.spreadBps < s.spreadBps && s.spreadBps < pen.spreadBps, "and has a tighter spread");
  assert.ok(Math.abs(mid.vol / s.vol - TIER_PROFILE.mid.vol / TIER_PROFILE.low.vol) < 1e-9);
  assert.equal(mid.sym, "FARMX"); assert.equal(mid.price0, s.price0);
  assert.equal(effective(TICKER_BY_SYM.BBTC, "blue"), TICKER_BY_SYM.BBTC, "coins don't graduate");
  assert.equal(effective(TICKER_BY_SYM.CAFE, "penny"), TICKER_BY_SYM.CAFE, "nor do ETFs");
  const q = (spec: any) => quoteFor(spec, 100, "open").spreadBps;
  assert.ok(q(effective(s, "blue")) < q(s));
  assert.ok(slippage(q(pen), 1e5, 1e6).fill > slippage(q(mid), 1e5, 1e6).fill);
  assert.ok(outlookOf(effective(TICKER_BY_SYM.TRCKL, "blue")).g < outlookOf(TICKER_BY_SYM.TRCKL).g + 1, "outlook follows the tier");
  assert.ok(analystTargets(effective(s, "blue"), 20, 0)[4].bull / analystTargets(effective(s, "blue"), 20, 0)[4].bear < analystTargets(s, 20, 0)[4].bull / analystTargets(s, 20, 0)[4].bear, "a blue chip's targets are tighter");
  assert.equal(floatClass(effective(s, "blue"), 900).label, "Mega-cap / high float");
});

// ------------------------------------------------------------------------------------------------ the engine
test("a graduation happens at the closing bell after days of sustained strength: one rung, with a badge, float, wire headline and logged arc", () => {
  const r = setup(15 * 60 + 40, 8);
  const t = rig(r, "CLAYM", { merit: 3.6, entryMul: 1.4, days: 5 });
  const f0 = t.floatM, p0 = t.p;
  assert.equal(t.tier, "penny");
  r.adv(15);
  assert.equal(t.tier, "penny", "nothing happens during the day");
  toClose(r);
  assert.equal(t.tier, "low", "one rung up, not two");
  assert.equal(t.arc.length, 1);
  assert.equal(t.arc[0].how, "multi-day"); assert.equal(t.arc[0].from, "penny"); assert.equal(t.arc[0].to, "low");
  assert.ok(t.floatM > f0 * 1.2 && t.floatM < f0 * 1.4, "the float grows with the graduation");
  assert.ok(Math.abs(t.home - p0) / p0 < 0.25 && Math.abs(t.entryP - t.home) / t.home < 0.05 && Math.abs(t.merit) < 1.5, "re-based at its new level with fresh momentum");
  const head = r.X.rec.news.find((n) => n.kind === "tier" && n.sym === "CLAYM")!;
  assert.ok(head && head.breaking && /GRADUATES to Small Cap/.test(head.head) && /after 5 in-game days/.test(head.head));
  assert.ok(t.cat.some((c) => c.kind === "tier"), "in the Gazette's catalyst log");
  assert.equal(r.X.tickPayload().tiers[TICKERS.findIndex((x) => x.sym === "CLAYM")], "low");
  toClose(r); // and a second review right away does nothing (it needs three more days)
  assert.equal(t.tier, "low");
});

test("a company can't graduate overnight: too few days, too little momentum or a price that hasn't held all leave it where it is", () => {
  for (const [label, o] of [["too soon", { merit: 5, entryMul: 1.5, days: 1 }], ["no momentum", { merit: 1.5, entryMul: 1.5, days: 6 }], ["price not durable", { merit: 5, entryMul: 1.1, days: 6 }]] as const) {
    const r = setup(15 * 60 + 40, 9);
    const t = rig(r, "TRCKL", o);
    toClose(r);
    assert.equal(t.tier, "penny", label);
    assert.equal(t.arc.length, 0, label);
  }
  // and a ticker at the top or bottom of the ladder stays put
  const r = setup(15 * 60 + 40, 9);
  const top = rig(r, "BEAN", { merit: 9, entryMul: 2, days: 9 });
  toClose(r);
  assert.equal(top.tier, "blue");
});

test("a demotion mirrors it: a streak of misses and a sagging price take a mid cap down one rung over days, and its float grows", () => {
  const r = setup(15 * 60 + 40, 10);
  const t = rig(r, "BAXB", { merit: -4, entryMul: 0.7 ** -1, days: 6 });
  t.entryP = t.p / 0.7;
  const f0 = t.floatM;
  toClose(r);
  assert.equal(t.tier, "low");
  assert.equal(t.arc[0].how, "multi-day");
  assert.ok(t.floatM > f0 * 1.05, "a distressed company issues shares");
  const head = r.X.rec.news.find((n) => n.kind === "tier" && n.sym === "BAXB")!;
  assert.match(head.head, /DEMOTED to Small Cap/);
  assert.equal(effective(TICKER_BY_SYM.BAXB, t.tier).group, "low");
  assert.ok(effective(TICKER_BY_SYM.BAXB, t.tier).vol > TICKER_BY_SYM.BAXB.vol, "it now trades like a small cap");
});

test("momentum comes from earnings streaks, catalyst outcomes and dilution, and it fades daily", () => {
  const r = setup(10 * 60, 11);
  const t = r.X.rec.t.PLTRB;
  t.merit = 0;
  r.X.force("earnings", "PLTRB"); // (forced, unscheduled earnings don't count: only the calendar's do)
  assert.equal(t.merit, 0);
  const t2 = r.X.rec.t.SKCH; t2.merit = 0;
  r.X.force("dilution", "SKCH");
  assert.ok(t2.merit < 0, "dilution counts against a company");
  const t3 = r.X.rec.t.LAVA; t3.merit = 0;
  r.X.force("squeeze", "LAVA");
  assert.ok(t3.merit > 0);
  // the daily review fades yesterday's momentum by 15% (a flat day adds nothing)
  const t4 = r.X.rec.t.NKEB;
  t4.merit = 2; t4.lastP = t4.p; t4.entryP = t4.p; t4.floatM = TICKER_BY_SYM.NKEB.floatM; t4.tierGm = r.X.gm;
  (r.X as any).reviewTiers(r.X.gm);
  assert.ok(Math.abs(t4.merit - 2 * TIER.DECAY) < 1e-9, `it fades: ${t4.merit}`);
  // scheduled earnings (the calendar's own cycle) move merit by a beat or a miss
  const r2 = setup(10 * 60, 12);
  const spec = TICKER_BY_SYM.COSTB, tt = r2.X.rec.t.COSTB;
  tt.merit = 0;
  (r2.X as any).earnings(spec, tt, r2.X.gm, {}, 12);
  assert.ok(Math.abs(Math.abs(tt.merit) - MERIT.beat) < 1e-9, `a report moved merit by a beat or a miss (${tt.merit})`);
  assert.equal(Math.sign(tt.merit), reportResult(spec, 12).beat ? 1 : -1);
  assert.ok(r2.X.rec.news.some((n) => n.sym === "COSTB" && n.kind === "earnings"));
});

test("intraday re-ratings are rare: only business-driven names, only on a major catalyst, only with momentum behind it, once in a while", () => {
  assert.ok(INTRADAY.every((s) => TICKER_BY_SYM[s].kind === "stock"));
  assert.ok(["WVRN", "SKCH", "DRUG", "SPCEB", "LAVA", "QNTB", "TSLAX"].every((s) => INTRADAY.includes(s)));
  assert.ok(!INTRADAY.includes("BEAN") && !INTRADAY.includes("UTLB") && !INTRADAY.includes("COSTB"), "utilities and grocers don't re-rate in a day");
  let flashes = 0; const N = 30;
  for (let seed = 1; seed <= N; seed++) {
    const r = setup(10 * 60, seed);
    const t = r.X.rec.t.DRUG;
    t.merit = 2; t.flashGm = 0;
    (r.X as any).flash(TICKER_BY_SYM.DRUG, t, r.X.gm, "up", 0.5, "a successful readout");
    if (t.tier !== "low") { flashes++; assert.equal(t.tier, "mid", "one rung only"); assert.equal(t.arc[0].how, "intraday"); assert.ok(r.X.rec.news.some((n) => n.kind === "tier" && n.breaking)); assert.ok(t.flashGm > 0); }
  }
  assert.ok(flashes > 2 && flashes < 19, `about 30% of qualifying catalysts re-rate it (${flashes}/${N})`);
  // the conditions
  const tries = (sym: string, dir: "up" | "down", size: number, merit: number, flashGm = 0) => {
    let n = 0;
    for (let seed = 1; seed <= 14; seed++) {
      const r = setup(10 * 60, seed), t = r.X.rec.t[sym];
      t.merit = merit; t.flashGm = flashGm === 0 ? 0 : r.X.gm - 100;
      const from = t.tier;
      (r.X as any).flash(TICKER_BY_SYM[sym], t, r.X.gm, dir, size, "x");
      if (t.tier !== from) n++;
    }
    return n;
  };
  assert.equal(tries("BOWL", "up", 0.9, 5), 0, "an ordinary mid cap never flashes");
  assert.equal(tries("DRUG", "up", 0.2, 5), 0, "a small catalyst isn't enough");
  assert.equal(tries("DRUG", "up", 0.9, 0.2), 0, "no momentum behind it");
  assert.equal(tries("DRUG", "down", 0.9, 2), 0, "a drop needs negative momentum");
  assert.equal(tries("DRUG", "up", 0.9, 5, 1), 0, "cooldown after a recent re-rating");
  assert.equal(tries("TSLAX", "up", 0.9, 5), 0, "nothing above blue chip");
  assert.ok(tries("DRUG", "down", 0.5, -3) >= 1, "and a big negative catalyst can drop it");
  assert.equal(tries("SHDY", "up", 0.9, 5), 0, "SHDY is a hype name, not an intraday business re-rating");
});

test("over 25 simulated days tier changes are gradual: one rung each, never within three days of the last multi-day move, and not a daily event", () => {
  for (const seed of [1, 2]) {
    const now = { t: at(20000, 10 * 60) };
    const room = new Room({ now: () => now.t, schedule: () => {}, repo: new MemoryRepository(), rng: mulberry32(seed), exchangeRng: mulberry32(seed * 31 + 5) });
    room.tick();
    for (let i = 0; i < 25 * DAY; i++) { now.t += 1000; room.tick(); }
    let moves = 0, intraday = 0;
    for (const s of TICKERS) {
      const t = room.exchange.rec.t[s.sym];
      if (s.kind !== "stock") { assert.equal(t.tier, s.group); assert.equal(t.arc.length, 0, `${s.sym} is not on the ladder`); continue; }
      assert.ok(LADDER.includes(t.tier));
      const arc = [...t.arc].reverse();
      arc.forEach((m, i) => {
        moves++;
        assert.equal(Math.abs(rankOf(m.to) - rankOf(m.from)), 1, `${s.sym} moves one rung`);
        if (m.how === "intraday") { intraday++; assert.ok(INTRADAY.includes(s.sym), `${s.sym} is not an intraday name`); }
        else if (i > 0) assert.ok(m.gm - arc[i - 1].gm >= TIER.MIN_DAYS * DAY - 1, `${s.sym}: multi-day moves are at least ${TIER.MIN_DAYS} days apart`);
        if (i > 0) assert.equal(m.from, arc[i - 1].to, "the arc is continuous");
      });
      assert.ok(t.p > 0 && Number.isFinite(t.p) && t.p < s.price0 * 40 && t.p > s.price0 / 40, `${s.sym} stays on the map`);
    }
    assert.ok(moves < 60, `${moves} moves in 25 days is gradual`);
    assert.ok(intraday <= moves / 2, "intraday moves are the exception");
    assert.ok(moves >= 1, "the arcs do unfold over time");
  }
});

test("tier state persists in data.json, survives a restart, and a damaged file can't corrupt it", () => {
  const r = setup(15 * 60 + 40, 13);
  rig(r, "CLAYM", { merit: 3.6, entryMul: 1.4, days: 5 });
  toClose(r);
  r.X.flush();
  const saved = JSON.parse(JSON.stringify(r.repo.getExchange()));
  assert.equal(saved.t.CLAYM.tier, "low");
  assert.equal(saved.t.CLAYM.arc.length, 1);
  const again = sanitizeExchange(saved);
  assert.equal(again.t.CLAYM.tier, "low"); assert.equal(again.t.CLAYM.arc[0].how, "multi-day"); assert.equal(again.t.CLAYM.home, saved.t.CLAYM.home);
  const repo = new MemoryRepository(); repo.setExchange(again);
  const b = setup(15 * 60 + 40, 13, repo);
  assert.equal(b.X.rec.t.CLAYM.tier, "low");
  const bad = sanitizeExchange({ t: { CLAYM: { p: 1, tier: "blue", home: -5, merit: 1e9, arc: [{ gm: 1, from: "penny", to: "low", how: "multi-day", why: "ok" }, { gm: 2, from: "x", to: "low", how: "multi-day", why: "bad" }, { gm: 3, from: "low", to: "mid", how: "warp", why: "bad" }, 7], entryP: "x" }, BBTC: { p: 4200, tier: "blue" }, CAFE: { p: 520, tier: "penny" }, BOWL: { p: 240, tier: "nonsense" } } });
  assert.equal(bad.t.CLAYM.tier, "blue", "a legal tier loads");
  assert.ok(bad.t.CLAYM.home > 0 && Math.abs(bad.t.CLAYM.merit) <= 20 && bad.t.CLAYM.arc.length === 1);
  assert.equal(bad.t.BBTC.tier, "crypto", "a coin can't be put on the ladder");
  assert.equal(bad.t.CAFE.tier, "etf");
  assert.equal(bad.t.BOWL.tier, "mid", "garbage falls back to the home tier");
  const old = sanitizeExchange({ t: { BEAN: { p: 1500 } } }); // an old save (no tier fields)
  assert.equal(old.t.BEAN.tier, "blue"); assert.equal(old.t.BEAN.entryP, 1500); assert.deepEqual(old.t.BEAN.arc, []);
});

test("a graduated ticker really trades differently: the server quotes it at its new tier, and the view, tick and Gazette page carry the tier and its arc", () => {
  const r = setup(15 * 60 + 40, 14);
  r.add("a", 1e9); r.up("a");
  const t = rig(r, "FARMX", { merit: 3.6, entryMul: 1.4, days: 5 });
  assert.equal(t.tier, "low");
  toClose(r);
  assert.equal(t.tier, "mid");
  const i = TICKERS.findIndex((x) => x.sym === "FARMX");
  const view = r.ex("a", "ex:join").view;
  assert.equal(view.tiers[i], "mid"); assert.equal(view.tiers.length, TICKERS.length);
  assert.equal(r.X.tickPayload().tiers[i], "mid");
  const page = r.ex("a", "ex:gazette", { sym: "FARMX" }).page;
  assert.equal(page.tier, "mid"); assert.equal(page.arc.length, 1); assert.ok(page.since > 0 && page.entryP > 0);
  assert.ok(page.cat.some((c: any) => c.kind === "tier" && /GRADUATES/.test(c.head)));
  r.adv(25); // into the next session so the market is open for the order
  const eff = effective(TICKER_BY_SYM.FARMX, "mid");
  const home = TICKER_BY_SYM.FARMX;
  const sessNow = sessionOf(eff, r.X.gm);
  const book = bookFor(eff, 20, sessNow, 1), bookHome = bookFor(home, 20, sessNow, 1);
  assert.ok(book.asks[0].price - book.bids[0].price <= bookHome.asks[0].price - bookHome.bids[0].price, "a tighter spread at the new tier");
  assert.equal(contractSize(eff), contractSize(home));
  assert.ok(analystTargets(eff, 20, 0)[0].base !== analystTargets(home, 20, 0)[0].base, "the analysts reset their targets");
  assert.ok(consensus(eff, 20).rating);
});

// ------------------------------------------------------------------------------------------------ grounded lore
test("ordinary low-priced businesses read as ordinary; only the genuinely sketchy names get shady flavour", () => {
  assert.deepEqual([...SKETCHY].sort(), ["DRUG", "RUGZ", "SHDY", "SKCH"]);
  const shady = /sketchy|shady|dust\.|mostly finds dirt|whispers|crumbs, tomorrow|lottery|rug|dodgy|scam|pump/i;
  for (const sym of ["PENY", "RUMR", "CRMB", "DUST", "LAVA", "FARMX", "BRWRY", "TRCKL", "CLAYM", "BOWL", "ROST", "PETS", "CRDO", "GAME", "UTLB", "HLTHB", "COSTB", "BAXB", "PLTRB", "NKEB"]) {
    const spec = TICKER_BY_SYM[sym], lore = LORE[sym];
    assert.ok(!shady.test(spec.blurb), `${sym} blurb: ${spec.blurb}`);
    assert.ok(!shady.test(lore.profile) && !shady.test(lore.sector), `${sym} lore: ${lore.profile}`);
    const notes = riskProfile(effective(spec, spec.group)).notes.join(" ");
    assert.ok(!/pump|rug|hype|crew/i.test(notes), `${sym} risk notes: ${notes}`);
    assert.ok(!upcomingCatalysts(spec, spec.price0, 0, 20000 * 1440, null).some((u) => /Pump-and-dump|Rug-pull/.test(u.text)), `${sym} catalysts`);
    assert.ok(!PUMPERS.includes(sym) && !RUG_RATE[sym]);
  }
  for (const sym of SKETCHY) assert.ok(LORE[sym] && TICKER_BY_SYM[sym]);
  assert.match(LORE.SKCH.profile, /Sketchy|suspicious/); assert.match(LORE.DRUG.profile, /rumour|FDA/); assert.match(LORE.SHDY.profile, /Nobody knows/); assert.match(LORE.RUGZ.profile, /anonymous deployer/);
  assert.ok(riskProfile(TICKER_BY_SYM.SHDY).notes.some((n) => /pump/i.test(n)), "the hype names keep their hazards");
  assert.ok(riskProfile(TICKER_BY_SYM.RUGZ).notes.some((n) => /RUG-PULL HAZARD/.test(n)));
  assert.ok(riskProfile(TICKER_BY_SYM.TRCKL).notes.some((n) => /Penny-priced/.test(n)));
  assert.ok(riskProfile(TICKER_BY_SYM.FARMX).notes.some((n) => /Small-cap/.test(n)));
  assert.ok(riskProfile(TICKER_BY_SYM.SKCH).notes.some((n) => /Low float/.test(n)));
});

test("ordinary penny and small-cap stocks are no longer pumped: the crowd only pumps the hype names and coins", () => {
  assert.deepEqual([...PUMPERS].sort(), ["DOGEB", "PEPEB", "RUGZ", "SHDY"]);
  let pumpedOrdinary = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const r = setup(10 * 60, seed);
    r.adv(3 * DAY);
    for (const n of r.X.rec.news) if (n.kind === "pump" && n.sym && !PUMPERS.includes(n.sym)) pumpedOrdinary++;
  }
  assert.equal(pumpedOrdinary, 0);
});

// ------------------------------------------------------------------------------------------------ the ten newest tickers
const NEW10 = TICKERS.slice(44);
test("ten more tickers (54 in all): grocery club, data software, freight, utility, medical supply, grain, brewing, trucking, bricks and an oracle token", () => {
  assert.equal(TICKERS.length, 54);
  const want: Record<string, [number, string, string]> = {
    COSTB: [890, "blue", "stock"], PLTRB: [230, "mid", "stock"], BAXB: [375, "mid", "stock"], UTLB: [155, "mid", "stock"], HLTHB: [195, "mid", "stock"],
    FARMX: [18.5, "low", "stock"], BRWRY: [11.2, "low", "stock"], TRCKL: [4.6, "penny", "stock"], CLAYM: [1.15, "penny", "stock"], LINKB: [245, "crypto", "crypto"],
  };
  assert.deepEqual(NEW10.map((t) => t.sym), Object.keys(want));
  for (const [s, [price, group, kind]] of Object.entries(want)) { const t = TICKER_BY_SYM[s]; assert.equal(t.price0, price, s); assert.equal(t.group, group, s); assert.equal(t.kind, kind, s); assert.ok(LORE[s] && LORE[s].profile.length > 60 && LORE[s].sector.length > 4, `${s} lore`); }
  assert.equal(TICKER_BY_SYM.BRKB.price0, 2850); assert.equal(TICKER_BY_SYM.BBTC.price0, 4200); // everything older is unchanged
  assert.ok(TICKER_BY_SYM.UTLB.vol < TICKER_BY_SYM.PLTRB.vol / 2, "a utility is calm and software isn't");
  assert.equal(new Set(TICKERS.map((t) => t.sym)).size, 54);
});

test("every one of the ten trades spot and short, lists options, has history, a Gazette page and wire headlines, and an old save backfills them", () => {
  const r = setup();
  r.add("a", 50_000_000); r.up("a");
  for (const s of NEW10) {
    const t = r.X.rec.t[s.sym];
    assert.ok(t.candles.length > 20 && t.p > s.price0 * 0.35 && t.p < s.price0 * 3, `${s.sym} history and price`);
    assert.equal(r.ex("a", "ex:order", { sym: s.sym, side: "buy", qty: 7 }).ok, true, `${s.sym} buy`);
    assert.equal(r.ex("a", "ex:order", { sym: s.sym, side: "sell", qty: 7 }).ok, true);
    assert.equal(r.ex("a", "ex:order", { sym: s.sym, side: "short", qty: 4 }).ok, true, `${s.sym} short`);
    assert.equal(r.ex("a", "ex:order", { sym: s.sym, side: "cover", qty: 4 }).ok, true);
    for (const call of [true, false]) { const o = r.ex("a", "ex:optbuy", { sym: s.sym, call, k: 0, expiry: "1h", qty: 2 }); assert.equal(o.ok, true, `${s.sym} option ${o.reason}`); assert.equal(o.lot.size, contractSize(s)); }
    const page = r.ex("a", "ex:gazette", { sym: s.sym });
    assert.equal(page.ok, true); assert.equal(page.page.tier, s.group);
    assert.ok(analystTargets(s, s.price0, 0).length === 5 && consensus(s, s.price0).analysts > 0);
  }
  // wire headlines: force a few events on the new names
  r.X.force("insider", "COSTB"); r.X.force("dilution", "TRCKL"); r.X.force("sweep", "UTLB"); r.X.force("squeeze", "CLAYM"); r.X.force("pump", "LINKB"); r.X.force("rug", "LINKB");
  const heads = r.X.rec.news.filter((n) => ["COSTB", "TRCKL", "UTLB", "CLAYM", "LINKB"].includes(n.sym ?? ""));
  assert.ok(heads.length >= 5 && heads.every((n) => n.head.includes(n.sym!)));
  // an old 44-ticker save gets the ten, with history
  const a = setup(10 * 60, 9); a.adv(20); a.X.flush();
  const raw = JSON.parse(JSON.stringify(a.repo.getExchange()));
  for (const s of NEW10) delete raw.t[s.sym];
  const repo = new MemoryRepository(); repo.setExchange(sanitizeExchange(raw));
  const b = setup(10 * 60, 9, repo);
  for (const s of NEW10) assert.ok(b.X.rec.t[s.sym].candles.length > 20 && b.X.rec.t[s.sym].tier === s.group, `${s.sym} backfilled`);
  assert.ok(floatClass(TICKER_BY_SYM.FARMX, TICKER_BY_SYM.FARMX.floatM).label === "Mid float");
});
