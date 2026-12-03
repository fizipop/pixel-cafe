// The twelve live-trading NPCs of Bean Street Exchange. Each has a real (fictional) wallet, holdings with an average entry price, a
// realised P&L and a short trade history, and trades against the live market through `DeskMarket.fill`, so their orders pay
// slippage and move prices just like a player's. They act on their own staggered clocks, never in lock step, and each risk tier
// has its own brain (see the four `think*` functions). All state lives in the exchange record, so a restart keeps their books.
import { TICKERS, TICKER_BY_SYM, type Group } from "../src/shared/exchange.ts";
import { DIALOGUES, fillLine, pickLine, type DialogueCat } from "../src/shared/npcDialogues.ts";
import {
  TRADERS, TRADE_KEEP, assess, fmtPct, fmtSigned, freshSnap, situationOf, type NpcCard, type NpcSnap, type NpcTrade, type TradeTag, type TraderProfile,
} from "../src/shared/traderNpcs.ts";

/** What the desk needs from the exchange (server/exchange.ts provides it; tests can fake it). */
export type DeskMarket = {
  now: () => number;
  /** The in-game minute (advances once per real second). */
  gm: () => number;
  rng: () => number;
  price: (sym: string) => number;
  /** False while the ticker is closed or halted. */
  tradable: (sym: string) => boolean;
  /** Execute at the market with slippage and price impact. May fill fewer than asked (to fit the budget or the book); null if it can't trade. */
  fill: (sym: string, side: "buy" | "sell", qty: number, budget?: number) => { qty: number; price: number } | null;
  /** Tell every player these NPCs' books changed. */
  publish: (snaps: NpcSnap[]) => void;
};

type Priv = { nextAt: number; flagUntil: number; recent: string[]; lastAct: Record<string, number> };
type Action = { sym: string; side: "buy" | "sell"; qty: number; tag: TradeTag };

const INTERVAL: Record<TraderProfile["tier"], [number, number]> = { safe: [16_000, 32_000], balanced: [10_000, 20_000], aggressive: [5_000, 11_000], degen: [7_000, 15_000] };
const WARM = 12; // samples before anybody trades (about twelve seconds of live prices)
const HIST = 90;
const WILD: Group[] = ["low", "penny", "crypto"];
const WILD_SYMS = TICKERS.filter((t) => t.kind !== "etf" && WILD.includes(t.group)).map((t) => t.sym);
const RECENT_KEEP = 60;
const REKT_MS = 60_000, RECOVER_MS = 150_000;

export class TraderDesk {
  private m: DeskMarket;
  private snaps: Record<string, NpcSnap>;
  private priv: Record<string, Priv> = {};
  private hist: Record<string, number[]> = {};
  private lastGm = -1;
  private samples = 0;

  constructor(m: DeskMarket, store: Record<string, NpcSnap>) {
    this.m = m;
    this.snaps = store;
    const now = m.now();
    TRADERS.forEach((p, i) => {
      this.snaps[p.id] ??= freshSnap(p);
      const [lo, hi] = INTERVAL[p.tier];
      this.priv[p.id] = { nextAt: now + 2000 + i * 900 + m.rng() * (hi - lo), flagUntil: 0, recent: [], lastAct: {} };
    });
  }

  all(): NpcSnap[] { return TRADERS.map((p) => this.snaps[p.id]); }
  snap(id: string): NpcSnap | undefined { return this.snaps[id]; }

  private px = (sym: string) => this.m.price(sym);
  private mom(sym: string, n: number): number {
    const h = this.hist[sym];
    if (!h || h.length < n + 1) return 0;
    const a = h[h.length - 1 - n];
    return a > 0 ? h[h.length - 1] / a - 1 : 0;
  }
  private sample() {
    const g = this.m.gm();
    if (g === this.lastGm) return;
    this.lastGm = g; this.samples++;
    for (const t of TICKERS) {
      if (t.kind === "etf") continue;
      const h = (this.hist[t.sym] ??= []);
      h.push(this.m.price(t.sym));
      if (h.length > HIST) h.shift();
    }
  }

