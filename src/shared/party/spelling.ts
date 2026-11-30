// Spelling Bee (Last Word Standing): players take turns spelling a word from its clue against a shrinking timer. A
// misspelling or a timeout costs a heart; the last player with hearts wins the pot. Pure rules, seeded and clock-driven.
import { between, cleanAnswer, shuffle, type EngineInit, type PartyEngine } from "./common.ts";

export type SpellWord = { w: string; clue: string; tier: 1 | 2 | 3 | 4 };
const T = (tier: 1 | 2 | 3 | 4, w: string, clue: string): SpellWord => ({ w, clue, tier });

export const SPELL_WORDS: SpellWord[] = [
  T(1, "coffee", "A hot drink brewed from roasted beans"), T(1, "pastry", "A flaky baked treat, like a croissant"), T(1, "garden", "A place where flowers and vegetables grow"),
  T(1, "window", "You look through it, and it is usually glass"), T(1, "button", "It fastens a shirt or starts a game"), T(1, "rocket", "A vehicle that flies to space"),
  T(1, "castle", "A king's stone fortress"), T(1, "pirate", "A sailor with a parrot and a treasure map"), T(1, "jungle", "A thick tropical forest"),
  T(1, "monkey", "A clever primate that loves bananas"), T(1, "yellow", "The colour of the sun and of lemons"), T(1, "silver", "A shiny grey metal, second place medal"),
  T(1, "planet", "Earth and Mars are both one"), T(1, "bridge", "It carries a road over a river"), T(1, "candle", "Wax with a wick; it lights up a birthday cake"), T(1, "pillow", "You rest your head on it in bed"),
  T(2, "espresso", "A small, strong shot of coffee"), T(2, "umbrella", "Opens up to keep the rain off you"), T(2, "calendar", "It shows the days, weeks and months"),
  T(2, "library", "A building full of books to borrow"), T(2, "mountain", "A very tall landform, taller than a hill"), T(2, "vehicle", "A car, bus or truck"),
  T(2, "bicycle", "A two-wheeled ride you pedal"), T(2, "volcano", "A mountain that erupts with lava"), T(2, "alphabet", "A to Z"),
  T(2, "diamond", "A very hard, sparkling gemstone"), T(2, "elephant", "The largest land animal, with a trunk"), T(2, "dinosaur", "A giant reptile that lived millions of years ago"),
  T(2, "treasure", "Gold and jewels hidden by pirates"), T(2, "fountain", "Water shoots up from it in a park"), T(2, "scissors", "A tool with two blades for cutting paper"), T(2, "cappuccino", "Espresso with steamed milk and a foamy top"),
  T(3, "necessary", "Absolutely needed; you cannot do without it"), T(3, "restaurant", "A place where you order a meal and sit down to eat it"), T(3, "rhythm", "The beat of a song, with no vowels but a y"),
  T(3, "embarrass", "To make someone feel awkward or ashamed"), T(3, "occasion", "A special event, like a birthday"), T(3, "separate", "To divide or keep apart"),
  T(3, "definitely", "Without any doubt"), T(3, "privilege", "A special right or advantage"), T(3, "mischievous", "Playfully naughty"),
  T(3, "accommodate", "To provide room or a place to stay for someone"), T(3, "conscience", "Your inner sense of right and wrong"), T(3, "pneumonia", "A lung illness, with a silent p"),
  T(3, "silhouette", "A dark outline of a person against a light background"), T(3, "questionnaire", "A list of questions for a survey"), T(3, "millennium", "A period of one thousand years"), T(3, "colonel", "A military rank, pronounced like 'kernel'"),
  T(4, "onomatopoeia", "A word that sounds like what it means, such as 'buzz'"), T(4, "pharaoh", "A ruler of ancient Egypt"), T(4, "chrysanthemum", "A bushy autumn flower with many petals"),
  T(4, "supersede", "To take the place of something older; the only English word ending in -sede"), T(4, "maintenance", "Keeping a machine or building in good working order"), T(4, "rendezvous", "A planned meeting at a set place, from French"),
  T(4, "bourgeoisie", "The middle class, a word from French"), T(4, "psychiatrist", "A doctor who treats mental illness"), T(4, "entrepreneur", "Someone who starts a business"),
  T(4, "surveillance", "Close watching, especially of a suspect"), T(4, "lieutenant", "A military officer rank, below captain"), T(4, "idiosyncrasy", "A person's own odd habit or quirk"),
  T(4, "acquiesce", "To agree quietly without protest"), T(4, "ophthalmologist", "A doctor who specializes in eyes"), T(4, "juxtaposition", "Placing two things side by side to contrast them"), T(4, "disappearance", "The act of vanishing from sight"),
];

