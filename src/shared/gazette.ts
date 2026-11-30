// The Bean Street Gazette, Ticker Ledger: the pure part. A broadsheet page for every ticker: what it is, its float and risks,
// 12-year analyst targets, the earnings calendar and history, and the catalysts. Everything here is a deterministic function of the
// ticker (and the in-game clock), so the server's earnings engine and every browser's newspaper agree on every date and number.
// All of it is fictional, in a fictional play currency (Cafe Beans: never bought, cashed out or traded).
import type { TierMove } from "./tiers.ts";
import {
  DAY_MIN, T_AFTER_END, T_CLOSE, T_OPEN, T_PRE, TICKER_BY_SYM, dayOf, fmtBig, minuteOfDay, roundPrice, sessionOf, SESSION_LABEL,
  type Group, type NewsKind, type TickerSpec,
} from "./exchange.ts";

// ------------------------------------------------------------------------------------------------ shared event lists
/** Coins that can be rug-pulled, and how likely it is each in-game minute. */
export const RUG_RATE: Record<string, number> = { RUGZ: 1 / 900, DOGEB: 1 / 5000, BETH: 1 / 60000, PEPEB: 1 / 1400, SOLB: 1 / 40000 };
export const SQUEEZERS = ["SKCH", "LAVA", "QNTB", "SPCEB"];
export const TRIALISTS = ["WVRN", "SKCH", "DRUG", "SPCEB"];
/** Hype-driven names the crowd can pump (an ordinary small business with a ticker is not one of them). */
export const PUMPERS = ["DOGEB", "RUGZ", "PEPEB", "SHDY"];
/** The names that are genuinely sketchy by identity: only these get shady flavour text. */
export const SKETCHY = ["SKCH", "DRUG", "SHDY", "RUGZ"];

// ------------------------------------------------------------------------------------------------ the earnings calendar
/** Every ticker reports once per "quarter": two in-game days (48 real minutes). */
export const CYCLE_DAYS = 2;
export const CYCLE_MIN = CYCLE_DAYS * DAY_MIN;
export const YEAR_DAYS = 365; // an in-game year is 365 in-game days (about 6 real days)
export const REAL_DAYS_PER_YEAR = (YEAR_DAYS * DAY_MIN) / 86400; // one in-game minute is one real second

