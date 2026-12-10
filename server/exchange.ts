// Bean Street Exchange (server-authoritative, Floor 7). One market for the whole server, driven by the in-game 24-hour clock
// (one real second = one in-game minute, see src/shared/exchange.ts), so every player sees the same prices, sessions, halts,
// pit mood and news. Cafe Beans are a fictional play currency: they can't be bought, cashed out or traded outside the cafe.
//
// Guardrails, all enforced here (the browser is never trusted):
//   * orders and options are only taken from a player standing on Floor 5, and only while the ticker is trading (not closed, not halted)
//   * every cost is taken from the wallet BEFORE the position is created, in whole beans; every payout leaves the position
//     list in the same step that pays it, so nothing can be paid twice
//   * a long can lose at most its cost; a short escrows its full entry value and is closed out when covering would cost 1.9x that;
//     an option buyer can lose at most the premium (nobody writes options here, so there is no unlimited risk)
//   * order size is NOT capped (bets are uncapped everywhere in the cafe): the wallet is the only limit, and big orders pay
//     for it through slippage and push the price
//   * the market is simulated on the server only. A restart resumes from data.json and fast-forwards the missed in-game minutes.
import {
  EX, EXPIRIES, ETF_BASKETS, ETF_LEVERAGE, INDEX_WEIGHTS, SESSION_FX, STRIKE_OFFSETS, T_AFTER_END, T_CLOSE, T_OPEN, T_PRE, TICKERS, TICKER_BY_SYM, TICKER_INDEX,
  contractSize, dayOf, fillPrice, impactPrice, isQty, equitySession, expiryMinutes, fmtBig, fmtPrice, gameMinute, intrinsic, isExpiry, isSym, minuteOfDay, optionBid, optionCost, optionFair,
  quoteFor, roundPrice, sessionOf, slippage, strikeFor, clockLabel,
  type Account, type Breaker, type Candle, type ExAlert, type ExNote, type ExTick, type ExView, type Group, type Mood, type NewsItem, type NewsKind, type OptionLot, type OrderSide, type Position, type TickerSpec,
} from "../src/shared/exchange.ts";
import type { Fail, Who } from "./arcadeTypes.ts";
import { fail } from "./arcadeTypes.ts";
import { INTRADAY, LADDER, MERIT, TIER, dailyMerit, effective, isLadder, rankOf, reviewVerdict, stepTier, TIER_LABEL } from "../src/shared/tiers.ts";
import { RUG_RATE, SQUEEZERS, TRIALISTS, PUMPERS, cycleOf, reportAt, reportResult, type GazettePage } from "../src/shared/gazette.ts";
import { TIPS, TIP_BY_ID, TIP_DELAY, TIP_MAX_PENDING, excuseLine, hitLine, isTier, rollOutcome, whisperLine, type TipMine, type TipOutcome, type TipPending, type TipStats, type TipTier } from "../src/shared/tipster.ts";
import { emptyAccount, type Ev, type ExchangeRecord, type TickerRec, type TipPlan } from "./exchangeData.ts";
import type { Repository } from "./repository.ts";
import { TraderDesk } from "./traderNpcs.ts";
import type { NpcCard } from "../src/shared/traderNpcs.ts";
import type { Wallets } from "./wallet.ts";

export const EXCHANGE_FLOOR = 7;
const EVENT_P = 0.05; // chance per in-game minute that a market event fires (about one every 20 seconds)
const MKT_VOL = 0.0009;
const REVERT: Record<Group, number> = { blue: 0.0006, mid: 0.0008, etf: 0.0003, low: 0.0015, penny: 0.002, crypto: 0.0005 };
const SAVE_MS = 5000;
const MAX_CATCHUP = 2880;
const WARM_MIN = 2160;
/** The coins are stepped first so the crypto venue (COINB) can ride this very minute's crypto tape. */
const STEP_ORDER = [...TICKERS.filter((s) => s.kind === "crypto"), ...TICKERS.filter((s) => s.kind !== "crypto")];
const COIN_TAPE = ["BBTC", "BETH", "SOLB"];
/** How much of a tip's ticker list each group gets (ETFs are never tipped). */
const TIP_GROUP_W: Record<Group, number> = { blue: 1, mid: 2, etf: 0, low: 3, penny: 3, crypto: 3 };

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
  /** Run the twelve live-trading NPCs (server/traderNpcs.ts). Off by default so tests stay deterministic; server/index.ts turns it on. */
  traders?: boolean;
};

