// Pass the Bomb (Hot Potato): a ring of players, one ticking bomb. The holder solves a quick prompt (arithmetic, a
// category word or a short key sequence) to pass it on; the fuse keeps burning. Whoever holds it when it blows is out.
import { between, cleanAnswer, type EngineInit, type PartyEngine } from "./common.ts";

export const BOMB = { fuseMin: 14_000, fuseMax: 26_000, wrongPenaltyMs: 1_500, lockMs: 600, boomMs: 3_000, botErr: 0.1 };

export const BOMB_CATS: Record<string, string[]> = {
  fruit: ["apple", "banana", "orange", "grape", "mango", "pear", "peach", "plum", "cherry", "lemon", "lime", "melon", "kiwi", "papaya", "fig", "apricot", "berry", "strawberry", "blueberry", "raspberry", "pineapple", "coconut", "watermelon", "pomegranate", "guava", "nectarine", "tangerine", "grapefruit", "lychee", "date"],
  animal: ["dog", "cat", "horse", "cow", "pig", "sheep", "goat", "lion", "tiger", "bear", "wolf", "fox", "deer", "rabbit", "mouse", "rat", "monkey", "elephant", "giraffe", "zebra", "hippo", "camel", "whale", "shark", "dolphin", "eagle", "owl", "duck", "frog", "snake", "turtle", "penguin", "panda", "koala", "kangaroo"],
  color: ["red", "blue", "green", "yellow", "orange", "purple", "pink", "brown", "black", "white", "grey", "gray", "gold", "silver", "teal", "navy", "maroon", "cyan", "magenta", "violet", "indigo", "beige", "turquoise", "lavender", "crimson", "amber", "lime", "olive", "coral", "tan"],
  country: ["france", "spain", "italy", "germany", "japan", "china", "india", "brazil", "canada", "mexico", "egypt", "kenya", "peru", "chile", "cuba", "greece", "turkey", "norway", "sweden", "poland", "russia", "ireland", "portugal", "australia", "argentina", "nigeria", "vietnam", "thailand", "korea", "iran", "iraq", "israel", "jamaica", "morocco", "ghana", "ukraine", "pakistan", "indonesia", "colombia", "denmark", "finland", "austria", "belgium", "switzerland", "england", "scotland", "wales", "usa", "uk", "netherlands"],
  food: ["pizza", "burger", "pasta", "rice", "bread", "cheese", "salad", "soup", "taco", "sushi", "steak", "chicken", "noodles", "sandwich", "curry", "pancake", "waffle", "cake", "cookie", "pie", "donut", "fries", "hotdog", "burrito", "omelette", "toast", "cereal", "yogurt", "pretzel", "popcorn", "lasagna", "dumpling", "kebab", "falafel", "ramen"],
};
export const CAT_LABEL: Record<string, string> = { fruit: "a fruit", animal: "an animal", color: "a colour", country: "a country", food: "a food" };

export type BombPrompt = { kind: "math" | "word" | "keys"; text: string; answer: string };
const ARROWS = ["U", "D", "L", "R"];
export const ARROW_GLYPH: Record<string, string> = { U: "↑", D: "↓", L: "←", R: "→" };

/** A fresh prompt. `level` (passes so far) makes arithmetic and key sequences a little harder over time. */
export function makePrompt(rng: () => number, level: number): BombPrompt {
  const k = rng();
  if (k < 0.4) {
    const hard = level >= 6;
    const op = rng() < 0.5 ? "+" : rng() < 0.5 ? "−" : "×";
    let a = 3 + Math.floor(rng() * (hard ? 40 : 20)), b = 2 + Math.floor(rng() * (hard ? 30 : 15));
    if (op === "×") { a = 2 + Math.floor(rng() * (hard ? 12 : 9)); b = 2 + Math.floor(rng() * (hard ? 12 : 9)); }
    if (op === "−" && b > a) [a, b] = [b, a];
    const ans = op === "+" ? a + b : op === "−" ? a - b : a * b;
    return { kind: "math", text: `${a} ${op} ${b} = ?`, answer: String(ans) };
  }
  if (k < 0.75) {
    const cats = Object.keys(BOMB_CATS);
    const c = cats[Math.floor(rng() * cats.length)];
    return { kind: "word", text: `Name ${CAT_LABEL[c]}`, answer: c };
  }
  const len = Math.min(7, 4 + Math.floor(level / 4));
  const seq = Array.from({ length: len }, () => ARROWS[Math.floor(rng() * 4)]).join("");
  return { kind: "keys", text: seq.split("").map((s) => ARROW_GLYPH[s]).join(" "), answer: seq };
}

/** Is `answer` right for `p`? (word prompts accept any entry of the category list.) */
export function checkPrompt(p: BombPrompt, answer: unknown): boolean {
  const a = cleanAnswer(answer, 24).toLowerCase();
  if (!a) return false;
  if (p.kind === "word") return BOMB_CATS[p.answer].includes(a);
  if (p.kind === "math") return a === p.answer;
  return a.toUpperCase() === p.answer;
}

export type BombView = {
  game: "bomb";
  phase: "play" | "boom" | "over";
  alive: boolean[]; holder: number; prompt: { kind: BombPrompt["kind"]; text: string } | null;
  fuse: 0 | 1 | 2 | 3; // how close it is to blowing: 0 long ... 3 critical (the exact time is secret)
  passes: number; msg: string; lockedUntil: number; now: number;
  boom: number | null; // who just blew up
};

