// What this browser knows about Bean Street Exchange: the whole market (merged from the one big `ex:join` view and the
// per-second `ex:tick`s), the Bean Street Wire (news), your portfolio, and a few listeners for bells and alarms.
// The market itself runs on the server; this is only a mirror that the trading terminal, the HUD and the Phaser pit
// (jumbotron, traders, wall screens) all read from. No server, no market: everything stays empty offline.
import { TICKERS, TICKER_INDEX, gameMinute, type Group, type Account, type Breaker, type Candle, type ExAlert, type ExNote, type ExTick, type ExView, type Mood, type NewsItem } from "../shared/exchange.ts";
import type { TipMine, TipPending, TipStats } from "../shared/tipster.ts";
import type { NpcSnap } from "../shared/traderNpcs.ts";

export const emptyAccount = (): Account => ({ pos: [], opts: [], realized: 0, trades: 0, history: [] });
const NEWS_CAP = 80;

export class ExchangeFeed {
  ready = false; // the full view has arrived
  /** Parallel arrays in TICKERS order. */
  prices: number[] = [];
  halts: number[] = [];
  day: number[] = [];
  vol: number[] = [];
  floats: number[] = [];
  /** Each ticker's current tier (a stock graduates or is demoted over days). */
  tiers: Group[] = TICKERS.map((t) => t.group);
  candles: Candle[][] = [];
  days: Candle[][] = [];
  idx = 1000;
  idxChg = 0;
  mood: Mood = "calm";
  breaker: Breaker = null;
  gm = 0;
  news: NewsItem[] = [];
  unread = 0;
  account: Account = emptyAccount();
  beans = 0;
  /** The Leaked Tipster's Burn Count and Lucky Hits (server-wide), your own tallies, and your leaks still cooking. */
  tip: TipStats = { burns: 0, hits: 0, sold: 0 };
  mine: TipMine = { burns: 0, hits: 0, spent: 0 };
  tips: TipPending[] = [];
  /** The twelve live-trading NPCs' books, by trader id (kept fresh by `ex:npcs`; their P&L is worked out from the live prices above). */
  npcs: Record<string, NpcSnap> = {};
  ver = 0;
  /** Server clock minus this browser's clock, so the in-game clock ticks smoothly between server pushes. */
  private skew = 0;
  private lastTickAt = 0;
  private subs = new Set<() => void>();
  private alertSubs = new Set<(a: ExAlert) => void>();
  private noteSubs = new Set<(n: ExNote) => void>();
  private newsSubs = new Set<(n: NewsItem) => void>();
  /** The wire's drawer is open: new headlines are read as they arrive. */
  drawerOpen = false;

  subscribe = (fn: () => void) => { this.subs.add(fn); return () => { this.subs.delete(fn); }; };
  getVersion = () => this.ver;
  private emit() { this.ver++; this.subs.forEach((f) => f()); }
  onAlert(fn: (a: ExAlert) => void) { this.alertSubs.add(fn); return () => { this.alertSubs.delete(fn); }; }
  onNote(fn: (n: ExNote) => void) { this.noteSubs.add(fn); return () => { this.noteSubs.delete(fn); }; }
  onNews(fn: (n: NewsItem) => void) { this.newsSubs.add(fn); return () => { this.newsSubs.delete(fn); }; }

  /** The server's clock right now (this browser's, until the first server message). */
  serverNow(): number { return Date.now() + this.skew; }
  /** The live price of a ticker, if the market has loaded. */
  priceOf = (sym: string): number | undefined => { const i = TICKER_INDEX[sym]; return i === undefined ? undefined : this.prices[i]; };
  applyNpcs(list: NpcSnap[]) { for (const s of list) this.npcs[s.id] = s; if (list.length) this.emit(); }

  /** The in-game minute right now (smooth between server pushes). */
  nowGm(): number { return this.ready ? gameMinute(Date.now() + this.skew) : 0; }
  /** The same, as fractional minutes (for second-accurate countdown bars). */
  nowGmFrac(): number { return this.ready ? (Date.now() + this.skew) / 1000 : 0; }
  get fresh() { return this.ready && Date.now() - this.lastTickAt < 5000; }

