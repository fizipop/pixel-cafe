// Floor 4, the Party Games floor: five tables (Spelling Bee, Pixel UNO, Pixel Sketch, Rapid-Fire Trivia, Pass the Bomb).
// A table owns a lobby (who is seated, the entry fee, how many NPC bots join), a pure game engine (src/shared/party/*),
// and the pot. The Room hands it seats and requests; it talks to people through `host.emitTo` (Socket.IO in production).
//
// Money rules (fictional Cafe Beans only): a free table (fee 0) moves no beans at all. With a fee, every HUMAN pays it
// when the host starts, the bots' entries are covered by the house, the pot is entry x players minus a 10% rake, and the
// winner(s) split it. A human who leaves mid-game forfeits their entry (a bot takes their seat).
import { BOT_NAMES, PARTY_INFO, PARTY_KINDS, isPartyKind, isStake, partySeatInfo, potFor, type EngineInit, type PartyEngine, type PartyKind } from "../src/shared/party/common.ts";
import { SketchEngine } from "../src/shared/party/sketch.ts";
import { SpellingEngine } from "../src/shared/party/spelling.ts";
import { TriviaEngine } from "../src/shared/party/trivia.ts";
import { UnoEngine } from "../src/shared/party/uno.ts";
import { BombEngine } from "../src/shared/party/bomb.ts";
import type { PartyEvent, PartyGameView, PartyView, PartyRosterEntry } from "../src/shared/protocol.ts";
import type { Floor } from "../src/shared/floors.ts";
import { fail, type Who } from "./arcadeTypes.ts";
import type { Wallets } from "./wallet.ts";

export type PartyHost = {
  now: () => number;
  rng: () => number;
  emitTo: (sockId: string, event: string, payload: unknown) => void;
  floorOf: (sockId: string) => Floor | undefined;
  who: (sockId: string) => Who | undefined;
  wallets: Wallets;
  pushWallet: (clientId: string) => void;
  /** Happy Hour: extra beans for a winning share at the Party Floor. */
  bonus?: (venue: "party", profit: number) => number;
  /** A line for the floor's system chat ("Ann won the Spelling Bee pot!"). */
  announce?: (text: string) => void;
};

type Member = { who: Who; seat: number };
type Slot = { name: string; bot: boolean; sockId?: string; clientId?: string };
const OVER_RESET_MS = 40_000;

const ENGINES: Record<PartyKind, new (i: EngineInit) => PartyEngine> = {
  spell: SpellingEngine, uno: UnoEngine, sketch: SketchEngine, trivia: TriviaEngine, bomb: BombEngine,
};

export class PartyTable {
  readonly kind: PartyKind;
  stake: number = 0;
  botSetting: "auto" | number = "auto";
  phase: "lobby" | "play" | "over" = "lobby";
  members = new Map<string, Member>(); // by socket id
  private order: string[] = []; // join order: the first is the host
  private engine: PartyEngine | null = null;
  private slots: Slot[] = [];
  private pot = 0;
  private result: { winners: string[]; payouts: Map<string, number>; pot: number } | null = null;
  private overAt = 0;
  private sentOps = 0;
  private sentFirst: unknown = null;
  private host: PartyHost;

  constructor(kind: PartyKind, host: PartyHost) {
    this.kind = kind;
    this.host = host;
  }

  get info() { return PARTY_INFO[this.kind]; }
  hostSock(): string | undefined { return this.order[0]; }

  /** How many bots would join if the host started now. */
  botCount(humans = this.members.size): number {
    const { min, max } = this.info;
    const free = max - humans;
    if (this.botSetting === "auto") return humans >= 2 ? 0 : Math.min(free, 3);
    return Math.max(0, Math.min(free, Math.max(this.botSetting, min - humans)));
  }

  // ------------------------------------------------------------ seats

  sit(w: Who, seat: number) {
    this.members.set(w.sockId, { who: w, seat });
    this.order = this.order.filter((s) => s !== w.sockId);
    this.order.push(w.sockId);
    this.push();
  }

  leave(sockId: string) {
    const m = this.members.get(sockId);
    if (!m) return;
    this.members.delete(sockId);
    this.order = this.order.filter((s) => s !== sockId);
    this.host.emitTo(sockId, "pty:state", null);
    if (this.phase === "play" && this.engine) {
      const idx = this.slots.findIndex((s) => s.sockId === sockId);
      if (idx >= 0) {
        this.slots[idx] = { ...this.slots[idx], bot: true, sockId: undefined, clientId: undefined };
        this.engine.takeOver(idx, this.host.now());
      }
      if (!this.slots.some((s) => !s.bot)) this.reset(); // nobody human is left to play for
    }
    if (this.members.size === 0 && this.phase !== "lobby") this.reset();
    this.push();
  }