export const SPELL = {
  hearts: 3,
  startMs: 22_000, // time to answer in round 1
  minMs: 8_000, // ... shrinking to this
  shrinkMs: 2_500, // per full round
  pauseMs: 2_200, // the reveal between turns
  maxRounds: 12,
};

/** Seconds a player gets on round `round` (0-based). */
export const spellTimer = (round: number) => Math.max(SPELL.minMs, SPELL.startMs - round * SPELL.shrinkMs);
/** Word difficulty on round `round`: gets harder every two full rounds. */
export const spellTier = (round: number): 1 | 2 | 3 | 4 => Math.min(4, 1 + Math.floor(round / 2)) as 1 | 2 | 3 | 4;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
export const spellCorrect = (word: string, answer: unknown) => norm(cleanAnswer(answer, 40)) === word;

/** A believable misspelling (what a bot types when it gets a word wrong). */
export function misspell(word: string, rng: () => number): string {
  if (word.length < 4) return word + "e";
  const i = 1 + Math.floor(rng() * (word.length - 2));
  const k = Math.floor(rng() * 3);
  if (k === 0) return word.slice(0, i) + word.slice(i + 1); // dropped a letter
  if (k === 1) return word.slice(0, i) + word[i] + word.slice(i); // doubled a letter
  const s = word.split(""); [s[i], s[i - 1]] = [s[i - 1], s[i]]; // swapped two letters
  return s.join("") === word ? word.slice(0, -1) : s.join("");
}

export type SpellView = {
  game: "spell";
  phase: "turn" | "pause" | "over";
  turn: number; round: number; tier: number;
  hearts: number[]; alive: boolean[];
  clue: string; length: number; pattern: string;
  deadline: number | null; timerMs: number; now: number;
  mine: boolean; say: string | null; // the word's text is only sent to the player whose turn it is (their browser reads it aloud)
  last: { who: number; answer: string; word: string; ok: boolean; timeout: boolean } | null;
};

export class SpellingEngine implements PartyEngine {
  over = false;
  private n: number;
  private names: string[];
  private bot: boolean[];
  private rng: () => number;
  private hearts: number[];
  private turn = 0;
  private turns = 0; // turns taken so far
  private word: SpellWord;
  private used = new Set<string>();
  private phase: "turn" | "pause" = "turn";
  private deadline = 0;
  private timerMs = 0;
  private botAt = 0;
  private botWrong = false;
  private last: SpellView["last"] = null;
  private skill: number[];

  constructor(init: EngineInit) {
    this.n = init.names.length;
    this.names = init.names;
    this.bot = [...init.bot];
    this.rng = init.rng;
    this.hearts = new Array(this.n).fill(SPELL.hearts);
    this.skill = init.names.map(() => between(init.rng, 0.82, 1.0));
    this.turn = Math.floor(init.rng() * this.n);
    this.word = this.pickWord();
    this.begin(init.now);
  }

  private get round() { return Math.floor(this.turns / this.n); }
  private alive = (i: number) => this.hearts[i] > 0;
  private aliveCount = () => this.hearts.filter((h) => h > 0).length;

