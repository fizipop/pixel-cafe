// Floor 8 on the server: the Fight Night Boxing Club. Two corners (red and blue); stepping into both starts a countdown and then a
// real-time bout (src/shared/boxing.ts runs it here at 30 steps a second from the two fighters' held buttons). Everybody on the floor
// gets the snapshots, so spectators watch ringside live. A winner by knockout, TKO or decision earns a few Cafe Beans (a fictional
// play currency, capped and rate-limited so it can't be farmed). Like the other floors it never touches sockets directly.
import { BOXING_REACH, CORNERS } from "../src/game/boxingLayout.ts";
import { BEANS_MAX } from "../src/shared/arcade.ts";
import { OVER_MS, STEP_MS, cleanBits, emptyView, forfeit, newBout, resultText, snapshot, stepBout, type Bout, type BoxView } from "../src/shared/boxing.ts";
import { BOT_NAMES, botBits, isBotLevel, newBrain, type Brain } from "../src/shared/boxingBot.ts";
import type { Floor } from "../src/shared/floors.ts";
import { fail, type Fail } from "./arcadeTypes.ts";
import type { Wallets } from "./wallet.ts";

export const BOX_WIN_BEANS = 20;
export const BOX_LOSE_BEANS = 3;
export const BOX_REWARD_GAP_MS = 60_000; // per device: no farming by trading wins back and forth
export const BOX_MIN_FIGHT_MS = 8_000; // a bout that ended sooner than this (a quick forfeit) pays nothing
const WAIT_MS = 120_000; // a lone fighter waiting in a corner is sent back out after this long
const SEND_EVERY = 2; // snapshots go out every 2nd step (15 a second) unless something happened

export type BoxWho = { sockId: string; clientId: string; name: string; x: number; y: number; floor: Floor };
export type BoxingHost = {
  now: () => number;
  emitTo: (sockId: string, event: string, payload: unknown) => void;
  who: (sockId: string) => BoxWho | undefined;
  /** Socket ids of everyone on Floor 8. */
  onFloor: () => string[];
  announce: (text: string) => void;
  wallets: Wallets;
  pushWallet: (clientId: string) => void;
};
const isOver = (b: Bout) => b.phase === "over"; // (a function, so type narrowing can't hide that a step just ended the bout)
type Slot = { w: BoxWho; since: number; bits: number; brain?: Brain };

export class Boxing {
  private host: BoxingHost;
  private slots: [Slot | null, Slot | null] = [null, null];
  private bout: Bout | null = null;
  private names: [string, string] = ["", ""];
  private lastReward = new Map<string, number>();
  private acc = 0;
  private last: number;
  private seq = 0;
  private steps = 0;
  private overAt = 0;
  private fightMs = 0;
  private botSeed = 1;

  constructor(host: BoxingHost) { this.host = host; this.last = host.now(); }

  /** Everyone's picture of the ring right now. */
  view(): BoxView {
    if (this.bout) return { ...snapshot(this.bout, this.names, this.seq), events: [] };
    return { ...emptyView([this.slots[0]?.w.name ?? null, this.slots[1]?.w.name ?? null]), seq: this.seq };
  }
  private send(events = true) {
    const v = this.bout ? snapshot(this.bout, this.names, ++this.seq) : { ...emptyView([this.slots[0]?.w.name ?? null, this.slots[1]?.w.name ?? null]), seq: ++this.seq };
    if (!events) v.events = [];
    if (this.bout && events) this.bout.events = [];
    for (const s of this.host.onFloor()) this.host.emitTo(s, "box:state", v);
  }
  private sideOf(sockId: string): 0 | 1 | null { return this.slots[0]?.w.sockId === sockId ? 0 : this.slots[1]?.w.sockId === sockId ? 1 : null; }

  // ------------------------------------------------------------ requests
  state(sockId: string) { const w = this.host.who(sockId); if (!w || w.floor !== 8) return fail("Take the elevator to the Boxing Club first."); return { ok: true as const, view: this.view(), you: this.sideOf(sockId) }; }

  /** Step into a corner (0 = red, 1 = blue). The second fighter in starts the bout. */
  corner(sockId: string, side: unknown, bot?: unknown): { ok: true; side: 0 | 1; view: BoxView } | Fail {
    const w = this.host.who(sockId);
    if (!w) return fail("Not in the cafe.");
    if (w.floor !== 8) return fail("Take the elevator to the Boxing Club first.");
    if (side !== 0 && side !== 1) return fail("Pick the red or the blue corner.");
    const mine = this.sideOf(sockId);
    if (mine !== null) { // already in a corner: you may now call in a practice bot to spar with
      if (!isBotLevel(bot)) return fail("You are already in the ring.");
      if (this.bout || this.slots[mine === 0 ? 1 : 0]) return fail("Someone is already across the ring.");
      this.addBot(mine === 0 ? 1 : 0, bot);
      this.begin(); this.send();
      return { ok: true, side: mine, view: this.view() };
    }
    if (this.bout && this.bout.phase !== "over") return fail("A bout is on: cheer from ringside!");
    if (this.bout) this.clear(); // the last bout's banner is up: the ring is free
    if (Math.hypot(w.x - CORNERS[side].spot.x, w.y - CORNERS[side].spot.y) > BOXING_REACH) return fail("Walk up to the corner first.");
    if (this.slots[side]) return fail(`The ${side === 0 ? "red" : "blue"} corner is taken.`);
    const other = this.slots[side === 0 ? 1 : 0];
    if (other && other.w.clientId === w.clientId) return fail("You can't fight yourself.");
    this.slots[side] = { w, since: this.host.now(), bits: 0 };
    if (bot !== undefined && bot !== null && !isBotLevel(bot)) { this.slots[side] = null; return fail("Pick Rookie, Pro or Champ."); }
    if (isBotLevel(bot) && !other) this.addBot(side === 0 ? 1 : 0, bot); // a practice bot steps into the opposite corner
    if (this.slots[0] && this.slots[1]) this.begin();
    else this.host.announce(`🥊 ${w.name} is in the ${side === 0 ? "red" : "blue"} corner. Who will step up?`);
    this.send();
    return { ok: true, side, view: this.view() };
  }