  private reset() {
    this.phase = "lobby";
    this.engine = null;
    this.slots = [];
    this.result = null;
    this.pot = 0;
    this.sentOps = 0;
    this.sentFirst = null;
  }

  // ------------------------------------------------------------ requests

  config(w: Who, d: Record<string, unknown>) {
    if (w.sockId !== this.hostSock()) return fail("Only the host can change the table.");
    if (this.phase === "play") return fail("A game is in progress.");
    if (this.phase === "over") this.reset();
    if (d.stake !== undefined) { if (!isStake(d.stake)) return fail("Pick 0 (free), 10, 25 or 50 beans."); this.stake = d.stake; }
    if (d.bots !== undefined) {
      if (d.bots === "auto") this.botSetting = "auto";
      else if (typeof d.bots === "number" && Number.isInteger(d.bots) && d.bots >= 0 && d.bots <= this.info.max - 1) this.botSetting = d.bots;
      else return fail("Pick how many bots (or Auto).");
    }
    this.push();
    return { ok: true as const };
  }

  start(w: Who) {
    if (w.sockId !== this.hostSock()) return fail("Only the host can start the game.");
    if (this.phase === "play") return fail("A game is already running.");
    if (this.phase === "over") this.reset();
    const humans = [...this.order].map((s) => this.members.get(s)!).filter(Boolean);
    const bots = this.botCount(humans.length);
    const total = humans.length + bots;
    const { min, max, name } = this.info;
    if (total < min) return fail(`${name} needs at least ${min} players: add a friend or a bot.`);
    if (total > max) return fail(`${name} seats at most ${max}.`);
    // entry fees: everyone human pays up front, or nobody does
    if (this.stake > 0) {
      const short = humans.find((m) => this.host.wallets.balance(m.who.clientId) < this.stake);
      if (short) return fail(`${short.who.name} doesn't have ${this.stake} Cafe Beans. Switch to a free game or a lower entry fee.`);
      for (const m of humans) { this.host.wallets.debit(m.who.clientId, this.stake, "party"); this.host.pushWallet(m.who.clientId); }
    }
    this.slots = humans.map((m): Slot => ({ name: m.who.name, bot: false, sockId: m.who.sockId, clientId: m.who.clientId }));
    BOT_NAMES[this.kind].slice(0, bots).forEach((n) => this.slots.push({ name: n, bot: true }));
    this.pot = potFor(this.stake, this.slots.length);
    this.engine = new ENGINES[this.kind]({ names: this.slots.map((s) => s.name), bot: this.slots.map((s) => s.bot), rng: this.host.rng, now: this.host.now() });
    this.phase = "play";
    this.result = null;
    this.sentOps = 0; this.sentFirst = null;
    this.push();
    return { ok: true as const };
  }

  act(w: Who, a: unknown) {
    if (this.phase !== "play" || !this.engine) return fail("No game is running.");
    const idx = this.slots.findIndex((s) => s.sockId === w.sockId);
    if (idx < 0) return fail("You're watching this round: you can join the next one.");
    const err = this.engine.act(idx, a, this.host.now());
    if (this.engine.over) this.finish();
    this.push();
    return err ? fail(err) : { ok: true as const };
  }

  /** The drawing so far, for a browser that joined late or missed a stroke. */
  canvas() {
    const e = this.engine as SketchEngine | null;
    return { ok: true as const, ops: e instanceof SketchEngine ? [...e.ops] : [] };
  }

  tick(now: number) {
    if (this.phase === "play" && this.engine) {
      const changed = this.engine.tick(now);
      if (this.engine.over) this.finish();
      if (changed || this.engine.over) this.push();
      else if (this.engine instanceof SketchEngine) this.pushDraw(); // (a bot drawer's strokes are part of `changed`; this is a safety net)
    } else if (this.phase === "over" && now - this.overAt > OVER_RESET_MS) {
      this.reset();
      this.push();
    }
  }

  // ------------------------------------------------------------ ending

  private finish() {
    if (!this.engine || this.phase === "over") return;
    const win = this.engine.winners();
    const names = win.map((i) => this.slots[i].name);
    const payouts = new Map<string, number>();
    if (this.pot > 0 && win.length) {
      const share = Math.floor(this.pot / win.length);
      for (const i of win) {
        const s = this.slots[i];
        if (!s.bot && s.clientId && share > 0) {
          const extra = this.stake > 0 ? this.host.bonus?.("party", share - this.stake) ?? 0 : 0; // Happy Hour on the Party Floor
          this.host.wallets.credit(s.clientId, share + extra, "party");
          this.host.pushWallet(s.clientId);
          payouts.set(s.sockId!, share + extra);
        }
      }
    }
    this.result = { winners: names, payouts, pot: this.pot };
    this.phase = "over";
    this.overAt = this.host.now();
    const humanWin = win.filter((i) => !this.slots[i].bot).map((i) => this.slots[i].name);
    if (humanWin.length) this.host.announce?.(`${humanWin.join(" & ")} won ${this.info.name}${this.pot ? ` (${this.pot} beans)` : ""}!`);
  }

