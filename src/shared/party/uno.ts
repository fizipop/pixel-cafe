// Pixel UNO: the classic colour / number shedding card game for 2-4 players (humans and bots). Skip, Reverse, Draw 2,
// Wild and Wild Draw 4 are all in; "UNO!" must be called on your second-to-last card; every turn has a timer.
import { between, shuffle, type EngineInit, type PartyEngine } from "./common.ts";

export type UnoColor = "R" | "Y" | "G" | "B";
export const UNO_COLORS: UnoColor[] = ["R", "Y", "G", "B"];
/** v: "0".."9", "S" skip, "R" reverse, "D" draw two, "W" wild, "F" wild draw four. Wilds have c = "W". */
export type UnoCard = { c: UnoColor | "W"; v: string };
export const UNO = { hand: 7, turnMs: 25_000, unoMs: 4_000, botMin: 1000, botMax: 2300 };

export const isWild = (c: UnoCard) => c.c === "W";

/** The 108-card deck: per colour one 0, two each of 1-9, Skip, Reverse, Draw 2; plus 4 Wild and 4 Wild Draw 4. */
export function unoDeck(): UnoCard[] {
  const d: UnoCard[] = [];
  for (const c of UNO_COLORS) {
    d.push({ c, v: "0" });
    for (const v of ["1", "2", "3", "4", "5", "6", "7", "8", "9", "S", "R", "D"]) d.push({ c, v }, { c, v });
  }
  for (let i = 0; i < 4; i++) d.push({ c: "W", v: "W" }, { c: "W", v: "F" });
  return d;
}

/** May `card` be played on `top` when the live colour is `color`? Wilds always can. */
export function unoPlayable(card: UnoCard, top: UnoCard, color: UnoColor): boolean {
  return isWild(card) || card.c === color || card.v === top.v;
}

export type UnoView = {
  game: "uno";
  phase: "play" | "over";
  hand: UnoCard[]; playable: boolean[];
  counts: number[]; // cards in each hand
  top: UnoCard; color: UnoColor; turn: number; dir: 1 | -1;
  deadline: number | null; now: number;
  drew: boolean; // you drew this turn: play that card or pass
  deck: number;
  uno: { who: number; until: number; called: boolean } | null;
  msg: string;
  winner: number | null;
};

export class UnoEngine implements PartyEngine {
  over = false;
  private n: number;
  private names: string[];
  private bot: boolean[];
  private rng: () => number;
  private deck: UnoCard[];
  private discard: UnoCard[] = [];
  private hands: UnoCard[][];
  private turn: number;
  private dir: 1 | -1 = 1;
  private color: UnoColor = "R";
  private deadline: number;
  private drewIdx = -1; // index (in the current player's hand) of the card they just drew, or -1
  private uno: { who: number; until: number; called: boolean } | null = null;
  private msg = "";
  private winner: number | null = null;
  private botAt = Infinity;

  constructor(init: EngineInit) {
    this.n = init.names.length;
    this.names = init.names;
    this.bot = [...init.bot];
    this.rng = init.rng;
    this.deck = shuffle(unoDeck(), this.rng);
    this.hands = Array.from({ length: this.n }, () => []);
    for (let r = 0; r < UNO.hand; r++) for (let p = 0; p < this.n; p++) this.hands[p].push(this.deck.pop()!);
    // the first card is always a plain number card
    let start = this.deck.pop()!;
    while (start.c === "W" || !/^\d$/.test(start.v)) { this.deck.unshift(start); start = this.deck.pop()!; }
    this.discard.push(start);
    this.color = start.c as UnoColor;
    this.turn = Math.floor(this.rng() * this.n);
    this.deadline = init.now + UNO.turnMs;
    this.msg = `${this.names[this.turn]} starts.`;
    this.armBot(init.now);
  }

  private top = () => this.discard[this.discard.length - 1];
  private next(from: number, steps = 1) { return (((from + this.dir * steps) % this.n) + this.n) % this.n; }

  private armBot(now: number) {
    this.botAt = this.bot[this.turn] ? now + between(this.rng, UNO.botMin, UNO.botMax) : Infinity;
  }

