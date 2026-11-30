// Pixel Sketch (Skribbl-style): each round one player picks a secret word (from three) and draws it on a shared canvas
// while the others race to guess it. Faster guesses score more. With bots at the table the AI draws recognizable
// pictures stroke by stroke, and the AI guessers guess on a believable schedule.
import { between, cleanAnswer, shuffle, type EngineInit, type PartyEngine } from "./common.ts";

export const CANVAS = { w: 200, h: 150 };
export const PALETTE = ["#1f140d", "#ffffff", "#d9304a", "#ff8a3a", "#f2c36b", "#7fc8a9", "#2f9e5b", "#58a6e0", "#2f4fb0", "#c06bff", "#ff5fa8", "#8a5a2a"];
export const BRUSHES = [2, 4, 7, 12];
export const SKETCH = { pickMs: 14_000, drawMs: 60_000, revealMs: 4_500, maxStrokes: 500, maxPoints: 240, maxRounds: 6 };

export type Stroke = { c: number; w: number; e: boolean; p: number[] }; // colour index, brush index, eraser?, flat [x,y,x,y...]
export type DrawOp = { k: "stroke"; s: Stroke } | { k: "clear" };

// ---------------------------------------------------------------------------------------------- the bot's picture book
type Shape =
  | { t: "circle"; x: number; y: number; r: number; c: number }
  | { t: "rect"; x: number; y: number; w: number; h: number; c: number }
  | { t: "line"; pts: number[]; c: number }
  | { t: "fill"; x: number; y: number; w: number; h: number; c: number }; // scribbled-in block
const circle = (x: number, y: number, r: number, c = 0): Shape => ({ t: "circle", x, y, r, c });
const rect = (x: number, y: number, w: number, h: number, c = 0): Shape => ({ t: "rect", x, y, w, h, c });
const line = (c: number, ...pts: number[]): Shape => ({ t: "line", pts, c });
const fill = (x: number, y: number, w: number, h: number, c: number): Shape => ({ t: "fill", x, y, w, h, c });

