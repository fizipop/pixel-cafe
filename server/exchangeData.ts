// What Bean Street Exchange keeps in server/data.json, and how it is loaded back. Loading is forgiving about the market
// (a missing or broken ticker is simply re-created) and strict about money (a position or option that does not check out
// is dropped, so a damaged file can never pay anybody beans).
import { EX, TICKERS, TICKER_BY_SYM, isSym, type Group, type Account, type Breaker, type Candle, type NewsItem, type NewsKind, type OptionLot, type Position, type SettledOption } from "../src/shared/exchange.ts";
import type { Catalyst } from "../src/shared/gazette.ts";
import { LADDER, TIER, isLadder, type TierMove } from "../src/shared/tiers.ts";
import { TRADERS, TRADE_KEEP, freshSnap, type NpcSnap, type NpcTrade, type TradeTag } from "../src/shared/traderNpcs.ts";
import { isTier, type TipMine, type TipOutcome, type TipTier } from "../src/shared/tipster.ts";

/** A multi-minute move in progress on one ticker (a pump, a dump, a sweep warning...). */
export type EvKind = "pump" | "dump" | "squeeze" | "fade" | "insider" | "drift" | "warn" | "wick" | "snap" | "moon";
export type Ev = { k: EvKind; left: number; drift: number; lvl: number; dir: number; mag: number };
export type TickerRec = {
  p: number; prevClose: number; anchor: number; floatM: number;
  halt: number; // in-game minute the halt ends (0 = trading)
  rugAt: number; gap: number; ev: Ev | null; candles: Candle[]; days: Candle[]; dayVol: number;
  cat: Catalyst[]; // the ticker's recent news, kept for the Gazette's Past Catalysts
  // the business arc: a stock's tier changes slowly (see src/shared/tiers.ts)
  tier: Group; // its current tier (its home group until it graduates or is demoted)
  home: number; // the price level it hovers around now (price0 until a tier change re-bases it)
  entryP: number; // the price when it entered its current tier
  merit: number; // sustained momentum: earnings streaks, catalyst outcomes, price durability
  tierGm: number; // the in-game minute it entered the tier
  lastP: number; // the price at the last daily review
  flashGm: number; // the last intraday re-rating (for the cooldown)
  arc: TierMove[]; // its recent tier moves, newest first
};
/** A tip someone paid for: the outcome is rolled at purchase and fires on `fireAt` (an in-game minute). */
export type TipPlan = { id: string; cid: string; sym: string; tier: TipTier; outcome: TipOutcome; fireAt: number; late: boolean };
export type TipperRec = { burns: number; hits: number; sold: number; by: Record<string, TipMine>; plans: TipPlan[] };
export type ExchangeRecord = {
  v: 1; gm: number; seq: number; idx: number; idxClose: number;
  macro: { left: number; drift: number } | null; mktBreakDay: number; breaker: Breaker;
  t: Record<string, TickerRec>; news: NewsItem[]; accts: Record<string, Account>;
  tipper: TipperRec;
  /** The live-trading NPCs' books (absent in older files). */
  npcs?: Record<string, NpcSnap>;
};

export const freshTicker = (sym: string): TickerRec => {
  const s = TICKER_BY_SYM[sym];
  return { p: s.price0, prevClose: s.price0, anchor: s.price0, floatM: s.floatM, halt: 0, rugAt: 0, gap: 0, ev: null, candles: [], days: [], dayVol: 0, cat: [], tier: s.group, home: s.price0, entryP: s.price0, merit: 0, tierGm: 0, lastP: s.price0, flashGm: 0, arc: [] };
};
export const freshTipper = (): TipperRec => ({ burns: 0, hits: 0, sold: 0, by: {}, plans: [] });
export const emptyAccount = (): Account => ({ pos: [], opts: [], realized: 0, trades: 0, history: [] });
export const freshExchange = (): ExchangeRecord => ({
  v: 1, gm: 0, seq: 0, idx: 1000, idxClose: 1000, macro: null, mktBreakDay: -1, breaker: null,
  t: Object.fromEntries(TICKERS.map((s) => [s.sym, freshTicker(s.sym)])), news: [], accts: {}, tipper: freshTipper(),
});

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const pos = (v: unknown): v is number => isNum(v) && v > 0;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const NEWS_KINDS: NewsKind[] = ["earnings", "insider", "dilution", "sweep", "pump", "dump", "rug", "breaker", "squeeze", "trial", "macro", "bell", "halt", "buyout", "tier"];
const EV_KINDS: EvKind[] = ["pump", "dump", "squeeze", "fade", "insider", "drift", "warn", "wick", "snap", "moon"];
const OUTCOMES: TipOutcome[] = ["moon", "insider", "dilution", "sweep", "rug", "dud"];
const safeInt = (v: unknown): v is number => Number.isSafeInteger(v); // (1e300 is an "integer" too, but it is not one anybody can do exact arithmetic on)
const cnt = (v: unknown) => (safeInt(v) && v >= 0 && v <= 1e12 ? v : 0);