export type ForceKind = "moon" | "earnings" | "insider" | "sweep" | "dilution" | "pump" | "squeeze" | "trial" | "macro-crash" | "macro-bull" | "rug";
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
  /** The live-trading NPCs (null unless the host asked for them). */
  readonly desk: TraderDesk | null;

  constructor(host: ExchangeHost, repo: Repository) {
    this.host = host;
    this.repo = repo;
    this.R = repo.getExchange();
    this.desk = host.traders ? new TraderDesk({
      now: () => this.host.now(), gm: () => this.R.gm, rng: () => this.host.rng(),
      price: (sym) => this.R.t[sym]?.p ?? 0,
      tradable: (sym) => this.npcTradable(sym),
      fill: (sym, side, qty, budget) => this.npcFill(sym, side, qty, budget),
      publish: (snaps) => { if (this.started) this.host.all("ex:npcs", snaps); },
    }, (this.R.npcs ??= {})) : null;
  }

  /** Talk to one of the trader NPCs: their live card and a reply that fits it. */
  npcInspect(x: Record<string, unknown>): { ok: true; card: NpcCard } | Fail {
    if (!this.desk) return fail("Nobody is trading right now.");
    if (typeof x.id !== "string") return fail("Talk to one of the traders.");
    const card = this.desk.inspect(x.id);
    return card ? { ok: true, card } : fail("Nobody by that name trades here.");
  }

  private npcTradable(sym: string): boolean {
    const t = this.R.t[sym];
    if (!t) return false;
    return SESSION_FX[sessionOf(this.eff(sym), this.R.gm)].liq > 0 && t.halt <= this.R.gm;
  }

  /**
   * An NPC's order against the live market: the same slippage and price impact as a player's, but from the NPC's own wallet.
   * Buys are shrunk to fit `budget`; every order is held to half of the book so one NPC can't wreck a thin ticker in a single print.
   */
  private npcFill(sym: string, side: "buy" | "sell", qty: number, budget = Infinity): { qty: number; price: number } | null {
    if (!this.npcTradable(sym) || !Number.isFinite(qty) || qty < 1) return null;
    const spec = this.eff(sym), t = this.R.t[sym];
    const q = quoteFor(spec, t.p, sessionOf(spec, this.R.gm), t.floatM);
    const up = side === "buy";
    let n = Math.min(Math.floor(qty), Math.max(1, Math.floor((0.5 * q.liqBeans) / t.p)));
    let sl = slippage(q.spreadBps, t.p * n, q.liqBeans), px = roundPrice(fillPrice(t.p, sl.fill, up));
    for (let k = 0; up && k < 4 && n * px > budget; k++) {
      n = Math.floor(budget / px);
      if (n < 1) return null;
      sl = slippage(q.spreadBps, t.p * n, q.liqBeans); px = roundPrice(fillPrice(t.p, sl.fill, true));
    }
    if (n < 1 || (up && n * px > budget)) return null;
    const moved = roundPrice(impactPrice(t.p, sl.impact, up));
    if (Number.isFinite(moved) && moved > 0) t.p = moved;
    this.addCandle(t, this.R.gm, t.p, n);
    return { qty: n, price: px };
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
      tiers: TICKERS.map((s) => R.t[s.sym].tier),
      candles: TICKERS.map((s) => R.t[s.sym].candles),
      days: TICKERS.map((s) => R.t[s.sym].days),
      idx: R.idx, idxChg: R.idx / R.idxClose - 1, mood: this.mood(), breaker: this.liveBreaker(),
      news: R.news.slice(0, EX.NEWS_KEEP),
      npcs: this.desk?.all() ?? [],
      account: this.account(w.clientId),
      beans: this.host.wallets.balance(w.clientId),
      tip: this.tipStats(), mine: this.tipMine(w.clientId), tips: this.tipsOf(w.clientId),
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
      tiers: TICKERS.map((s) => R.t[s.sym].tier),
      cur: TICKERS.map((s) => { const c = R.t[s.sym].candles; return c[c.length - 1] ?? ([R.gm - (R.gm % EX.CANDLE_MIN), R.t[s.sym].p, R.t[s.sym].p, R.t[s.sym].p, R.t[s.sym].p, 0] as Candle); }),
      idx: R.idx, idxChg: R.idx / R.idxClose - 1, mood: this.mood(), breaker: this.liveBreaker(), tip: this.tipStats(),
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
      this.backfillNew();
      this.seedWindows();
    }
    let n = 0;
    while (this.R.gm < g) { this.step(this.R.gm + 1); n++; }
    this.desk?.tick(now);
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

  /** Tickers listed after this market was first saved (the 20-name second wave) get a believable day and a half of history of their own. */
  private backfillNew() {
    const R = this.R;
    for (const s of TICKERS) {
      const t = R.t[s.sym];
      if (t.candles.length) continue;
      let p = roundPrice(s.price0 * this.between(0.94, 1.06));
      for (let g = R.gm - WARM_MIN + 1; g <= R.gm; g++) {
        const fx = SESSION_FX[sessionOf(s, g)];
        if (fx.vol === 0) continue;
        const r = this.gauss() * s.vol * fx.vol - REVERT[s.group] * Math.log(p / s.price0);
        p = roundPrice(Math.min(s.price0 * 1.6, Math.max(s.price0 * 0.6, p * Math.exp(Math.max(-0.2, Math.min(0.2, r))))));
        t.p = p;
        this.addCandle(t, g, p, Math.round(t.floatM * 1e6 * s.turnover * fx.liq * (0.7 + 0.6 * this.rng())));
      }
      t.p = p; t.anchor = s.price0; t.dayVol = 0; t.entryP = p; t.lastP = p;
      t.prevClose = roundPrice(p / (1 + this.between(-0.02, 0.02)));
    }
  }

  /** A brand new market: run a day and a half of history first so the charts and the wire are not empty. */
  private warm(g: number) {
    this.R.gm = g - WARM_MIN;
    this.seedWindows();
    this.noRug = true;
    while (this.R.gm < g - 1) this.step(this.R.gm + 1);
    this.noRug = false;
    for (const s of TICKERS) { const t = this.R.t[s.sym]; t.halt = 0; t.ev = null; t.rugAt = 0; t.tier = s.group; t.arc = []; t.merit = 0; t.entryP = t.p; t.lastP = t.p; t.home = s.price0; t.tierGm = 0; t.flashGm = 0; t.cat = t.cat.filter((c) => c.kind !== "tier"); }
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
    const tr = o.sym ? R.t[o.sym] : undefined;
    if (tr && kind !== "bell") { tr.cat.unshift({ gm: R.gm, kind, head }); if (tr.cat.length > EX.CATALYSTS_KEEP) tr.cat.length = EX.CATALYSTS_KEEP; }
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
    this.firePlans(g, jumps);
    const cyc = cycleOf(g);
    for (const s of TICKERS) if (reportAt(s, cyc) === g) this.report(s, R.t[s.sym], g, jumps, cyc); // the scheduled earnings calendar
    // ---- the stocks and the coins
    const rets: Record<string, number> = {};
    const mktEq = eq === "closed" ? 0 : (this.gauss() * MKT_VOL + macroR) * SESSION_FX[eq].vol;
    const mktCr = this.gauss() * 0.001 + macroR * 0.5;
    for (const s0 of STEP_ORDER) {
      if (s0.kind === "etf") continue;
      const s = this.eff(s0.sym); // the ticker as it trades in its current tier
      const t = R.t[s.sym];
      const sess = sessionOf(s, g), fx = SESSION_FX[sess];
      t.anchor += (t.home - t.anchor) * 0.0004;
      let r = 0;
      if (t.halt > 0) {
        if (g >= t.halt) { t.halt = 0; r += this.gauss() * 0.012; if (t.rugAt === 0 || g - t.rugAt > 60) this.news("halt", `${s.sym} trading resumes after the halt`, { sym: s.sym }); }
        else { rets[s.sym] = 0; this.record(s, t, g, 0, sess); continue; }
      }
      if (fx.vol === 0) { rets[s.sym] = 0; continue; }
      const evR = this.advanceEv(s, t, g, jumps);
      const idio = this.gauss() * s.vol * fx.vol * Math.pow(s.floatM / t.floatM, 0.25);
      const rev = -REVERT[s.group] * Math.log(t.p / t.anchor);
      r = r + s.beta * (s.kind === "crypto" ? mktCr : mktEq) + (s.sym === "COINB" ? COIN_TAPE.reduce((a, c) => a + (rets[c] ?? 0), 0) / COIN_TAPE.length : 0) + idio + rev + evR + (jumps[s.sym] ?? 0);
      if (m === T_PRE && s.kind === "stock") { r += t.gap + this.gauss() * 0.004; t.gap = 0; }
      r = Math.max(-5, Math.min(1.6, r));
      const np = roundPrice(t.p * Math.exp(r));
      rets[s.sym] = Math.log(np / t.p);
      t.p = np;
      this.record(s, t, g, rets[s.sym], sess);
    }
    // ---- the ETFs follow the stocks
    let rIdx = 0;
    for (const [sym, w] of Object.entries(INDEX_WEIGHTS)) rIdx += w * (rets[sym] ?? 0);
    for (const s of TICKERS) {
      if (s.kind !== "etf") continue;
      const t = R.t[s.sym];
      const fx = SESSION_FX[eq];
      if (t.halt > 0) { if (g >= t.halt) { t.halt = 0; this.news("halt", `${s.sym} trading resumes after the halt`, { sym: s.sym }); } else { this.record(s, t, g, 0, eq); continue; } }
      if (fx.vol === 0) continue;
      const basket = ETF_BASKETS[s.sym];
      const base = basket ? Object.entries(basket).reduce((a, [sym, w]) => a + w * (rets[sym] ?? 0), 0) : (ETF_LEVERAGE[s.sym] ?? 1) * rIdx;
      const lev = basket ? 1 : Math.abs(ETF_LEVERAGE[s.sym] ?? 1);
      const revK = s.sym === "VIXB" ? 0.012 : REVERT.etf; // the fear gauge snaps back once the panic is over
      const r = Math.max(-1.2, Math.min(1.2, base + this.gauss() * 0.0003 * lev * fx.vol - revK * Math.log(t.p / t.anchor) * (lev > 1 ? 1.5 : 1) + (jumps[s.sym] ?? 0)));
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
      this.reviewTiers(g);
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
    for (const s0 of TICKERS) {
      const s = this.eff(s0.sym);
      const t = R.t[s.sym];
      const moves = SESSION_FX[sessionOf(s, g)].vol > 0 && t.halt <= g;
      const free = !t.ev;
      const day = t.p / t.prevClose - 1;
      if (s.kind === "stock") {
        if (moves && free && (s.group === "blue" || s.group === "mid") && day >= 0.02) opts.push({ w: 5, run: () => this.insider(s, t) });
        if (moves && free && (s.group === "low" || s.group === "penny") && t.p / t.anchor >= 1.2) opts.push({ w: 7, run: () => this.dilution(s, t, g, jumps) });
        if (moves && free && s.group !== "etf") opts.push({ w: eq === "open" ? 1.2 : 0.5, run: () => this.sweepWarn(s, t) });
        if (moves && free && SQUEEZERS.includes(s.sym)) opts.push({ w: 1.2, run: () => this.squeeze(s, t) });
        if (moves && free && TRIALISTS.includes(s.sym)) opts.push({ w: 1, run: () => this.trial(s, t, g, jumps) });
        if (moves && free && PUMPERS.includes(s.sym)) opts.push({ w: 1.6, run: () => this.pump(s, t) });
      } else if (s.kind === "crypto") {
        if (moves && free) opts.push({ w: 1, run: () => this.sweepWarn(s, t) });
        if (moves && free && PUMPERS.includes(s.sym)) opts.push({ w: 1.6, run: () => this.pump(s, t) });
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
    const s = sym && isSym(sym) ? this.eff(sym) : undefined;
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
      case "moon": if (s && s.kind !== "etf") this.moonshot(s, this.R.t[s.sym], "executive"); break;
      case "macro-crash": this.macro(g, "crash"); break;
      case "macro-bull": this.macro(g, "bull"); break;
    }
  }

  private phrase(g: number, s: TickerSpec) {
    const sess = sessionOf(s, g);
    return sess === "pre" ? "in pre-market" : sess === "after" ? "in after-hours" : sess === "closed" ? "after the bell (expect a gap at 04:00)" : sess === "crypto" ? "on the tape" : "on heavy volume";
  }

  // ------------------------------------------------------------------------------------------------ graduation and demotion
  /** A ticker as it trades now: its own numbers scaled to its current tier. */
  private eff(sym: string): TickerSpec { return effective(TICKER_BY_SYM[sym], this.R.t[sym].tier); }
  private addMerit(s: { kind: TickerSpec["kind"] }, t: TickerRec, x: number) { if (isLadder(s)) t.merit = Math.max(-20, Math.min(20, t.merit + x)); }

  /** Move a stock one rung and tell everyone: new badge, a re-based price level, a different float, a line in its arc and a wire headline. */
  private changeTier(s: TickerSpec, t: TickerRec, g: number, to: typeof LADDER[number], how: "multi-day" | "intraday", why: string) {
    const from = t.tier, base = TICKER_BY_SYM[s.sym];
    if (to === from || !LADDER.includes(to)) return;
    const up = rankOf(to) > rankOf(from);
    const days = Math.max(1, Math.round((g - t.tierGm) / 1440));
    t.tier = to; t.entryP = t.p; t.home = t.p; t.anchor = t.p; t.merit = 0; t.lastP = t.p; t.tierGm = g;
    t.floatM = Math.min(base.floatM * 6, Math.max(base.floatM * 0.25, t.floatM * (up ? TIER.UP_FLOAT : TIER.DOWN_FLOAT)));
    t.arc.unshift({ gm: g, from, to, how, why });
    if (t.arc.length > TIER.HISTORY) t.arc.length = TIER.HISTORY;
    const span = how === "intraday" ? "in a single session" : `after ${days} in-game day${days === 1 ? "" : "s"} of sustained ${up ? "strength" : "weakness"}`;
    this.news("tier", `${s.sym} ${up ? "GRADUATES to" : "DEMOTED to"} ${TIER_LABEL[to]} (from ${TIER_LABEL[from]}) ${span}: ${why}. Float now ${t.floatM.toFixed(1)}M shares; analyst targets and liquidity reset.`, { sym: s.sym, breaking: true });
  }

  /** The rare intraday re-rating: only the business-driven names, only on a big catalyst, only with momentum already behind it, once in a while. */
  private flash(s: TickerSpec, t: TickerRec, g: number, dir: "up" | "down", size: number, why: string) {
    if (!isLadder(s) || !INTRADAY.includes(s.sym)) return;
    if (t.flashGm > 0 && g - t.flashGm < TIER.FLASH_COOLDOWN_DAYS * 1440) return;
    if (dir === "up" ? size < TIER.FLASH_UP_MIN || t.merit < TIER.FLASH_MERIT : size < TIER.FLASH_DOWN_MIN || t.merit > -TIER.FLASH_MERIT) return;
    const to = stepTier(t.tier, dir);
    if (to === t.tier || this.rng() >= TIER.FLASH_P) return;
    t.flashGm = g;
    this.changeTier(s, t, g, to, "intraday", why);
  }

  /** The daily review at the closing bell: momentum fades a little, today's price action is added, and a sustained run (or slide) moves the stock one rung. */
  private reviewTiers(g: number) {
    for (const s0 of TICKERS) {
      if (!isLadder(s0)) continue;
      const t = this.R.t[s0.sym], s = this.eff(s0.sym);
      t.merit = t.merit * TIER.DECAY + dailyMerit(Math.log(t.p / t.lastP), Math.log(t.p / t.entryP), t.floatM / s0.floatM);
      t.lastP = t.p;
      if (t.halt > g) continue;
      const v = reviewVerdict(t.tier, t.merit, t.p, t.entryP, (g - t.tierGm) / 1440);
      if (v) this.changeTier(s, t, g, stepTier(t.tier, v), "multi-day", v === "up" ? "earnings streak, a durable price and rising momentum" : "missed earnings, a sagging price and fading momentum");
    }
  }

  /** A scheduled report from the Gazette's calendar (the very same dates and results the newspaper shows). */
  private report(s: TickerSpec, t: TickerRec, g: number, jumps: Record<string, number>, cycle: number) {
    if (s.kind === "etf") {
      const r = reportResult(s, cycle);
      this.news("earnings", `${s.sym} declares a distribution of ${fmtPrice(r.actual)} Beans per unit (${r.beat ? "above" : "below"} the ${fmtPrice(r.est)} estimate).`, { sym: s.sym });
      return;
    }
    this.earnings(s, t, g, jumps, cycle);
  }

  private earnings(s: TickerSpec, t: TickerRec, g: number, jumps: Record<string, number>, cycle?: number) {
    const rep = cycle === undefined ? null : reportResult(s, cycle);
    const beat = rep ? rep.beat : this.rng() < 0.5;
    if (rep) this.addMerit(s, t, beat ? MERIT.beat : MERIT.miss); // an earnings streak is what really builds (or breaks) a company
    const mag = rep ? Math.abs(Math.exp(rep.jump / (s.kind === "crypto" ? 0.4 : 1)) - 1) : this.between(0.025, 0.095) * (s.group === "low" ? 2 : s.group === "penny" ? 2.5 : 1);
    const j = rep ? rep.jump : Math.log(beat ? 1 + mag : 1 - Math.min(0.6, mag));
    const moves = SESSION_FX[sessionOf(s, g)].vol > 0 && t.halt <= g;
    if (moves) { jumps[s.sym] = (jumps[s.sym] ?? 0) + j; t.ev = { k: "drift", left: 3, drift: j * 0.12, lvl: 0, dir: 0, mag: 0 }; }
    else t.gap += j;
    const what = s.kind === "crypto" ? "protocol fees" : "earnings";
    const nums = rep ? ` (${s.kind === "crypto" ? "fees" : "EPS"} ${fmtPrice(rep.actual)} vs ${fmtPrice(rep.est)} est)` : "";
    this.news("earnings", `${s.sym} ${beat ? "beats" : "misses"} ${what} estimates${nums} and ${beat ? "jumps" : "slides"} ${pct(Math.exp(j) - 1)} ${this.phrase(g, s)}.`, { sym: s.sym, breaking: mag >= 0.05 });
  }

  private insider(s: TickerSpec, t: TickerRec) {
    const x = this.between(0.03, 0.08), left = 3 + Math.floor(this.rng() * 3);
    t.ev = { k: "insider", left, drift: Math.log(1 - x) / left, lvl: 0, dir: -1, mag: x };
    this.addMerit(s, t, MERIT.insider);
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
    this.flash(s, t, g, "down", drop, "a large share offering after a run-up");
    this.addMerit(s, t, MERIT.dilution);
    t.floatM = Math.min(s.floatM * 4, t.floatM * more);
    t.anchor = Math.max(t.home * 0.4, t.anchor * (1 - drop * 0.7));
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
    this.addMerit(s, t, MERIT.squeeze);
    t.ev = { k: "squeeze", left: 5, drift: Math.log(1 + total) / 5, lvl: t.p, dir: 1, mag: total };
    this.news("squeeze", `SHORT SQUEEZE: shorts scramble to cover ${s.sym} on a tiny float. The stock rips.`, { sym: s.sym, breaking: true });
  }

  private trial(s: TickerSpec, t: TickerRec, g: number, jumps: Record<string, number>) {
    const good = this.rng() < 0.5, x = good ? this.between(0.2, 0.6) : this.between(0.2, 0.5);
    jumps[s.sym] = (jumps[s.sym] ?? 0) + (good ? Math.log(1 + x) : Math.log(1 - x));
    const what = s.sym === "SPCEB" ? (good ? "a successful orbital launch" : "a launch failure") : s.sym === "DRUG" ? (good ? "a favourable FDA signal" : "an FDA rejection signal") : (good ? "a positive trial readout" : "a failed trial readout");
    this.flash(s, t, g, good ? "up" : "down", x, what); // (judged on the momentum it had BEFORE this news)
    this.addMerit(s, t, good ? MERIT.trialGood : MERIT.trialBad);
    const head = s.sym === "SPCEB" ? `${s.sym}: orbital launch ${good ? "reaches orbit" : "ends in a fireball"}. Shares ${good ? "spike" : "crater"} ${pct(good ? x : -x)}.`
      : s.sym === "DRUG" ? `${s.sym}: FDA rumour ${good ? "points to a fast approval" : "points to a rejection letter"}. Shares ${good ? "spike" : "crater"} ${pct(good ? x : -x)}.`
      : `${s.sym}: clinical trial ${good ? "hits" : "misses"} its primary endpoint. Shares ${good ? "spike" : "crater"} ${pct(good ? x : -x)}.`;
    this.news("trial", head, { sym: s.sym, breaking: true });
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
    this.fear(0.1);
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
      case "moon": {
        const d = ev.drift;
        if (--ev.left <= 0) t.ev = { k: "fade", left: 12, drift: -Math.log(1 + ev.mag * 0.2) / 12, lvl: 0, dir: -1, mag: 0 };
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

  /** Panic feeds the fear gauge: a halt, a market-wide breaker or a rug pull jumps $VIXB on the next minute. */
  private fear(x: number) { this.pending.VIXB = (this.pending.VIXB ?? 0) + Math.log(1 + x); }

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
        this.fear(0.12);
        this.news("breaker", `CIRCUIT BREAKER: ${s.sym} fell ${pct(drop)} in seconds and is halted until ${clockLabel(t.halt)}.`, { sym: s.sym, breaking: true });
        this.alert("breaker", `CIRCUIT BREAKER ${s.sym}`, s.sym);
      }
    }
    const hiIdx = Math.max(...this.idxWin);
    if (eq !== "closed" && R.mktBreakDay !== dayOf(g) && R.idx <= hiIdx * 0.94) {
      R.mktBreakDay = dayOf(g);
      for (const s of TICKERS) if (s.kind !== "crypto" && R.t[s.sym].halt <= g) R.t[s.sym].halt = g + EX.BREAKER_HALT;
      R.breaker = { sym: "MARKET", until: g + EX.BREAKER_HALT, drop: 1 - R.idx / hiIdx };
      this.fear(0.35);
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
        if (payout > 0) this.host.wallets.credit(clientId, payout, "exchange.options");
        a.history.unshift({ id: o.id, sym: o.sym, call: o.call, strike: o.strike, qty: o.qty, paid: o.paid, payout, at: g, how: "expired" });
        if (a.history.length > 30) a.history.length = 30;
        a.realized += payout - o.paid;
        changed = true;
        this.note(clientId, { kind: "option", text: `${o.sym} ${fmtPrice(o.strike)} ${o.call ? "CALL" : "PUT"} expired ${payout > 0 ? `in the money: +${payout.toLocaleString("en-US")} Beans` : "worthless"}.`, beans: payout });
      }
      if (changed) this.host.touch(clientId);
    }
  }

  // ------------------------------------------------------------------------------------------------ the Gazette
  /** What the server adds to a Gazette page: this ticker's logged catalysts and the move that is in progress now. Reading is allowed from anywhere. */
  gazette(x: Record<string, unknown>): { ok: true; page: GazettePage } | Fail {
    if (!isSym(x.sym)) return fail("No such ticker.");
    const t = this.R.t[x.sym];
    return { ok: true, page: { sym: x.sym, cat: t.cat.map((c) => ({ ...c })), pending: t.ev ? t.ev.k : null, halt: t.halt > this.R.gm ? t.halt : 0, rugAt: t.rugAt,
      tier: t.tier, arc: t.arc.map((m) => ({ ...m })), since: t.tierGm, merit: t.merit, entryP: t.entryP } };
  }

  // ------------------------------------------------------------------------------------------------ the Leaked Tipster
  tipStats(): TipStats { const T = this.R.tipper; return { burns: T.burns, hits: T.hits, sold: T.sold }; }
  tipMine(clientId: string): TipMine { const m = this.R.tipper.by[clientId]; return m ? { ...m } : { burns: 0, hits: 0, spent: 0 }; }
  tipsOf(clientId: string): TipPending[] { return this.R.tipper.plans.filter((p) => p.cid === clientId).map((p) => ({ id: p.id, sym: p.sym, tier: p.tier, fireAt: p.fireAt })); }

  /** The genuine ballistic catalyst (a buyout rocket / short squeeze): +150% to +600% or more over several candles, then a partial fade. */
  private moonshot(s: TickerSpec, t: TickerRec, tier: TipTier) {
    const [lo, hi] = TIP_BY_ID[tier].moon;
    const total = this.between(lo, hi), n = 16 + Math.floor(this.rng() * 7);
    t.ev = { k: "moon", left: n, drift: Math.log(1 + total) / n, lvl: t.p, dir: 1, mag: total };
    t.anchor = Math.max(t.anchor, t.p * (1 + total * 0.25));
    this.flash(s, t, this.R.gm, "up", total, "a genuine buyout approach");
    this.addMerit(s, t, MERIT.buyout);
    const head = s.kind === "crypto" ? `LISTING: ${s.sym} lands on a top venue; buyers flood in. The coin goes vertical.`
      : s.group === "low" || s.group === "penny" ? `SHORT SQUEEZE + BUYOUT BID: ${s.sym} rockets as shorts scramble and a suitor appears.`
      : `BUYOUT: ${s.name} receives an unsolicited all-cash bid. ${s.sym} gaps up and goes ballistic.`;
    this.news("buyout", head, { sym: s.sym, breaking: true });
    this.alert("bull", `BUYOUT ${s.sym}`, s.sym);
  }

  /** Pick what he whispers about: never an ETF, never something halted or asleep when the "buyout" is due, and weighted to the risky stuff. */
  private pickTipSym(fireAt: number): TickerSpec | null {
    const g = this.R.gm;
    const pool = TICKERS.filter((s) => s.kind !== "etf" && TIP_GROUP_W[s.group] > 0 && this.R.t[s.sym].halt <= g && SESSION_FX[sessionOf(s, fireAt)].vol > 0);
    if (!pool.length) return null;
    const total = pool.reduce((a, s) => a + TIP_GROUP_W[s.group], 0);
    let x = this.rng() * total;
    for (const s of pool) if ((x -= TIP_GROUP_W[s.group]) < 0) return s;
    return pool[pool.length - 1];
  }

  /** Pay Cafe Beans for a "guaranteed insider leak". The outcome is rolled now and fires 26-40 in-game minutes (real seconds) later. */
  tipBuy(w: Who, x: Record<string, unknown>): { ok: true; whisper: string; sym: string; fireAt: number; tier: string; price: number; beans: number; mine: TipMine; tip: TipStats; tips: TipPending[] } | Fail {
    if (!isTier(x.tier)) return fail("Pick Bronze, Executive or Offshore.");
    if (this.host.floorOf(w.sockId) !== EXCHANGE_FLOOR) return fail("The tipster only lurks outside the Bean Street Exchange office on Floor 5.");
    const T = this.R.tipper, def = TIP_BY_ID[x.tier];
    if (T.plans.filter((p) => p.cid === w.clientId).length >= TIP_MAX_PENDING) return fail(`You already have ${TIP_MAX_PENDING} leaks cooking. Let them play out.`);
    const delay = TIP_DELAY[0] + Math.floor(this.rng() * (TIP_DELAY[1] - TIP_DELAY[0] + 1));
    const fireAt = this.R.gm + delay;
    const spec = this.pickTipSym(fireAt);
    if (!spec) return fail("The tipster has nothing to leak right now. Come back when something is trading.");
    if (!this.host.wallets.debit(w.clientId, def.price, "exchange.tips")) return fail(`The ${def.name} costs ${def.price.toLocaleString("en-US")} Cafe Beans. (No refunds, no credit, no exceptions.)`);
    const outcome: TipOutcome = rollOutcome(this.rng(), this.rng());
    const plan: TipPlan = { id: `t${this.R.gm.toString(36)}-${(++this.R.seq).toString(36)}`, cid: w.clientId, sym: spec.sym, tier: def.id, outcome, fireAt, late: false };
    T.plans.push(plan);
    T.sold++;
    const m = (T.by[w.clientId] ??= { burns: 0, hits: 0, spent: 0 });
    m.spent += def.price;
    this.host.touch(w.clientId);
    this.save();
    return { ok: true, whisper: whisperLine(spec.sym, this.rng()), sym: spec.sym, fireAt, tier: def.id, price: def.price, beans: this.host.wallets.balance(w.clientId), mine: { ...m }, tip: this.tipStats(), tips: this.tipsOf(w.clientId) };
  }

  /** Every in-game minute: cash in the tips that are due. Most of the time the "buyout" is a dilution, a sweep, a rug... or nothing. */
  private firePlans(g: number, jumps: Record<string, number>) {
    const T = this.R.tipper;
    if (!T.plans.length) return;
    const due = T.plans.filter((p) => p.fireAt <= g);
    if (!due.length) return;
    T.plans = T.plans.filter((p) => p.fireAt > g);
    for (const p of due) {
      const s = this.eff(p.sym), t = this.R.t[p.sym];
      let outcome = p.outcome;
      const blocked = t.halt > g || SESSION_FX[sessionOf(s, g)].vol === 0;
      if (blocked && !p.late) { T.plans.push({ ...p, fireAt: Math.max(t.halt, g) + 1, late: true }); continue; } // one grace period
      if (blocked) outcome = "dud";
      switch (outcome) {
        case "moon": this.moonshot(s, t, p.tier); break;
        case "insider": this.insider(s, t); break;
        case "dilution": this.dilution(s, t, g, jumps); break;
        case "sweep": this.sweepWarn(s, t); break;
        case "rug": if (s.kind === "crypto") this.rug(s, t, g); else this.pump(s, t); break; // a stock can't be rugged: it gets pumped, then dumped
        case "dud": break;
      }
      const m = (T.by[p.cid] ??= { burns: 0, hits: 0, spent: 0 });
      const hit = outcome === "moon";
      if (hit) { T.hits++; m.hits++; } else { T.burns++; m.burns++; }
      this.note(p.cid, { kind: "tip", text: hit ? hitLine(p.sym, this.rng()) : excuseLine(outcome as Exclude<TipOutcome, "moon">, p.sym, this.rng()), beans: 0, mine: { ...m }, tip: this.tipStats(), hit });
    }
  }

  // ------------------------------------------------------------------------------------------------ trading
  private gate(w: Who, sym: unknown): { spec: TickerSpec; t: TickerRec } | Fail {
    if (!isSym(sym)) return fail("No such ticker.");
    if (this.host.floorOf(w.sockId) !== EXCHANGE_FLOOR) return fail("Walk up to a trading desk on Floor 5 (Bean Street Exchange) to trade.");
    const spec = this.eff(sym), t = this.R.t[sym];
    const sess = sessionOf(spec, this.R.gm);
    if (SESSION_FX[sess].liq === 0) return fail(`${sym} is closed. Equities trade 04:00 to 20:00 in-game time; crypto trades all day and night.`);
    if (t.halt > this.R.gm) return fail(`${sym} is HALTED until ${clockLabel(t.halt)}.`);
    return { spec, t };
  }

  order(w: Who, x: Record<string, unknown>): OrderOk | Fail {
    const side = x.side as OrderSide;
    if (side !== "buy" && side !== "sell" && side !== "short" && side !== "cover") return fail("Pick buy, sell, short or cover.");
    const qty = x.qty;
    if (!isQty(qty)) return fail("Order a whole number of shares or coins (1 or more).");
    const g = this.gate(w, x.sym);
    if ("ok" in g) return g;
    const { spec, t } = g;
    const a = this.account(w.clientId);
    const cur = a.pos.find((p) => p.sym === spec.sym);
    const sess = sessionOf(spec, this.R.gm);
    const q = quoteFor(spec, t.p, sess, t.floatM);
    const sl = slippage(q.spreadBps, t.p * qty, q.liqBeans);
    const up = side === "buy" || side === "cover";
    const px = roundPrice(fillPrice(t.p, sl.fill, up));
    let fill: Fill;
    if (side === "buy" || side === "short") {
      if (cur && cur.side !== (side === "buy" ? "long" : "short")) return fail(`Close your ${cur.side} in ${spec.sym} first.`);
      const cost = Math.max(1, Math.ceil(qty * px));
      if (!Number.isSafeInteger(cost)) return fail("That order is too large to price.");
      if (!this.host.wallets.debit(w.clientId, cost, "exchange.trades")) return fail(`That order needs ${cost.toLocaleString("en-US")} Cafe Beans${side === "short" ? " (shorts escrow their full value)" : ""}.`);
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
    const moved = roundPrice(impactPrice(t.p, sl.impact, up));
    if (Number.isFinite(moved)) t.p = moved;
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
    if (payout > 0) this.host.wallets.credit(clientId, payout, "exchange.trades");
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
    if (!isQty(qty)) return fail("Buy a whole number of contracts (1 or more).");
    if (typeof x.call !== "boolean") return fail("Pick a call or a put.");
    if (typeof x.k !== "number" || !(STRIKE_OFFSETS as readonly number[]).includes(x.k)) return fail("Pick one of the listed strikes.");
    if (!isExpiry(x.expiry)) return fail("Pick one of the listed expiries.");
    const g = this.gate(w, x.sym);
    if ("ok" in g) return g;
    const { spec, t } = g;
    const a = this.account(w.clientId);
    const now = this.R.gm;
    const expiry = now + expiryMinutes(x.expiry, spec, now);
    const strike = strikeFor(spec, t.p, x.k);
    const size = contractSize(spec);
    const fair = optionFair(spec, t.p, strike, x.call, now, expiry);
    const cost = optionCost(fair, size, qty);
    if (!Number.isSafeInteger(cost)) return fail("That order is too large.");
    if (typeof x.max === "number" && Number.isFinite(x.max) && cost > x.max) return fail(`The premium moved to ${cost.toLocaleString("en-US")} Beans. Check the quote and try again.`);
    if (!this.host.wallets.debit(w.clientId, cost, "exchange.options")) return fail(`That needs ${cost.toLocaleString("en-US")} Cafe Beans.`);
    const lot: OptionLot = { id: `o${now.toString(36)}-${(++this.R.seq).toString(36)}`, sym: spec.sym, call: x.call, strike, qty, size, paid: cost, expiry, opened: now };
    a.opts.push(lot);
    a.trades++;
    this.host.touch(w.clientId);
    this.save();
    return { ok: true, lot, cost, account: a, beans: this.host.wallets.balance(w.clientId) };
  }

  /** Sell an option back before it expires, at its fair value less 6%. */
  optSell(w: Who, x: Record<string, unknown>): OptOk | Fail {
    if (this.host.floorOf(w.sockId) !== EXCHANGE_FLOOR) return fail("Walk up to a trading desk on Floor 5 to trade.");
    const a = this.account(w.clientId);
    const lot = a.opts.find((o) => o.id === x.id);
    if (!lot) return fail("That option is gone (it may have just expired).");
    const spec = this.eff(lot.sym), t = this.R.t[lot.sym];
    if (SESSION_FX[sessionOf(spec, this.R.gm)].liq === 0) return fail(`${lot.sym} is closed.`);
    if (t.halt > this.R.gm) return fail(`${lot.sym} is HALTED until ${clockLabel(t.halt)}.`);
    const payout = optionBid(optionFair(spec, t.p, lot.strike, lot.call, this.R.gm, lot.expiry), lot.size, lot.qty);
    a.opts = a.opts.filter((o) => o.id !== lot.id);
    if (payout > 0) this.host.wallets.credit(w.clientId, payout, "exchange.options");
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

export { EXPIRIES, TIPS };
export type { Ev };