export const SKETCH_WORDS: { word: string; shapes: Shape[] }[] = [
  { word: "sun", shapes: [circle(100, 75, 28, 4), fill(80, 60, 40, 30, 4), line(3, 100, 28, 100, 14), line(3, 100, 122, 100, 136), line(3, 40, 75, 26, 75), line(3, 160, 75, 174, 75), line(3, 58, 33, 48, 23), line(3, 142, 117, 152, 127)] },
  { word: "house", shapes: [rect(55, 70, 90, 60, 11), line(2, 45, 72, 100, 25, 155, 72, 45, 72), rect(88, 95, 24, 35, 8), rect(65, 82, 16, 16, 7), rect(120, 82, 16, 16, 7)] },
  { word: "tree", shapes: [rect(92, 85, 16, 50, 11), fill(94, 88, 12, 44, 11), circle(100, 60, 34, 6), fill(75, 45, 50, 30, 6)] },
  { word: "car", shapes: [rect(35, 80, 130, 34, 2), line(2, 60, 80, 78, 52, 128, 52, 146, 80), circle(62, 118, 14, 0), circle(138, 118, 14, 0), fill(50, 86, 100, 22, 2)] },
  { word: "cat", shapes: [circle(100, 85, 36, 0), line(0, 72, 62, 70, 30, 92, 52), line(0, 128, 62, 130, 30, 108, 52), circle(86, 80, 5, 0), circle(114, 80, 5, 0), line(0, 100, 90, 96, 98, 104, 98, 100, 90), line(0, 70, 92, 45, 88), line(0, 130, 92, 155, 88)] },
  { word: "fish", shapes: [circle(95, 75, 36, 7), line(7, 130, 75, 168, 48, 168, 102, 130, 75), circle(78, 68, 5, 0), fill(70, 60, 50, 30, 7)] },
  { word: "flower", shapes: [line(5, 100, 80, 100, 140), circle(100, 62, 10, 4), circle(100, 40, 12, 10), circle(122, 62, 12, 10), circle(100, 84, 12, 10), circle(78, 62, 12, 10), line(5, 100, 115, 120, 100)] },
  { word: "moon", shapes: [circle(100, 75, 40, 4), circle(118, 66, 34, 1), fill(70, 50, 28, 50, 4)] },
  { word: "star", shapes: [line(4, 100, 25, 118, 70, 168, 70, 128, 98, 144, 142, 100, 115, 56, 142, 72, 98, 32, 70, 82, 70, 100, 25), fill(80, 70, 40, 40, 4)] },
  { word: "heart", shapes: [circle(78, 62, 26, 2), circle(122, 62, 26, 2), line(2, 53, 76, 100, 128, 147, 76), fill(60, 55, 80, 40, 2)] },
  { word: "boat", shapes: [line(11, 40, 100, 160, 100, 140, 128, 62, 128, 40, 100), line(0, 100, 100, 100, 30), line(2, 100, 32, 100, 90, 150, 90, 100, 32), fill(106, 60, 36, 28, 2)] },
  { word: "umbrella", shapes: [line(7, 35, 85, 50, 45, 100, 28, 150, 45, 165, 85, 35, 85), fill(55, 55, 90, 28, 7), line(0, 100, 85, 100, 125, 112, 135, 122, 125)] },
  { word: "cake", shapes: [rect(50, 80, 100, 45, 10), fill(52, 82, 96, 41, 10), rect(50, 70, 100, 12, 1), line(2, 75, 70, 75, 50), line(2, 100, 70, 100, 50), line(2, 125, 70, 125, 50), circle(75, 46, 5, 4), circle(100, 46, 5, 4), circle(125, 46, 5, 4)] },
  { word: "clock", shapes: [circle(100, 75, 48, 0), line(0, 100, 75, 100, 42), line(0, 100, 75, 125, 88), circle(100, 75, 4, 0), line(0, 100, 33, 100, 38), line(0, 100, 112, 100, 117), line(0, 58, 75, 63, 75), line(0, 137, 75, 142, 75)] },
  { word: "key", shapes: [circle(60, 75, 22, 4), circle(60, 75, 9, 1), line(4, 82, 75, 168, 75), line(4, 150, 75, 150, 95), line(4, 164, 75, 164, 90)] },
  { word: "snowman", shapes: [circle(100, 110, 32, 0), circle(100, 66, 22, 0), circle(100, 32, 14, 0), circle(95, 28, 2, 0), circle(106, 28, 2, 0), line(3, 100, 33, 120, 36, 100, 38), line(11, 70, 66, 40, 50), line(11, 130, 66, 160, 50), circle(100, 100, 3, 0), circle(100, 115, 3, 0)] },
  { word: "rocket", shapes: [rect(84, 40, 32, 70, 1), line(0, 84, 40, 100, 14, 116, 40), line(2, 84, 40, 100, 12, 116, 40, 84, 40), circle(100, 66, 9, 7), line(2, 84, 95, 62, 120, 84, 110), line(2, 116, 95, 138, 120, 116, 110), line(3, 92, 112, 100, 140, 108, 112)] },
  { word: "mountain", shapes: [line(11, 20, 125, 80, 40, 120, 100, 140, 70, 185, 125, 20, 125), line(1, 62, 62, 80, 40, 98, 62), line(1, 134, 86, 140, 70, 150, 86)] },
  { word: "bike", shapes: [circle(55, 100, 24, 0), circle(145, 100, 24, 0), line(2, 55, 100, 85, 60, 125, 60, 145, 100), line(2, 85, 60, 100, 100, 55, 100), line(0, 100, 100, 118, 58), line(0, 78, 56, 94, 56), line(0, 118, 56, 134, 52)] },
  { word: "kite", shapes: [line(2, 100, 20, 140, 60, 100, 100, 60, 60, 100, 20), line(0, 100, 20, 100, 100), line(0, 60, 60, 140, 60), line(0, 100, 100, 90, 125, 110, 140, 95, 150)] },
  { word: "robot", shapes: [rect(65, 55, 70, 60, 8), rect(80, 25, 40, 28, 8), circle(92, 38, 5, 1), circle(108, 38, 5, 1), line(0, 100, 25, 100, 10), circle(100, 8, 4, 2), rect(45, 62, 18, 40, 8), rect(137, 62, 18, 40, 8), rect(75, 115, 18, 28, 8), rect(107, 115, 18, 28, 8), rect(80, 70, 40, 24, 1)] },
  { word: "pizza", shapes: [line(11, 100, 135, 40, 40, 160, 40, 100, 135), line(4, 40, 40, 160, 40), circle(85, 62, 7, 2), circle(115, 62, 7, 2), circle(100, 90, 7, 2), fill(60, 45, 80, 30, 4)] },
  { word: "cup", shapes: [line(0, 60, 50, 70, 120, 130, 120, 140, 50, 60, 50), line(0, 140, 65, 165, 70, 160, 95, 136, 100), line(0, 90, 35, 90, 22), line(0, 108, 35, 108, 22), fill(64, 58, 72, 26, 11)] },
  { word: "apple", shapes: [circle(88, 85, 32, 2), circle(114, 85, 32, 2), fill(70, 70, 60, 40, 2), line(11, 100, 55, 100, 38), line(5, 100, 42, 118, 32, 112, 50)] },
];

