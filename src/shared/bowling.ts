// Ten-pin bowling at the Arcade's new Bowling Alley: the physics of one roll, standard scoring, and the Cafe Bean payouts. Cafe Beans
// are a fictional play currency (never bought with real money, cashed out or traded). Everything here is pure: the server rolls the
// ball with it, and the browser replays the very same result as an animation.
export const LANES = 6;
/** Beans to rent a lane for one ten-frame game. */
export const STAKE = 50;
/** Lane coordinates: the lane is 2 wide (x from -1 to 1, 0 = the middle) and y runs from the foul line (0) toward the pins. */
export const PIN_SPACING = 0.58;
const ROW_H = PIN_SPACING * 0.866;
export const BALL_R = 0.205;
export const PIN_R = 0.116;
/** The ten pins, numbered 0..9 in the usual order (the head pin first, the four back-row pins last). */
export const PINS: { id: number; x: number; y: number; row: number }[] = [];
for (let row = 0; row < 4; row++) for (let k = 0; k <= row; k++) PINS.push({ id: PINS.length, x: (k - row / 2) * PIN_SPACING, y: row * ROW_H, row });
export const ALL_PINS = 0b1111111111;
export const popcount = (m: number) => { let n = 0; for (let i = 0; i < 10; i++) if (m & (1 << i)) n++; return n; };
export const standing = (mask: number) => PINS.filter((p) => mask & (1 << p.id)).map((p) => p.id);

/** The best release power is about 0.8 (a meter that is a little past the middle); the further off it is, the wilder the throw. */
export const BEST_POWER = 0.8;
/** The pocket (between the head pin and the 3 pin) is the best place to aim: a right-hander's strike line. */
export const POCKET = 0.13;
/** How far (in lane widths) full spin pulls the ball sideways by the time it reaches the pins. */
export const SPIN_HOOK = 0.3;

