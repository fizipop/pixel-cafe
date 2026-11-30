// Pure rules for AFK / multi-entry auto-play (Plinko multi-drop + Auto-Drop, Slots / Huff Auto-Spin + Turbo, the Big
// Prize Wheel's multi-spin + auto-spin). Every payout is still rolled and credited by the server: this file only decides
// what a batch may be, when an auto run must stop, how fast things animate and which announcer lines may fire.
// All stakes are fictional Cafe Beans.
import type { AnnounceLine } from "../lib/announcer.ts";

/** Balls per Plinko drop. */
export const PLINKO_BATCHES = [1, 5, 10, 25] as const;
export type PlinkoBatch = (typeof PLINKO_BATCHES)[number];
export const isPlinkoBatch = (n: unknown): n is PlinkoBatch => PLINKO_BATCHES.includes(n as PlinkoBatch);

/** Plinko Auto-Drop: how many batches to drop. 0 means "until stopped". */
export const PLINKO_AUTO = [10, 25, 50, 0] as const;
/** Slot Auto-Spin counts. */
export const SLOT_AUTO = [10, 25, 50, 100] as const;
/** Wheel multi-spin sizes (also the auto-spin batch size). */
export const WHEEL_MULTI = [1, 5, 10] as const;
export type WheelMulti = (typeof WHEEL_MULTI)[number];
export const isWheelMulti = (n: unknown): n is WheelMulti => WHEEL_MULTI.includes(n as WheelMulti);
/** Wheel auto-spin: how many multi-spin rounds to play. 0 = until stopped. */
export const WHEEL_AUTO = [10, 25, 50, 0] as const;

/** A single result at or above this multiplier is a "Big Win": it stops an auto run and may be announced. */
export const BIG_WIN_MULT = 10;

/** Gap between two balls of one multi-drop (ms): a little irregular so the cascade looks natural. */
export const DROP_STAGGER_MIN = 120;
export const DROP_STAGGER_MAX = 180;

/** Start offsets (ms after the first ball) for `count` staggered balls, 120-180ms apart. `rng` is 0..1. */
export function dropOffsets(count: number, rng: () => number = Math.random): number[] {
  const out: number[] = [];
  let t = 0;
  for (let i = 0; i < count; i++) {
    out.push(t);
    t += DROP_STAGGER_MIN + Math.floor(rng() * (DROP_STAGGER_MAX - DROP_STAGGER_MIN + 1));
  }
  return out;
}

/** Turbo makes animations about 2.5x faster (reel stops, wheel spin, ball hops). */
export const TURBO_FACTOR = 0.4;
export const speed = (ms: number, turbo: boolean) => (turbo ? Math.max(40, Math.round(ms * TURBO_FACTOR)) : ms);

export type AutoStopReason = "count" | "bonus" | "bigwin" | "jackpot" | "funds" | "manual";

/** What one finished round (one spin, one drop batch, one wheel round) amounted to. */
export type RoundSummary = {
  stake: number; // total beans staked this round
  win: number; // total beans paid back
  bestMult: number; // best single multiplier in the round
  jackpot?: boolean;
  bonus?: boolean; // a bonus / free-spins round was triggered
};

export const STOP_TEXT: Record<AutoStopReason, string> = {
  count: "Auto-play finished.",
  bonus: "Auto-play stopped: bonus round!",
  bigwin: "Auto-play stopped: big win!",
  jackpot: "Auto-play stopped: JACKPOT!",
  funds: "Auto-play stopped: not enough Cafe Beans.",
  manual: "Auto-play stopped.",
};

/**
 * One auto-play run. `total` is the number of rounds (Infinity for "until stopped"). Call `record()` after each round:
 * it returns why the run must stop now, or null to keep going. Guardrails, in priority order: jackpot, bonus trigger,
 * big win, not enough beans for the next round, finished count. (`stop()` is the manual Stop button.)
 */
export class AutoRun {
  total: number;
  done = 0;
  net = 0;
  active = true;
  reason: AutoStopReason | null = null;

  constructor(total: number) {
    this.total = total > 0 ? total : Infinity;
  }

  get remaining() { return this.total === Infinity ? Infinity : this.total - this.done; }

  record(r: RoundSummary, balanceAfter: number, nextStake: number): AutoStopReason | null {
    if (!this.active) return this.reason;
    this.done++;
    this.net += r.win - r.stake;
    const why: AutoStopReason | null =
      r.jackpot ? "jackpot"
      : r.bonus ? "bonus"
      : r.bestMult >= BIG_WIN_MULT ? "bigwin"
      : balanceAfter < nextStake ? "funds"
      : this.remaining <= 0 ? "count"
      : null;
    if (why) this.finish(why);
    return why;
  }

  stop(why: AutoStopReason = "manual") { if (this.active) this.finish(why); }
  private finish(why: AutoStopReason) { this.active = false; this.reason = why; }
}

/** While an auto run is going, the PA announcer only speaks for these (big hits, bonus rounds, jackpots). */
const AUTO_ALLOWED = new Set<AnnounceLine>(["JACKPOT!", "BIG WIN!", "BONUS!", "HUFF AND PUFF BONUS!", "LOTTERY WINNER!", "NEW RECORD!"]);
export const allowAnnounce = (line: AnnounceLine, auto: boolean) => !auto || AUTO_ALLOWED.has(line);

/** Wrap an announce function so auto-play only lets the big lines through. `isAuto` is read at call time. */
export function throttledAnnounce(announce: (l: AnnounceLine) => void, isAuto: () => boolean): (l: AnnounceLine) => void {
  return (line) => { if (allowAnnounce(line, isAuto())) announce(line); };
}

/** Stake a round of `count` entries costs. */
export const batchStake = (bet: number, count: number) => bet * count;