/** Turn a shape into the strokes a person would draw (circles become 24-gon outlines). */
export function shapeStrokes(s: Shape): Stroke[] {
  const mk = (c: number, w: number, p: number[]): Stroke => ({ c, w, e: false, p: p.map((v) => Math.round(v)) });
  if (s.t === "line") return [mk(s.c, 1, s.pts)];
  if (s.t === "rect") return [mk(s.c, 1, [s.x, s.y, s.x + s.w, s.y, s.x + s.w, s.y + s.h, s.x, s.y + s.h, s.x, s.y])];
  if (s.t === "circle") {
    const p: number[] = [];
    for (let k = 0; k <= 24; k++) { const a = (k / 24) * Math.PI * 2; p.push(s.x + Math.cos(a) * s.r, s.y + Math.sin(a) * s.r); }
    return [mk(s.c, 1, p)];
  }
  // a scribble that fills the block with fat zig-zag strokes
  const p: number[] = [];
  for (let y = s.y, k = 0; y <= s.y + s.h; y += 6, k++) p.push(k % 2 ? s.x + s.w : s.x, y, k % 2 ? s.x : s.x + s.w, y);
  return [mk(s.c, 3, p)];
}
export const drawingFor = (word: string): Stroke[] => (SKETCH_WORDS.find((w) => w.word === word)?.shapes ?? []).flatMap(shapeStrokes);

// ---------------------------------------------------------------------------------------------- guessing rules
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
export type GuessKind = "right" | "close" | "wrong";
export function judgeGuess(word: string, guess: unknown): GuessKind {
  const g = norm(cleanAnswer(guess, 30)), w = norm(word);
  if (!g) return "wrong";
  if (g === w) return "right";
  return w.length >= 4 && editDistance(g, w) === 1 ? "close" : "wrong";
}
/** Points for a correct guess `ratio` (0..1) of the drawing time still remaining: 100 up to 500. */
export const guessPoints = (ratio: number) => 100 + Math.round(400 * Math.max(0, Math.min(1, ratio)));
/** The word with unrevealed letters hidden. `reveal` = how many letters are shown (chosen in a fixed order). */
export function maskWord(word: string, reveal: number): string {
  const idx = word.split("").map((_, i) => i);
  const order = [...idx].sort((a, b) => ((a * 7 + 3) % word.length) - ((b * 7 + 3) % word.length) || a - b);
  const shown = new Set(order.slice(0, reveal));
  return word.split("").map((ch, i) => (ch === " " ? "  " : shown.has(i) ? ch : "_")).join(" ");
}

/** Validate a stroke from a browser: right shape, in bounds, bounded size. */
export function cleanStroke(v: unknown): Stroke | null {
  const s = v as { c?: unknown; w?: unknown; e?: unknown; p?: unknown } | null;
  if (!s || typeof s !== "object" || !Array.isArray(s.p)) return null;
  const c = Number.isInteger(s.c) ? (s.c as number) : -1, w = Number.isInteger(s.w) ? (s.w as number) : -1;
  if (c < 0 || c >= PALETTE.length || w < 0 || w >= BRUSHES.length) return null;
  const raw = s.p as unknown[];
  if (raw.length < 2 || raw.length > SKETCH.maxPoints * 2) return null;
  const p: number[] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const x = raw[i], y = raw[i + 1];
    if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    p.push(Math.max(0, Math.min(CANVAS.w, Math.round(x))), Math.max(0, Math.min(CANVAS.h, Math.round(y))));
  }
  return { c, w, e: s.e === true, p };
}

export type FeedItem = { who: number; text: string; kind: "guess" | "correct" | "close" | "sys"; to?: number };
export type SketchView = {
  game: "sketch";
  phase: "pick" | "draw" | "reveal" | "over";
  round: number; rounds: number; drawer: number;
  deadline: number | null; totalMs: number; now: number;
  choices: string[] | null; // the drawer's three words, during "pick"
  word: string | null; // what to show: the real word to the drawer (and to everyone at reveal), else the masked word
  scores: number[]; correct: boolean[];
  feed: FeedItem[];
  drawN: number; // how many canvas ops exist (a client with fewer asks for the canvas)
  gain: number[] | null; // reveal: points earned this round
};

type Bot = { guessAt: number; right: boolean; decoys: number };

