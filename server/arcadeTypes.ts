// Small shared types for the Floor 2 game engines (crash, roulette, blackjack, solo games).
import type { Wallets } from "./wallet.ts";

/** A connected player as the engines see them. */
export type Who = { sockId: string; clientId: string; name: string };

import type { Venue } from "../src/shared/flash.ts";

export type EngineCtx = {
  now: () => number;
  rng: () => number; // 0..1
  wallets: Wallets;
  /** A wallet changed (bet taken, win paid): the room tells that player their new balance. */
  touch: (clientId: string) => void;
  /** Happy Hour: extra beans a winning payout earns at this venue right now (0 most of the time). */
  bonus?: (venue: Venue, profit: number) => number;
  /** The adrenaline serum: a winning payout may be doubled (stake, so a push is never doubled). Returns the payout to credit. */
  boost?: (clientId: string, win: number, stake: number) => number;
};

export type Fail = { ok: false; reason: string };
export const fail = (reason: string): Fail => ({ ok: false, reason });
