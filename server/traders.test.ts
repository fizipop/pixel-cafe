/* eslint-disable @typescript-eslint/no-explicit-any */
import { test } from "node:test";
import assert from "node:assert/strict";
import { CATEGORIES, DIALOGUES, linesOf } from "../src/shared/npcDialogues.ts";
import { TICKERS } from "../src/shared/exchange.ts";
import { TRADERS, assess, freshSnap } from "../src/shared/traderNpcs.ts";
import { TraderDesk, type DeskMarket } from "./traderNpcs.ts";

const KNOWN = /\{(ticker|pnlPercent|pnlBeans|lastTradeTicker|topHolding)\}/g;

test("every trader has 50+ unique handcrafted lines (600+ in all) and only known placeholders", () => {
  let total = 0;
  for (const p of TRADERS) {
    const n = linesOf(p.id);
    assert.ok(n >= 50, `${p.id} has ${n}`);
    total += n;
    const all = CATEGORIES.flatMap((c) => DIALOGUES[p.id][c]);
    assert.equal(new Set(all).size, all.length, `${p.id} repeats a line`);
    for (const c of CATEGORIES) assert.ok(DIALOGUES[p.id][c].length >= 5, `${p.id}/${c}`);
    for (const l of all) assert.equal(l.replace(KNOWN, "").match(/[{}]/), null, `${p.id}: ${l}`);
  }
  assert.ok(total >= 600);
  assert.equal(TRADERS.length, 12);
  for (const tier of ["safe", "balanced", "aggressive", "degen"]) assert.equal(TRADERS.filter((t) => t.tier === tier).length, 3);
});

/** A fake market: seeded random walks, one in-game minute per real second, with a trend so momentum traders have something to chase. */
function market(seed = 7) {
  let s = seed;
  const rng = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
  const price: Record<string, number> = Object.fromEntries(TICKERS.map((t) => [t.sym, t.price0]));
  let now = 1_000_000, gm = 10_000;
  const published: string[] = [];
  const m: DeskMarket = {
    now: () => now, gm: () => gm, rng, price: (x) => price[x],
    tradable: () => true,
    fill: (sym, side, qty, budget = Infinity) => {
      const px = price[sym] * (side === "buy" ? 1.002 : 0.998);
      const n = side === "buy" ? Math.min(qty, Math.floor(budget / px)) : qty;
      return n >= 1 ? { qty: n, price: px } : null;
    },
    publish: (snaps) => published.push(...snaps.map((x) => x.id)),
  };
  const step = () => {
    now += 1000; gm++;
    for (const t of TICKERS) price[t.sym] *= Math.exp((rng() - 0.48) * t.vol * 4);
  };
  return { m, step, published, price, now: () => now };
}

test("the desk trades for real: wallets stay whole, books stay valid, everyone gets staggered turns", () => {
  const mk = market();
  const store = {};
  const desk = new TraderDesk(mk.m, store);
  const firstTrade = new Map<string, number>();
  for (let i = 0; i < 900; i++) {
    mk.step();
    desk.tick(mk.now());
    for (const s of desk.all()) {
      assert.ok(Number.isFinite(s.cash) && s.cash >= 0, `${s.id} cash ${s.cash}`);
      assert.ok(Number.isInteger(s.cash));
      for (const h of s.hold) { assert.ok(h.shares > 0 && Number.isInteger(h.shares) && h.avg > 0); }
      assert.ok(s.trades.length <= 10);
      if (s.trades.length && !firstTrade.has(s.id)) firstTrade.set(s.id, i);
    }
  }
  assert.ok(firstTrade.size >= 8, `only ${firstTrade.size} traded`);
  assert.ok(new Set(firstTrade.values()).size >= 6, "trades are not staggered");
  assert.ok(mk.published.length > 20);
  const a = assess(desk.all()[0], (x) => mk.price[x]);
  assert.ok(a.net > 0);
});

test("a blown-up degen is rebuilt from a small stipend and marked rekt", () => {
  const mk = market(3);
  const desk = new TraderDesk(mk.m, {});
  const buster = TRADERS.find((t) => t.id === "buster")!;
  const s = desk.snap("buster")!;
  s.cash = 10; s.hold = [{ sym: "PENY", shares: 100, avg: 2.4 }];
  mk.price.PENY = 0.01;
  for (let i = 0; i < 400 && s.blowups === 0; i++) { mk.step(); desk.tick(mk.now()); }
  assert.equal(s.blowups, 1);
  assert.equal(s.hold.length, 0);
  assert.ok(s.cash <= buster.stipend && s.cash > 0);
  assert.ok(["rekt", "recovering"].includes(s.flag ?? ""));
  assert.ok(s.trades.some((t) => t.tag === "blowup"));
});