export class SketchEngine implements PartyEngine {
  over = false;
  private n: number;
  private bot: boolean[];
  private rng: () => number;
  private scores: number[];
  private round = 0;
  private rounds: number;
  private drawer = 0;
  private phase: "pick" | "draw" | "reveal" = "pick";
  private deadline: number;
  private totalMs = SKETCH.pickMs;
  private choices: string[] = [];
  private word = "";
  private used = new Set<string>();
  private correct: boolean[];
  private gain: number[];
  private feed: FeedItem[] = [];
  readonly ops: DrawOp[] = [];
  private startedDraw = 0;
  private plan: Stroke[] = [];
  private nextStrokeAt = Infinity;
  private bots: Bot[];
  private names: string[];
  private order: number[];

  constructor(init: EngineInit) {
    this.n = init.names.length;
    this.names = init.names;
    this.bot = [...init.bot];
    this.rng = init.rng;
    this.scores = new Array(this.n).fill(0);
    this.correct = new Array(this.n).fill(false);
    this.gain = new Array(this.n).fill(0);
    this.bots = init.names.map(() => ({ guessAt: Infinity, right: true, decoys: 0 }));
    this.rounds = Math.min(SKETCH.maxRounds, Math.max(this.n, 3));
    this.order = shuffle([...Array(this.n).keys()], this.rng);
    this.deadline = init.now;
    this.startRound(init.now);
  }

  private startRound(now: number) {
    this.drawer = this.order[this.round % this.n];
    this.phase = "pick";
    this.totalMs = SKETCH.pickMs;
    this.deadline = now + SKETCH.pickMs;
    const pool = SKETCH_WORDS.map((w) => w.word).filter((w) => !this.used.has(w));
    this.choices = shuffle(pool.length >= 3 ? pool : SKETCH_WORDS.map((w) => w.word), this.rng).slice(0, 3);
    this.correct.fill(false);
    this.gain.fill(0);
    this.ops.length = 0;
    this.ops.push({ k: "clear" });
    this.plan = [];
    this.nextStrokeAt = Infinity;
    this.word = "";
    this.sys(`${this.names[this.drawer]} is choosing a word…`);
    if (this.bot[this.drawer]) this.deadline = now + between(this.rng, 1500, 3000); // a bot picks quickly
  }

  private sys(text: string) { this.feed.push({ who: -1, text, kind: "sys" }); this.feed = this.feed.slice(-24); }

  private choose(word: string, now: number) {
    this.word = word;
    this.used.add(word);
    this.phase = "draw";
    this.totalMs = SKETCH.drawMs;
    this.startedDraw = now;
    this.deadline = now + SKETCH.drawMs;
    this.sys(`${this.names[this.drawer]} is drawing! Guess the word (${word.length} letters).`);
    if (this.bot[this.drawer]) {
      this.plan = drawingFor(word);
      this.nextStrokeAt = now + 1500;
    }
    // AI guessers: each picks a moment (later when the picture is slow to form) and whether it gets it
    this.bots = this.bots.map((_, i) => ({
      guessAt: this.bot[i] && i !== this.drawer ? now + between(this.rng, 0.28, 0.82) * SKETCH.drawMs : Infinity,
      right: this.rng() < 0.85,
      decoys: Math.floor(between(this.rng, 0, 2.2)),
    }));
  }

  private revealCount(now: number) {
    const left = (this.deadline - now) / SKETCH.drawMs;
    return left < 0.25 ? 2 : left < 0.5 ? 1 : 0;
  }

  private award(i: number, now: number) {
    const pts = guessPoints((this.deadline - now) / SKETCH.drawMs) + (this.correct.some(Boolean) ? 0 : 50); // first correct guess gets a bonus
    this.correct[i] = true;
    this.gain[i] += pts;
    this.scores[i] += pts;
    this.feed.push({ who: i, text: `${this.names[i]} guessed it!`, kind: "correct" });
    this.feed = this.feed.slice(-24);
  }

  private guessers = () => [...Array(this.n).keys()].filter((i) => i !== this.drawer);

  private endRound(now: number) {
    const gs = this.guessers();
    const got = gs.filter((i) => this.correct[i]).length;
    const dp = gs.length ? Math.round((300 * got) / gs.length) : 0;
    this.gain[this.drawer] += dp;
    this.scores[this.drawer] += dp;
    this.phase = "reveal";
    this.totalMs = SKETCH.revealMs;
    this.deadline = now + SKETCH.revealMs;
    this.sys(`The word was "${this.word}".`);
  }

  winners(): number[] {
    if (!this.over) return [];
    const best = Math.max(...this.scores);
    return this.scores.map((s, i) => (s === best ? i : -1)).filter((i) => i >= 0);
  }