  /** Called many times a second by the exchange. Each NPC only acts when its own clock says so. */
  tick(now = this.m.now()) {
    this.sample();
    const changed = new Set<NpcSnap>();
    for (const p of TRADERS) {
      const s = this.snaps[p.id], v = this.priv[p.id];
      if (s.flag && now >= v.flagUntil) { // rekt turns into recovering, then back to normal
        if (s.flag === "rekt" && s.blowups > 0 && s.cash <= p.stipend * 3) { s.flag = "recovering"; v.flagUntil = now + RECOVER_MS; } else s.flag = null;
        changed.add(s);
      }
      if (now < v.nextAt || this.samples < WARM) continue;
      const [lo, hi] = INTERVAL[p.tier];
      v.nextAt = now + lo + this.m.rng() * (hi - lo);
      const act = this.think(p, s, v, now);
      if (act && this.exec(p, s, v, act, now)) changed.add(s);
      if (this.checkBlowup(p, s, v, now)) changed.add(s);
    }
    if (changed.size) this.m.publish([...changed]);
  }

  // ------------------------------------------------------------------------------------------------ execution
  private exec(p: TraderProfile, s: NpcSnap, v: Priv, a: Action, now: number): boolean {
    const h = s.hold.find((x) => x.sym === a.sym);
    if (!this.m.tradable(a.sym)) return false;
    let trade: NpcTrade;
    if (a.side === "buy") {
      const f = this.m.fill(a.sym, "buy", a.qty, s.cash);
      if (!f || f.qty < 1) return false;
      const cost = Math.ceil(f.qty * f.price);
      if (cost > s.cash || cost < 1) return false;
      s.cash -= cost;
      if (h) { h.avg = Math.round(((h.avg * h.shares + cost) / (h.shares + f.qty)) * 1e4) / 1e4; h.shares += f.qty; }
      else s.hold.push({ sym: a.sym, shares: f.qty, avg: Math.round((cost / f.qty) * 1e4) / 1e4 });
      trade = { at: now, gm: this.m.gm(), side: "buy", sym: a.sym, shares: f.qty, price: f.price, tag: a.tag };
    } else {
      if (!h) return false;
      const qty = Math.min(a.qty, h.shares);
      const f = this.m.fill(a.sym, "sell", qty);
      if (!f || f.qty < 1) return false;
      const got = Math.floor(f.qty * f.price);
      const pnl = Math.round(got - h.avg * f.qty);
      s.cash += got; s.realized += pnl;
      h.shares -= f.qty;
      if (h.shares <= 0) s.hold = s.hold.filter((x) => x !== h);
      trade = { at: now, gm: this.m.gm(), side: "sell", sym: a.sym, shares: f.qty, price: f.price, pnl, tag: a.tag };
      if (pnl < -0.12 * s.start) { s.flag = "rekt"; v.flagUntil = now + REKT_MS; }
    }
    s.trades.unshift(trade);
    if (s.trades.length > TRADE_KEEP) s.trades.length = TRADE_KEEP;
    v.lastAct[a.sym] = now;
    return true;
  }

  /** Out of beans and out of positions: a small stipend and a fresh start. */
  private checkBlowup(p: TraderProfile, s: NpcSnap, v: Priv, now: number): boolean {
    const a = assess(s, this.px);
    if (a.net >= 0.06 * s.start) return false;
    s.hold = []; s.cash = p.stipend; s.blowups++;
    s.flag = "rekt"; v.flagUntil = now + REKT_MS; // (then "recovering" while they rebuild)
    s.trades.unshift({ at: now, gm: this.m.gm(), side: "sell", sym: a.top?.sym ?? "-", shares: 0, price: 0, pnl: -Math.round(0.94 * s.start), tag: "blowup" });
    if (s.trades.length > TRADE_KEEP) s.trades.length = TRADE_KEEP;
    s.start = Math.max(p.stipend, s.start * 0.5); // the yardstick resets to what they have left
    return true;
  }

  // ------------------------------------------------------------------------------------------------ the brains
  private think(p: TraderProfile, s: NpcSnap, v: Priv, now: number): Action | null {
    const a = assess(s, this.px);
    const ctx = { p, s, v, now, net: a.net, a };
    switch (p.tier) {
      case "safe": return this.thinkSafe(ctx);
      case "balanced": return this.thinkBalanced(ctx);
      case "aggressive": return this.thinkAggressive(ctx);
      default: return this.thinkDegen(ctx);
    }
  }
  private qty = (beans: number, sym: string) => Math.max(1, Math.floor(beans / Math.max(1e-9, this.px(sym))));
  private cooled(v: Priv, sym: string, now: number, ms = 25_000) { return now - (v.lastAct[sym] ?? 0) >= ms; }