function hash32(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
const rnd = (sym: string, n: number, salt: number) => hash32(`${sym}:${n}:${salt}`);

export type ReportKind = "eps" | "dist" | "fees";
/** Stocks report earnings (EPS), ETFs declare a distribution, coins publish protocol fees. */
export const reportKind = (s: { kind: TickerSpec["kind"] }): ReportKind => (s.kind === "etf" ? "dist" : s.kind === "crypto" ? "fees" : "eps");
export const REPORT_LABEL: Record<ReportKind, { title: string; unit: string; noun: string }> = {
  eps: { title: "Earnings", unit: "EPS", noun: "earnings" },
  dist: { title: "Distribution", unit: "Dist./share", noun: "distribution" },
  fees: { title: "Protocol cycle", unit: "Fees/coin", noun: "protocol report" },
};
export const cycleOf = (gm: number) => Math.floor(gm / CYCLE_MIN);

/** The in-game minute this ticker reports in a cycle: stocks in pre-market or after-hours, coins at any hour (24/7). */
export function reportAt(spec: TickerSpec, cycle: number): number {
  const day = Math.floor(rnd(spec.sym, cycle, 1) * CYCLE_DAYS), r = rnd(spec.sym, cycle, 2);
  let minute: number;
  if (spec.kind === "crypto") minute = Math.floor(r * (DAY_MIN - 10)) + 5;
  else if (rnd(spec.sym, cycle, 3) < 0.5) minute = T_PRE + 20 + Math.floor(r * (T_OPEN - T_PRE - 40)); // pre-market
  else minute = T_CLOSE + 10 + Math.floor(r * (T_AFTER_END - T_CLOSE - 30)); // after-hours
  return cycle * CYCLE_MIN + day * DAY_MIN + minute;
}

const PE: Record<Group, number> = { blue: 24, mid: 19, etf: 1, low: 70, penny: 45, crypto: 1 };
/** The analysts' estimate for the cycle (Beans per share / coin), drifting gently with the cycle. */
export function reportEstimate(spec: TickerSpec, cycle: number): number {
  const base = spec.kind === "etf" ? spec.price0 * 0.0035 : spec.kind === "crypto" ? spec.price0 * 0.012 : spec.price0 / PE[spec.group] / 4;
  const trend = 1 + 0.02 * Math.sin(cycle * 0.7 + rnd(spec.sym, 0, 9) * 6) + 0.004 * (cycle % 6);
  return base * trend;
}
export type Report = { cycle: number; gm: number; est: number; actual: number; beat: boolean; surprise: number; jump: number };
/** What the ticker reports in a cycle: a beat or a miss, how big, and the log price jump a stock or coin takes on the news. */
export function reportResult(spec: TickerSpec, cycle: number): Report {
  const beat = rnd(spec.sym, cycle, 4) < 0.5;
  const scale = spec.group === "low" ? 2 : spec.group === "penny" ? 2.5 : 1;
  const mag = (0.025 + rnd(spec.sym, cycle, 5) * 0.07) * scale;
  const est = reportEstimate(spec, cycle);
  const actual = est * (beat ? 1 + mag : 1 - Math.min(0.6, mag));
  const jump = spec.kind === "etf" ? 0 : Math.log(beat ? 1 + mag : 1 - Math.min(0.6, mag)) * (spec.kind === "crypto" ? 0.4 : 1);
  return { cycle, gm: reportAt(spec, cycle), est, actual, beat, surprise: actual / est - 1, jump };
}
/** The last `n` reports that have already happened by `gm` (oldest first). */
export function pastReports(spec: TickerSpec, gm: number, n = 8): Report[] {
  const out: Report[] = [];
  for (let c = cycleOf(gm) + 1; c >= 0 && out.length < n; c--) { if (reportAt(spec, c) <= gm) out.push(reportResult(spec, c)); }
  return out.reverse();
}
export type NextReport = { gm: number; cycle: number; session: string; eta: number };
/** The next scheduled report after `gm`, with its session ("PRE-MARKET", "AFTER-HOURS" or "24/7 CYCLE") and the minutes until it. */
export function nextReport(spec: TickerSpec, gm: number): NextReport {
  for (let c = Math.max(0, cycleOf(gm)); ; c++) {
    const at = reportAt(spec, c);
    if (at > gm) return { gm: at, cycle: c, session: spec.kind === "crypto" ? "24/7 CYCLE" : SESSION_LABEL[sessionOf(spec, at)], eta: at - gm };
  }
}
/** A calendar label for an absolute in-game minute: "Day 20123 · 16:35". */
export const dateLabel = (gm: number) => `Day ${dayOf(gm).toLocaleString("en-US")} · ${String(Math.floor(minuteOfDay(gm) / 60)).padStart(2, "0")}:${String(minuteOfDay(gm) % 60).padStart(2, "0")}`;
/** "in 12m", "in 3h 20m" in in-game time (a minute is a real second). */
export function etaLabel(min: number): string {
  if (min < 1) return "now";
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60), m = min % 60;
  if (h < 48) return m ? `${h}h ${m}m` : `${h}h`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}
/** The same ETA in real seconds (what the player actually waits). */
export const realWait = (min: number) => (min < 90 ? `${Math.round(min)} real sec` : min < 5400 ? `${(min / 60).toFixed(1)} real min` : `${(min / 3600).toFixed(1)} real hr`);