function gauss(rng: () => number) {
  const u = Math.max(1e-9, rng()), v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

export type RollResult = {
  /** Where the ball crossed the head pin, -1..1 (beyond about ±0.95 is the gutter). */
  x: number; gutter: boolean;
  /** Pins knocked down by this roll, in the order they fall, with the millisecond each one starts to fall (for the animation). */
  knocked: number[]; delays: number[];
  count: number;
  /** The spin the ball was thrown with, -1 (curls left) .. 1 (curls right). */
  spin?: number;
};

/** One roll of the ball at the pins still standing in `mask`. `aim` -1..1 is the line you aimed at, `power` 0..1 how hard you threw. */
export function rollBall(mask: number, aim: number, power: number, rng: () => number, spin = 0): RollResult {
  spin = clamp(Number.isFinite(spin) ? spin : 0, -1, 1);
  const sigma = 0.2 + 0.5 * Math.abs(power - BEST_POWER) + (power < 0.25 ? 0.2 : 0) + 0.06 * Math.abs(spin); // a hooked ball is a little harder to control
  const x = aim + spin * SPIN_HOOK + gauss(rng) * sigma; // spin curves the ball: it ends up SPIN_HOOK lane-widths over to that side
  if (Math.abs(x) > 0.95) return { x, gutter: true, knocked: [], delays: [], count: 0, spin };
  const knocked: number[] = [], delays: number[] = [];
  const down = (id: number, at: number) => { knocked.push(id); delays.push(Math.round(at)); mask &= ~(1 << id); };
  let energy = 0.45 + Math.min(power, BEST_POWER + 0.05) * 0.75; // a feeble throw runs out of steam; throwing harder than the sweet spot adds only wobble, never punch
  let bx = x;
  const queue: { id: number; impulse: number; at: number }[] = [];
  for (const p of PINS) { // the ball itself, row by row
    if (!(mask & (1 << p.id)) || energy < 0.1) continue;
    const path = x * (1 - 0.08 * (p.y / (3 * ROW_H))) + (bx - x);
    const dx = p.x - path;
    if (Math.abs(dx) < 0.255) {
      down(p.id, p.row * 90 + rng() * 30);
      queue.push({ id: p.id, impulse: energy, at: p.row * 90 });
      energy -= 0.1 + 0.12 * (1 - Math.abs(dx) / 0.255);
      bx += (dx > 0 ? -1 : 1) * 0.03; // knocked a little off line
    }
  }
  while (queue.length) { // pin hits pin: neighbours behind or beside a falling pin may go too
    const { id, impulse, at } = queue.shift()!;
    const a = PINS[id];
    for (const q of PINS) {
      if (!(mask & (1 << q.id))) continue;
      const d = Math.hypot(q.x - a.x, q.y - a.y);
      if (d > 1.1) continue;
      const base = d < 0.65 ? 0.78 : 0.3, dir = q.y >= a.y - 0.01 ? 1 : 0.3;
      if (rng() < clamp(impulse * base * dir, 0, 0.97)) { down(q.id, at + 70 + rng() * 80); queue.push({ id: q.id, impulse: impulse * 0.82, at: at + 90 }); }
    }
  }
  return { x, gutter: false, knocked, delays, count: knocked.length, spin };
}

// ------------------------------------------------------------------------------------------------ scoring
export type Frame = { rolls: number[]; cum: number | null; mark: "" | "X" | "/" };
/** Standard ten-pin scoring for a list of rolls (pins knocked per ball). Frames not yet scorable have `cum` null. */
export function scoreGame(rolls: number[]): { frames: Frame[]; total: number; done: boolean } {
  const frames: Frame[] = [];
  let i = 0, cum = 0, scorable = true;
  for (let f = 0; f < 10; f++) {
    const a = rolls[i], b = rolls[i + 1], c = rolls[i + 2];
    const fr: Frame = { rolls: [], cum: null, mark: "" };
    if (a === undefined) { frames.push(fr); scorable = false; continue; }
    if (f < 9) {
      if (a === 10) { fr.rolls = [10]; fr.mark = "X"; if (b !== undefined && c !== undefined && scorable) { cum += 10 + b + c; fr.cum = cum; } else scorable = false; i += 1; }
      else if (b === undefined) { fr.rolls = [a]; scorable = false; i += 1; }
      else if (a + b === 10) { fr.rolls = [a, b]; fr.mark = "/"; if (c !== undefined && scorable) { cum += 10 + c; fr.cum = cum; } else scorable = false; i += 2; }
      else { fr.rolls = [a, b]; if (scorable) { cum += a + b; fr.cum = cum; } i += 2; }
    } else { // the tenth frame: a strike or a spare earns the extra balls
      fr.rolls = rolls.slice(i, i + 3);
      fr.mark = a === 10 ? "X" : b !== undefined && a + b === 10 ? "/" : "";
      const need = a === 10 || (b !== undefined && a + b === 10) ? 3 : 2;
      if (fr.rolls.length === need && scorable) { cum += fr.rolls.reduce((s, n) => s + n, 0); fr.cum = cum; } else scorable = false;
    }
    frames.push(fr);
  }
  const last = frames[9];
  const need = last.rolls[0] === 10 || (last.rolls.length >= 2 && last.rolls[0] + last.rolls[1] === 10) ? 3 : 2;
  return { frames, total: cum, done: last.rolls.length === need };
}

/** Where the game stands after `rolls`: which frame and ball is next, and whether the pins are reset first. */
export function nextBall(rolls: number[]): { frame: number; ball: number; fresh: boolean; done: boolean } {
  let i = 0;
  for (let f = 1; f <= 9; f++) {
    if (i >= rolls.length) return { frame: f, ball: 1, fresh: true, done: false };
    if (rolls[i] === 10) { i += 1; continue; }
    if (i + 1 >= rolls.length) return { frame: f, ball: 2, fresh: false, done: false };
    i += 2;
  }
  const t = rolls.slice(i);
  if (t.length === 0) return { frame: 10, ball: 1, fresh: true, done: false };
  if (t.length === 1) return { frame: 10, ball: 2, fresh: t[0] === 10, done: false };
  const bonus = t[0] === 10 || t[0] + t[1] === 10;
  if (t.length === 2) return bonus ? { frame: 10, ball: 3, fresh: t[0] === 10 ? t[1] === 10 : t[0] + t[1] === 10, done: false } : { frame: 10, ball: 3, fresh: true, done: true };
  return { frame: 10, ball: 3, fresh: true, done: true };
}

// ------------------------------------------------------------------------------------------------ what goes over the wire
/** What everyone on the floor sees of a lane. */
/** `roll` is the last ball thrown on the lane (everyone on the floor replays it: the ball rolling down and the pins flying). */
export type LaneView = { lane: number; bowler: string | null; frame: number; ball: number; standing: number; total: number; done: boolean; seq: number; roll: { x: number; gutter: boolean; knocked: number[]; delays: number[] } | null };
export type NextBall = { frame: number; ball: number; fresh: boolean; done: boolean };
export type BowlResultMsg = {
  lane: number; roll: RollResult; aim: number; power: number; spin: number; text: string; strike: boolean; spare: boolean; split: boolean;
  /** Beans paid for this ball (a strike or a spare), and the finished-game bonus if it was the last one. */
  reward: number; bonus: number;
  standing: number; frames: Frame[]; total: number; next: NextBall; beans: number;
};
export type BowlStateMsg = { lanes: LaneView[]; mine: { lane: number; standing: number; frames: Frame[]; total: number; next: NextBall } | null; stake: number };
export type BowlCallout = { lane: number; name: string; text: string; strike: boolean; spare: boolean };

// ------------------------------------------------------------------------------------------------ payouts
/** Beans for a strike or a spare, paid the moment it happens. */
export const REWARD = { strike: 3, spare: 1 };
/** A bonus for the finished game, by final score (highest that applies). A perfect 300 is a jackpot. */
export const GAME_BONUS: [score: number, beans: number][] = [[300, 1_500], [250, 300], [200, 100], [170, 40], [140, 18], [110, 8]];
export const gameBonus = (score: number) => GAME_BONUS.find(([s]) => score >= s)?.[1] ?? 0;

/** The callout for a roll. */
export function callout(opts: { strike: boolean; spare: boolean; gutter: boolean; count: number; firstBall: boolean; leftStanding: number; split?: boolean }) {
  if (opts.strike) return "STRIKE!";
  if (opts.spare) return "SPARE!";
  if (opts.gutter) return "Gutter ball...";
  if (opts.count === 0) return "Miss!";
  if (opts.firstBall && opts.split) return `Split! ${opts.count} down`;
  return `${opts.count} down`;
}

/** A split: the head pin is down and the pins left standing are cut into two or more groups that don't touch (a bad spare leave). */
export function isSplit(mask: number): boolean {
  if (mask & 1 || popcount(mask) < 2) return false; // the head pin (pin 0) must be down
  const left = standing(mask), seen = new Set<number>([left[0]]), todo = [left[0]];
  while (todo.length) {
    const a = PINS[todo.pop()!];
    for (const id of left) { const q = PINS[id]; if (!seen.has(id) && Math.hypot(q.x - a.x, q.y - a.y) < PIN_SPACING * 1.05) { seen.add(id); todo.push(id); } }
  }
  return seen.size < left.length;
}