  /** Ultra-safe: blue chips only, small steady profits, dollar-cost averaging on dips, almost never panics. */
  private thinkSafe(c: Ctx): Action | null {
    const { p, s, v, now, net } = c;
    for (const l of c.a.lines) { // a small profit at the target
      if (l.pct >= p.target && this.cooled(v, l.sym, now, 40_000)) return { sym: l.sym, side: "sell", qty: Math.max(1, Math.floor(l.shares * 0.4)), tag: "profit" };
    }
    for (const l of c.a.lines) if (l.pct <= -0.4 && this.m.rng() < 0.04) return { sym: l.sym, side: "sell", qty: Math.max(1, Math.floor(l.shares / 2)), tag: "stop" }; // the rare panic
    const dips = p.watch.filter((x) => this.m.tradable(x) && (this.mom(x, 40) <= -0.025 || this.mom(x, 10) <= -0.015) && this.cooled(v, x, now, 30_000));
    if (dips.length && s.cash >= 0.3 * net) {
      const held = dips.filter((x) => s.hold.some((h) => h.sym === x));
      const sym = (held.length ? held : dips)[Math.floor(this.m.rng() * (held.length ? held : dips).length)];
      return { sym, side: "buy", qty: this.qty(0.08 * net, sym), tag: "dip" };
    }
    if (s.cash > 0.6 * net && this.m.rng() < 0.45) {
      const open = p.watch.filter((x) => this.m.tradable(x));
      if (!open.length) return null;
      const sym = open.reduce((b, x) => (this.mom(x, 40) < this.mom(b, 40) ? x : b));
      return { sym, side: "buy", qty: this.qty(0.05 * net, sym), tag: "entry" };
    }
    return null;
  }

  /** Balanced: three or four tickers, partial profits at the target, rotates when momentum shifts. */
  private thinkBalanced(c: Ctx): Action | null {
    const { p, s, v, now, net } = c;
    for (const l of c.a.lines) if (l.pct >= p.target && this.cooled(v, l.sym, now, 35_000)) return { sym: l.sym, side: "sell", qty: Math.max(1, Math.floor(l.shares / 3)), tag: "profit" };
    for (const l of c.a.lines) if (l.pct <= -0.18 && this.mom(l.sym, 10) < 0) return { sym: l.sym, side: "sell", qty: l.shares, tag: "stop" };
    for (const l of c.a.lines) if (l.pct > 0 && this.mom(l.sym, 40) <= -0.03 && this.cooled(v, l.sym, now)) return { sym: l.sym, side: "sell", qty: Math.max(1, Math.floor(l.shares / 2)), tag: "rebalance" };
    const open = p.watch.filter((x) => this.m.tradable(x));
    if (!open.length) return null;
    const best = [...open].sort((a, b) => this.mom(b, 10) - this.mom(a, 10));
    if (s.hold.length < 3 && s.cash > 0.25 * net) {
      const sym = best.find((x) => !s.hold.some((h) => h.sym === x) && this.cooled(v, x, now)) ?? null;
      if (sym) return { sym, side: "buy", qty: this.qty(0.2 * net, sym), tag: this.mom(sym, 10) >= 0.04 ? "fomo" : "entry" };
    }
    for (const l of c.a.lines) {
      if (this.mom(l.sym, 10) <= -0.02 && l.value < 0.3 * net && s.cash > 0.08 * net && this.cooled(v, l.sym, now, 30_000)) return { sym: l.sym, side: "buy", qty: this.qty(0.06 * net, l.sym), tag: "dip" };
    }
    if (s.cash > 0.4 * net && this.m.rng() < 0.4) { const sym = best[0]; return { sym, side: "buy", qty: this.qty(0.12 * net, sym), tag: "rebalance" }; }
    return null;
  }