// ------------------------------------------------------------------------------------------------ 12-year analyst targets
export const HORIZON_YEARS = [1, 3, 5, 8, 12] as const;
type Outlook = { g: number; spread: number; note: string };
const OUTLOOK: Record<Group, Outlook> = {
  blue: { g: 0.09, spread: 0.05, note: "steady compounding" },
  mid: { g: 0.11, spread: 0.08, note: "growth with wobble" },
  etf: { g: 0.07, spread: 0.04, note: "tracks its basket" },
  low: { g: 0.14, spread: 0.22, note: "binary outcomes" },
  penny: { g: 0.05, spread: 0.3, note: "most go to dust" },
  crypto: { g: 0.22, spread: 0.3, note: "boom and bust cycles" },
};
const OUTLOOK_OVERRIDE: Record<string, Partial<Outlook>> = {
  TSLAX: { g: 0.15, spread: 0.13, note: "a mega-cap that trades like a meme" }, BRKB: { g: 0.075, spread: 0.03, note: "patient capital" },
  "3XBULL": { g: 0.03, spread: 0.1, note: "leverage decay eats the upside" }, "3XBEAR": { g: -0.22, spread: 0.1, note: "an inverse ETF bleeds in the long run" },
  VIXB: { g: -0.1, spread: 0.12, note: "the fear gauge decays between panics" },
  RUGZ: { g: -0.25, spread: 0.35, note: "rug pulls are priced in" }, DOGEB: { g: 0.08, spread: 0.4, note: "a meme with a market cap" }, PEPEB: { g: 0.04, spread: 0.45, note: "frog-powered chaos" },
  BBTC: { g: 0.2, spread: 0.25, note: "the original bean token" }, DUST: { g: 0.02, spread: 0.32, note: "gravel is gravel" },
};
export const outlookOf = (s: TickerSpec): Outlook => ({ ...OUTLOOK[s.group], ...(OUTLOOK_OVERRIDE[s.sym] ?? {}) });
export type Target = { year: number; bear: number; base: number; bull: number; gm: number };
/** Bear / base / bull price targets at years 1, 3, 5, 8 and 12 from `gm` (Cafe Beans). */
export function analystTargets(spec: TickerSpec, price: number, gm: number): Target[] {
  const o = outlookOf(spec);
  return HORIZON_YEARS.map((year) => ({
    year, gm: gm + year * YEAR_DAYS * DAY_MIN,
    base: roundPrice(price * Math.pow(1 + o.g, year)),
    bull: roundPrice(price * Math.pow(1 + o.g + o.spread, year)),
    bear: roundPrice(price * Math.pow(Math.max(0.35, 1 + o.g - o.spread), year)),
  }));
}
export type Rating = "STRONG BUY" | "BUY" | "HOLD" | "REDUCE" | "SELL";
/** The analyst consensus: a rating, a conviction score and how the (made-up) analysts split. */
export function consensus(spec: TickerSpec, price: number): { rating: Rating; score: number; buy: number; hold: number; sell: number; analysts: number; speculative: boolean } {
  const o = outlookOf(spec);
  const value = Math.max(-0.5, Math.min(0.5, spec.price0 / price - 1)) * 0.1; // cheaper than its usual level is a plus
  const score = o.g - 0.25 * o.spread + value;
  const rating: Rating = score >= 0.11 ? "STRONG BUY" : score >= 0.075 ? "BUY" : score >= 0.04 ? "HOLD" : score >= 0 ? "REDUCE" : "SELL";
  const analysts = 6 + Math.floor(hash32(spec.sym + "an") * 14);
  const buyP = Math.max(0.04, Math.min(0.92, 0.5 + score * 4)), sellP = Math.max(0.04, Math.min(0.9, 0.3 - score * 2.5));
  const buy = Math.round(analysts * buyP), sell = Math.min(analysts - buy, Math.round(analysts * sellP));
  return { rating, score, buy, hold: analysts - buy - sell, sell, analysts, speculative: spec.group === "low" || spec.group === "penny" || spec.group === "crypto" };
}