export class BombEngine implements PartyEngine {
  over = false;
  private n: number;
  private bot: boolean[];
  private rng: () => number;
  private alive: boolean[];
  private holder = 0;
  private fuseEnd = 0;
  private prompt: BombPrompt;
  private passes = 0;
  private phase: "play" | "boom" = "play";
  private boomAt = 0;
  private boomWho: number | null = null;
  private lockedUntil = 0;
  private msg = "";
  private botAt = Infinity;
  private botWillErr = false;
  private names: string[];
  private skill: number[];
  private rounds = 0;

  constructor(init: EngineInit) {
    this.n = init.names.length;
    this.names = init.names;
    this.bot = [...init.bot];
    this.rng = init.rng;
    this.alive = new Array(this.n).fill(true);
    this.skill = init.names.map(() => between(init.rng, 0.8, 1.15));
    this.holder = Math.floor(this.rng() * this.n);
    this.prompt = makePrompt(this.rng, 0);
    this.light(init.now);
  }

  private aliveCount = () => this.alive.filter(Boolean).length;

  /** Light a fresh fuse (shorter when fewer players are left). */
  private light(now: number) {
    const k = Math.max(0.55, this.aliveCount() / this.n + 0.25);
    this.fuseEnd = now + between(this.rng, BOMB.fuseMin, BOMB.fuseMax) * Math.min(1, k);
    this.phase = "play";
    this.prompt = makePrompt(this.rng, this.passes);
    this.msg = `${this.names[this.holder]} has the bomb!`;
    this.armBot(now);
  }

  private armBot(now: number) {
    if (this.bot[this.holder]) {
      const base = this.prompt.kind === "keys" ? 2600 : this.prompt.kind === "math" ? 3000 : 2400;
      this.botAt = now + (base * between(this.rng, 0.55, 1.3)) / this.skill[this.holder];
      this.botWillErr = this.rng() < BOMB.botErr;
    } else this.botAt = Infinity;
  }

  private nextAlive(from: number) {
    let i = from;
    do i = (i + 1) % this.n; while (!this.alive[i]);
    return i;
  }

  private pass(now: number) {
    this.passes++;
    const from = this.holder;
    this.holder = this.nextAlive(this.holder);
    this.prompt = makePrompt(this.rng, this.passes);
    this.msg = `${this.names[from]} passes it to ${this.names[this.holder]}!`;
    this.armBot(now);
  }

  winners(): number[] { return this.over ? this.alive.map((a, i) => (a ? i : -1)).filter((i) => i >= 0) : []; }

  act(i: number, a: unknown, now: number): string | null {
    if (this.over) return "The game is over.";
    if (this.phase !== "play") return "Hold on, the bomb just blew!";
    if (i !== this.holder) return "You don't have the bomb.";
    if (now < this.lockedUntil) return "Too fast: try again.";
    const ans = typeof a === "object" && a ? (a as { answer?: unknown }).answer : a;
    if (checkPrompt(this.prompt, ans)) { this.pass(now); return null; }
    this.fuseEnd -= BOMB.wrongPenaltyMs;
    this.lockedUntil = now + BOMB.lockMs;
    this.msg = `${this.names[i]} got it wrong! The fuse burns faster.`;
    return "Wrong!";
  }

  tick(now: number): boolean {
    if (this.over) return false;
    if (this.phase === "boom") {
      if (now < this.boomAt) return false;
      if (this.aliveCount() <= 1) { this.over = true; return true; }
      this.holder = this.nextAlive(this.boomWho ?? this.holder);
      this.boomWho = null;
      this.rounds++;
      this.light(now);
      return true;
    }
    if (now >= this.fuseEnd) {
      this.alive[this.holder] = false;
      this.boomWho = this.holder;
      this.phase = "boom";
      this.boomAt = now + BOMB.boomMs;
      this.msg = `💥 BOOM! ${this.names[this.holder]} is out!`;
      return true;
    }
    if (this.bot[this.holder] && now >= this.botAt) {
      if (this.botWillErr) {
        this.botWillErr = false;
        this.fuseEnd -= BOMB.wrongPenaltyMs;
        this.msg = `${this.names[this.holder]} fumbled it! The fuse burns faster.`;
        this.botAt = now + 1400;
      } else this.pass(now);
      return true;
    }
    return false;
  }

  takeOver(i: number, now: number) {
    this.bot[i] = true;
    this.skill[i] = 0.9;
    if (this.holder === i && this.phase === "play") this.armBot(now);
  }

  view(_i: number, now: number): BombView {
    const left = this.fuseEnd - now;
    return {
      game: "bomb", phase: this.over ? "over" : this.phase, alive: [...this.alive], holder: this.holder,
      prompt: this.phase === "play" && !this.over ? { kind: this.prompt.kind, text: this.prompt.text } : null,
      fuse: left > 10_000 ? 0 : left > 5_500 ? 1 : left > 2_500 ? 2 : 3,
      passes: this.passes, msg: this.msg, lockedUntil: this.lockedUntil, now, boom: this.boomWho,
    };
  }
}