  act(i: number, a: unknown, now: number): string | null {
    if (this.over) return "The game is over.";
    const x = (a ?? {}) as { type?: unknown; i?: unknown; text?: unknown; stroke?: unknown };
    if (x.type === "pick") {
      if (this.phase !== "pick" || i !== this.drawer) return "You're not picking a word.";
      const w = typeof x.i === "number" ? this.choices[x.i] : undefined;
      if (!w) return "Pick one of the three words.";
      this.choose(w, now);
      return null;
    }
    if (x.type === "stroke" || x.type === "clear") {
      if (this.phase !== "draw" || i !== this.drawer) return "Only the drawer can draw.";
      if (x.type === "clear") { this.ops.push({ k: "clear" }); return null; }
      if (this.ops.length >= SKETCH.maxStrokes) return "The canvas is full: clear it first.";
      const s = cleanStroke(x.stroke);
      if (!s) return "Bad stroke.";
      this.ops.push({ k: "stroke", s });
      return null;
    }
    if (x.type === "guess") {
      if (this.phase !== "draw") return "No round to guess in.";
      if (i === this.drawer) return "The drawer can't guess.";
      if (this.correct[i]) return "You already got it!";
      const text = cleanAnswer(x.text, 30);
      if (!text) return "Type a guess.";
      const k = judgeGuess(this.word, text);
      if (k === "right") {
        this.award(i, now);
        if (this.guessers().every((g) => this.correct[g])) this.endRound(now);
        return null;
      }
      this.feed.push({ who: i, text, kind: k === "close" ? "close" : "guess", to: k === "close" ? i : undefined });
      this.feed = this.feed.slice(-24);
      return null;
    }
    return "Unknown move.";
  }

  tick(now: number): boolean {
    if (this.over) return false;
    if (this.phase === "pick") {
      if (now < this.deadline) return false;
      this.choose(this.choices[Math.floor(this.rng() * this.choices.length)], now); // out of time (or a bot): a random word
      return true;
    }
    if (this.phase === "reveal") {
      if (now < this.deadline) return false;
      if (++this.round >= this.rounds) { this.over = true; return true; }
      this.startRound(now);
      return true;
    }
    let changed = false;
    // a bot drawer lays down its picture one stroke at a time
    if (this.bot[this.drawer] && this.plan.length && now >= this.nextStrokeAt) {
      this.ops.push({ k: "stroke", s: this.plan.shift()! });
      this.nextStrokeAt = now + between(this.rng, 1700, 3200) * (this.plan.length > 6 ? 0.6 : 1);
      changed = true;
    }
    // AI guessers (they need to see a little picture first)
    const seen = this.ops.filter((o) => o.k === "stroke").length;
    for (const i of this.guessers()) {
      const b = this.bots[i];
      if (!this.bot[i] || this.correct[i] || now < b.guessAt || seen < 2) continue;
      if (b.decoys > 0) {
        b.decoys--; b.guessAt = now + between(this.rng, 2500, 6000);
        const decoy = SKETCH_WORDS[Math.floor(this.rng() * SKETCH_WORDS.length)].word;
        if (decoy !== this.word) { this.feed.push({ who: i, text: decoy, kind: "guess" }); this.feed = this.feed.slice(-24); changed = true; }
      } else if (b.right) { this.award(i, now); changed = true; }
      else b.guessAt = Infinity; // this bot never gets it
    }
    if (this.guessers().every((g) => this.correct[g]) || now >= this.deadline) { this.endRound(now); return true; }
    return changed;
  }

  takeOver(i: number, now: number) {
    this.bot[i] = true;
    if (this.phase === "pick" && this.drawer === i) this.deadline = now + 1500;
    else if (this.phase === "draw" && this.drawer === i) { this.plan = drawingFor(this.word); this.nextStrokeAt = now + 1200; }
    else if (this.phase === "draw") this.bots[i] = { guessAt: now + between(this.rng, 4000, 20000), right: true, decoys: 0 };
  }

  view(i: number, now: number): SketchView {
    const isDrawer = i === this.drawer;
    const word = this.phase === "pick" || this.over ? null : isDrawer || this.phase === "reveal" || this.correct[i] ? this.word : maskWord(this.word, this.revealCount(now));
    return {
      game: "sketch", phase: this.over ? "over" : this.phase, round: this.round + 1, rounds: this.rounds, drawer: this.drawer,
      deadline: this.over ? null : this.deadline, totalMs: this.totalMs, now,
      choices: this.phase === "pick" && isDrawer ? this.choices : null,
      word, scores: [...this.scores], correct: [...this.correct],
      feed: this.feed.filter((f) => f.to === undefined || f.to === i), drawN: this.ops.length,
      gain: this.phase === "reveal" ? [...this.gain] : null,
    };
  }
}