// ------------------------------------------------------------------------------------------------ float, liquidity and risk
export type FloatClass = { label: string; tone: "mega" | "high" | "mid" | "low" | "penny" | "crypto" | "etf" };
export function floatClass(spec: TickerSpec, floatM: number): FloatClass {
  if (spec.kind === "crypto") return { label: "24/7 crypto supply", tone: "crypto" };
  if (spec.group === "penny") return { label: "Penny stock (sub-10 Beans)", tone: "penny" };
  if (spec.kind === "etf") return { label: "ETF units", tone: "etf" };
  if (floatM < 10) return { label: "LOW FLOAT", tone: "low" };
  if (floatM >= 800) return { label: "Mega-cap / high float", tone: "mega" };
  if (floatM >= 300) return { label: "High float", tone: "high" };
  return { label: "Mid float", tone: "mid" };
}
/** A typical day's swing (one standard deviation) for the ticker, as a fraction: 960 trading minutes for stocks, all 1440 for coins. */
export const dailySwing = (spec: TickerSpec) => spec.vol * Math.sqrt(spec.kind === "crypto" ? 1440 : 960);
export const marketCap = (price: number, floatM: number) => price * floatM * 1e6;
export type RiskLevel = "Low" | "Moderate" | "High" | "Extreme";
export function riskProfile(spec: TickerSpec): { level: RiskLevel; notes: string[] } {
  const notes: string[] = [];
  const s = spec.sym;
  if (spec.group === "blue") notes.push("Insider selling (Form 4) tends to follow big rallies.");
  if (spec.group === "mid") notes.push("Insider selling and liquidity sweeps can knock it 3-8% in a minute.");
  if (spec.group === "low") notes.push(spec.floatM < 10 ? "Low float: dilution (ATM offerings) after a rally can cut 25-45%." : "Small-cap: thin books and wide spreads. It may sell shares to fund growth (dilution after a rally).");
  if (spec.group === "penny") notes.push(PUMPERS.includes(s) ? "Hype-driven: pump-and-dump crews and dilution hit it hardest." : "Penny-priced: thin books and wide spreads. Small companies raise money by selling shares (dilution after a rally).");
  if (SQUEEZERS.includes(s)) notes.push("Prone to violent short squeezes on a tiny float.");
  if (TRIALISTS.includes(s)) notes.push(s === "SPCEB" ? "Launch day is binary: orbit or fireball." : s === "DRUG" ? "FDA rumours swing it 20-60% either way." : "A clinical-trial readout can double it or halve it.");
  if (spec.kind !== "etf") notes.push("Liquidity sweeps hunt the stops stacked near round levels.");
  if (spec.kind === "stock") notes.push("Tier moves are gradual: sustained earnings and price strength graduate a company; a streak of misses demotes it.");
  if (RUG_RATE[s]) notes.push(RUG_RATE[s] >= 1 / 2000 ? "RUG-PULL HAZARD: the deployer can drain it (-85% to -99%) and halt it." : "A rare rug pull is possible; it would halt the coin.");
  if (spec.kind === "crypto" && PUMPERS.includes(s)) notes.push("Coordinated pumps end in dumps.");
  if (s === "3XBULL" || s === "3XBEAR") notes.push("Three-times leverage decays: a choppy market grinds it down.");
  if (s === "VIXB") notes.push("The fear gauge spikes in crashes and halts, then bleeds back.");
  if (s === "COINB") notes.push("Rides the crypto tape: a coin crash drags it.");
  if (spec.kind === "etf" && !notes.length) notes.push("Tracks its basket: no company-specific events.");
  const swing = dailySwing(spec) + (RUG_RATE[s] ? 0.05 : 0);
  return { level: swing < 0.06 ? "Low" : swing < 0.12 ? "Moderate" : swing < 0.2 ? "High" : "Extreme", notes };
}

// ------------------------------------------------------------------------------------------------ the page's wire types
export type Catalyst = { gm: number; kind: NewsKind; head: string };
/** What the server adds on top: this ticker's logged catalysts and any move that is in progress right now. */
export type GazettePage = { sym: string; cat: Catalyst[]; pending: string | null; halt: number; rugAt: number; tier: Group; arc: TierMove[]; since: number; merit: number; entryP: number };
export const EV_TEXT: Record<string, string> = {
  warn: "Liquidity-sweep warning: stops are stacked nearby and a wick is coming.",
  snap: "A liquidity sweep just wicked through the stops; the snap-back is under way.",
  pump: "A pump is in progress. Dumps follow pumps.",
  dump: "A dump is in progress: the hype crew is selling.",
  squeeze: "A short squeeze is running.",
  fade: "A rally is fading as holders take profits.",
  insider: "Insider selling is pressing the tape.",
  moon: "A ballistic buyout run is under way.",
  drift: "Fresh news is still drifting the price.",
};
/** A whole-number bean amount for the cap/float lines (no decimals past 1,000). */
export const beans = (n: number) => fmtBig(n);