test("talking cycles through fresh lines that match the portfolio, never the same twice in a row", () => {
  const mk = market(11);
  const desk = new TraderDesk(mk.m, {});
  for (const p of TRADERS) {
    const s = desk.snap(p.id)!;
    s.hold = [{ sym: "BEAN", shares: 10, avg: mk.price.BEAN * 0.7 }, { sym: "FRIL", shares: 5, avg: mk.price.FRIL }]; // BEAN +43%
    s.cash = 5000;
    let prev = "";
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const c = desk.inspect(p.id, mk.now())!;
      assert.ok(c.line && !/[{}]/.test(c.line), c.line);
      assert.notEqual(c.line, prev, `${p.id} repeated`);
      prev = c.line; seen.add(c.line);
      assert.ok(["huge", "ticker"].includes(c.cat), `${p.id} ${c.cat}`);
    }
    assert.ok(seen.size >= 12, `${p.id} only ${seen.size} different lines in 40 chats`);
  }
  assert.equal(desk.inspect("nobody"), null);
});

test("lines carry the live numbers", () => {
  const mk = market(5);
  const desk = new TraderDesk(mk.m, {});
  const s = desk.snap("arthur")!;
  s.hold = [{ sym: "BEAN", shares: 10, avg: mk.price.BEAN / 1.34 }];
  const text = Array.from({ length: 30 }, () => desk.inspect("arthur", mk.now())!.line).join("\n");
  assert.match(text, /BEAN/);
  assert.match(text, /\+3\d\.\d%|\+34/);
});

test("fresh snapshots start with the opening wallet", () => {
  for (const p of TRADERS) { const s = freshSnap(p); assert.equal(s.cash, p.wallet); assert.equal(assess(s, () => 1).mood, "calm"); }
});

// ------------------------------------------------------------------------------------------------ through the real exchange
import { Room, type Conn } from "./room.ts";
import { MemoryRepository } from "./repository.ts";
import { sanitizeExchange } from "./exchangeData.ts";
import { mulberry32 } from "../src/shared/arcade.ts";

function roomWithTraders(on = true) {
  const now = { t: 20000 * 1440 * 1000 + 10 * 60 * 1000 };
  const repo = new MemoryRepository();
  const room = new Room({ now: () => now.t, schedule: () => {}, repo, rng: mulberry32(7), exchangeRng: mulberry32(99), traders: on });
  const log: { event: string; payload: any }[] = [];
  const conn: Conn = { id: "s1", emit: (event, payload) => void log.push({ event, payload }), emitVolatile: (event, payload) => void log.push({ event, payload }) };
  room.join(conn, { clientId: "c1", name: "p", pixels: Array.from({ length: 1024 }, () => ""), beans: 100 });
  room.tick();
  const adv = (s: number) => { for (let i = 0; i < s; i++) { now.t += 1000; room.tick(); } };
  return { room, log, adv, repo };
}

test("on the real exchange the traders buy and sell, broadcast their books, and answer when talked to", () => {
  const { room, log, adv } = roomWithTraders();
  adv(240);
  const pushes = log.filter((l) => l.event === "ex:npcs");
  assert.ok(pushes.length > 5, `only ${pushes.length} broadcasts`);
  const desk = room.exchange.desk!;
  const trades = desk.all().flatMap((s) => s.trades);
  assert.ok(trades.length >= 8, `only ${trades.length} trades`);
  assert.ok(trades.every((t) => Number.isFinite(t.price) && t.price > 0 || t.tag === "blowup"));
  const r = room.exchangeEvent("s1", "ex:npc", { id: "dex" }) as any;
  assert.equal(r.ok, true);
  assert.equal(r.card.snap.id, "dex");
  assert.ok(r.card.line.length > 3);
  assert.equal((room.exchangeEvent("s1", "ex:npc", { id: "zzz" }) as any).ok, false);
  assert.equal((room.exchangeEvent("s1", "ex:npc", {}) as any).ok, false);
  // a joiner gets every book in the view
  const view = (room.exchangeEvent("s1", "ex:join", {}) as any).view;
  assert.equal(view.npcs.length, 12);
});

test("their books are saved with the market and reloaded sanitized", () => {
  const { room, adv, repo } = roomWithTraders();
  adv(200);
  room.exchange.flush();
  const saved = JSON.parse(JSON.stringify(repo.getExchange()));
  assert.ok(saved.npcs && Object.keys(saved.npcs).length === 12);
  const back = sanitizeExchange(saved);
  assert.equal(Object.keys(back.npcs!).length, 12);
  for (const s of Object.values(back.npcs!)) assert.ok(s.cash >= 0);
  // damaged money is dropped
  saved.npcs.arthur.cash = -5; saved.npcs.mabel.hold = [{ sym: "BEAN", shares: -3, avg: 100 }, { sym: "NOPE", shares: 3, avg: 1 }];
  const bad = sanitizeExchange(saved);
  assert.equal(bad.npcs!.arthur.cash, TRADERS.find((t) => t.id === "arthur")!.wallet);
  assert.equal(bad.npcs!.mabel.hold.length, 0);
});

test("without the option there are no traders (the market stays deterministic)", () => {
  const { room, log, adv } = roomWithTraders(false);
  adv(60);
  assert.equal(room.exchange.desk, null);
  assert.equal(log.filter((l) => l.event === "ex:npcs").length, 0);
  assert.equal((room.exchangeEvent("s1", "ex:npc", { id: "dex" }) as any).ok, false);
});
