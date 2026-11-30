// Bean Street Exchange (server-authoritative, Floor 7). One market for the whole server, driven by the in-game 24-hour clock
// (one real second = one in-game minute, see src/shared/exchange.ts), so every player sees the same prices, sessions, halts,
// pit mood and news. Cafe Beans are a fictional play currency: they can't be bought, cashed out or traded outside the cafe.
//
// Guardrails, all enforced here (the browser is never trusted):
//   * orders and options are only taken from a player standing on Floor 7, and only while the ticker is trading (not closed, not halted)
//   * every cost is taken from the wallet BEFORE the position is created, in whole beans; every payout leaves the position
//     list in the same step that pays it, so nothing can be paid twice
//   * a long can lose at most its cost; a short escrows its full entry value and is closed out when covering would cost 1.9x that;
//     an option buyer can lose at most the premium (nobody writes options here, so there is no unlimited risk)
//   * order size is NOT capped (bets are uncapped everywhere in the cafe): the wallet is the only limit, and big orders pay
//     for it through slippage and push the price
//   * the market is simulated on the server only. A restart resumes from data.json and fast-forwards the missed in-game minutes.
import {
  EX, EXPIRIES, ETF_LEVERAGE, INDEX_WEIGHTS, SESSION_FX, STRIKE_OFFSETS, T_AFTER_END, T_CLOSE, T_OPEN, T_PRE, TECH_WEIGHTS, TICKERS, TICKER_BY_SYM, TICKER_INDEX,
  contractSize, dayOf, equitySession, expiryMinutes, fmtBig, fmtPrice, gameMinute, intrinsic, isExpiry, isSym, minuteOfDay, optionBid, optionCost, optionFair,
  quoteFor, roundPrice, sessionOf, slippage, strikeFor, clockLabel,
  type Account, type Breaker, type Candle, type ExAlert, type ExNote, type ExTick, type ExView, type Group, type Mood, type NewsItem, type NewsKind, type OptionLot, type OrderSide, type Position, type TickerSpec,
} from "../src/shared/exchange.ts";
import type { Fail, Who } from "./arcadeTypes.ts";
import { fail } from "./arcadeTypes.ts";
import { emptyAccount, type Ev, type ExchangeRecord, type TickerRec } from "./exchangeData.ts";
import type { Repository } from "./repository.ts";
import type { Wallets } from "./wallet.ts";

export const EXCHANGE_FLOOR = 7;
const EVENT_P = 0.05; // chance per in-game minute that a market event fires (about one every 20 seconds)
const MKT_VOL = 0.0009;
const REVERT: Record<Group, number> = { blue: 0.0006, mid: 0.0008, etf: 0.0003, low: 0.0015, penny: 0.002, crypto: 0.0005 };
const SAVE_MS = 5000;
const MAX_CATCHUP = 2880;
const WARM_MIN = 2160;
const RUG_RATE: Record<string, number> = { RUGZ: 1 / 900, DOGEB: 1 / 5000, BETH: 1 / 60000 };
const MAX_OPT_QTY = 1_000_000;

export type ExchangeHost = {
  now: () => number;
  rng: () => number;
  wallets: Wallets;
  touch: (clientId: string) => void;
  emitTo: (sockId: string, event: string, payload: unknown) => void;
  /** Tell every connected player (the News button works on every floor). */
  all: (event: string, payload: unknown) => void;
  socketsOf: (clientId: string) => string[];
  floorSockets: (floor: number) => string[];
  floorOf: (sockId: string) => number | undefined;
};

export type ForceKind = "earnings" | "insider" | "sweep" | "dilution" | "pump" | "squeeze" | "trial" | "macro-crash" | "macro-bull" | "rug";
export type Fill = { sym: string; side: OrderSide; qty: number; price: number; beans: number; pnl?: number };
export type OrderOk = { ok: true; fill: Fill; account: Account; beans: number };
export type OptOk = { ok: true; lot?: OptionLot; payout?: number; cost?: number; account: Account; beans: number };

const pct = (x: number) => `${(Math.abs(x) * 100).toFixed(x < 0.1 ? 1 : 0)}%`;

export class Exchange {
  private host: ExchangeHost;
  private repo: Repository;
  private R: ExchangeRecord;
  private subs = new Set<string>();
  private win = new Map<string, number[]>();
  private idxWin: number[] = [];
  private liveFrom = Infinity;
  private started = false;
  private lastSave = 0;
  private pending: Record<string, number> = {};
  private noRug = false;

  constructor(host: ExchangeHost, repo: Repository) {
    this.host = host;
    this.repo = repo;
    this.R = repo.getExchange();
  }