/** The tickers in page order (the front page is the first ticker). */
export const pageSyms = (): string[] => Object.keys(TICKER_BY_SYM);

// ------------------------------------------------------------------------------------------------ upcoming catalysts
export type Upcoming = { kind: "scheduled" | "live" | "watch"; gm?: number; text: string };
/** The next bell for a stock (or null for crypto): which one and when. */
export function nextBell(gm: number): { gm: number; label: string } {
  const m = minuteOfDay(gm), base = gm - m;
  const bells: [number, string][] = [[T_PRE, "Pre-market opens"], [T_OPEN, "Opening bell"], [T_CLOSE, "Closing bell"], [T_AFTER_END, "After-hours ends"]];
  for (const [t, label] of bells) if (t > m) return { gm: base + t, label };
  return { gm: base + DAY_MIN + T_PRE, label: "Pre-market opens" };
}
/**
 * What is coming for a ticker: its scheduled report, anything under way right now, the next bell, and the watch-outs the market's
 * manipulation rules make possible (dilution, squeezes, binary readouts, rug pulls, insider selling). "watch" items are possibilities, not promises.
 */
export function upcomingCatalysts(spec: TickerSpec, price: number, dayChg: number, gm: number, page: { pending: string | null; halt: number } | null): Upcoming[] {
  const out: Upcoming[] = [];
  const nr = nextReport(spec, gm);
  const rk = REPORT_LABEL[reportKind(spec)];
  out.push({ kind: "scheduled", gm: nr.gm, text: `${rk.title} report · ${nr.session}${spec.kind === "etf" ? " (declares the distribution; no price move)" : ""}` });
  if (page?.halt && page.halt > gm) out.push({ kind: "live", gm: page.halt, text: "Trading halt: the ticker resumes when the halt lifts." });
  if (page?.pending && EV_TEXT[page.pending]) out.push({ kind: "live", text: EV_TEXT[page.pending] });
  if (spec.kind !== "crypto") { const b = nextBell(gm); out.push({ kind: "scheduled", gm: b.gm, text: b.label }); }
  const up = price / spec.price0 - 1;
  if ((spec.group === "low" || spec.group === "penny") && up >= 0.15) out.push({ kind: "watch", text: `Dilution watch: ${(up * 100).toFixed(0)}% above its usual level. An at-the-market offering could land (-25% to -45%).` });
  if (SQUEEZERS.includes(spec.sym)) out.push({ kind: "watch", text: "Squeeze watch: tiny float, so shorts can be forced to cover in a rush." });
  if (TRIALISTS.includes(spec.sym)) out.push({ kind: "watch", text: spec.sym === "SPCEB" ? "Launch window: the next attempt could reach orbit or end in a fireball." : spec.sym === "DRUG" ? "FDA window: a rumour could break at any time." : "Trial window: a readout could drop at any time." });
  if (RUG_RATE[spec.sym]) out.push({ kind: "watch", text: RUG_RATE[spec.sym] >= 1 / 2000 ? "Rug-pull watch: the deployer can pull the liquidity without warning." : "A rare rug pull is possible; it would halt the coin for a while." });
  if ((spec.group === "blue" || spec.group === "mid") && dayChg >= 0.02) out.push({ kind: "watch", text: "Insider-selling watch: Form 4 filings tend to follow a rally like this one." });
  if (PUMPERS.includes(spec.sym)) out.push({ kind: "watch", text: "Pump-and-dump watch: the hype crew can strike without warning." });
  if (spec.sym === "VIXB") out.push({ kind: "watch", text: "Any crash, halt or rug pull will spike the fear gauge." });
  return out;
}
