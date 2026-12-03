// Bean Street Exchange (Floor 7): the shared, pure part. Ticker list, the in-game 24-hour clock and market sessions, quotes
// (spread and slippage), a deterministic order-book preview, Black-Scholes option pricing and the wire types.
// Cafe Beans are a fictional play currency: they cannot be bought with money, cashed out or traded outside the cafe.
import type { TipMine, TipPending, TipStats } from "./tipster.ts";
import type { NpcSnap } from "./traderNpcs.ts";
// Nothing in here touches Node or the browser, so the server, the page and the tests all use the very same rules.

// ------------------------------------------------------------------------------------------------ the in-game clock
// Pixel Cafe had no 24-hour clock before the exchange (only a weather mood), so this is it: ONE REAL SECOND IS ONE IN-GAME
// MINUTE, derived from the server's wall clock, so a whole in-game day lasts 24 real minutes and every player sees the
// same time. A 15 minute candle takes 15 real seconds, an hour 60 seconds, and the regular session (09:30-16:00) 6.5 minutes.
export const MS_PER_GAME_MIN = 1000;
export const DAY_MIN = 1440;
/** The absolute in-game minute (counts up forever; minute of the day is `gm % 1440`). */
export const gameMinute = (nowMs: number) => Math.floor(nowMs / MS_PER_GAME_MIN);
export const minuteOfDay = (gm: number) => ((gm % DAY_MIN) + DAY_MIN) % DAY_MIN;
export const dayOf = (gm: number) => Math.floor(gm / DAY_MIN);
/** "09:30" for a minute of the day (or any absolute minute). */
export const clockLabel = (gm: number) => { const m = minuteOfDay(gm); return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
/** Real milliseconds until the in-game minute `gm` begins (never negative). */
export const msUntilGm = (gm: number, nowMs: number) => Math.max(0, gm * MS_PER_GAME_MIN - nowMs);

export const T_PRE = 4 * 60; // 04:00 pre-market opens
export const T_OPEN = 9 * 60 + 30; // 09:30 opening bell
export const T_CLOSE = 16 * 60; // 16:00 closing bell
export const T_AFTER_END = 20 * 60; // 20:00 after-hours end; equities pause until 04:00

export type Session = "pre" | "open" | "after" | "closed" | "crypto";
export const SESSION_LABEL: Record<Session, string> = { pre: "PRE-MARKET", open: "MARKET OPEN", after: "AFTER-HOURS", closed: "OVERNIGHT", crypto: "24/7 CRYPTO" };
/** The session of the equities market at a minute of the day. */
export function equitySession(gm: number): Exclude<Session, "crypto"> {
  const m = minuteOfDay(gm);
  return m >= T_OPEN && m < T_CLOSE ? "open" : m >= T_PRE && m < T_OPEN ? "pre" : m >= T_CLOSE && m < T_AFTER_END ? "after" : "closed";
}
export const sessionOf = (spec: { kind: Kind }, gm: number): Session => (spec.kind === "crypto" ? "crypto" : equitySession(gm));
/** What each session does to the book: how thin it is, how wide the spread and how jumpy the price. */
export const SESSION_FX: Record<Session, { liq: number; spread: number; vol: number }> = {
  pre: { liq: 0.4, spread: 2.5, vol: 0.75 },
  open: { liq: 1, spread: 1, vol: 1 },
  after: { liq: 0.45, spread: 3, vol: 0.85 },
  closed: { liq: 0, spread: 1, vol: 0 },
  crypto: { liq: 0.9, spread: 1, vol: 1 },
};

// ------------------------------------------------------------------------------------------------ the tickers
export type Group = "blue" | "mid" | "etf" | "low" | "penny" | "crypto";
export type Kind = "stock" | "etf" | "crypto";
export const GROUPS: { id: Group; label: string }[] = [
  { id: "blue", label: "Blue Chip" }, { id: "mid", label: "Mid Cap" }, { id: "etf", label: "ETFs" },
  { id: "low", label: "Small Cap / Low Float" }, { id: "penny", label: "Penny" }, { id: "crypto", label: "Crypto" },
];
export type TickerSpec = {
  sym: string; name: string; group: Group; kind: Kind;
  price0: number; // the price it hovers around
  floatM: number; // shares (or coins) in the float, in millions
  vol: number; // standard deviation of one in-game minute's log return
  beta: number; // sensitivity to the whole market
  spreadBps: number; // quoted spread in the main session
  turnover: number; // share of the float that changes hands per in-game minute
  step: number; // option strikes are this fraction of the price apart
  blurb: string;
};
const T = (sym: string, name: string, group: Group, price0: number, floatM: number, vol: number, beta: number, spreadBps: number, turnover: number, step: number, blurb: string, kind: Kind = group === "etf" ? "etf" : group === "crypto" ? "crypto" : "stock"): TickerSpec =>
  ({ sym, name, group, kind, price0, floatM, vol, beta, spreadBps, turnover, step, blurb });
export const TICKERS: TickerSpec[] = [
  T("BEAN", "Pixel Cafe Global", "blue", 1450, 820, 0.0016, 1.0, 4, 0.00012, 0.02, "The cafe itself. Slow, proud, always open for business."),
  T("FRIL", "Yes Frills Holdings", "blue", 980, 640, 0.0017, 0.95, 5, 0.00013, 0.02, "Superstore giant. Everything's a deal, including its dividends."),
  T("NVDAX", "NvidiBean AI Chips", "blue", 1280, 1200, 0.0022, 1.25, 5, 0.00018, 0.025, "Powers every AI barista. Loved, hated, never ignored."),
  T("AAPLB", "AppliBean Tech", "blue", 740, 1500, 0.0015, 0.9, 4, 0.00011, 0.02, "Shiny gadgets, shinier margins."),
  T("AMZNX", "Amabean Logistics", "blue", 660, 1040, 0.0017, 1.0, 4, 0.00012, 0.02, "Your beans arrive tomorrow. Probably."),
  T("BOWL", "StrikeZone Lanes Corp", "mid", 240, 96, 0.0023, 0.9, 10, 0.00035, 0.03, "Strikes, spares and shoe rentals."),
  T("ROST", "Roast & Grind Coffee Co.", "mid", 185, 120, 0.0022, 0.85, 10, 0.00032, 0.03, "Dark roast, darker balance sheet."),
  T("PETS", "Wyvern Pet Care Group", "mid", 310, 88, 0.0024, 0.85, 10, 0.00033, 0.03, "Treats, toys and tiny dragon insurance."),
  T("CRDO", "Cafe Real Estate & Decor", "mid", 420, 64, 0.0023, 0.95, 11, 0.0003, 0.03, "Landlord of the cafe and every beanbag in it."),
  T("GAME", "Arcade Cabinet Systems", "mid", 275, 110, 0.0026, 1.0, 10, 0.00036, 0.03, "Makes the machines you keep feeding."),
  T("CAFE", "Bean 500 Market Index ETF", "etf", 520, 300, 0.0013, 1.0, 6, 0.0002, 0.02, "The whole market in one ticker."),
  T("TECHB", "Cafe Tech & AI ETF", "etf", 460, 210, 0.0019, 1.1, 8, 0.00022, 0.025, "A basket of chips, gadgets and logistics."),
  T("3XBULL", "3x Leveraged Bull ETF", "etf", 190, 150, 0.0038, 3.0, 14, 0.0004, 0.05, "Three times the index. Three times the regret."),
  T("3XBEAR", "3x Leveraged Inverse Crash ETF", "etf", 160, 140, 0.0038, -3.0, 14, 0.0004, 0.05, "Spikes when the market dumps. Bleeds when it doesn't."),
  T("SKCH", "Sketchy Alley Biotech", "low", 48, 4.2, 0.0072, 0.4, 45, 0.0016, 0.08, "Ultra-low float. Short squeezes and dilution are both on the menu."),
  T("WVRN", "Wyvern Genomics", "low", 72, 7.5, 0.0064, 0.4, 40, 0.0014, 0.08, "One clinical trial away from everything or nothing."),
  T("LAVA", "Lava Lamp Robotics", "low", 34, 3.1, 0.0068, 0.5, 45, 0.0016, 0.08, "Makes desktop robots and novelty lighting. A thinly held momentum name."),
  T("PENY", "Penny Bean Mining", "penny", 2.4, 180, 0.0078, 0.2, 110, 0.0012, 0.15, "A small mining company working a modest copper-and-gravel seam. Thinly traded."),
  T("RUMR", "Rumor Mill Media", "penny", 0.85, 320, 0.0088, 0.2, 130, 0.0013, 0.15, "A gossip and entertainment-news publisher. Its stock reacts to every headline it prints."),
  T("CRMB", "Crumb & Dust Holdings", "penny", 0.25, 600, 0.0098, 0.15, 160, 0.0014, 0.18, "A small regional bakery and snack-foods holding company."),
  T("BBTC", "BeanCoin", "crypto", 4200, 21, 0.0030, 0.7, 20, 0.00015, 0.05, "The original bean token. Trades all day and all night."),
  T("BETH", "EtherBean", "crypto", 1150, 120, 0.0034, 0.7, 24, 0.0002, 0.05, "Smart contracts for smarter lattes."),
  T("DOGEB", "ShibaBean", "crypto", 1.6, 90000, 0.0060, 0.45, 60, 0.0004, 0.1, "A meme with a market cap. Beware the pump."),
  T("RUGZ", "RumorSwap DeFi", "crypto", 4.8, 1000, 0.0085, 0.35, 90, 0.0007, 0.12, "Extreme rug-pull hazard. You have been warned."),
  // ---- the second listing wave: 20 more (appended, so every existing ticker keeps its place in the wire arrays)
  T("MSFTB", "MicroBean Corp", "blue", 1120, 1100, 0.0015, 0.95, 4, 0.00011, 0.02, "Software for every spreadsheet of beans."),
  T("GOOGB", "AlphaBean Search", "blue", 940, 1250, 0.0016, 1.0, 4, 0.00012, 0.02, "Knows what you searched for. Sells it back to you."),
  T("TSLAX", "Teslabean Motors", "blue", 820, 900, 0.0031, 1.7, 8, 0.00022, 0.03, "A mega-cap that trades like a meme. Hold on tight."),
  T("JPMB", "J.P. Bean Chase", "blue", 610, 700, 0.0015, 1.0, 5, 0.00012, 0.02, "The Wall Street banking giant. Vaults, loans and long lunches."),
  T("BRKB", "BeanSHIRE Hathaway", "blue", 2850, 420, 0.0012, 0.75, 6, 0.00009, 0.015, "Ultra-expensive, ultra-patient. Loves a dull dividend."),
  T("NKEB", "BeanKicks Athletics", "mid", 215, 130, 0.0023, 0.9, 10, 0.00034, 0.03, "Just do it. Later. After the beans."),
  T("NFLXB", "BeanFlix Streaming", "mid", 390, 95, 0.0026, 1.05, 10, 0.00036, 0.03, "Are you still watching? Yes. The chart is."),
  T("DISB", "Bean Kingdom Parks", "mid", 260, 120, 0.0023, 0.95, 10, 0.00032, 0.03, "The most expensive churro on earth."),
  T("UBERB", "BeanRide Mobility", "mid", 175, 150, 0.0025, 1.05, 10, 0.00035, 0.03, "Surge pricing for everything, including this stock."),
  T("COINB", "BeanBase Exchange", "mid", 340, 70, 0.0032, 1.3, 14, 0.0004, 0.04, "A crypto venue: it rides the volume of every coin."),
  T("FINB", "Wall Street Financials ETF", "etf", 410, 160, 0.0015, 1.0, 7, 0.00022, 0.02, "The banks, the vault and the exchange in one ticker."),
  T("MEME", "Retail Degen Basket ETF", "etf", 145, 120, 0.0034, 1.2, 14, 0.00045, 0.05, "Frogs, dogs and rumours, equal-weighted. Good luck."),
  T("VIXB", "Cafe Panic & Volatility Index", "etf", 95, 90, 0.0036, -2.0, 16, 0.0004, 0.06, "The fear gauge. Spikes hard in crashes and halts, then leaks away."),
  T("QNTB", "Quantum Bean Computing", "low", 56, 5.4, 0.0074, 0.5, 45, 0.0016, 0.08, "Is it up and down at once? Yes. Violent squeezes."),
  T("DRUG", "Sketchy Pharma Labs", "low", 41, 4.8, 0.0071, 0.4, 45, 0.0016, 0.08, "An FDA rumour away from a rocket or a dilution."),
  T("SPCEB", "Orbital Bean Aerospace", "low", 29, 3.6, 0.0078, 0.5, 50, 0.0017, 0.09, "Launch day or explosion day. The float is tiny either way."),
  T("SHDY", "Shady Trenchcoat Holdings", "penny", 1.45, 260, 0.009, 0.2, 120, 0.0012, 0.16, "Nobody knows what it does. The coat is very convincing."),
  T("DUST", "Sawdust & Gravel Mining", "penny", 0.4, 480, 0.01, 0.15, 150, 0.0014, 0.18, "A small aggregates and sawdust-products producer for the building trade."),
  T("SOLB", "SolBean Network", "crypto", 680, 450, 0.0036, 0.8, 22, 0.00018, 0.05, "A fast chain with the occasional nap."),
  T("PEPEB", "PepeBean Frog", "crypto", 0.75, 120000, 0.0075, 0.5, 80, 0.0005, 0.12, "Extreme meme pump and rug volatility. Feels good. Isn't."),
  // ---- the third listing wave: 10 more (appended again, so every earlier ticker keeps its place in the wire arrays)
  T("COSTB", "BeanClub Wholesale", "blue", 890, 440, 0.0013, 0.8, 5, 0.0001, 0.02, "A bulk grocery and retail warehouse club. Members buy the big box of everything."),
  T("PLTRB", "BeanPal Data Systems", "mid", 230, 380, 0.003, 1.35, 12, 0.0004, 0.03, "Analytics and operations software for large organisations."),
  T("BAXB", "BeanEx Freight & Air", "mid", 375, 110, 0.0021, 0.95, 10, 0.00033, 0.03, "Regional and air shipping: parcels, pallets and next-day freight."),
  T("UTLB", "Metro Grid & Power Co.", "mid", 155, 280, 0.0011, 0.45, 8, 0.00022, 0.02, "A regulated utility: steady power-grid infrastructure and a dependable dividend."),
  T("HLTHB", "Harborview Medical Supply", "mid", 195, 140, 0.0019, 0.8, 10, 0.00032, 0.03, "Supplies hospitals and clinics with everything from gloves to gurneys."),
  T("FARMX", "Prairie Grain & Harvest", "low", 18.5, 55, 0.003, 0.6, 28, 0.0007, 0.06, "An agricultural commodity producer: wheat, corn and the weather."),
  T("BRWRY", "Copper Kettle Brewing", "low", 11.2, 38, 0.0033, 0.7, 30, 0.0008, 0.06, "A craft beverage maker with a taproom and a growing list of stockists."),
  T("TRCKL", "Northline Trucking Co.", "penny", 4.6, 160, 0.0042, 0.8, 70, 0.0008, 0.1, "A short-haul freight carrier running regional routes."),
  T("CLAYM", "RedClay Brick & Tile", "penny", 1.15, 240, 0.0045, 0.7, 90, 0.0009, 0.12, "Basic building materials: bricks, tiles and pavers."),
  T("LINKB", "ChainBean Oracle", "crypto", 245, 90, 0.0033, 0.75, 22, 0.00017, 0.05, "A 24/7 network data token: it feeds real-world prices to smart contracts."),
];
export const TICKER_BY_SYM: Record<string, TickerSpec> = Object.fromEntries(TICKERS.map((t) => [t.sym, t]));
export const TICKER_INDEX: Record<string, number> = Object.fromEntries(TICKERS.map((t, i) => [t.sym, i]));
export const isSym = (v: unknown): v is string => typeof v === "string" && Object.hasOwn(TICKER_BY_SYM, v);
/** Weights of the Bean 500 index (the ten stocks). */
export const INDEX_WEIGHTS: Record<string, number> = { BEAN: 0.16, FRIL: 0.12, NVDAX: 0.16, AAPLB: 0.12, AMZNX: 0.1, BOWL: 0.05, ROST: 0.06, PETS: 0.07, CRDO: 0.08, GAME: 0.08 };
/** The tech basket the Cafe Tech & AI ETF tracks. */
export const TECH_WEIGHTS: Record<string, number> = { NVDAX: 0.4, AAPLB: 0.3, AMZNX: 0.2, GAME: 0.1 };
/** The financials basket the Wall Street Financials ETF tracks (COINB is a crypto venue but trades like a financial). */
export const FIN_WEIGHTS: Record<string, number> = { JPMB: 0.45, BRKB: 0.35, COINB: 0.2 };
/** The retail degen basket: frogs, dogs, rumours and trenchcoats. Crypto members keep trading when the equities sleep. */
export const MEME_WEIGHTS: Record<string, number> = { PEPEB: 0.3, DOGEB: 0.25, RUMR: 0.2, SHDY: 0.15, CRMB: 0.1 };
/** ETFs that follow a basket of their own instead of the index. */
export const ETF_BASKETS: Record<string, Record<string, number>> = { TECHB: TECH_WEIGHTS, FINB: FIN_WEIGHTS, MEME: MEME_WEIGHTS };
/** Leverage of each ETF against the index (basket ETFs follow their basket instead). VIXB is the fear gauge: it moves against the index. */
export const ETF_LEVERAGE: Record<string, number> = { CAFE: 1, "3XBULL": 3, "3XBEAR": -3, VIXB: -4 };

// ------------------------------------------------------------------------------------------------ rules
export const EX = {
  MIN_QTY: 1,
  OPT_MARKUP: 1.06, // the house sells options 6% over fair value...
  OPT_MARKDOWN: 0.94, // ...and buys them back 6% under
  OPT_VOL_BOOST: 1.2, // option pricing assumes fatter tails than the quiet minutes
  BREAKER_DROP: 0.15, // a fall of 15% inside the window halts the ticker
  BREAKER_WINDOW: 10, // in-game minutes (= seconds)
  BREAKER_HALT: 20, // in-game minutes of halt
  SHORT_LIQUIDATE: 1.9, // a short is closed out when covering costs 1.9x what was escrowed
  NEWS_KEEP: 80,
  CANDLES_KEEP: 160,
  CATALYSTS_KEEP: 16, // per ticker, for the Gazette's "Past catalysts"
  DAYS_KEEP: 30,
  CANDLE_MIN: 15,
} as const;

/** Candle intervals offered by the terminal, in in-game minutes. */
export const INTERVALS = [{ id: "15m", min: 15 }, { id: "1h", min: 60 }, { id: "2h", min: 120 }, { id: "1D", min: 1440 }] as const;
export type IntervalId = (typeof INTERVALS)[number]["id"];

/** Option expiries in in-game minutes (a real second each): 30m is 30 seconds, 3h is 3 minutes. "close" runs to the next closing bell. */
export const EXPIRIES = [{ id: "30m", min: 30 }, { id: "1h", min: 60 }, { id: "2h", min: 120 }, { id: "3h", min: 180 }, { id: "close", min: 0 }] as const;
export type ExpiryId = (typeof EXPIRIES)[number]["id"];
export const isExpiry = (v: unknown): v is ExpiryId => EXPIRIES.some((e) => e.id === v);
/** Strike offsets in steps from the current price: negative are below it. */
export const STRIKE_OFFSETS = [-3, -2, -1, 0, 1, 2, 3] as const;

/** The minutes an expiry id lasts for this ticker starting at `gm`. "close" is the next 16:00 bell (equities) or midnight (crypto), at least 5 minutes away. */
export function expiryMinutes(id: ExpiryId, spec: { kind: Kind }, gm: number): number {
  const e = EXPIRIES.find((x) => x.id === id)!;
  if (e.min > 0) return e.min;
  const m = minuteOfDay(gm), target = spec.kind === "crypto" ? DAY_MIN : T_CLOSE;
  let d = target - m;
  if (d < 5) d += DAY_MIN;
  return d;
}

// ------------------------------------------------------------------------------------------------ quotes
export const priceDigits = (p: number) => (p < 1 ? 3 : 2);
export const fmtPrice = (p: number) => p.toLocaleString("en-US", { minimumFractionDigits: priceDigits(p), maximumFractionDigits: priceDigits(p) });
export function fmtBig(n: number): string {
  const a = Math.abs(n);
  const s = a >= 1e12 ? `${(a / 1e12).toFixed(2)}T` : a >= 1e9 ? `${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(2)}M` : a >= 1e4 ? `${(a / 1e3).toFixed(1)}K` : Math.round(a).toLocaleString("en-US");
  return n < 0 ? `-${s}` : s;
}
export const roundPrice = (p: number) => Math.max(0.01, Math.round(p * 10000) / 10000);

export type Quote = { bid: number; ask: number; spreadBps: number; liqBeans: number; tradable: boolean };
/** Spread (wider when thin), and how many beans of orders the book swallows before the price slips. */
export function quoteFor(spec: TickerSpec, price: number, session: Session, floatM = spec.floatM): Quote {
  const fx = SESSION_FX[session];
  const spreadBps = spec.spreadBps * fx.spread;
  const half = spreadBps / 2e4;
  const liqBeans = Math.max(1, floatM * 1e6 * spec.turnover * 30 * fx.liq * price);
  return { bid: roundPrice(price * (1 - half)), ask: roundPrice(price * (1 + half)), spreadBps, liqBeans, tradable: fx.liq > 0 };
}
/**
 * The fraction a fill of `notional` beans is worse than the touch, and how far the order moves the price. Nothing is capped:
 * slippage grows in step with the order's size against the book, so a huge order simply pays a huge price for its size.
 * (The impact is always smaller than the slippage, so a round trip always loses.)
 */
export function slippage(spreadBps: number, notional: number, liqBeans: number) {
  const half = spreadBps / 2e4;
  const size = Math.max(0, notional) / Math.max(1, liqBeans); // how many "books" the order is
  const slip = half * (1 + size) + 0.05 * size; // the spread, plus about 5% for every book you try to move
  return { fill: slip, impact: slip * 0.4 };
}
/** The price an order of `up` (buy/cover) or down (sell/short) fills at after slippage: it can climb without limit but never reaches zero or goes negative. */
export const fillPrice = (price: number, fill: number, up: boolean) => (up ? price * (1 + fill) : price / (1 + fill));
/** The price after an order's impact, kept on the same footing as `fillPrice`. */
export const impactPrice = (price: number, impact: number, up: boolean) => fillPrice(price, impact, up);
/** A quantity the exchange can do arithmetic on exactly: a whole number, at least one, and a safe integer (so NaN, Infinity and 1e300 never reach a position or data.json). */
export const isQty = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= EX.MIN_QTY;

export type BookLevel = { price: number; size: number };
const hash = (n: number) => { let x = (n | 0) ^ 0x9e3779b9; x = Math.imul(x ^ (x >>> 16), 0x85ebca6b); x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };
/** An 8-level depth-of-book picture around the price. It is only a preview (the real fill uses the quote), but it is the same for everyone. */
export function bookFor(spec: TickerSpec, price: number, session: Session, gm: number, floatM = spec.floatM): { bids: BookLevel[]; asks: BookLevel[] } {
  const q = quoteFor(spec, price, session, floatM);
  const stepFrac = Math.max(q.spreadBps / 2e4, 0.0004);
  const base = Math.max(1, floatM * 1e6 * spec.turnover * 4 * SESSION_FX[session].liq);
  const seed = (spec.sym.charCodeAt(0) * 131 + spec.sym.length * 7 + gm) | 0;
  const bids: BookLevel[] = [], asks: BookLevel[] = [];
  for (let i = 0; i < 8; i++) {
    bids.push({ price: roundPrice(q.bid * (1 - stepFrac * i * 0.8)), size: Math.max(1, Math.round(base * (0.35 + hash(seed + i * 17)) * (1 + i * 0.25))) });
    asks.push({ price: roundPrice(q.ask * (1 + stepFrac * i * 0.8)), size: Math.max(1, Math.round(base * (0.35 + hash(seed + 400 + i * 17)) * (1 + i * 0.25))) });
  }
  return { bids, asks };
}

// ------------------------------------------------------------------------------------------------ options
/** Shares in one contract: sized so that a contract is worth a few hundred beans at least (1 for the expensive tickers). */
export const contractSize = (spec: TickerSpec) => Math.max(1, Math.min(1000, Math.round(300 / spec.price0)));
const erf = (x: number) => { const s = Math.sign(x), a = Math.abs(x), t = 1 / (1 + 0.3275911 * a); return s * (1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a)); };
const cdf = (x: number) => 0.5 * (1 + erf(x / Math.SQRT2));
/** Black-Scholes (no rates) per share: `sig` is the standard deviation of the log return until expiry. */
export function bsPrice(S: number, K: number, sig: number, call: boolean): number {
  if (!(S > 0) || !(K > 0)) return 0;
  if (sig < 1e-9) return call ? Math.max(0, S - K) : Math.max(0, K - S);
  const d1 = (Math.log(S / K) + (sig * sig) / 2) / sig, d2 = d1 - sig;
  return call ? S * cdf(d1) - K * cdf(d2) : K * cdf(-d2) - S * cdf(-d1);
}
/** How many minutes between two absolute minutes the ticker can actually trade (equities sleep overnight, crypto never does). */
export function tradableMinutes(spec: { kind: Kind }, from: number, to: number): number {
  if (to <= from) return 0;
  if (spec.kind === "crypto") return to - from;
  let n = 0;
  for (let d = dayOf(from); d <= dayOf(to); d++) {
    const a = Math.max(from, d * DAY_MIN + T_PRE), b = Math.min(to, d * DAY_MIN + T_AFTER_END);
    if (b > a) n += b - a;
  }
  return n;
}
/** The fair value of one contract's worth of shares (per share) for `remaining` minutes. */
export function optionFair(spec: TickerSpec, S: number, K: number, call: boolean, gm: number, expiryGm: number): number {
  const tm = tradableMinutes(spec, gm, expiryGm);
  const sig = spec.vol * EX.OPT_VOL_BOOST * Math.sqrt(Math.max(0, tm));
  return bsPrice(S, K, sig, call);
}
export const strikeFor = (spec: TickerSpec, price: number, k: number) => roundPrice(Math.max(spec.price0 * 0.001, price * (1 + k * spec.step)));
export type Moneyness = "ITM" | "ATM" | "OTM";
export const moneyness = (call: boolean, S: number, K: number, k?: number): Moneyness => (k === 0 || Math.abs(S / K - 1) < 0.0005 ? "ATM" : (call ? S > K : S < K) ? "ITM" : "OTM");
/** What a contract pays at expiry (per contract, whole beans). */
export const intrinsic = (call: boolean, S: number, K: number, size: number) => Math.floor((call ? Math.max(0, S - K) : Math.max(0, K - S)) * size);
/** The price of buying `qty` contracts: always at least one bean per contract. */
export const optionCost = (fairPerShare: number, size: number, qty: number) => Math.max(qty, Math.ceil(fairPerShare * size * qty * EX.OPT_MARKUP));
export const optionBid = (fairPerShare: number, size: number, qty: number) => Math.floor(fairPerShare * size * qty * EX.OPT_MARKDOWN);