  private draw(p: number, k: number) {
    for (let i = 0; i < k; i++) {
      if (!this.deck.length) {
        const top = this.discard.pop()!;
        this.deck = shuffle(this.discard, this.rng);
        this.discard = [top];
      }
      const c = this.deck.pop();
      if (c) this.hands[p].push(c); // (a table with every card in hands just stops drawing)
    }
  }

  private advance(now: number, skip = false) {
    this.drewIdx = -1;
    this.turn = this.next(this.turn, skip ? 2 : 1);
    this.deadline = now + UNO.turnMs;
    this.armBot(now);
  }

  private playableIdx(p: number) {
    return this.hands[p].map((c, i) => (unoPlayable(c, this.top(), this.color) ? i : -1)).filter((i) => i >= 0);
  }

  private play(p: number, idx: number, color: UnoColor | null, now: number) {
    const card = this.hands[p].splice(idx, 1)[0];
    this.discard.push(card);
    this.color = isWild(card) ? (color ?? this.mostCommon(p)) : (card.c as UnoColor);
    const who = this.names[p];
    const nxt = this.next(p);
    let skip = false;
    this.msg = `${who} played ${cardName(card)}${isWild(card) ? ` (${COLOR_NAME[this.color]})` : ""}.`;
    if (card.v === "S") { skip = true; this.msg += ` ${this.names[nxt]} is skipped.`; }
    else if (card.v === "R") {
      if (this.n === 2) { skip = true; this.msg += ` ${this.names[nxt]} is skipped.`; }
      else { this.dir = (this.dir * -1) as 1 | -1; this.msg += " Direction reversed."; }
    } else if (card.v === "D") { this.draw(nxt, 2); skip = true; this.msg += ` ${this.names[nxt]} draws 2.`; }
    else if (card.v === "F") { this.draw(nxt, 4); skip = true; this.msg += ` ${this.names[nxt]} draws 4.`; }
    if (!this.hands[p].length) { this.over = true; this.winner = p; this.uno = null; this.msg = `${who} wins the round!`; return; }
    if (this.hands[p].length === 1) this.uno = { who: p, until: now + UNO.unoMs, called: false };
    else if (this.uno?.who === p) this.uno = null;
    this.advance(now, skip);
  }

  private mostCommon(p: number): UnoColor {
    const count: Record<string, number> = { R: 0, Y: 0, G: 0, B: 0 };
    for (const c of this.hands[p]) if (!isWild(c)) count[c.c]++;
    return UNO_COLORS.reduce((a, b) => (count[b] > count[a] ? b : a), UNO_COLORS[Math.floor(this.rng() * 4)]);
  }

  winners(): number[] { return this.winner === null ? [] : [this.winner]; }

  act(i: number, a: unknown, now: number): string | null {
    if (this.over) return "The round is over.";
    const x = (a ?? {}) as { type?: unknown; i?: unknown; color?: unknown };
    if (x.type === "uno") {
      const u = this.uno;
      if (!u || u.called) return "Nobody needs to call UNO right now.";
      if (i === u.who) { u.called = true; this.msg = `${this.names[i]} calls UNO!`; return null; }
      // someone else caught them first
      this.draw(u.who, 2); this.msg = `${this.names[i]} caught ${this.names[u.who]} without UNO! Draws 2.`; this.uno = null; return null;
    }
    if (i !== this.turn) return "It's not your turn.";
    if (x.type === "draw") {
      if (this.drewIdx >= 0) return "You already drew: play that card or pass.";
      this.draw(i, 1);
      const idx = this.hands[i].length - 1;
      if (unoPlayable(this.hands[i][idx], this.top(), this.color)) { this.drewIdx = idx; this.msg = `${this.names[i]} drew a card.`; this.deadline = now + UNO.turnMs; this.armBot(now); }
      else { this.msg = `${this.names[i]} drew and passes.`; this.advance(now); }
      return null;
    }
    if (x.type === "pass") {
      if (this.drewIdx < 0) return "Draw a card first.";
      this.msg = `${this.names[i]} passes.`; this.advance(now); return null;
    }
    if (x.type === "play") {
      const idx = x.i;
      if (typeof idx !== "number" || !Number.isInteger(idx) || idx < 0 || idx >= this.hands[i].length) return "No such card.";
      if (this.drewIdx >= 0 && idx !== this.drewIdx) return "After drawing you may only play the card you drew.";
      const card = this.hands[i][idx];
      if (!unoPlayable(card, this.top(), this.color)) return "That card doesn't match.";
      if (isWild(card) && x.color !== undefined && !UNO_COLORS.includes(x.color as UnoColor)) return "Pick a colour.";
      this.play(i, idx, isWild(card) ? ((x.color as UnoColor | undefined) ?? null) : null, now);
      return null;
    }
    return "Unknown move.";
  }