const candle = (v: unknown): Candle | null => (Array.isArray(v) && v.length === 6 && v.every(isNum) && (v[1] as number) > 0 && (v[4] as number) > 0 ? ([...v] as Candle) : null);
const candles = (v: unknown, cap: number): Candle[] => arr(v).map(candle).filter((c): c is Candle => !!c).slice(-cap);

function ticker(sym: string, raw: unknown): TickerRec {
  const f = freshTicker(sym);
  if (!isObj(raw) || !pos(raw.p)) return f;
  const ev = isObj(raw.ev) && EV_KINDS.includes(raw.ev.k as EvKind) && isNum(raw.ev.left) && isNum(raw.ev.drift) && isNum(raw.ev.lvl) && isNum(raw.ev.dir) && isNum(raw.ev.mag)
    ? ({ k: raw.ev.k as EvKind, left: raw.ev.left, drift: raw.ev.drift, lvl: raw.ev.lvl, dir: raw.ev.dir, mag: raw.ev.mag } as Ev) : null;
  return {
    p: raw.p, prevClose: pos(raw.prevClose) ? raw.prevClose : raw.p, anchor: pos(raw.anchor) ? raw.anchor : f.anchor, floatM: pos(raw.floatM) ? raw.floatM : f.floatM,
    halt: isNum(raw.halt) ? raw.halt : 0, rugAt: isNum(raw.rugAt) ? raw.rugAt : 0, gap: isNum(raw.gap) ? raw.gap : 0, ev,
    candles: candles(raw.candles, EX.CANDLES_KEEP), days: candles(raw.days, EX.DAYS_KEEP), dayVol: isNum(raw.dayVol) ? raw.dayVol : 0,
    tier: isLadder(TICKER_BY_SYM[sym]) && LADDER.includes(raw.tier as Group) ? (raw.tier as Group) : f.tier,
    home: pos(raw.home) ? raw.home : f.home, entryP: pos(raw.entryP) ? raw.entryP : raw.p, merit: isNum(raw.merit) ? Math.max(-20, Math.min(20, raw.merit)) : 0,
    tierGm: isNum(raw.tierGm) ? raw.tierGm : 0, lastP: pos(raw.lastP) ? raw.lastP : raw.p, flashGm: isNum(raw.flashGm) ? raw.flashGm : 0,
    arc: arr(raw.arc).flatMap((m): TierMove[] => (isObj(m) && isNum(m.gm) && LADDER.includes(m.from as Group) && LADDER.includes(m.to as Group) && (m.how === "multi-day" || m.how === "intraday") && isStr(m.why)
      ? [{ gm: m.gm, from: m.from as Group, to: m.to as Group, how: m.how, why: m.why.slice(0, 300) }] : [])).slice(0, TIER.HISTORY),
    cat: arr(raw.cat).flatMap((c): Catalyst[] => (isObj(c) && isNum(c.gm) && NEWS_KINDS.includes(c.kind as NewsKind) && isStr(c.head) ? [{ gm: c.gm, kind: c.kind as NewsKind, head: c.head.slice(0, 400) }] : [])).slice(0, EX.CATALYSTS_KEEP),
  };
}

function position(v: unknown): Position | null {
  if (!isObj(v) || !isStr(v.sym) || !isSym(v.sym) || (v.side !== "long" && v.side !== "short")) return null;
  if (!safeInt(v.qty) || v.qty < 1 || !safeInt(v.cost) || v.cost < 0) return null;
  return { sym: v.sym, side: v.side, qty: v.qty as number, cost: v.cost as number, stop: pos(v.stop) ? v.stop : null, opened: isNum(v.opened) ? v.opened : 0 };
}
function lot(v: unknown): OptionLot | null {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.sym) || !isSym(v.sym) || typeof v.call !== "boolean" || !pos(v.strike) || !isNum(v.expiry)) return null;
  if (!safeInt(v.qty) || v.qty < 1 || !safeInt(v.size) || v.size < 1 || !safeInt(v.paid) || v.paid < 0) return null;
  return { id: v.id, sym: v.sym, call: v.call, strike: v.strike, qty: v.qty as number, size: v.size as number, paid: v.paid as number, expiry: v.expiry, opened: isNum(v.opened) ? v.opened : 0 };
}
function settled(v: unknown): SettledOption | null {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.sym) || !isSym(v.sym) || typeof v.call !== "boolean" || !pos(v.strike) || !safeInt(v.qty) || !safeInt(v.paid) || !safeInt(v.payout) || !isNum(v.at)) return null;
  return { id: v.id, sym: v.sym, call: v.call, strike: v.strike, qty: v.qty as number, paid: v.paid as number, payout: v.payout as number, at: v.at, how: v.how === "sold" ? "sold" : "expired" };
}
function account(raw: unknown): Account {
  if (!isObj(raw)) return emptyAccount();
  return {
    pos: arr(raw.pos).map(position).filter((p): p is Position => !!p),
    opts: arr(raw.opts).map(lot).filter((l): l is OptionLot => !!l),
    realized: safeInt(raw.realized) ? raw.realized : 0,
    trades: cnt(raw.trades),
    history: arr(raw.history).map(settled).filter((s): s is SettledOption => !!s).slice(0, 30),
  };
}
function news(v: unknown): NewsItem | null {
  if (!isObj(v) || !isStr(v.id) || !isNum(v.gm) || !NEWS_KINDS.includes(v.kind as NewsKind) || !isStr(v.head)) return null;
  return { id: v.id, gm: v.gm, kind: v.kind as NewsKind, head: v.head, breaking: v.breaking === true, ...(isStr(v.sym) && isSym(v.sym) ? { sym: v.sym } : {}), ...(isStr(v.body) ? { body: v.body } : {}) };
}