  /** Aggressive: chases breakouts, sizes heavily into the trend, tight stops and fast flips. */
  private thinkAggressive(c: Ctx): Action | null {
    const { p, s, v, now, net } = c;
    for (const l of c.a.lines) if (l.pct <= -0.06) return { sym: l.sym, side: "sell", qty: l.shares, tag: "stop" };
    for (const l of c.a.lines) if (l.pct >= p.target || (l.pct > 0.02 && this.mom(l.sym, 10) <= -0.015)) return { sym: l.sym, side: "sell", qty: l.shares, tag: "profit" };
    const open = p.watch.filter((x) => this.m.tradable(x) && !s.hold.some((h) => h.sym === x) && this.cooled(v, x, now, 20_000));
    if (s.hold.length < 2 && s.cash > 0.2 * net) {
      const brk = open.filter((x) => this.mom(x, 10) >= 0.025 && this.mom(x, 10) > this.mom(x, 40) * 0.6).sort((a, b) => this.mom(b, 10) - this.mom(a, 10))[0];
      if (brk) return { sym: brk, side: "buy", qty: this.qty((s.hold.length ? 0.9 : 0.5) * Math.min(s.cash, net) , brk), tag: this.mom(brk, 10) >= 0.05 ? "fomo" : "entry" };
      const knife = open.find((x) => this.mom(x, 10) <= -0.03);
      if (knife && this.m.rng() < 0.12) return { sym: knife, side: "buy", qty: this.qty(0.2 * net, knife), tag: "dip" };
    }
    return null;
  }

  /** Degen: all-in on the wildest ticker it can find, diamond hands through drawdowns, sells only into a huge spike (or on a whim). */
  private thinkDegen(c: Ctx): Action | null {
    const { p, s, v, now, net } = c;
    for (const l of c.a.lines) {
      if (l.pct >= p.target && this.m.rng() < 0.5) return { sym: l.sym, side: "sell", qty: l.shares, tag: "profit" };
      if (l.pct >= 0.4 && this.m.rng() < 0.08) return { sym: l.sym, side: "sell", qty: Math.max(1, Math.floor(l.shares / 2)), tag: "profit" };
      if (this.m.rng() < 0.015) return { sym: l.sym, side: "sell", qty: l.shares, tag: "stop" }; // a rare moment of weakness
      if (l.pct <= -0.5 && s.cash > 0.04 * net && this.m.rng() < 0.2) return { sym: l.sym, side: "buy", qty: this.qty(0.9 * s.cash, l.sym), tag: "dip" }; // double down
    }
    if (s.cash > 0.25 * net) {
      const open = WILD_SYMS.filter((x) => this.m.tradable(x) && this.cooled(v, x, now, 20_000));
      if (!open.length) return null;
      const score = (x: string) => TICKER_BY_SYM[x].vol * (1 + 6 * Math.max(0, this.mom(x, 10))) * (0.6 + this.m.rng() * 0.8);
      const sym = open.reduce((b, x) => (score(x) > score(b) ? x : b));
      return { sym, side: "buy", qty: this.qty((0.85 + this.m.rng() * 0.13) * s.cash, sym), tag: this.mom(sym, 10) >= 0.02 ? "fomo" : "entry" };
    }
    return null;
  }

  // ------------------------------------------------------------------------------------------------ talking to them
  /** A player walked up and spoke: the NPC's live card and a line that fits it (never the same line twice in a row). */
  inspect(id: string, now = this.m.now()): NpcCard | null {
    const p = TRADERS.find((t) => t.id === id);
    if (!p) return null;
    const s = this.snaps[id], v = this.priv[id];
    const a = assess(s, this.px);
    let cat: DialogueCat = situationOf(a, s, now);
    const holds = a.lines.length > 0;
    const last = s.trades.find((t) => t.shares > 0);
    if (cat !== "rekt" && holds && this.m.rng() < 0.3) cat = "ticker";
    const held = a.lines.length ? a.lines[Math.floor(this.m.rng() * a.lines.length)].sym : last?.sym ?? "BEAN";
    const vars = {
      ticker: held, pnlPercent: fmtPct(a.pnlPct), pnlBeans: fmtSigned(a.unreal || s.realized), lastTradeTicker: last?.sym ?? held, topHolding: a.top?.sym ?? last?.sym ?? held,
    };
    const bank = DIALOGUES[id];
    const used = v.recent.filter((k) => k.startsWith(`${cat}:`));
    if (bank && used.length >= bank[cat].length) v.recent = v.recent.filter((k) => !k.startsWith(`${cat}:`) || k === v.recent[v.recent.length - 1]);
    const pick = pickLine(id, cat, v.recent, this.m.rng);
    v.recent.push(pick.key);
    if (v.recent.length > RECENT_KEEP) v.recent.shift();
    return { snap: s, cat, line: fillLine(pick.text, vars) };
  }
}

type Ctx = { p: TraderProfile; s: NpcSnap; v: Priv; now: number; net: number; a: ReturnType<typeof assess> };