// ------------------------------------------------------------------------------------------------ wire types
/** [start minute, open, high, low, close, volume] */
export type Candle = [number, number, number, number, number, number];
export type NewsKind = "earnings" | "insider" | "dilution" | "sweep" | "pump" | "dump" | "rug" | "breaker" | "squeeze" | "trial" | "macro" | "bell" | "halt" | "buyout" | "tier";
export type NewsItem = { id: string; gm: number; kind: NewsKind; sym?: string; head: string; body?: string; breaking: boolean };
export type Mood = "calm" | "bull" | "bear" | "panic" | "sleep";
export type Breaker = { sym: string | "MARKET"; until: number; drop: number; rug?: boolean } | null;
export type Position = { sym: string; side: "long" | "short"; qty: number; cost: number; stop: number | null; opened: number };
export type OptionLot = { id: string; sym: string; call: boolean; strike: number; qty: number; size: number; paid: number; expiry: number; opened: number };
export type SettledOption = { id: string; sym: string; call: boolean; strike: number; qty: number; paid: number; payout: number; at: number; how: "expired" | "sold" };
export type Account = { pos: Position[]; opts: OptionLot[]; realized: number; trades: number; history: SettledOption[] };
/** Everything the terminal needs when it opens (the big one-time message). */
export type ExView = {
  now: number; gm: number;
  prices: number[]; halts: number[]; day: number[]; vol: number[]; floats: number[];
  tiers: Group[]; // each ticker's current tier (stocks graduate and get demoted over time)
  candles: Candle[][]; // 15m candles per ticker (the last one is still forming)
  days: Candle[][]; // daily candles per ticker
  idx: number; idxChg: number; mood: Mood; breaker: Breaker;
  news: NewsItem[];
  /** The live-trading NPCs' books (empty when the server runs without them). */
  npcs?: NpcSnap[];
  account: Account;
  beans: number;
  tip: TipStats; // the Leaked Tipster's Burn Count and Lucky Hits, server-wide
  mine: TipMine; // and your own
  tips: TipPending[]; // tips you paid for that haven't paid off (or burned you) yet
};
/** Sent every in-game minute while the terminal or the exchange floor is open. */
export type ExTick = { now: number; gm: number; prices: number[]; halts: number[]; day: number[]; vol: number[]; floats: number[]; tiers: Group[]; cur: Candle[]; idx: number; idxChg: number; mood: Mood; breaker: Breaker; tip: TipStats };
export type ExAlert = { kind: "bell-open" | "bell-close" | "pre" | "after-end" | "breaker" | "rug" | "bull" | "halt-end"; text: string; sym?: string; gm: number };
export type OrderSide = "buy" | "sell" | "short" | "cover";
export type ExNote = { kind: "stop" | "liquidated" | "option" | "info" | "tip"; text: string; beans: number; /** a tip paid off or burned you: the new tallies */ mine?: TipMine; tip?: TipStats; hit?: boolean };

// ------------------------------------------------------------------------------------------------ charts
/** Merge 15-minute candles into bigger ones (1h, 2h, 1D): buckets are aligned to the in-game clock. */
export function aggregateCandles(list: Candle[], min: number): Candle[] {
  if (min <= EX.CANDLE_MIN) return list;
  const out: Candle[] = [];
  for (const c of list) {
    const b = c[0] - (((c[0] % min) + min) % min);
    const last = out[out.length - 1];
    if (last && last[0] === b) { last[2] = Math.max(last[2], c[2]); last[3] = Math.min(last[3], c[3]); last[4] = c[4]; last[5] += c[5]; }
    else out.push([b, c[1], c[2], c[3], c[4], c[5]]);
  }
  return out;
}
/** Shares-weighted day range (high, low) from today's 15m candles. */
export function dayRange(list: Candle[], gm: number): { hi: number; lo: number; open: number } | null {
  const d0 = Math.floor(gm / DAY_MIN) * DAY_MIN;
  const today = list.filter((c) => c[0] >= d0);
  if (!today.length) return null;
  return { hi: Math.max(...today.map((c) => c[2])), lo: Math.min(...today.map((c) => c[3])), open: today[0][1] };
}