  tick(now: number): boolean {
    if (this.over) return false;
    let changed = false;
    // the UNO window: an uncalled UNO costs two cards
    if (this.uno && now >= this.uno.until) {
      if (!this.uno.called) { this.draw(this.uno.who, 2); this.msg = `${this.names[this.uno.who]} forgot to call UNO! Draws 2.`; }
      this.uno = null; changed = true;
    }
    if (now >= this.deadline) {
      // out of time: draw a card and move on
      this.draw(this.turn, this.drewIdx >= 0 ? 0 : 1);
      this.msg = `${this.names[this.turn]} ran out of time.`;
      this.advance(now);
      return true;
    }
    if (this.bot[this.turn] && now >= this.botAt) { this.botMove(now); return true; }
    return changed;
  }

  private botMove(now: number) {
    const p = this.turn;
    const ok = this.drewIdx >= 0 ? [this.drewIdx] : this.playableIdx(p);
    if (!ok.length) {
      if (this.drewIdx >= 0) { this.act(p, { type: "pass" }, now); return; }
      this.act(p, { type: "draw" }, now);
      if (this.turn === p && !this.over) this.botAt = now + between(this.rng, 600, 1200);
      return;
    }
    // prefer coloured actions, then numbers; keep wilds for when nothing else fits
    const score = (i: number) => { const c = this.hands[p][i]; return isWild(c) ? (c.v === "F" ? 0 : 1) : c.v === "D" || c.v === "S" || c.v === "R" ? 4 : 3; };
    const best = ok.sort((a, b) => score(b) - score(a) || this.rng() - 0.5)[0];
    const keepUnoForgetful = this.hands[p].length === 2 && this.rng() < 0.15; // bots sometimes forget to call UNO
    this.play(p, best, null, now);
    if (this.uno && this.uno.who === p && !keepUnoForgetful) { this.uno.called = true; this.msg += ` ${this.names[p]} calls UNO!`; }
  }

  takeOver(i: number, now: number) {
    this.bot[i] = true;
    if (this.turn === i) this.botAt = now + between(this.rng, 1500, 3000);
  }

  view(i: number, now: number): UnoView {
    const hand = this.hands[i] ?? [];
    const myTurn = i === this.turn && !this.over;
    return {
      game: "uno", phase: this.over ? "over" : "play",
      hand: [...hand],
      playable: hand.map((c, k) => myTurn && (this.drewIdx < 0 || this.drewIdx === k) && unoPlayable(c, this.top(), this.color)),
      counts: this.hands.map((h) => h.length),
      top: this.top(), color: this.color, turn: this.turn, dir: this.dir,
      deadline: this.over ? null : this.deadline, now, drew: myTurn && this.drewIdx >= 0, deck: this.deck.length,
      uno: this.uno ? { ...this.uno } : null, msg: this.msg, winner: this.winner,
    };
  }
}

export const COLOR_NAME: Record<UnoColor, string> = { R: "red", Y: "yellow", G: "green", B: "blue" };
export function cardName(c: UnoCard): string {
  const v = c.v === "S" ? "Skip" : c.v === "R" ? "Reverse" : c.v === "D" ? "Draw 2" : c.v === "W" ? "Wild" : c.v === "F" ? "Wild Draw 4" : c.v;
  return isWild(c) ? v : `${COLOR_NAME[c.c as UnoColor]} ${v}`;
}