  get rec() { return this.R; }
  get gm() { return this.R.gm; }
  private rng() { return this.host.rng(); }
  private gauss() { const u = Math.max(1e-12, this.rng()), v = this.rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  private between(a: number, b: number) { return a + (b - a) * this.rng(); }
  private pickOf<T>(xs: T[]): T { return xs[Math.floor(this.rng() * xs.length) % xs.length]; }

  // ------------------------------------------------------------------------------------------------ subscribers
  join(w: Who) {
    this.subs.add(w.sockId);
    return { ok: true as const, view: this.view(w) };
  }
  leave(sockId: string) { this.subs.delete(sockId); }

  account(clientId: string): Account {
    return (this.R.accts[clientId] ??= emptyAccount());
  }

  view(w: Who): ExView {
    const R = this.R, now = this.host.now();
    const prices = TICKERS.map((s) => R.t[s.sym].p);
    return {
      now, gm: R.gm, prices,
      halts: TICKERS.map((s) => R.t[s.sym].halt),
      day: TICKERS.map((s) => R.t[s.sym].p / R.t[s.sym].prevClose - 1),
      vol: TICKERS.map((s) => R.t[s.sym].dayVol),
      floats: TICKERS.map((s) => R.t[s.sym].floatM),
      candles: TICKERS.map((s) => R.t[s.sym].candles),
      days: TICKERS.map((s) => R.t[s.sym].days),
      idx: R.idx, idxChg: R.idx / R.idxClose - 1, mood: this.mood(), breaker: this.liveBreaker(),
      news: R.news.slice(0, EX.NEWS_KEEP),
      account: this.account(w.clientId),
      beans: this.host.wallets.balance(w.clientId),
    };
  }

  tickPayload(now = this.host.now()): ExTick {
    const R = this.R;
    return {
      now, gm: R.gm,
      prices: TICKERS.map((s) => R.t[s.sym].p),
      halts: TICKERS.map((s) => R.t[s.sym].halt),
      day: TICKERS.map((s) => R.t[s.sym].p / R.t[s.sym].prevClose - 1),
      vol: TICKERS.map((s) => R.t[s.sym].dayVol),
      floats: TICKERS.map((s) => R.t[s.sym].floatM),
      cur: TICKERS.map((s) => { const c = R.t[s.sym].candles; return c[c.length - 1] ?? ([R.gm - (R.gm % EX.CANDLE_MIN), R.t[s.sym].p, R.t[s.sym].p, R.t[s.sym].p, R.t[s.sym].p, 0] as Candle); }),
      idx: R.idx, idxChg: R.idx / R.idxClose - 1, mood: this.mood(), breaker: this.liveBreaker(),
    };
  }

  private liveBreaker(): Breaker { return this.R.breaker && this.R.breaker.until > this.R.gm ? this.R.breaker : null; }

  /** How the trading pit feels: panic during a halt, bull/bear on the index's last 20 minutes, asleep while the equities are closed. */
  mood(): Mood {
    if (this.liveBreaker()) return "panic";
    if (equitySession(this.R.gm) === "closed") return "sleep";
    const first = this.idxWin[0] ?? this.R.idx, ch = this.R.idx / first - 1;
    return ch >= 0.012 ? "bull" : ch <= -0.012 ? "bear" : "calm";
  }

  // ------------------------------------------------------------------------------------------------ the clock
  /** Advance the market to the in-game minute of `now` (called many times a second; it only does work once per in-game minute). */
  tick(now = this.host.now()) {
    const g = gameMinute(now);
    if (!this.started) {
      this.started = true;
      this.liveFrom = g;
      if (this.R.gm <= 0) this.warm(g);
      else if (this.R.gm > g) this.R.gm = g; // the clock went backwards (a hand-edited file): wait for it
      else if (g - this.R.gm > MAX_CATCHUP) this.R.gm = g - MAX_CATCHUP;
      this.seedWindows();
    }
    let n = 0;
    while (this.R.gm < g) { this.step(this.R.gm + 1); n++; }
    if (!n) return;
    this.pushTick(now);
    if (now - this.lastSave >= SAVE_MS) this.save(now);
  }

  private save(now = this.host.now()) { this.lastSave = now; this.repo.setExchange(this.R); }
  /** Write everything now (shutdown, tests). */
  flush() { this.save(); }

  private seedWindows() {
    for (const s of TICKERS) this.win.set(s.sym, [this.R.t[s.sym].p]);
    this.idxWin = [this.R.idx];
  }

  /** A brand new market: run a day and a half of history first so the charts and the wire are not empty. */
  private warm(g: number) {
    this.R.gm = g - WARM_MIN;
    this.seedWindows();
    this.noRug = true;
    while (this.R.gm < g - 1) this.step(this.R.gm + 1);
    this.noRug = false;
    for (const s of TICKERS) { const t = this.R.t[s.sym]; t.halt = 0; t.ev = null; t.rugAt = 0; }
    this.R.breaker = null; this.R.macro = null;
    // make "today's change" start from a sensible previous close
    for (const s of TICKERS) this.R.t[s.sym].prevClose = this.R.t[s.sym].p / (1 + this.between(-0.02, 0.02) * (s.group === "blue" ? 1 : 2));
    this.R.idxClose = this.R.idx / (1 + this.between(-0.01, 0.01));
  }

  // ------------------------------------------------------------------------------------------------ news and alerts
  private get live() { return this.R.gm >= this.liveFrom; }

  private news(kind: NewsKind, head: string, o: { sym?: string; body?: string; breaking?: boolean } = {}) {
    const R = this.R;
    const n: NewsItem = { id: `n${R.gm}-${(++R.seq).toString(36)}`, gm: R.gm, kind, head, breaking: o.breaking ?? false, ...(o.sym ? { sym: o.sym } : {}), ...(o.body ? { body: o.body } : {}) };
    R.news.unshift(n);
    if (R.news.length > EX.NEWS_KEEP) R.news.length = EX.NEWS_KEEP;
    if (this.live) this.host.all("ex:news", n);
    return n;
  }
  private alert(kind: ExAlert["kind"], text: string, sym?: string) {
    if (!this.live) return;
    const a: ExAlert = { kind, text, gm: this.R.gm, ...(sym ? { sym } : {}) };
    for (const id of this.recipients()) this.host.emitTo(id, "ex:alert", a);
  }
  private recipients() { return new Set([...this.subs, ...this.host.floorSockets(EXCHANGE_FLOOR)]); }
  private pushTick(now: number) {
    const to = this.recipients();
    if (!to.size) return;
    const p = this.tickPayload(now);
    for (const id of to) this.host.emitTo(id, "ex:tick", p);
  }
  private note(clientId: string, n: ExNote) { for (const s of this.host.socketsOf(clientId)) this.host.emitTo(s, "ex:note", n); }

  // ------------------------------------------------------------------------------------------------ one in-game minute
  private step(g: number) {
    const R = this.R;
    R.gm = g;
    const m = minuteOfDay(g);
    const eq = equitySession(g);
    this.clockEdges(g, m);
    let macroR = 0;
    if (R.macro) { macroR = R.macro.drift; if (--R.macro.left <= 0) R.macro = null; }
    const jumps: Record<string, number> = { ...this.pending };
    this.pending = {};
    this.rollEvents(g, jumps);
    // ---- the stocks and the coins
    const rets: Record<string, number> = {};
    const mktEq = eq === "closed" ? 0 : (this.gauss() * MKT_VOL + macroR) * SESSION_FX[eq].vol;
    const mktCr = this.gauss() * 0.001 + macroR * 0.5;
    for (const s of TICKERS) {
      if (s.kind === "etf") continue;
      const t = R.t[s.sym];
      const sess = sessionOf(s, g), fx = SESSION_FX[sess];
      t.anchor += (s.price0 - t.anchor) * 0.0004;
      let r = 0;
      if (t.halt > 0) {
        if (g >= t.halt) { t.halt = 0; r += this.gauss() * 0.012; if (t.rugAt === 0 || g - t.rugAt > 60) this.news("halt", `${s.sym} trading resumes after the halt`, { sym: s.sym }); }
        else { rets[s.sym] = 0; this.record(s, t, g, 0, sess); continue; }
      }
      if (fx.vol === 0) { rets[s.sym] = 0; continue; }
      const evR = this.advanceEv(s, t, g, jumps);
      const idio = this.gauss() * s.vol * fx.vol * Math.pow(s.floatM / t.floatM, 0.25);
      const rev = -REVERT[s.group] * Math.log(t.p / t.anchor);
      r = r + s.beta * (s.kind === "crypto" ? mktCr : mktEq) + idio + rev + evR + (jumps[s.sym] ?? 0);
      if (m === T_PRE && s.kind === "stock") { r += t.gap + this.gauss() * 0.004; t.gap = 0; }
      r = Math.max(-5, Math.min(1.6, r));
      const np = roundPrice(t.p * Math.exp(r));
      rets[s.sym] = Math.log(np / t.p);
      t.p = np;
      this.record(s, t, g, rets[s.sym], sess);
    }
    // ---- the ETFs follow the stocks
    let rIdx = 0, rTech = 0;
    for (const [sym, w] of Object.entries(INDEX_WEIGHTS)) rIdx += w * (rets[sym] ?? 0);
    for (const [sym, w] of Object.entries(TECH_WEIGHTS)) rTech += w * (rets[sym] ?? 0);
    for (const s of TICKERS) {
      if (s.kind !== "etf") continue;
      const t = R.t[s.sym];
      const fx = SESSION_FX[eq];
      if (t.halt > 0) { if (g >= t.halt) { t.halt = 0; this.news("halt", `${s.sym} trading resumes after the halt`, { sym: s.sym }); } else { this.record(s, t, g, 0, eq); continue; } }
      if (fx.vol === 0) continue;
      const base = s.sym === "TECHB" ? rTech : (ETF_LEVERAGE[s.sym] ?? 1) * rIdx;
      const lev = Math.abs(ETF_LEVERAGE[s.sym] ?? 1);
      const r = Math.max(-1.2, Math.min(1.2, base + this.gauss() * 0.0003 * lev * fx.vol - REVERT.etf * Math.log(t.p / t.anchor) * (lev > 1 ? 1.5 : 1) + (jumps[s.sym] ?? 0)));
      const np = roundPrice(t.p * Math.exp(r));
      t.p = np;
      this.record(s, t, g, Math.log(np / (this.win.get(s.sym)?.at(-1) ?? np)), eq);
    }
    R.idx = Math.round(1000 * Object.entries(INDEX_WEIGHTS).reduce((a, [sym, w]) => a + (w * R.t[sym].p) / TICKER_BY_SYM[sym].price0, 0) * 100) / 100;
    this.idxWin.push(R.idx);
    if (this.idxWin.length > 21) this.idxWin.shift();
    this.breakers(g, eq);
    this.sweepAccounts(g);
  }

  /** Bells, the pre-market gap, and the day rolling over. */
  private clockEdges(g: number, m: number) {
    const R = this.R;
    if (m === T_PRE) {
      for (const s of TICKERS) if (s.kind !== "crypto") R.t[s.sym].dayVol = 0;
      this.news("bell", "Pre-market opens (04:00). Thin books, wide spreads, overnight gaps.", { breaking: false });
      this.alert("pre", "PRE-MARKET OPEN 04:00");
    }
    if (m === T_OPEN) {
      this.news("bell", `OPENING BELL 09:30. Bean 500 at ${R.idx.toFixed(1)} (${R.idx >= R.idxClose ? "+" : ""}${((R.idx / R.idxClose - 1) * 100).toFixed(2)}% vs yesterday).`, { breaking: true });
      this.alert("bell-open", "OPENING BELL 09:30");
    }
    if (m === T_CLOSE) {
      const ch = (R.idx / R.idxClose - 1) * 100;
      this.news("bell", `CLOSING BELL 16:00. Bean 500 finishes at ${R.idx.toFixed(1)} (${ch >= 0 ? "+" : ""}${ch.toFixed(2)}%).`, { breaking: true });
      this.alert("bell-close", "CLOSING BELL 16:00");
      R.idxClose = R.idx;
      for (const s of TICKERS) if (s.kind !== "crypto") R.t[s.sym].prevClose = R.t[s.sym].p;
    }
    if (m === T_AFTER_END) { this.news("bell", "After-hours ends (20:00). Equities pause until 04:00; crypto keeps trading.", { breaking: false }); this.alert("after-end", "EQUITIES CLOSED 20:00"); }
    if (m === 0) for (const s of TICKERS) if (s.kind === "crypto") { R.t[s.sym].prevClose = R.t[s.sym].p; R.t[s.sym].dayVol = 0; }
  }

  /** Update the forming candle, the volume and the short rolling window the circuit breaker watches. */
  private record(s: TickerSpec, t: TickerRec, g: number, r: number, sess: ReturnType<typeof sessionOf>) {
    const fx = SESSION_FX[sess];
    const w = this.win.get(s.sym) ?? [];
    w.push(t.p);
    if (w.length > EX.BREAKER_WINDOW + 1) w.shift();
    this.win.set(s.sym, w);
    if (fx.liq === 0) return;
    const halted = t.halt > g;
    const hot = t.ev && (t.ev.k === "pump" || t.ev.k === "squeeze" || t.ev.k === "dump") ? 6 : 1;
    const v = halted ? 0 : Math.round(t.floatM * 1e6 * s.turnover * fx.liq * (1 + 60 * Math.abs(r)) * (0.7 + 0.6 * this.rng()) * hot);
    this.addCandle(t, g, t.p, v);
  }
  private addCandle(t: TickerRec, g: number, p: number, v: number) {
    t.dayVol += v;
    const b = g - (g % EX.CANDLE_MIN);
    let c = t.candles[t.candles.length - 1];
    if (!c || c[0] !== b) {
      const open = c ? c[4] : p;
      c = [b, open, Math.max(open, p), Math.min(open, p), p, 0];
      t.candles.push(c);
      if (t.candles.length > EX.CANDLES_KEEP) t.candles.shift();
    }
    c[2] = Math.max(c[2], p); c[3] = Math.min(c[3], p); c[4] = p; c[5] += v;
    const d0 = dayOf(g) * 1440;
    let dc = t.days[t.days.length - 1];
    if (!dc || dc[0] !== d0) {
      dc = [d0, dc ? dc[4] : p, p, p, p, 0];
      t.days.push(dc);
      if (t.days.length > EX.DAYS_KEEP) t.days.shift();
    }
    dc[2] = Math.max(dc[2], p); dc[3] = Math.min(dc[3], p); dc[4] = p; dc[5] += v;
  }

  // ------------------------------------------------------------------------------------------------ chaos: events
  /** Every in-game minute there is a small chance that something happens to the market. */
  private rollEvents(g: number, jumps: Record<string, number>) {
    const R = this.R;
    // rug pulls are their own very rare roll per coin
    if (!this.noRug) for (const [sym, rate] of Object.entries(RUG_RATE)) {
      const t = R.t[sym];
      if (t.halt <= g && g - t.rugAt > 400 && this.rng() < rate) this.rug(TICKER_BY_SYM[sym], t, g);
    }
    for (const s of TICKERS) { // a rugged coin slowly "relaunches"
      const t = R.t[s.sym];
      if (t.rugAt && g - t.rugAt === 600) { t.anchor = s.price0 * 0.6; this.news("rug", `${s.sym} relaunches under new management ("v2, safer, trust us").`, { sym: s.sym }); }
    }
    if (this.rng() >= EVENT_P) return;
    const eq = equitySession(g);
    type Opt = { w: number; run: () => void };
    const opts: Opt[] = [];
    for (const s of TICKERS) {
      const t = R.t[s.sym];
      const moves = SESSION_FX[sessionOf(s, g)].vol > 0 && t.halt <= g;
      const free = !t.ev;
      const day = t.p / t.prevClose - 1;
      if (s.kind === "stock") {
        const wBase = s.group === "blue" || s.group === "mid" ? 2 : 1.4;
        const off = eq === "pre" || eq === "after" ? 3 : eq === "closed" ? 1 : 1;
        opts.push({ w: wBase * off, run: () => this.earnings(s, t, g, jumps) });
        if (moves && free && (s.group === "blue" || s.group === "mid") && day >= 0.02) opts.push({ w: 5, run: () => this.insider(s, t) });
        if (moves && free && (s.group === "low" || s.group === "penny") && t.p / t.anchor >= 1.2) opts.push({ w: 7, run: () => this.dilution(s, t, g, jumps) });
        if (moves && free && s.group !== "etf") opts.push({ w: eq === "open" ? 1.2 : 0.5, run: () => this.sweepWarn(s, t) });
        if (moves && free && (s.sym === "SKCH" || s.sym === "LAVA")) opts.push({ w: 1.2, run: () => this.squeeze(s, t) });
        if (moves && free && (s.sym === "WVRN" || s.sym === "SKCH")) opts.push({ w: 1, run: () => this.trial(s, t, g, jumps) });
        if (moves && free && s.group === "penny") opts.push({ w: 1.6, run: () => this.pump(s, t) });
      } else if (s.kind === "crypto") {
        if (moves && free) opts.push({ w: 1, run: () => this.sweepWarn(s, t) });
        if (moves && free && (s.sym === "DOGEB" || s.sym === "RUGZ")) opts.push({ w: 1.6, run: () => this.pump(s, t) });
      }
    }
    opts.push({ w: 1.4, run: () => this.macro(g) });
    const total = opts.reduce((a, o) => a + o.w, 0);
    let x = this.rng() * total;
    for (const o of opts) { if ((x -= o.w) <= 0) { o.run(); return; } }
  }

  /** Public for tests and the dev console: make an event happen on the next in-game minute. */
  force(kind: ForceKind, sym?: string) {
    const g = this.R.gm;
    const s = sym && isSym(sym) ? TICKER_BY_SYM[sym] : undefined;
    const jumps = this.pending;
    switch (kind) {
      case "earnings": if (s) this.earnings(s, this.R.t[s.sym], g, jumps); break;
      case "insider": if (s) this.insider(s, this.R.t[s.sym]); break;
      case "sweep": if (s) this.sweepWarn(s, this.R.t[s.sym]); break;
      case "dilution": if (s) this.dilution(s, this.R.t[s.sym], g, jumps); break;
      case "pump": if (s) this.pump(s, this.R.t[s.sym]); break;
      case "squeeze": if (s) this.squeeze(s, this.R.t[s.sym]); break;
      case "trial": if (s) this.trial(s, this.R.t[s.sym], g, jumps); break;
      case "rug": if (s) this.rug(s, this.R.t[s.sym], g); break;
      case "macro-crash": this.macro(g, "crash"); break;
      case "macro-bull": this.macro(g, "bull"); break;
    }
  }

  private phrase(g: number, s: TickerSpec) {
    const sess = sessionOf(s, g);
    return sess === "pre" ? "in pre-market" : sess === "after" ? "in after-hours" : sess === "closed" ? "after the bell (expect a gap at 04:00)" : sess === "crypto" ? "on the tape" : "on heavy volume";
  }

  private earnings(s: TickerSpec, t: TickerRec, g: number, jumps: Record<string, number>) {
    const beat = this.rng() < 0.5;
    const mag = this.between(0.025, 0.095) * (s.group === "low" ? 2 : s.group === "penny" ? 2.5 : 1);
    const j = Math.log(beat ? 1 + mag : 1 - Math.min(0.6, mag));
    const moves = SESSION_FX[sessionOf(s, g)].vol > 0 && t.halt <= g;
    if (moves) { jumps[s.sym] = (jumps[s.sym] ?? 0) + j; t.ev = { k: "drift", left: 3, drift: j * 0.12, lvl: 0, dir: 0, mag: 0 }; }
    else t.gap += j;
    this.news("earnings", `${s.sym} ${beat ? "beats" : "misses"} earnings estimates and ${beat ? "jumps" : "slides"} ${pct(Math.exp(j) - 1)} ${this.phrase(g, s)}.`, { sym: s.sym, breaking: mag >= 0.05 });
  }

  private insider(s: TickerSpec, t: TickerRec) {
    const x = this.between(0.03, 0.08), left = 3 + Math.floor(this.rng() * 3);
    t.ev = { k: "insider", left, drift: Math.log(1 - x) / left, lvl: 0, dir: -1, mag: x };
    const shares = Math.round(t.floatM * 1e6 * this.between(0.0003, 0.0015));
    const who = this.pickOf(["CEO", "CFO", "a director", "a 10% owner", "the founder"]);
    this.news("insider", `FORM 4: ${who} of ${s.sym} sold ${shares.toLocaleString("en-US")} shares (~${fmtBig(shares * t.p)} Beans). The tape turns red.`, { sym: s.sym, breaking: true });
  }

  private sweepWarn(s: TickerSpec, t: TickerRec) {
    const dir = this.rng() < 0.65 ? -1 : 1, mag = this.between(0.035, 0.085);
    t.ev = { k: "warn", left: 3 + Math.floor(this.rng() * 3), drift: 0, lvl: t.p, dir, mag };
    const level = roundPrice(t.p * (1 + dir * mag * 0.6));
    this.news("sweep", `SWEEP WARNING: stops are stacked ${dir < 0 ? "under" : "above"} ${fmtPrice(level)} on ${s.sym}. Desks are eyeing a liquidity grab.`, { sym: s.sym, breaking: true });
  }

  private dilution(s: TickerSpec, t: TickerRec, g: number, jumps: Record<string, number>) {
    const drop = this.between(0.25, 0.45);
    jumps[s.sym] = (jumps[s.sym] ?? 0) + Math.log(1 - drop);
    const more = this.between(1.3, 1.8);
    t.floatM = Math.min(s.floatM * 4, t.floatM * more);
    t.anchor = Math.max(s.price0 * 0.4, t.anchor * (1 - drop * 0.7));
    const raise = Math.round(t.floatM * 1e6 * (more - 1) / more * t.p * 0.5);
    this.news("dilution", `${s.sym} files an at-the-market offering to raise ~${fmtBig(raise)} Beans after its rally. Float expands to ${t.floatM.toFixed(1)}M shares and the stock drops ${pct(drop)}.`, { sym: s.sym, breaking: true });
  }

  private pump(s: TickerSpec, t: TickerRec) {
    const n = 8 + Math.floor(this.rng() * 7), total = this.between(0.6, 1.5);
    t.ev = { k: "pump", left: n, drift: Math.log(1 + total) / n, lvl: t.p, dir: 1, mag: total };
    this.news("pump", `${s.sym} is trending: "to the moon" posts up 900%, volume 12x normal. Coordinated hype?`, { sym: s.sym, breaking: false });
  }

  private squeeze(s: TickerSpec, t: TickerRec) {
    const total = this.between(0.25, 0.7);
    t.ev = { k: "squeeze", left: 5, drift: Math.log(1 + total) / 5, lvl: t.p, dir: 1, mag: total };
    this.news("squeeze", `SHORT SQUEEZE: shorts scramble to cover ${s.sym} on a tiny float. The stock rips.`, { sym: s.sym, breaking: true });
  }

  private trial(s: TickerSpec, t: TickerRec, g: number, jumps: Record<string, number>) {
    const good = this.rng() < 0.5, x = good ? this.between(0.2, 0.6) : this.between(0.2, 0.5);
    jumps[s.sym] = (jumps[s.sym] ?? 0) + (good ? Math.log(1 + x) : Math.log(1 - x));
    this.news("trial", `${s.sym}: clinical trial ${good ? "hits" : "misses"} its primary endpoint. Shares ${good ? "spike" : "crater"} ${pct(good ? x : -x)}.`, { sym: s.sym, breaking: true });
  }

  private macro(g: number, force?: "crash" | "bull") {
    const x = this.rng();
    const kind = force ?? (x < 0.3 ? "crash" : x < 0.6 ? "bull" : "mild");
    if (kind === "crash") {
      const total = this.between(0.05, 0.09);
      this.R.macro = { left: 15, drift: Math.log(1 - total) / 15 };
      this.news("macro", `MACRO SHOCK: surprise rate hike rattles every desk. Futures point to a ${pct(total)} drop.`, { breaking: true });
    } else if (kind === "bull") {
      const total = this.between(0.03, 0.05);
      this.R.macro = { left: 12, drift: Math.log(1 + total) / 12 };
      this.news("macro", `BULL SURGE: cooler inflation and a friendly central bank spark a ${pct(total)} rally.`, { breaking: true });
      this.alert("bull", "BULL SURGE");
    } else {
      const up = this.rng() < 0.5, total = this.between(0.01, 0.02);
      this.R.macro = { left: 10, drift: Math.log(up ? 1 + total : 1 - total) / 10 };
      this.news("macro", `Market chatter: traders ${up ? "nibble at" : "trim"} risk after a mixed jobs report.`, { breaking: false });
    }
  }

  private rug(s: TickerSpec, t: TickerRec, g: number) {
    const f = this.between(0.01, 0.15);
    const before = t.p;
    t.p = roundPrice(t.p * f);
    t.rugAt = g;
    t.halt = g + 25;
    t.ev = null;
    t.anchor = s.price0 * 0.2;
    this.addCandle(t, g, t.p, Math.round(t.floatM * 1e6 * s.turnover * 40));
    const w = this.win.get(s.sym) ?? [];
    w.push(t.p);
    this.win.set(s.sym, w);
    this.R.breaker = { sym: s.sym, until: g + 25, drop: 1 - f, rug: true };
    this.news("rug", `RUG PULL: ${s.sym} liquidity drained by the deployer. Price collapses ${pct(1 - f)} (${fmtPrice(before)} to ${fmtPrice(t.p)}). CIRCUIT BREAKER.`, { sym: s.sym, breaking: true });
    this.alert("rug", `RUG PULL ${s.sym}`, s.sym);
  }

  /** The multi-minute moves. Returns this minute's extra log return for the ticker. */
  private advanceEv(s: TickerSpec, t: TickerRec, g: number, jumps: Record<string, number>): number {
    const ev = t.ev;
    if (!ev) return 0;
    switch (ev.k) {
      case "drift": case "insider": case "dump": case "fade": case "snap": {
        let d = ev.drift;
        if (ev.k === "snap") d = Math.log((ev.lvl * (1 - ev.dir * 0.004)) / t.p) / Math.max(1, ev.left);
        if (--ev.left <= 0) t.ev = null;
        return d;
      }
      case "pump": {
        const d = ev.drift;
        if (--ev.left <= 0) {
          const n = 4 + Math.floor(this.rng() * 3), target = t.anchor * this.between(0.9, 1.1);
          t.ev = { k: "dump", left: n, drift: Math.log(target / (t.p * Math.exp(d))) / n, lvl: ev.lvl, dir: -1, mag: ev.mag };
          this.news("dump", `PUMP & DUMP: the hype crew is selling into the crowd. ${s.sym} gives it all back.`, { sym: s.sym, breaking: true });
        }
        return d;
      }
      case "squeeze": {
        const d = ev.drift;
        if (--ev.left <= 0) t.ev = { k: "fade", left: 8, drift: -Math.log(1 + ev.mag * 0.55) / 8, lvl: 0, dir: -1, mag: 0 };
        return d;
      }
      case "warn": {
        if (--ev.left > 0) return 0;
        const wick = ev.lvl * (1 + ev.dir * ev.mag);
        jumps[s.sym] = (jumps[s.sym] ?? 0) + Math.log(wick / t.p);
        t.ev = { k: "snap", left: 3, drift: 0, lvl: ev.lvl, dir: ev.dir, mag: ev.mag };
        this.news("sweep", `LIQUIDITY SWEEP: ${s.sym} wicks ${ev.dir < 0 ? "below" : "above"} the stops at ${fmtPrice(wick)} then snaps back. Leveraged stops got hunted.`, { sym: s.sym, breaking: true });
        return 0;
      }
      default: t.ev = null; return 0;
    }
  }

  // ------------------------------------------------------------------------------------------------ circuit breakers
  private breakers(g: number, eq: ReturnType<typeof equitySession>) {
    const R = this.R;
    for (const s of TICKERS) {
      const t = R.t[s.sym];
      if (t.halt > g || SESSION_FX[sessionOf(s, g)].vol === 0) continue;
      const hi = Math.max(...(this.win.get(s.sym) ?? [t.p]));
      if (hi > 0 && t.p <= hi * (1 - EX.BREAKER_DROP)) {
        t.halt = g + EX.BREAKER_HALT;
        if (t.ev && (t.ev.k === "pump" || t.ev.k === "squeeze")) t.ev = null; // the rally is over; a dump in progress carries on after the halt
        const drop = 1 - t.p / hi;
        R.breaker = { sym: s.sym, until: t.halt, drop };
        this.news("breaker", `CIRCUIT BREAKER: ${s.sym} fell ${pct(drop)} in seconds and is halted until ${clockLabel(t.halt)}.`, { sym: s.sym, breaking: true });
        this.alert("breaker", `CIRCUIT BREAKER ${s.sym}`, s.sym);
      }
    }
    const hiIdx = Math.max(...this.idxWin);
    if (eq !== "closed" && R.mktBreakDay !== dayOf(g) && R.idx <= hiIdx * 0.94) {
      R.mktBreakDay = dayOf(g);
      for (const s of TICKERS) if (s.kind !== "crypto" && R.t[s.sym].halt <= g) R.t[s.sym].halt = g + EX.BREAKER_HALT;
      R.breaker = { sym: "MARKET", until: g + EX.BREAKER_HALT, drop: 1 - R.idx / hiIdx };
      this.news("breaker", `MARKET-WIDE CIRCUIT BREAKER: the Bean 500 is down ${pct(1 - R.idx / hiIdx)} in minutes. All equities halted until ${clockLabel(g + EX.BREAKER_HALT)}.`, { breaking: true });
      this.alert("breaker", "MARKET-WIDE CIRCUIT BREAKER", "MARKET");
    }
  }

  // ------------------------------------------------------------------------------------------------ stops, margin calls and option expiry
  private sweepAccounts(g: number) {
    const R = this.R;
    for (const [clientId, a] of Object.entries(R.accts)) {
      if (!a.pos.length && !a.opts.length) continue;
      let changed = false;
      for (const p of [...a.pos]) {
        const t = R.t[p.sym];
        if (!t || t.halt > g) continue;
        const hitStop = p.stop !== null && (p.side === "long" ? t.p <= p.stop : t.p >= p.stop);
        const margin = p.side === "short" && t.p * p.qty >= p.cost * EX.SHORT_LIQUIDATE;
        if (!hitStop && !margin) continue;
        const r = this.closePosition(clientId, a, p, p.qty, t.p, true);
        if (r) { changed = true; this.note(clientId, { kind: margin && !hitStop ? "liquidated" : "stop", text: margin && !hitStop ? `MARGIN CALL: your ${p.sym} short was closed out at ${fmtPrice(t.p)}.` : `STOP HIT: your ${p.sym} ${p.side} closed at ${fmtPrice(t.p)}.`, beans: r.beans }); }
      }
      for (const o of [...a.opts]) {
        if (g < o.expiry) continue;
        const t = R.t[o.sym];
        const payout = intrinsic(o.call, t.p, o.strike, o.size) * o.qty;
        a.opts = a.opts.filter((x) => x.id !== o.id); // out of the list first, then pay
        if (payout > 0) this.host.wallets.credit(clientId, payout);
        a.history.unshift({ id: o.id, sym: o.sym, call: o.call, strike: o.strike, qty: o.qty, paid: o.paid, payout, at: g, how: "expired" });
        if (a.history.length > 30) a.history.length = 30;
        a.realized += payout - o.paid;
        changed = true;
        this.note(clientId, { kind: "option", text: `${o.sym} ${fmtPrice(o.strike)} ${o.call ? "CALL" : "PUT"} expired ${payout > 0 ? `in the money: +${payout.toLocaleString("en-US")} Beans` : "worthless"}.`, beans: payout });
      }
      if (changed) this.host.touch(clientId);
    }
  }

  // ------------------------------------------------------------------------------------------------ trading
  private gate(w: Who, sym: unknown): { spec: TickerSpec; t: TickerRec } | Fail {
    if (!isSym(sym)) return fail("No such ticker.");
    if (this.host.floorOf(w.sockId) !== EXCHANGE_FLOOR) return fail("Walk up to a trading desk on Floor 7 (Bean Street Exchange) to trade.");
    const spec = TICKER_BY_SYM[sym], t = this.R.t[sym];
    const sess = sessionOf(spec, this.R.gm);
    if (SESSION_FX[sess].liq === 0) return fail(`${sym} is closed. Equities trade 04:00 to 20:00 in-game time; crypto trades all day and night.`);
    if (t.halt > this.R.gm) return fail(`${sym} is HALTED until ${clockLabel(t.halt)}.`);
    return { spec, t };
  }

  order(w: Who, x: Record<string, unknown>): OrderOk | Fail {
    const side = x.side as OrderSide;
    if (side !== "buy" && side !== "sell" && side !== "short" && side !== "cover") return fail("Pick buy, sell, short or cover.");
    const qty = x.qty;
    if (typeof qty !== "number" || !Number.isInteger(qty) || qty < EX.MIN_QTY || qty > EX.MAX_QTY) return fail("Order a whole number of shares.");
    const g = this.gate(w, x.sym);
    if ("ok" in g) return g;
    const { spec, t } = g;
    const a = this.account(w.clientId);
    const cur = a.pos.find((p) => p.sym === spec.sym);
    const sess = sessionOf(spec, this.R.gm);
    const q = quoteFor(spec, t.p, sess, t.floatM);
    const sl = slippage(q.spreadBps, t.p * qty, q.liqBeans);
    const up = side === "buy" || side === "cover";
    const px = roundPrice(t.p * (up ? 1 + sl.fill : 1 - sl.fill));
    let fill: Fill;
    if (side === "buy" || side === "short") {
      if (cur && cur.side !== (side === "buy" ? "long" : "short")) return fail(`Close your ${cur.side} in ${spec.sym} first.`);
      if (!cur && a.pos.length >= EX.MAX_OPEN_POSITIONS) return fail(`You can hold ${EX.MAX_OPEN_POSITIONS} positions at a time.`);
      const cost = Math.max(1, Math.ceil(qty * px));
      if (!Number.isSafeInteger(cost)) return fail("That order is too large.");
      if (!this.host.wallets.debit(w.clientId, cost)) return fail(`That order needs ${cost.toLocaleString("en-US")} Cafe Beans${side === "short" ? " (shorts escrow their full value)" : ""}.`);
      if (cur) { cur.qty += qty; cur.cost += cost; }
      else a.pos.push({ sym: spec.sym, side: side === "buy" ? "long" : "short", qty, cost, stop: null, opened: this.R.gm });
      fill = { sym: spec.sym, side, qty, price: px, beans: -cost };
    } else {
      if (!cur || cur.side !== (side === "sell" ? "long" : "short")) return fail(side === "sell" ? `You don't hold ${spec.sym} to sell.` : `You have no ${spec.sym} short to cover.`);
      if (qty > cur.qty) return fail(`You only hold ${cur.qty.toLocaleString("en-US")} ${spec.sym}.`);
      const r = this.closePosition(w.clientId, a, cur, qty, px, false);
      if (!r) return fail("That order didn't go through.");
      fill = { sym: spec.sym, side, qty, price: px, beans: r.beans, pnl: r.pnl };
    }
    a.trades++;
    // the order moves the price a little (and always costs more in slippage than it moves it, so round trips lose)
    t.p = roundPrice(t.p * (up ? 1 + sl.impact : 1 - sl.impact));
    this.addCandle(t, this.R.gm, t.p, qty);
    this.host.touch(w.clientId);
    this.save();
    return { ok: true, fill, account: a, beans: this.host.wallets.balance(w.clientId) };
  }

  /** Close `qty` of a position at `px` (long: sell; short: cover). Removes it from the list before paying. */
  private closePosition(clientId: string, a: Account, p: Position, qty: number, px: number, auto: boolean): { beans: number; pnl: number } | null {
    if (qty < 1 || qty > p.qty) return null;
    const portion = qty === p.qty ? p.cost : Math.floor((p.cost * qty) / p.qty);
    let payout: number;
    if (p.side === "long") payout = Math.floor(qty * px);
    else payout = Math.max(0, 2 * portion - Math.ceil(qty * px));
    p.qty -= qty; p.cost -= portion;
    if (p.qty <= 0) a.pos = a.pos.filter((x) => x !== p);
    if (payout > 0) this.host.wallets.credit(clientId, payout);
    const pnl = payout - portion;
    a.realized += pnl;
    if (auto) { a.trades++; this.save(); }
    return { beans: payout, pnl };
  }

  /** Set (or clear with null) the stop on a position: sells a long when the price falls to it, covers a short when it rises to it. */
  stop(w: Who, x: Record<string, unknown>): { ok: true; account: Account } | Fail {
    if (!isSym(x.sym)) return fail("No such ticker.");
    const a = this.account(w.clientId), p = a.pos.find((q) => q.sym === x.sym);
    if (!p) return fail(`You have no ${x.sym} position.`);
    if (x.price === null) { p.stop = null; return { ok: true, account: a }; }
    if (typeof x.price !== "number" || !Number.isFinite(x.price) || x.price <= 0) return fail("Pick a stop price above zero.");
    const cur = this.R.t[x.sym].p;
    if (p.side === "long" && x.price >= cur) return fail("A long's stop goes below the current price.");
    if (p.side === "short" && x.price <= cur) return fail("A short's stop goes above the current price.");
    p.stop = roundPrice(x.price);
    return { ok: true, account: a };
  }

  // ------------------------------------------------------------------------------------------------ options
  /** Buy calls or puts. `k` is the strike offset (-3..3 steps from the price), `expiry` one of the EXPIRIES. */
  optBuy(w: Who, x: Record<string, unknown>): OptOk | Fail {
    const qty = x.qty;
    if (typeof qty !== "number" || !Number.isInteger(qty) || qty < 1 || qty > MAX_OPT_QTY) return fail(`Buy between 1 and ${MAX_OPT_QTY.toLocaleString("en-US")} contracts.`);
    if (typeof x.call !== "boolean") return fail("Pick a call or a put.");
    if (typeof x.k !== "number" || !(STRIKE_OFFSETS as readonly number[]).includes(x.k)) return fail("Pick one of the listed strikes.");
    if (!isExpiry(x.expiry)) return fail("Pick one of the listed expiries.");
    const g = this.gate(w, x.sym);
    if ("ok" in g) return g;
    const { spec, t } = g;
    const a = this.account(w.clientId);
    if (a.opts.length >= EX.MAX_OPTION_LOTS) return fail(`You can hold ${EX.MAX_OPTION_LOTS} option positions at a time.`);
    const now = this.R.gm;
    const expiry = now + expiryMinutes(x.expiry, spec, now);
    const strike = strikeFor(spec, t.p, x.k);
    const size = contractSize(spec);
    const fair = optionFair(spec, t.p, strike, x.call, now, expiry);
    const cost = optionCost(fair, size, qty);
    if (!Number.isSafeInteger(cost)) return fail("That order is too large.");
    if (typeof x.max === "number" && Number.isFinite(x.max) && cost > x.max) return fail(`The premium moved to ${cost.toLocaleString("en-US")} Beans. Check the quote and try again.`);
    if (!this.host.wallets.debit(w.clientId, cost)) return fail(`That needs ${cost.toLocaleString("en-US")} Cafe Beans.`);
    const lot: OptionLot = { id: `o${now.toString(36)}-${(++this.R.seq).toString(36)}`, sym: spec.sym, call: x.call, strike, qty, size, paid: cost, expiry, opened: now };
    a.opts.push(lot);
    a.trades++;
    this.host.touch(w.clientId);
    this.save();
    return { ok: true, lot, cost, account: a, beans: this.host.wallets.balance(w.clientId) };
  }

  /** Sell an option back before it expires, at its fair value less 6%. */
  optSell(w: Who, x: Record<string, unknown>): OptOk | Fail {
    if (this.host.floorOf(w.sockId) !== EXCHANGE_FLOOR) return fail("Walk up to a trading desk on Floor 7 to trade.");
    const a = this.account(w.clientId);
    const lot = a.opts.find((o) => o.id === x.id);
    if (!lot) return fail("That option is gone (it may have just expired).");
    const spec = TICKER_BY_SYM[lot.sym], t = this.R.t[lot.sym];
    if (SESSION_FX[sessionOf(spec, this.R.gm)].liq === 0) return fail(`${lot.sym} is closed.`);
    if (t.halt > this.R.gm) return fail(`${lot.sym} is HALTED until ${clockLabel(t.halt)}.`);
    const payout = optionBid(optionFair(spec, t.p, lot.strike, lot.call, this.R.gm, lot.expiry), lot.size, lot.qty);
    a.opts = a.opts.filter((o) => o.id !== lot.id);
    if (payout > 0) this.host.wallets.credit(w.clientId, payout);
    a.history.unshift({ id: lot.id, sym: lot.sym, call: lot.call, strike: lot.strike, qty: lot.qty, paid: lot.paid, payout, at: this.R.gm, how: "sold" });
    if (a.history.length > 30) a.history.length = 30;
    a.realized += payout - lot.paid;
    a.trades++;
    this.host.touch(w.clientId);
    this.save();
    return { ok: true, payout, account: a, beans: this.host.wallets.balance(w.clientId) };
  }

  /** Test/diagnostic: the index of a ticker in wire arrays. */
  static indexOf(sym: string) { return TICKER_INDEX[sym]; }
}

export { EXPIRIES };
export type { Ev };