  // ------------------------------------------------------------ views

  private roster(forSock: string): PartyRosterEntry[] {
    const host = this.hostSock();
    if (this.phase === "lobby") {
      const humans = [...this.order].map((s) => this.members.get(s)!).filter(Boolean);
      const out: PartyRosterEntry[] = humans.map((m) => ({ name: m.who.name, bot: false, mine: m.who.sockId === forSock, host: m.who.sockId === host }));
      BOT_NAMES[this.kind].slice(0, this.botCount(humans.length)).forEach((n) => out.push({ name: n, bot: true, mine: false, host: false }));
      return out;
    }
    return this.slots.map((s) => ({ name: s.name, bot: s.bot, mine: s.sockId === forSock, host: s.sockId === host }));
  }

  view(sockId: string): PartyView | null {
    const m = this.members.get(sockId);
    if (!m) return null;
    const now = this.host.now();
    const mine = this.slots.findIndex((s) => s.sockId === sockId);
    const humans = this.members.size;
    const total = humans + this.botCount(humans);
    const { min, max } = this.info;
    return {
      kind: this.kind, phase: this.phase, now, stake: this.stake, pot: this.phase === "lobby" ? potFor(this.stake, total) : this.pot,
      host: sockId === this.hostSock(), bots: this.botSetting, botCount: this.botCount(humans), min, max,
      canStart: total >= min && total <= max,
      roster: this.roster(sockId), mySeat: mine,
      game: this.phase !== "lobby" && this.engine ? (this.engine.view(mine, now) as PartyGameView) : null,
      result: this.result ? { winners: this.result.winners, pot: this.result.pot, mine: this.result.payouts.get(sockId) ?? 0, won: mine >= 0 && this.engine ? this.engine.winners().includes(mine) : false } : null,
    };
  }

  push() {
    for (const s of this.members.keys()) this.host.emitTo(s, "pty:state", this.view(s));
    this.pushDraw();
  }

  /** New canvas strokes go to everybody except the drawer, whose browser already has them. */
  private pushDraw() {
    const e = this.engine;
    if (!(e instanceof SketchEngine) || this.phase === "lobby") return;
    if (e.ops[0] !== this.sentFirst) { this.sentFirst = e.ops[0]; this.sentOps = 0; }
    if (e.ops.length === this.sentOps) return;
    const from = this.sentOps;
    const ops = e.ops.slice(from);
    this.sentOps = e.ops.length;
    const drawer = e.view(-1, this.host.now()).drawer;
    for (const sock of this.members.keys()) {
      const idx = this.slots.findIndex((s) => s.sockId === sock);
      if (idx === drawer) continue;
      this.host.emitTo(sock, "pty:draw", { from, ops });
    }
  }
}

export class Party {
  readonly tables = new Map<PartyKind, PartyTable>();
  private host: PartyHost;

  constructor(host: PartyHost) {
    this.host = host;
    for (const k of PARTY_KINDS) this.tables.set(k, new PartyTable(k, host));
  }

  seated(sockId: string, seatId: string) {
    const info = partySeatInfo(seatId);
    const w = this.host.who(sockId);
    if (info && w) this.tables.get(info.kind)!.sit(w, info.index);
  }

  stoodUp(sockId: string) { for (const t of this.tables.values()) t.leave(sockId); }
  leftFloor(sockId: string) { this.stoodUp(sockId); }

  handle(sockId: string, event: PartyEvent, d: unknown, seatId: string | null) {
    const w = this.host.who(sockId);
    if (!w) return fail("Not in the cafe.");
    if (this.host.floorOf(sockId) !== 4) return fail("Take the elevator up to the Party Games floor first.");
    const info = partySeatInfo(seatId);
    const t = info && isPartyKind(info.kind) ? this.tables.get(info.kind) : undefined;
    if (!t || !t.members.has(sockId)) return fail("Sit at a party table first.");
    const x = (d ?? {}) as Record<string, unknown>;
    switch (event) {
      case "pty:cfg": return t.config(w, x);
      case "pty:start": return t.start(w);
      case "pty:again": { const r = t.config(w, {}); return r.ok ? t.start(w) : r; }
      case "pty:act": return t.act(w, d);
      case "pty:canvas": return t.canvas();
      default: return fail("Unknown request.");
    }
  }

  tick(now: number) { for (const t of this.tables.values()) t.tick(now); }
}
