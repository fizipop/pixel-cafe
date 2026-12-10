// The Bowling Alley on the server: six lanes, one bowler per lane. Renting a lane costs Cafe Beans (a fictional play currency); the server
// rolls every ball (the aim and power the player chose, plus the dice), scores the frames, pays out strikes, spares and the finished game,
// and tells everyone on Floor 2 how each lane stands. Nothing here is ever bought with real money, cashed out or traded.
import { ALL_PINS, LANES, REWARD, STAKE, callout, gameBonus, isSplit, nextBall, popcount, rollBall, scoreGame, type BowlCallout, type BowlResultMsg, type BowlStateMsg, type LaneView } from "../src/shared/bowling.ts";
import { BEANS_MAX } from "../src/shared/arcade.ts";
import { fail, type EngineCtx, type Fail, type Who } from "./arcadeTypes.ts";

export type { LaneView };
export type BowlHost = { lanes: (lanes: LaneView[]) => void; callout: (c: BowlCallout) => void };
type Game = { who: Who; lane: number; rolls: number[]; mask: number; seq: number; last: number; doneAt: number | null; lastRoll: LaneView["roll"] };

export type BowlResult = { ok: true } & BowlResultMsg;
export type BowlState = { ok: true } & BowlStateMsg;

const IDLE_MS = 150_000; // a lane left alone this long is given up
const DONE_MS = 12_000; // a finished game's scoreboard stays up this long

export class Bowling {
  private ctx: EngineCtx;
  private host: BowlHost;
  private games: (Game | null)[] = Array.from({ length: LANES }, () => null);
  private roller: typeof rollBall;
  /** `roller` is the ball physics (tests may swap in a scripted one, for instance to bowl a perfect game). */
  constructor(ctx: EngineCtx, host: BowlHost, roller: typeof rollBall = rollBall) { this.ctx = ctx; this.host = host; this.roller = roller; }

  private find(clientId: string) { return this.games.find((g) => g && g.who.clientId === clientId) ?? null; }
  view(): LaneView[] {
    return this.games.map((g, lane) => {
      if (!g) return { lane, bowler: null, frame: 0, ball: 0, standing: ALL_PINS, total: 0, done: false, seq: 0, roll: null };
      const n = nextBall(g.rolls);
      return { lane, bowler: g.who.name, frame: Math.min(10, n.frame), ball: n.ball, standing: g.mask, total: scoreGame(g.rolls).total, done: n.done, seq: g.seq, roll: g.lastRoll };
    });
  }
  private push() { this.host.lanes(this.view()); }

  state(w: Who): BowlState {
    const g = this.find(w.clientId);
    const mine = g ? { lane: g.lane, standing: g.mask, frames: scoreGame(g.rolls).frames, total: scoreGame(g.rolls).total, next: nextBall(g.rolls) } : null;
    return { ok: true, lanes: this.view(), mine, stake: STAKE };
  }

  /** Rent a lane for a ten-frame game. Asking for the lane you are already on just brings your game back (no second charge). */
  start(w: Who, lane: unknown): BowlState | Fail {
    if (typeof lane !== "number" || !Number.isInteger(lane) || lane < 0 || lane >= LANES) return fail("Pick a lane from 1 to 6.");
    const mine = this.find(w.clientId);
    if (mine) return mine.lane === lane ? this.state(w) : fail(`You are already bowling on lane ${mine.lane + 1}.`);
    if (this.games[lane]) return fail(`Lane ${lane + 1} is taken: pick another.`);
    if (!this.ctx.wallets.debit(w.clientId, STAKE, "bowling")) return fail(`A game costs ${STAKE} Cafe Beans.`);
    this.games[lane] = { who: w, lane, rolls: [], mask: ALL_PINS, seq: 0, last: this.ctx.now(), doneAt: null, lastRoll: null };
    this.ctx.touch(w.clientId);
    this.push();
    return this.state(w);
  }

  roll(w: Who, aim: unknown, power: unknown, spin: unknown = 0): BowlResult | Fail {
    const g = this.find(w.clientId);
    if (!g) return fail("Rent a lane first.");
    if (typeof aim !== "number" || typeof power !== "number" || !Number.isFinite(aim) || !Number.isFinite(power)) return fail("Aim and throw again.");
    const a = Math.max(-1, Math.min(1, aim)), p = Math.max(0, Math.min(1, power));
    const st = nextBall(g.rolls);
    if (st.done) return fail("That game is over: rent the lane for another.");
    if (st.fresh) g.mask = ALL_PINS; // a fresh rack
    const sp = typeof spin === "number" && Number.isFinite(spin) ? Math.max(-1, Math.min(1, spin)) : 0;
    const roll = this.roller(g.mask, a, p, this.ctx.rng, sp);
    for (const id of roll.knocked) g.mask &= ~(1 << id);
    g.rolls.push(roll.count);
    g.seq++; g.last = this.ctx.now();
    g.lastRoll = { x: roll.x, gutter: roll.gutter, knocked: roll.knocked, delays: roll.delays };
    const strike = st.fresh && g.mask === 0, spare = !st.fresh && g.mask === 0;
    const split = st.fresh && g.mask !== 0 && !roll.gutter && isSplit(g.mask);
    const text = callout({ strike, spare, gutter: roll.gutter, count: roll.count, firstBall: st.fresh, leftStanding: popcount(g.mask), split });
    let reward: number = strike ? REWARD.strike : spare ? REWARD.spare : 0;
    const after = nextBall(g.rolls), score = scoreGame(g.rolls);
    let bonus = 0;
    if (after.done) {
      bonus = gameBonus(score.total);
      if (bonus > 0) bonus = this.ctx.boost?.(w.clientId, bonus, STAKE) ?? bonus;
      g.doneAt = this.ctx.now();
    }
    const room = Math.max(0, BEANS_MAX - this.ctx.wallets.balance(w.clientId)); // never past the wallet ceiling
    bonus = Math.min(bonus, room); reward = Math.min(reward, room - bonus);
    if (reward + bonus > 0) this.ctx.wallets.credit(w.clientId, reward + bonus, "bowling");
    this.ctx.touch(w.clientId);
    this.push();
    if (strike || spare || split || after.done) this.host.callout({ lane: g.lane, name: w.name, text: after.done && score.total >= 200 ? `${text} Final score ${score.total}!` : text, strike, spare });
    return { ok: true, lane: g.lane, roll, aim: a, power: p, spin: sp, text, strike, spare, split, reward, bonus, standing: g.mask, frames: score.frames, total: score.total, next: after, beans: this.ctx.wallets.balance(w.clientId) };
  }

  /** Give up your lane (the stake is not refunded). */
  leave(sockId: string, clientId?: string) {
    let changed = false;
    this.games.forEach((g, i) => { if (g && (g.who.sockId === sockId || (clientId && g.who.clientId === clientId))) { this.games[i] = null; changed = true; } });
    if (changed) this.push();
  }

  /** Free lanes whose game is finished (after the scoreboard has had its moment) or abandoned. */
  tick(now = this.ctx.now()) {
    let changed = false;
    this.games.forEach((g, i) => {
      if (g && ((g.doneAt !== null && now - g.doneAt > DONE_MS) || now - g.last > IDLE_MS)) { this.games[i] = null; changed = true; }
    });
    if (changed) this.push();
  }
}