function tipper(raw: unknown): TipperRec {
  const out = freshTipper();
  if (!isObj(raw)) return out;
  out.burns = cnt(raw.burns); out.hits = cnt(raw.hits); out.sold = cnt(raw.sold);
  if (isObj(raw.by)) for (const [id, m] of Object.entries(raw.by)) if (id.length <= 64 && isObj(m)) out.by[id] = { burns: cnt(m.burns), hits: cnt(m.hits), spent: cnt(m.spent) };
  out.plans = arr(raw.plans).flatMap((p): TipPlan[] => (
    isObj(p) && isStr(p.id) && isStr(p.cid) && p.cid.length <= 64 && isStr(p.sym) && isSym(p.sym) && isTier(p.tier) && OUTCOMES.includes(p.outcome as TipOutcome) && isNum(p.fireAt)
      ? [{ id: p.id, cid: p.cid, sym: p.sym, tier: p.tier, outcome: p.outcome as TipOutcome, fireAt: p.fireAt, late: p.late === true }] : [])).slice(0, 400);
  return out;
}

const TAGS: TradeTag[] = ["entry", "dip", "fomo", "profit", "stop", "rebalance", "blowup"];
/** A trader's saved book: money that does not check out (a negative wallet, a holding of nothing) is dropped. */
function npcSnap(id: string, raw: unknown): NpcSnap {
  const p = TRADERS.find((t) => t.id === id)!, f = freshSnap(p);
  if (!isObj(raw) || !safeInt(raw.cash) || raw.cash < 0) return f;
  const hold = arr(raw.hold).flatMap((h) => (isObj(h) && isStr(h.sym) && isSym(h.sym) && safeInt(h.shares) && h.shares > 0 && pos(h.avg) ? [{ sym: h.sym, shares: h.shares as number, avg: h.avg as number }] : []));
  const trades = arr(raw.trades).flatMap((t): NpcTrade[] => (
    isObj(t) && isNum(t.at) && isNum(t.gm) && (t.side === "buy" || t.side === "sell") && isStr(t.sym) && t.sym.length <= 12 && safeInt(t.shares) && isNum(t.price) && TAGS.includes(t.tag as TradeTag)
      ? [{ at: t.at, gm: t.gm, side: t.side, sym: t.sym, shares: t.shares as number, price: t.price, ...(isNum(t.pnl) ? { pnl: t.pnl } : {}), tag: t.tag as TradeTag }] : [])).slice(0, TRADE_KEEP);
  return { id, cash: raw.cash, hold, realized: safeInt(raw.realized) ? raw.realized : 0, trades, flag: null, start: safeInt(raw.start) && raw.start > 0 ? raw.start : f.start, blowups: cnt(raw.blowups) };
}

export function sanitizeExchange(raw: unknown): ExchangeRecord {
  const out = freshExchange();
  if (!isObj(raw)) return out;
  out.gm = isNum(raw.gm) ? raw.gm : 0;
  out.seq = cnt(raw.seq);
  out.idx = pos(raw.idx) ? raw.idx : 1000;
  out.idxClose = pos(raw.idxClose) ? raw.idxClose : out.idx;
  out.mktBreakDay = isNum(raw.mktBreakDay) ? raw.mktBreakDay : -1;
  if (isObj(raw.macro) && isNum(raw.macro.left) && isNum(raw.macro.drift) && raw.macro.left > 0) out.macro = { left: raw.macro.left, drift: raw.macro.drift };
  if (isObj(raw.breaker) && isStr(raw.breaker.sym) && isNum(raw.breaker.until) && isNum(raw.breaker.drop)) out.breaker = { sym: raw.breaker.sym, until: raw.breaker.until, drop: raw.breaker.drop, ...(raw.breaker.rug === true ? { rug: true } : {}) };
  const t = isObj(raw.t) ? raw.t : {};
  for (const s of TICKERS) out.t[s.sym] = ticker(s.sym, t[s.sym]);
  out.news = arr(raw.news).map(news).filter((n): n is NewsItem => !!n).slice(0, EX.NEWS_KEEP);
  out.tipper = tipper(raw.tipper);
  if (isObj(raw.npcs)) { out.npcs = {}; for (const p of TRADERS) if (p.id in raw.npcs) out.npcs[p.id] = npcSnap(p.id, raw.npcs[p.id]); }
  if (isObj(raw.accts)) for (const [id, a] of Object.entries(raw.accts)) if (typeof id === "string" && id.length <= 64) out.accts[id] = account(a);
  return out;
}
