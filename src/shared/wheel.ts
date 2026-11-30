// Pure rules for the Big Prize Wheel (Floor 2, casino row): 24 wedges, weighted outcomes, a Free Respin wedge, and the
// wheel's spinning physics. The server rolls which wedge wins (wheelPlay); the browser only replays the spin so that
// the pointer ends exactly on that wedge. Fictional Cafe Beans only.

export type Wedge = { id: string; label: string; mult: number; respin?: boolean; color: string; text: string };

const W = (id: string, label: string, mult: number, color: string, text = "#1f140d", respin = false): Wedge => ({ id, label, mult, color, text, respin });
const Z = W("x0", "0×", 0, "#3a2a5a", "#c8b8e8");
const H = W("x05", "0.5×", 0.5, "#58a6e0");
const O = W("x15", "1.5×", 1.5, "#7fc8a9");
const T = W("x2", "2×", 2, "#f2c36b");
const R = W("rs", "FREE RESPIN", 0, "#ffffff", "#1f140d", true);

/** The 24 wedges clockwise from the pointer. Rare wedges are spread out so no two big ones touch. */
export const WHEEL_WEDGES: Wedge[] = [
  W("x25", "25× JACKPOT", 25, "#ff3b6b", "#fff6e0"), Z, H, O, Z, T,
  H, Z, W("x3", "3×", 3, "#ff8a3a"), O, Z, H,
  W("x10", "10×", 10, "#c06bff", "#fff6e0"), Z, T, H, O, Z,
  W("x5", "5×", 5, "#ff5fa8"), H, Z, T, O, R,
];
export const WEDGE_COUNT = WHEEL_WEDGES.length;
export const JACKPOT_MULT = 25;
export const MAX_RESPINS = 3;

/** Weight of each outcome TYPE (out of WEIGHT_TOTAL); within a type every wedge is equally likely. */
export const WEDGE_WEIGHTS: Record<string, number> = { x0: 400, x05: 250, x15: 140, x2: 90, x3: 42, x5: 20, x10: 10, x25: 2, rs: 70 };
export const WEIGHT_TOTAL = Object.values(WEDGE_WEIGHTS).reduce((a, b) => a + b, 0);

const byId = (id: string) => WHEEL_WEDGES.map((w, i) => (w.id === id ? i : -1)).filter((i) => i >= 0);

/** Pick a wedge index. `allowRespin=false` re-rolls the respin weight away (used after the respin cap). */
export function wheelRoll(rng: () => number, allowRespin = true): number {
  const ids = Object.keys(WEDGE_WEIGHTS).filter((id) => allowRespin || id !== "rs");
  const total = ids.reduce((s, id) => s + WEDGE_WEIGHTS[id], 0);
  let r = rng() * total;
  let pick = ids[ids.length - 1];
  for (const id of ids) { r -= WEDGE_WEIGHTS[id]; if (r < 0) { pick = id; break; } }
  const spots = byId(pick);
  return spots[Math.min(spots.length - 1, Math.floor(rng() * spots.length))];
}

/** One paid spin: any Free Respins chain for free (at most MAX_RESPINS), then a final multiplier wedge. `steps` are every wedge index it stopped on, in order. */
export function wheelPlay(rng: () => number): { steps: number[]; wedge: number; mult: number } {
  const steps: number[] = [];
  for (let i = 0; ; i++) {
    const idx = wheelRoll(rng, i < MAX_RESPINS);
    steps.push(idx);
    if (!WHEEL_WEDGES[idx].respin) return { steps, wedge: idx, mult: WHEEL_WEDGES[idx].mult };
  }
}

/** Exact long-run return per bean staked (a respin just re-spins, so it only removes itself from the distribution). */
export function wheelRtp(): number {
  let ev = 0, w = 0;
  for (const [id, wt] of Object.entries(WEDGE_WEIGHTS)) {
    if (id === "rs") continue;
    ev += wt * WHEEL_WEDGES[byId(id)[0]].mult;
    w += wt;
  }
  return ev / w;
}
/** Chance a paid spin ends on a given multiplier (after respins). */
export function wheelOdds(mult: number): number {
  let hit = 0, w = 0;
  for (const [id, wt] of Object.entries(WEDGE_WEIGHTS)) {
    if (id === "rs") continue;
    w += wt;
    if (WHEEL_WEDGES[byId(id)[0]].mult === mult) hit += wt;
  }
  return hit / w;
}

// ------------------------------------------------------------------------------- physics

export const WEDGE_ANGLE = (Math.PI * 2) / WEDGE_COUNT;
const TAU = Math.PI * 2;
const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Which wedge is under the pointer (at the top) when the wheel has turned `theta` radians clockwise. */
export function wedgeAtPointer(theta: number): number {
  return mod(Math.round(-theta / WEDGE_ANGLE), WEDGE_COUNT);
}

/**
 * The rotation to stop at so wedge `target` sits under the pointer: more than `turns` full turns beyond `from`.
 * `jitter` (-0.4..0.4) nudges it off the exact centre of the wedge, so spins do not all look the same (it never leaves the wedge).
 */
export function landingTheta(from: number, target: number, turns: number, jitter = 0): number {
  const j = Math.max(-0.4, Math.min(0.4, jitter));
  const base = -target * WEDGE_ANGLE - j * WEDGE_ANGLE; // theta ≡ base (mod TAU) puts the target (slightly off-centre) under the pointer
  const min = from + turns * TAU;
  return base + Math.ceil((min - base) / TAU) * TAU;
}

/** Position `t` ms into a `dur` ms spin: starts fast, decelerates smoothly to a stop (quintic ease-out). */
export function thetaAt(from: number, to: number, t: number, dur: number): number {
  const k = Math.max(0, Math.min(1, t / dur));
  return from + (to - from) * (1 - Math.pow(1 - k, 5));
}

/** How many pegs (the wedge borders) the pointer crossed while the wheel turned from `a` to `b` (clockwise). One tick each. */
export function pegsCrossed(a: number, b: number): number {
  return Math.floor(b / WEDGE_ANGLE + 0.5) - Math.floor(a / WEDGE_ANGLE + 0.5);
}

export const SPIN_MS = 4200;
export const RESPIN_MS = 2600;