  private pickWord(): SpellWord {
    const tier = spellTier(this.round);
    const pool = (t: number) => SPELL_WORDS.filter((w) => w.tier === t && !this.used.has(w.w));
    let c = pool(tier);
    for (let d = 1; !c.length && d < 4; d++) c = [...pool(tier - d), ...pool(tier + d)];
    if (!c.length) { this.used.clear(); c = pool(tier); }
    const w = shuffle(c, this.rng)[0];
    this.used.add(w.w);
    return w;
  }

  private begin(now: number) {
    this.phase = "turn";
    this.timerMs = spellTimer(this.round);
    this.deadline = now + this.timerMs;
    if (this.bot[this.turn]) {
      const p = this.skill[this.turn] * [0.95, 0.85, 0.66, 0.46][this.word.tier - 1];
      this.botWrong = this.rng() > p;
      this.botAt = now + between(this.rng, 1800, Math.max(2600, this.timerMs * 0.65)) + this.word.w.length * 120;
    } else this.botAt = Infinity;
  }

  private resolve(ok: boolean, timeout: boolean, answer: string, now: number) {
    const who = this.turn;
    if (!ok) this.hearts[who]--;
    this.last = { who, answer, word: this.word.w, ok, timeout };
    this.turns++;
    if (this.finished()) { this.over = true; return; }
    this.phase = "pause";
    this.deadline = now + SPELL.pauseMs;
    this.botAt = Infinity;
  }

  private finished() {
    return this.aliveCount() <= 1 || this.round >= SPELL.maxRounds;
  }

  private nextTurn(now: number) {
    do this.turn = (this.turn + 1) % this.n; while (!this.alive(this.turn));
    this.word = this.pickWord();
    this.begin(now);
  }

  winners(): number[] {
    if (!this.over) return [];
    const best = Math.max(...this.hearts);
    return this.hearts.map((h, i) => (h === best ? i : -1)).filter((i) => i >= 0);
  }

  act(i: number, a: unknown, now: number): string | null {
    if (this.over) return "The game is over.";
    if (this.phase !== "turn") return "Wait for the next word.";
    if (i !== this.turn) return "It's not your turn.";
    const text = typeof a === "object" && a ? (a as { answer?: unknown }).answer : a;
    const ans = cleanAnswer(text, 40);
    if (!ans) return "Type your spelling first.";
    this.resolve(spellCorrect(this.word.w, ans), false, ans, now);
    return null;
  }

  tick(now: number): boolean {
    if (this.over) return false;
    if (this.phase === "pause") {
      if (now < this.deadline) return false;
      this.nextTurn(now);
      return true;
    }
    if (now >= this.deadline) { this.resolve(false, true, "", now); return true; }
    if (this.bot[this.turn] && now >= this.botAt) {
      const ans = this.botWrong ? misspell(this.word.w, this.rng) : this.word.w;
      this.resolve(spellCorrect(this.word.w, ans), false, ans, now);
      return true;
    }
    return false;
  }

  takeOver(i: number, now: number) {
    this.bot[i] = true;
    this.skill[i] = 0.85;
    if (this.phase === "turn" && this.turn === i) this.botAt = now + between(this.rng, 2500, 6000);
  }

  view(i: number, now: number): SpellView {
    const w = this.word.w;
    return {
      game: "spell", phase: this.over ? "over" : this.phase, turn: this.turn, round: this.round, tier: this.word.tier,
      hearts: [...this.hearts], alive: this.hearts.map((h) => h > 0),
      clue: this.word.clue, length: w.length, pattern: w[0] + " " + "_ ".repeat(w.length - 1).trim(),
      deadline: this.over ? null : this.deadline, timerMs: this.timerMs, now,
      mine: i === this.turn && this.phase === "turn" && !this.over,
      say: i === this.turn && this.phase === "turn" && !this.over ? w : null,
      last: this.last,
    };
  }
}
