// What Bean Street Exchange keeps in server/data.json, and how it is loaded back. Loading is forgiving about the market
// (a missing or broken ticker is simply re-created) and strict about money (a position or option that does not check out
// is dropped, so a damaged file can never pay anybody beans).
import { EX, TICKERS, TICKER_BY_SYM, isSym, type Account, type Breaker, type Candle, type NewsItem, type NewsKind, type OptionLot, type Position, type SettledOption } from "../src/shared/exchange.ts";

/** A multi-minute move in progress on one ticker (a pump, a dump, a sweep warning...). */
export type EvKind = "pump" | "dump" | "squeeze" | "fade" | "insider" | "drift" | "warn" | "wick" | "snap";
export type Ev = { k: EvKind; left: number; drift: number; lvl: number; dir: number; mag: number };
export type TickerRec = {
  p: number; prevClose: number; anchor: number; floatM: number;
  halt: number; // in-game minute the halt ends (0 = trading)
  rugAt: number; gap: number; ev: Ev | null; candles: Candle[]; days: Candle[]; dayVol: number;
};
export type ExchangeRecord = {
  v: 1; gm: number; seq: number; idx: number; idxClose: number;
  macro: { left: number; drift: number } | null; mktBreakDay: number; breaker: Breaker;
  t: Record<string, TickerRec>; news: NewsItem[]; accts: Record<string, Account>;
};

export const freshTicker = (sym: string): TickerRec => {
  const s = TICKER_BY_SYM[sym];
  return { p: s.price0, prevClose: s.price0, anchor: s.price0, floatM: s.floatM, halt: 0, rugAt: 0, gap: 0, ev: null, candles: [], days: [], dayVol: 0 };
};
export const emptyAccount = (): Account => ({ pos: [], opts: [], realized: 0, trades: 0, history: [] });
export const freshExchange = (): ExchangeRecord => ({
  v: 1, gm: 0, seq: 0, idx: 1000, idxClose: 1000, macro: null, mktBreakDay: -1, breaker: null,
  t: Object.fromEntries(TICKERS.map((s) => [s.sym, freshTicker(s.sym)])), news: [], accts: {},
});

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const pos = (v: unknown): v is number => isNum(v) && v > 0;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const NEWS_KINDS: NewsKind[] = ["earnings", "insider", "dilution", "sweep", "pump", "dump", "rug", "breaker", "squeeze", "trial", "macro", "bell", "halt"];
const EV_KINDS: EvKind[] = ["pump", "dump", "squeeze", "fade", "insider", "drift", "warn", "wick", "snap"];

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
  };
}

function position(v: unknown): Position | null {
  if (!isObj(v) || !isStr(v.sym) || !isSym(v.sym) || (v.side !== "long" && v.side !== "short")) return null;
  if (!Number.isInteger(v.qty) || (v.qty as number) < 1 || !Number.isInteger(v.cost) || (v.cost as number) < 0) return null;
  return { sym: v.sym, side: v.side, qty: v.qty as number, cost: v.cost as number, stop: pos(v.stop) ? v.stop : null, opened: isNum(v.opened) ? v.opened : 0 };
}
function lot(v: unknown): OptionLot | null {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.sym) || !isSym(v.sym) || typeof v.call !== "boolean" || !pos(v.strike) || !isNum(v.expiry)) return null;
  if (!Number.isInteger(v.qty) || (v.qty as number) < 1 || !Number.isInteger(v.size) || (v.size as number) < 1 || !Number.isInteger(v.paid) || (v.paid as number) < 0) return null;
  return { id: v.id, sym: v.sym, call: v.call, strike: v.strike, qty: v.qty as number, size: v.size as number, paid: v.paid as number, expiry: v.expiry, opened: isNum(v.opened) ? v.opened : 0 };
}
function settled(v: unknown): SettledOption | null {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.sym) || !isSym(v.sym) || typeof v.call !== "boolean" || !pos(v.strike) || !Number.isInteger(v.qty) || !Number.isInteger(v.paid) || !Number.isInteger(v.payout) || !isNum(v.at)) return null;
  return { id: v.id, sym: v.sym, call: v.call, strike: v.strike, qty: v.qty as number, paid: v.paid as number, payout: v.payout as number, at: v.at, how: v.how === "sold" ? "sold" : "expired" };
}
function account(raw: unknown): Account {
  if (!isObj(raw)) return emptyAccount();
  return {
    pos: arr(raw.pos).map(position).filter((p): p is Position => !!p),
    opts: arr(raw.opts).map(lot).filter((l): l is OptionLot => !!l),
    realized: Number.isInteger(raw.realized) ? (raw.realized as number) : 0,
    trades: Number.isInteger(raw.trades) ? (raw.trades as number) : 0,
    history: arr(raw.history).map(settled).filter((s): s is SettledOption => !!s).slice(0, 30),
  };
}
function news(v: unknown): NewsItem | null {
  if (!isObj(v) || !isStr(v.id) || !isNum(v.gm) || !NEWS_KINDS.includes(v.kind as NewsKind) || !isStr(v.head)) return null;
  return { id: v.id, gm: v.gm, kind: v.kind as NewsKind, head: v.head, breaking: v.breaking === true, ...(isStr(v.sym) && isSym(v.sym) ? { sym: v.sym } : {}), ...(isStr(v.body) ? { body: v.body } : {}) };
}

export function sanitizeExchange(raw: unknown): ExchangeRecord {
  const out = freshExchange();
  if (!isObj(raw)) return out;
  out.gm = isNum(raw.gm) ? raw.gm : 0;
  out.seq = Number.isInteger(raw.seq) ? (raw.seq as number) : 0;
  out.idx = pos(raw.idx) ? raw.idx : 1000;
  out.idxClose = pos(raw.idxClose) ? raw.idxClose : out.idx;
  out.mktBreakDay = isNum(raw.mktBreakDay) ? raw.mktBreakDay : -1;
  if (isObj(raw.macro) && isNum(raw.macro.left) && isNum(raw.macro.drift) && raw.macro.left > 0) out.macro = { left: raw.macro.left, drift: raw.macro.drift };
  if (isObj(raw.breaker) && isStr(raw.breaker.sym) && isNum(raw.breaker.until) && isNum(raw.breaker.drop)) out.breaker = { sym: raw.breaker.sym, until: raw.breaker.until, drop: raw.breaker.drop, ...(raw.breaker.rug === true ? { rug: true } : {}) };
  const t = isObj(raw.t) ? raw.t : {};
  for (const s of TICKERS) out.t[s.sym] = ticker(s.sym, t[s.sym]);
  out.news = arr(raw.news).map(news).filter((n): n is NewsItem => !!n).slice(0, EX.NEWS_KEEP);
  if (isObj(raw.accts)) for (const [id, a] of Object.entries(raw.accts)) if (typeof id === "string" && id.length <= 64) out.accts[id] = account(a);
  return out;
}
