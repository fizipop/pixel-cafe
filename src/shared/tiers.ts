// Graduation and demotion: how a company's tier (Penny, Small Cap / Low Float, Mid Cap, Blue Chip) changes over time. The pure rules live
// here so the server's engine, the Gazette and the tests share them. Stocks move ONE rung at a time, and almost always over several
// in-game days: a daily review of sustained momentum (earnings streaks, catalyst outcomes, price durability, share-count shifts). A small
// set of business-driven names can occasionally re-rate in the middle of a day on a major catalyst. Nothing here is real finance.
import type { Group, TickerSpec } from "./exchange.ts";

export const LADDER: Group[] = ["penny", "low", "mid", "blue"];
export const isLadder = (s: { kind: TickerSpec["kind"] }) => s.kind === "stock";
export const rankOf = (g: Group) => LADDER.indexOf(g);
export const TIER_LABEL: Record<Group, string> = { penny: "Penny", low: "Small Cap / Low Float", mid: "Mid Cap", blue: "Blue Chip", etf: "ETF", crypto: "Crypto" };
export const TIER_SHORT: Record<Group, string> = { penny: "PENNY", low: "SMALL CAP", mid: "MID CAP", blue: "BLUE CHIP", etf: "ETF", crypto: "CRYPTO" };

/** What a tier typically looks like: the book, the spread and how jumpy it is. A ticker's own numbers scale by (its tier) / (its home tier). */
export const TIER_PROFILE: Record<"penny" | "low" | "mid" | "blue", { vol: number; spreadBps: number; turnover: number; beta: number }> = {
  blue: { vol: 0.0016, spreadBps: 5, turnover: 0.00012, beta: 1.0 },
  mid: { vol: 0.0023, spreadBps: 10, turnover: 0.00034, beta: 0.95 },
  low: { vol: 0.0070, spreadBps: 45, turnover: 0.0016, beta: 0.45 },
  penny: { vol: 0.0090, spreadBps: 120, turnover: 0.0013, beta: 0.2 },
};

const memo = new Map<string, TickerSpec>();
/** The ticker as it trades in its CURRENT tier: volatility, spread, turnover and beta move with the tier (the spec itself when it is at home). */
export function effective(spec: TickerSpec, tier: Group | undefined): TickerSpec {
  if (!tier || tier === spec.group || !isLadder(spec) || !(tier in TIER_PROFILE) || !(spec.group in TIER_PROFILE)) return spec;
  const key = `${spec.sym}:${tier}`, hit = memo.get(key);
  if (hit) return hit;
  const to = TIER_PROFILE[tier as keyof typeof TIER_PROFILE], from = TIER_PROFILE[spec.group as keyof typeof TIER_PROFILE];
  const e: TickerSpec = {
    ...spec, group: tier, vol: spec.vol * (to.vol / from.vol), spreadBps: spec.spreadBps * (to.spreadBps / from.spreadBps),
    turnover: spec.turnover * (to.turnover / from.turnover), beta: spec.beta * (to.beta / from.beta),
  };
  memo.set(key, e);
  return e;
}

/** The rules of the review. */
export const TIER = {
  PROMOTE_MERIT: 3, // sustained momentum needed to move up (and the mirror image to move down)
  DEMOTE_MERIT: -3,
  MIN_DAYS: 3, // at least this many in-game days in the current tier before a normal move (so never overnight)
  UP_PRICE: 1.25, // price durability: the stock must also trade 25% above where it entered the tier...
  DOWN_PRICE: 0.75, // ...or 25% below it to be demoted
  DECAY: 0.85, // yesterday's momentum fades 15% a day, so one good day is never enough
  UP_FLOAT: 1.3, // a graduate gets wider institutional ownership: the float grows
  DOWN_FLOAT: 1.15, // a demoted company raises money: the share count grows
  FLASH_P: 0.3, // chance a qualifying major catalyst re-rates an intraday-eligible name on the spot
  FLASH_COOLDOWN_DAYS: 3,
  FLASH_UP_MIN: 0.4, // the catalyst must be at least this big (a 40% jump)...
  FLASH_DOWN_MIN: 0.35, // ...or this big (a 35% drop)
  FLASH_MERIT: 1, // and the company must already have momentum that way
  HISTORY: 8,
} as const;
/** Business-driven names that can occasionally re-rate in a single day: trial runners, launch / hardware plays and momentum businesses. */
export const INTRADAY = ["WVRN", "SKCH", "DRUG", "SPCEB", "LAVA", "QNTB", "TSLAX", "PLTRB"];
/** How much each outcome adds to a company's momentum. */
export const MERIT = { beat: 0.8, miss: -0.8, trialGood: 1.2, trialBad: -1.2, dilution: -0.5, insider: -0.15, squeeze: 0.3, buyout: 1.5, dump: -0.6 } as const;

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
/** One day's momentum from price action: yesterday's change, how durable the gain since entering the tier is, and any heavy dilution. */
export function dailyMerit(logSinceLast: number, logSinceEntry: number, floatRatio: number): number {
  return clamp(logSinceLast * 6, -1, 1) + 0.5 * clamp(logSinceEntry * 2, -1, 1) - (floatRatio > 1.5 ? 0.3 : 0);
}
export type Verdict = "up" | "down" | null;
/** The daily review: promote, demote or leave alone. Needs momentum, enough days, and a price that has held up. */
export function reviewVerdict(tier: Group, merit: number, price: number, entryPrice: number, days: number): Verdict {
  const r = rankOf(tier);
  if (r < 0 || days < TIER.MIN_DAYS) return null;
  if (r < LADDER.length - 1 && merit >= TIER.PROMOTE_MERIT && price >= entryPrice * TIER.UP_PRICE) return "up";
  if (r > 0 && merit <= TIER.DEMOTE_MERIT && price <= entryPrice * TIER.DOWN_PRICE) return "down";
  return null;
}
export const stepTier = (tier: Group, dir: "up" | "down"): Group => LADDER[clamp(rankOf(tier) + (dir === "up" ? 1 : -1), 0, LADDER.length - 1)];

export type TierMove = { gm: number; from: Group; to: Group; how: "multi-day" | "intraday"; why: string };
/** A wire word for a move. */
export const moveWord = (from: Group, to: Group) => (rankOf(to) > rankOf(from) ? "GRADUATES" : "DEMOTED");
