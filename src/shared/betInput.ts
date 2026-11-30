// How a bet number box behaves while you type (pure, so it is unit-tested). The old box clamped on every keystroke, so clearing
// it to type a new number snapped to the minimum and your next digits landed after a stuck leading 5. Now the box may be EMPTY
// while you type; the bet is only validated when you leave the box or press a button.
import { BEANS_MAX, MIN_BET } from "./arcade.ts";

const MAX_DIGITS = String(BEANS_MAX).length;

/** What the box may show: digits only, no leading zeros, at most as many digits as the biggest possible balance. "" is allowed. */
export function sanitizeBetText(raw: string): string {
  const digits = raw.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, MAX_DIGITS);
  return digits;
}

/** The bet this text stands for right now, or null while it is empty or zero (nothing to bet yet). */
export function betFromText(text: string): number | null {
  if (!text) return null;
  const n = Number(text);
  return Number.isSafeInteger(n) && n >= MIN_BET ? Math.min(n, BEANS_MAX) : null;
}

/**
 * Settle the box when you leave it: an empty or zero box goes back to the last good bet; a number above your balance comes
 * down to your balance (if you have any); nothing ever goes below the minimum or above the global ceiling.
 */
export function commitBet(text: string, last: number, balance: number): number {
  const typed = betFromText(text);
  let v = typed ?? Math.max(MIN_BET, Math.min(last, BEANS_MAX));
  if (balance >= MIN_BET && v > balance) v = balance;
  return Math.max(MIN_BET, Math.min(v, BEANS_MAX));
}

/** The quick-bet chips: fixed amounts, half of the current bet, and everything you have. */
export const QUICK_CHIPS: { label: string; amount: number }[] = [
  { label: "10", amount: 10 }, { label: "50", amount: 50 }, { label: "100", amount: 100 }, { label: "500", amount: 500 }, { label: "1K", amount: 1000 }, { label: "5K", amount: 5000 },
];
export const halfBet = (bet: number) => Math.max(MIN_BET, Math.floor(bet / 2));
export const maxBet = (balance: number) => Math.max(MIN_BET, Math.min(Math.floor(balance), BEANS_MAX));

/** "50000", "50k", "2.5m": a test-command amount as a whole number of beans, or null if it is not one. */
export function parseBeanAmount(raw: string): number | null {
  const m = /^(\d+(?:\.\d+)?)([kKmM]?)$/.exec(raw.trim());
  if (!m) return null;
  const n = Math.floor(Number(m[1]) * (m[2] ? (m[2].toLowerCase() === "k" ? 1_000 : 1_000_000) : 1));
  return Number.isFinite(n) ? n : null;
}
