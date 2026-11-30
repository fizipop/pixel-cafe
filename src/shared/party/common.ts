// Shared bits of the Party Games floor (Floor 4): the five games, their table sizes, entry fees and the pot.
// Every stake is fictional Cafe Beans (never bought, cashed out or traded), and a free (0 bean) table is always allowed,
// so friends with an empty wallet can still play together.

export type PartyKind = "spell" | "uno" | "sketch" | "trivia" | "bomb";
export const PARTY_KINDS: PartyKind[] = ["spell", "uno", "sketch", "trivia", "bomb"];
export const isPartyKind = (v: unknown): v is PartyKind => PARTY_KINDS.includes(v as PartyKind);

export type PartyInfo = { name: string; short: string; min: number; max: number; seats: number; color: string; blurb: string };
export const PARTY_INFO: Record<PartyKind, PartyInfo> = {
  spell: { name: "Spelling Bee", short: "Last Word Standing", min: 2, max: 4, seats: 4, color: "#f2c36b", blurb: "Spell the word from its clue before the timer runs out. A miss or a timeout costs a heart. Last player standing wins the pot." },
  uno: { name: "Pixel UNO", short: "Color & Number Card Shedding", min: 2, max: 4, seats: 4, color: "#ff5f7a", blurb: "Match colour or number, play Skip, Reverse, Draw 2, Wild and Wild Draw 4, and call UNO on your last card. First empty hand wins." },
  sketch: { name: "Pixel Sketch", short: "Draw & Guess", min: 2, max: 6, seats: 6, color: "#58e1ff", blurb: "Everyone takes a turn drawing a secret word while the rest race to guess it. Faster guesses score more." },
  trivia: { name: "Rapid-Fire Trivia", short: "Showdown", min: 2, max: 6, seats: 6, color: "#c06bff", blurb: "Eight four-option questions across gaming, sports, pop culture, science and general knowledge. Faster correct answers score more." },
  bomb: { name: "Pass the Bomb", short: "Hot Potato", min: 2, max: 6, seats: 6, color: "#ff8a3a", blurb: "Solve a quick prompt to pass the ticking bomb. Whoever holds it when it blows is out. Last one standing wins." },
};

/** Entry fee choices. 0 = free play (no beans move at all). */
export const STAKES = [0, 10, 25, 50, 100, 500, 1000, 5000] as const;
export const isStake = (v: unknown): v is (typeof STAKES)[number] => STAKES.includes(v as (typeof STAKES)[number]);
/** The house keeps this share of the pot. */
export const RAKE = 0.1;
/** The pot: every seat's entry fee (bots' entries are covered by the house, so a solo game against bots has a real prize) minus the rake. */
export const potFor = (stake: number, players: number) => (stake > 0 ? Math.floor(stake * players * (1 - RAKE)) : 0);

/** Friendly bot names per table: they are the Floor 4 residents who "join the table" when you are playing solo. */
export const BOT_NAMES: Record<PartyKind, string[]> = {
  spell: ["Webster", "Lexi", "Quill"],
  uno: ["Ollie", "Rhea", "Max"],
  sketch: ["Doodle", "Pixie", "Skye", "Inky", "Bean"],
  trivia: ["Quizzy", "Pop", "Tom", "Nova", "Trix"],
  bomb: ["Fuse", "Boomer", "Tick", "Spark", "Dash"],
};

/** How a table's seat is named: "f4-uno-2" is seat 2 of the UNO table. */
export const partySeatId = (kind: PartyKind, n: number) => `f4-${kind}-${n}`;
export function partySeatInfo(seatId: string | null | undefined): { kind: PartyKind; index: number } | null {
  if (!seatId) return null;
  const m = /^f4-(spell|uno|sketch|trivia|bomb)-(\d+)$/.exec(seatId);
  return m ? { kind: m[1] as PartyKind, index: Number(m[2]) - 1 } : null;
}

// ------------------------------------------------------------------------------- engines

export type EngineInit = { names: string[]; bot: boolean[]; rng: () => number; now: number };

/** What every game engine offers the table: pure state machines driven by actions and a clock (no sockets, no wallets). */
export interface PartyEngine {
  readonly over: boolean;
  /** Seat indexes of the winner(s) once over (several on a tie: the pot is split). */
  winners(): number[];
  /** A player's action. Returns an error message, or null when it was accepted. */
  act(i: number, a: unknown, now: number): string | null;
  /** Advance timers and bots. True when something changed that players should see. */
  tick(now: number): boolean;
  /** What player `i` may see (never other players' secrets). */
  view(i: number, now: number): unknown;
  /** Seat `i` left: a bot takes over so the game keeps going. */
  takeOver(i: number, now: number): void;
}

export const clampInt = (n: unknown, lo: number, hi: number): number | null => (typeof n === "number" && Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : null);
export const between = (rng: () => number, lo: number, hi: number) => lo + rng() * (hi - lo);
export function shuffle<T>(arr: readonly T[], rng: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
/** Plain text from the browser, bounded: control characters out, trimmed, at most `max` characters. */
export const cleanAnswer = (v: unknown, max = 40): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max) : "");