  applyView(v: ExView) {
    this.ready = true;
    this.skew = v.now - Date.now();
    this.lastTickAt = Date.now();
    this.gm = v.gm;
    this.prices = [...v.prices]; this.halts = [...v.halts]; this.day = [...v.day]; this.vol = [...v.vol]; this.floats = [...v.floats]; this.tiers = [...v.tiers];
    this.candles = v.candles.map((c) => c.map((x) => [...x] as Candle));
    this.days = v.days.map((c) => c.map((x) => [...x] as Candle));
    this.idx = v.idx; this.idxChg = v.idxChg; this.mood = v.mood; this.breaker = v.breaker;
    if (!this.news.length) this.news = [...v.news];
    else { // keep the headlines we already counted as read; add any we missed
      const have = new Set(this.news.map((n) => n.id));
      for (const n of v.news) if (!have.has(n.id)) this.news.push(n);
      this.news.sort((a, b) => b.gm - a.gm);
      this.news.length = Math.min(this.news.length, NEWS_CAP);
    }
    this.account = v.account;
    this.beans = v.beans;
    this.tip = v.tip; this.mine = v.mine; this.tips = v.tips;
    for (const s of v.npcs ?? []) this.npcs[s.id] = s;
    this.emit();
  }

  applyTick(t: ExTick) {
    if (!this.ready) return;
    this.skew = t.now - Date.now();
    this.lastTickAt = Date.now();
    this.gm = t.gm;
    this.prices = t.prices; this.halts = t.halts; this.day = t.day; this.vol = t.vol; this.floats = t.floats; this.tiers = t.tiers;
    this.idx = t.idx; this.idxChg = t.idxChg; this.mood = t.mood; this.breaker = t.breaker; this.tip = t.tip;
    // a leak is done once its time has come (the note that follows carries the real tallies)
    if (this.tips.length) this.tips = this.tips.filter((p) => p.fireAt > t.gm);
    t.cur.forEach((c, i) => {
      const arr = (this.candles[i] ??= []);
      const last = arr[arr.length - 1];
      if (last && last[0] === c[0]) arr[arr.length - 1] = [...c] as Candle;
      else if (!last || c[0] > last[0]) { arr.push([...c] as Candle); if (arr.length > 200) arr.shift(); }
      // the daily candle is kept from the same ticks
      const d0 = Math.floor(c[0] / 1440) * 1440;
      const days = (this.days[i] ??= []);
      const dl = days[days.length - 1];
      const p = t.prices[i];
      if (dl && dl[0] === d0) { dl[2] = Math.max(dl[2], p); dl[3] = Math.min(dl[3], p); dl[4] = p; }
      else if (!dl || d0 > dl[0]) { days.push([d0, dl ? dl[4] : p, p, p, p, 0]); if (days.length > 40) days.shift(); }
    });
    this.emit();
  }

  applyNews(n: NewsItem) {
    if (this.news.some((x) => x.id === n.id)) return;
    this.news.unshift(n);
    if (this.news.length > NEWS_CAP) this.news.length = NEWS_CAP;
    if (n.breaking && !this.drawerOpen) this.unread++;
    this.newsSubs.forEach((f) => f(n));
    this.emit();
  }

  /** The wire was opened: everything is read. */
  markRead() { if (this.unread) { this.unread = 0; this.emit(); } }
  setDrawer(open: boolean) { this.drawerOpen = open; if (open) this.markRead(); }
  applyAccount(a: Account, beans?: number) { this.account = a; if (beans !== undefined) this.beans = beans; this.emit(); }
  alert(a: ExAlert) { this.alertSubs.forEach((f) => f(a)); }
  /** You paid the tipster: his whisper arrived. */
  applyTip(r: { beans: number; mine: TipMine; tip: TipStats; tips: TipPending[] }) { this.beans = r.beans; this.mine = r.mine; this.tip = r.tip; this.tips = r.tips; this.emit(); }
  note(n: ExNote) {
    if (n.mine) { this.mine = n.mine; if (n.tip) this.tip = n.tip; this.emit(); }
    this.noteSubs.forEach((f) => f(n));
  }
}

/** One mirror per page. */
export const exchangeFeed = new ExchangeFeed();