  private addBot(bs: 0 | 1, level: "rookie" | "pro" | "champ") {
    this.slots[bs] = { w: { sockId: `bot:${bs}`, clientId: `bot:${level}`, name: BOT_NAMES[level], x: CORNERS[bs].spot.x, y: CORNERS[bs].spot.y, floor: 8 }, since: this.host.now(), bits: 0, brain: newBrain(level, this.botSeed++ * 7919 + this.host.now()) };
  }

  /** Climb out of the ring. Leaving a live bout loses it by forfeit. */
  leave(sockId: string) {
    const side = this.sideOf(sockId);
    if (side === null) return;
    if (this.bout && this.bout.phase !== "over") {
      const mid = this.bout.phase === "fight";
      forfeit(this.bout, side);
      this.finishBout(mid && this.fightMs >= BOX_MIN_FIGHT_MS);
      this.slots[side] = null;
      this.send();
      return;
    }
    if (this.bout) { this.slots[side] = null; return; } // (the winner banner is up: just step out)
    this.slots[side] = null;
    this.send();
  }

  /** Your held buttons (a bitmask). Cheap: sent only when they change. */
  input(sockId: string, bits: unknown) {
    const side = this.sideOf(sockId);
    if (side !== null) this.slots[side]!.bits = cleanBits(bits);
  }

  private begin() {
    this.bout = newBout();
    this.names = [this.slots[0]!.w.name, this.slots[1]!.w.name];
    this.acc = 0; this.last = this.host.now(); this.fightMs = 0;
    this.host.announce(`🥊 Fight night! ${this.names[0]} (red) vs ${this.names[1]} (blue). Take a spot at ringside!`);
  }
  private clear() { this.bout = null; this.slots = [null, null]; this.names = ["", ""]; this.overAt = 0; }

  private finishBout(reward: boolean) {
    const b = this.bout!;
    this.overAt = this.host.now();
    this.host.announce(`🥊 ${resultText(this.names, b.winner, b.how)}`);
    if (!reward || this.slots.some((x) => x?.brain) || b.winner === null || b.how === "forfeit" || b.how === "draw") return;
    const win = this.slots[b.winner], lose = this.slots[b.winner === 0 ? 1 : 0];
    for (const [s, beans] of [[win, BOX_WIN_BEANS], [lose, BOX_LOSE_BEANS]] as const) {
      if (!s) continue;
      const id = s.w.clientId, at = this.lastReward.get(id) ?? -Infinity;
      if (this.host.now() - at < BOX_REWARD_GAP_MS) continue;
      this.lastReward.set(id, this.host.now());
      const room = Math.max(0, BEANS_MAX - this.host.wallets.balance(id));
      if (room > 0) { this.host.wallets.credit(id, Math.min(beans, room), "boxing"); this.host.pushWallet(id); }
    }
  }

  // ------------------------------------------------------------ the clock
  /** Called ~30 times a second. */
  tick(now: number) {
    const b = this.bout;
    if (!b) {
      for (let i = 0; i < 2; i++) { const s = this.slots[i]; if (s && now - s.since > WAIT_MS) { this.slots[i] = null; this.send(); } }
      this.last = now; return;
    }
    if (b.phase === "over") {
      if (this.overAt && now - this.overAt > OVER_MS) { this.clear(); this.send(); }
      this.last = now; return;
    }
    this.acc += Math.min(250, now - this.last); this.last = now;
    let did = false;
    while (this.acc >= STEP_MS && !isOver(b)) {
      this.acc -= STEP_MS;
      for (const i of [0, 1] as const) { const s = this.slots[i]; if (s?.brain) s.bits = botBits(b, i, s.brain, STEP_MS); }
      stepBout(b, [this.slots[0]?.bits ?? 0, this.slots[1]?.bits ?? 0], STEP_MS);
      if (b.phase === "fight") this.fightMs += STEP_MS;
      this.steps++; did = true;
    }
    if (isOver(b) && !this.overAt) { this.finishBout(this.fightMs >= BOX_MIN_FIGHT_MS); this.send(); return; }
    if (did && (b.events.length > 0 || this.steps % SEND_EVERY === 0)) this.send();
  }

  /** A player left the floor (elevator or disconnect). */
  leftFloor(sockId: string) { this.leave(sockId); }
}
