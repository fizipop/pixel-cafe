// The ten Vault Circuit trials as pure, seeded simulations. The SERVER runs these; a browser only ever sends a button name (`input`) and
// receives what `view` says it may see. There is no way to send a score, a position or a time: everything is decided here from the server's
// clock `t` (milliseconds since the round began). Each sim also enforces its own per-runner cooldowns, so spamming buttons gains nothing.
import type { Rng } from "./arcade.ts";
import type { PgGameId } from "./pixelgames.ts";

export type PgSim = {
  /** A runner pressed a button (`act` is validated against ACT_RE first). */
  input(i: number, act: string, t: number): void;
  /** Advance the world to `t`. */
  step(t: number): void;
  /** True when the round can end before its timer (everyone out, finished or solved). */
  done(): boolean;
  /** Higher is better. Equal scores tie. */
  scores(): number[];
  /** What runner `i` is allowed to see right now. */
  view(i: number, t: number): Record<string, unknown>;
  /** A short label for a runner's result in the standings ("12 m", "3 rounds"...). */
  label(score: number): string;
};

/** The only button names each trial accepts. Anything else is dropped before it can touch the sim. */
export const ACT_RE: Record<PgGameId, RegExp> = {
  freeze: /^tap$/, collapse: /^[udlr]$/, hotcore: /^tap$/, overclock: /^tap$/, lasers: /^[udlr]$/, heist: /^g[0-5]{4}$/,
  mirror: /^[udlr]$/, surge: /^n[0-8]$/, sabotage: /^(run|sab)$/, core: /^tap$/,
};
export const ALIVE_SCORE = 100_000;
const pick = (rng: Rng, n: number) => Math.min(n - 1, Math.floor(rng() * n));
const range = (rng: Rng, lo: number, hi: number) => lo + rng() * (hi - lo);

abstract class Base implements PgSim {
  protected t = 0;
  protected last: number[];
  protected n: number; protected rng: Rng; protected ms: number;
  constructor(n: number, rng: Rng, ms: number) { this.n = n; this.rng = rng; this.ms = ms; this.last = new Array(n).fill(-1e9); }
  /** True (and remembers the time) if runner `i` may act now: at least `gap` ms since the last accepted press. */
  protected gap(i: number, t: number, ms: number) { if (t - this.last[i] < ms) return false; this.last[i] = t; return true; }
  step(t: number) { if (t > this.t) { const from = this.t; this.t = t; this.advance(from, t); } }
  input(i: number, act: string, t: number) { if (i < 0 || i >= this.n) return; this.step(t); this.act(i, act, Math.max(t, this.t)); }
  protected advance(from: number, to: number): void { void from; void to; /* most trials are driven by presses */ }
  protected abstract act(i: number, act: string, t: number): void;
  abstract done(): boolean;
  abstract scores(): number[];
  abstract view(i: number, t: number): Record<string, unknown>;
  label(score: number) { return String(score); }
}

// ------------------------------------------------------------------------------------------------ 1. Signal Freeze
class Freeze extends Base {
  dist: number[]; stun: number[]; private phases: { at: number; go: boolean }[] = [];
  constructor(n: number, rng: Rng, ms: number) {
    super(n, rng, ms);
    this.dist = new Array(n).fill(0); this.stun = new Array(n).fill(0);
    for (let at = 0, go = true; at < ms + 5000; go = !go) { this.phases.push({ at, go }); at += go ? range(rng, 1300, 2800) : range(rng, 1000, 2000); }
  }
  private phase(t: number) { let p = this.phases[0]; for (const q of this.phases) { if (q.at <= t) p = q; else break; } return p; }
  protected act(i: number, _a: string, t: number) {
    if (t < this.stun[i] || !this.gap(i, t, 55)) return;
    const p = this.phase(t);
    if (p.go) this.dist[i]++;
    else if (t - p.at >= 250) { this.dist[i] = Math.max(0, this.dist[i] - 5); this.stun[i] = t + 700; } // (a short grace after the flip covers lag)
  }
  done() { return false; }
  scores() { return [...this.dist]; }
  view(i: number, t: number) { const p = this.phase(t); return { go: p.go, since: Math.round(t - p.at), dist: [...this.dist], stunned: Math.max(0, Math.round(this.stun[i] - t)) }; }
  label(s: number) { return `${s} m`; }
}

// ------------------------------------------------------------------------------------------------ 2. Grid Collapse
const GW = 4, GRID_START = 1500, WARN_MS = 1000, GONE_MS = 700;
class Collapse extends Base {
  pos: number[]; alive: boolean[]; out: number[]; private waves: Set<number>[] = []; private T: number[] = []; private starts: number[] = [];
  private finished = false;
  constructor(n: number, rng: Rng, ms: number) {
    super(n, rng, ms);
    this.pos = Array.from({ length: n }, () => pick(rng, GW * GW)); this.alive = new Array(n).fill(true); this.out = new Array(n).fill(0);
    for (let j = 0, at = GRID_START; at < ms + 3000; j++) {
      const k = Math.min(10, 4 + Math.floor(j / 2)), set = new Set<number>();
      while (set.size < k) set.add(pick(rng, GW * GW));
      const T = Math.max(1800, 2600 - j * 70);
      this.waves.push(set); this.T.push(T); this.starts.push(at); at += T;
    }
  }
  private tile(tile: number, t: number): 0 | 1 | 2 {
    for (let j = 0; j < this.waves.length; j++) {
      if (t < this.starts[j]) return 0;
      if (t >= this.starts[j] + this.T[j]) continue;
      if (!this.waves[j].has(tile)) return 0;
      const ph = t - this.starts[j];
      return ph < WARN_MS ? 1 : ph < WARN_MS + GONE_MS ? 2 : 0;
    }
    return 0;
  }
  private kill(i: number, t: number) { if (!this.alive[i]) return; this.alive[i] = false; this.out[i] = Math.round(t); if (this.alive.filter(Boolean).length <= 1) this.finished = true; }
  protected advance(from: number, to: number) { // a wave's fall moment: whoever is still on a falling tile goes with it
    for (let j = 0; j < this.waves.length; j++) {
      const f = this.starts[j] + WARN_MS;
      if (f > from && f <= to) for (let i = 0; i < this.n; i++) if (this.alive[i] && this.waves[j].has(this.pos[i])) this.kill(i, f);
    }
  }
  protected act(i: number, a: string, t: number) {
    if (!this.alive[i] || this.finished || !this.gap(i, t, 130)) return;
    const x = this.pos[i] % GW, y = Math.floor(this.pos[i] / GW);
    const nx = x + (a === "r" ? 1 : a === "l" ? -1 : 0), ny = y + (a === "d" ? 1 : a === "u" ? -1 : 0);
    if (nx < 0 || ny < 0 || nx >= GW || ny >= GW) return;
    this.pos[i] = ny * GW + nx;
    if (this.tile(this.pos[i], t) === 2) this.kill(i, t); // stepped onto a tile that has already fallen
  }
  done() { return this.finished; }
  scores() { return this.alive.map((a, i) => (a ? ALIVE_SCORE : this.out[i])); }
  view(i: number, t: number) { return { tiles: Array.from({ length: GW * GW }, (_, k) => this.tile(k, t)), pos: [...this.pos], alive: [...this.alive], w: GW }; }
  label(s: number) { return s >= ALIVE_SCORE ? "survived" : `${(s / 1000).toFixed(1)} s`; }
}

// ------------------------------------------------------------------------------------------------ 3. Hot Core relay
const HOT_NEED = 7;
class HotCore extends Base {
  alive: boolean[]; out: number[]; holder: number; charge = 0; private fuseAt: number; private lockUntil = 800; private blasts = 0; private ended = false; private blastAt = -1;
  constructor(n: number, rng: Rng, ms: number) {
    super(n, rng, ms);
    this.alive = new Array(n).fill(true); this.out = new Array(n).fill(0);
    this.holder = pick(rng, n); this.fuseAt = 5000 + rng() * 3000;
  }
  private living() { return this.alive.map((a, i) => (a ? i : -1)).filter((i) => i >= 0); }
  protected advance(_f: number, to: number) {
    while (!this.ended && this.fuseAt <= to) {
      const at = this.fuseAt;
      this.alive[this.holder] = false; this.out[this.holder] = Math.round(at); this.blasts++; this.blastAt = at;
      const l = this.living();
      if (l.length <= 1) { this.ended = true; return; }
      this.holder = l[pick(this.rng, l.length)]; this.charge = 0; this.lockUntil = at + 800;
      this.fuseAt = at + 800 + Math.max(2600, 6000 - 500 * this.blasts) + this.rng() * 2000;
    }
  }
  protected act(i: number, _a: string, t: number) {
    if (this.ended || i !== this.holder || !this.alive[i] || t < this.lockUntil || !this.gap(i, t, 45)) return;
    if (++this.charge < HOT_NEED) return;
    const others = this.living().filter((k) => k !== i);
    if (!others.length) return;
    this.holder = others[pick(this.rng, others.length)]; this.charge = 0; this.lockUntil = t + 300; // (the fuse keeps burning: a pass does not reset it)
  }
  done() { return this.ended; }
  scores() { return this.alive.map((a, i) => (a ? ALIVE_SCORE : this.out[i])); }
  view(i: number, t: number) { return { holder: this.holder, alive: [...this.alive], charge: this.charge, need: HOT_NEED, locked: t < this.lockUntil, blast: this.blastAt >= 0 && t - this.blastAt < 700 }; }
  label(s: number) { return s >= ALIVE_SCORE ? "survived" : `out ${(s / 1000).toFixed(1)} s`; }
}

// ------------------------------------------------------------------------------------------------ 4. Overclock Tug
const PULSE = 1000, WIN_FROM = 550, WIN_TO = 850;
const inWindow = (t: number) => { const p = ((t % PULSE) + PULSE) % PULSE; return p >= WIN_FROM && p < WIN_TO; };
class Overclock extends Base {
  pts: number[];
  constructor(n: number, rng: Rng, ms: number) { super(n, rng, ms); this.pts = new Array(n).fill(0); }
  protected act(i: number, _a: string, t: number) { if (!this.gap(i, t, 70)) return; this.pts[i] = Math.max(0, this.pts[i] + (inWindow(t) ? 3 : -1)); }
  done() { return false; }
  scores() { return [...this.pts]; }
  view(_i: number, t: number) { return { pts: [...this.pts], phase: Math.round(((t % PULSE) + PULSE) % PULSE), from: WIN_FROM, to: WIN_TO, period: PULSE }; }
  label(s: number) { return `${s} charge`; }
}

// ------------------------------------------------------------------------------------------------ 5. Laser Labyrinth
const LR = 12, LC = 5;
class Lasers extends Base {
  row: number[]; col: number[]; best: number[]; zaps: number[]; stun: number[]; fin: number[];
  private beams: { a: number; b: number; step: number; dir: number; phase: number }[] = [];
  constructor(n: number, rng: Rng, ms: number) {
    super(n, rng, ms);
    this.row = new Array(n).fill(0); this.col = Array.from({ length: n }, (_, i) => i % LC); this.best = new Array(n).fill(0);
    this.zaps = new Array(n).fill(0); this.stun = new Array(n).fill(0); this.fin = new Array(n).fill(-1);
    for (let r = 0; r <= LR; r++) {
      const a = pick(rng, LC);
      this.beams.push({ a, b: (a + 1 + pick(rng, LC - 1)) % LC, step: Math.round(range(rng, 1200, 2000)), dir: rng() < 0.5 ? 1 : -1, phase: pick(rng, 4000) });
    }
  }
  private mask(r: number, t: number) {
    if (r <= 0 || r >= LR) return 0;
    const b = this.beams[r], s = Math.floor((t + b.phase) / b.step), sh = (x: number) => (((x + b.dir * s) % LC) + LC) % LC;
    return (1 << sh(b.a)) | (1 << sh(b.b));
  }
  private nextShift(r: number, t: number) { const b = this.beams[r]; return b.step - ((t + b.phase) % b.step); }
  private zapIf(i: number, t: number) {
    if (this.fin[i] >= 0 || !(this.mask(this.row[i], t) & (1 << this.col[i]))) return;
    this.row[i] = Math.max(0, this.row[i] - 2); this.zaps[i]++; this.stun[i] = t + 800;
  }
  protected advance(from: number, to: number) { // beams sweep: check everybody on a fine grid so a shift onto you counts
    for (let t = Math.floor(from / 50) * 50 + 50; t <= to; t += 50) for (let i = 0; i < this.n; i++) this.zapIf(i, t);
  }
  protected act(i: number, a: string, t: number) {
    if (this.fin[i] >= 0 || t < this.stun[i] || !this.gap(i, t, 100)) return;
    if (a === "l") this.col[i] = Math.max(0, this.col[i] - 1); else if (a === "r") this.col[i] = Math.min(LC - 1, this.col[i] + 1);
    else if (a === "u") { this.row[i]++; this.best[i] = Math.max(this.best[i], this.row[i]); if (this.row[i] >= LR) { this.fin[i] = Math.round(t); return; } }
    else if (a === "d") this.row[i] = Math.max(0, this.row[i] - 1);
    this.zapIf(i, t);
  }
  done() { return this.fin.every((f) => f >= 0); }
  scores() { return this.fin.map((f, i) => (f >= 0 ? ALIVE_SCORE + (this.ms - f) : this.best[i] * 100 - this.zaps[i])); }
  view(i: number, t: number) {
    return {
      rows: Array.from({ length: LR + 1 }, (_, r) => ({ m: this.mask(r, t), n: r > 0 && r < LR ? Math.round(this.nextShift(r, t)) : 0 })),
      row: [...this.row], col: [...this.col], fin: this.fin.map((f) => f >= 0), stunned: Math.max(0, Math.round(this.stun[i] - t)), rowsTotal: LR, cols: LC,
    };
  }
  label(s: number) { return s >= ALIVE_SCORE ? "escaped" : `row ${Math.max(0, Math.round((s + 0) / 100))}`; }
}

// ------------------------------------------------------------------------------------------------ 6. Vault Heist
const HEIST_MAX = 8;
export type HeistGuess = { g: string; ex: number; mi: number };
class Heist extends Base {
  private code: number[]; hist: HeistGuess[][]; crack: number[]; private bestEx: number[]; private bestMi: number[];
  constructor(n: number, rng: Rng, ms: number) {
    super(n, rng, ms);
    const d = [0, 1, 2, 3, 4, 5];
    for (let k = d.length - 1; k > 0; k--) { const j = pick(rng, k + 1); [d[k], d[j]] = [d[j], d[k]]; }
    this.code = d.slice(0, 4);
    this.hist = Array.from({ length: n }, () => []); this.crack = new Array(n).fill(-1); this.bestEx = new Array(n).fill(0); this.bestMi = new Array(n).fill(0);
  }
  protected act(i: number, a: string, t: number) {
    if (this.crack[i] >= 0 || this.hist[i].length >= HEIST_MAX) return;
    const g = a.slice(1).split("").map(Number);
    if (new Set(g).size !== 4) return; // all four symbols different
    if (!this.gap(i, t, 500)) return;
    const ex = g.filter((x, k) => x === this.code[k]).length, mi = g.filter((x, k) => x !== this.code[k] && this.code.includes(x)).length;
    this.hist[i].push({ g: a.slice(1), ex, mi });
    if (ex > this.bestEx[i] || (ex === this.bestEx[i] && mi > this.bestMi[i])) { this.bestEx[i] = ex; this.bestMi[i] = mi; }
    if (ex === 4) this.crack[i] = Math.round(t);
  }
  done() { return this.hist.every((h, i) => this.crack[i] >= 0 || h.length >= HEIST_MAX); }
  scores() { return this.crack.map((c, i) => (c >= 0 ? 50_000 - this.hist[i].length * 3000 + Math.floor((this.ms - c) / 20) : this.bestEx[i] * 100 + this.bestMi[i] * 10)); }
  view(i: number, t: number) { return { hist: this.hist[i], solved: this.crack.map((c) => c >= 0), tries: this.hist.map((h) => h.length), max: HEIST_MAX, ...(t >= this.ms || this.done() ? { code: this.code.join("") } : {}) }; }
  label(s: number) { return s >= 20_000 ? "cracked" : "not cracked"; }
}

// ------------------------------------------------------------------------------------------------ 7. Mirror Sequence
const MIR_LEN = 40, SHOW_MS = 450;
const MIRROR: Record<string, string> = { u: "d", d: "u", l: "r", r: "l" };
class Mirror extends Base {
  private seq: string[]; level: number[]; prog: number[]; lives: number[]; ready: number[]; cleared: number[]; lastClear: number[]; out: boolean[];
  constructor(n: number, rng: Rng, ms: number) {
    super(n, rng, ms);
    this.seq = Array.from({ length: MIR_LEN }, () => "udlr"[pick(rng, 4)]);
    this.level = new Array(n).fill(1); this.prog = new Array(n).fill(0); this.lives = new Array(n).fill(3); this.ready = new Array(n).fill(900 + SHOW_MS);
    this.cleared = new Array(n).fill(0); this.lastClear = new Array(n).fill(0); this.out = new Array(n).fill(false);
  }
  protected act(i: number, a: string, t: number) {
    if (this.out[i] || t < this.ready[i] || !this.gap(i, t, 70)) return;
    if (a === MIRROR[this.seq[this.prog[i]]]) {
      if (++this.prog[i] >= this.level[i]) {
        this.cleared[i] = this.level[i]; this.lastClear[i] = Math.round(t);
        if (++this.level[i] > MIR_LEN) { this.out[i] = true; return; }
        this.prog[i] = 0; this.ready[i] = t + 400 + this.level[i] * SHOW_MS;
      }
    } else {
      this.prog[i] = 0;
      if (--this.lives[i] <= 0) this.out[i] = true; else this.ready[i] = t + 600 + this.level[i] * SHOW_MS; // the sequence is shown again
    }
  }
  done() { return this.out.every(Boolean); }
  scores() { return this.cleared.map((c, i) => (c > 0 ? c * 1000 + Math.floor((this.ms - this.lastClear[i]) / 100) : 0)); }
  view(i: number, t: number) {
    return { level: this.level[i], show: this.out[i] ? "" : this.seq.slice(0, this.level[i]).join(""), prog: this.prog[i], lives: this.lives[i], readyIn: Math.max(0, Math.round(this.ready[i] - t)), showMs: SHOW_MS, cleared: [...this.cleared], out: [...this.out] };
  }
  label(s: number) { return `${Math.floor(s / 1000)} cleared`; }
}

// ------------------------------------------------------------------------------------------------ 8. Surge Blitz
type SurgeEv = { at: number; node: number; ttl: number; by: number; claimedAt: number };
class Surge extends Base {
  pts: number[]; private evs: SurgeEv[] = [];
  constructor(n: number, rng: Rng, ms: number) {
    super(n, rng, ms);
    this.pts = new Array(n).fill(0);
    const nodes: number[] = [];
    for (let at = 900, k = 0; at < ms; k++) {
      let node = pick(rng, 9);
      while (nodes.slice(-3).includes(node)) node = pick(rng, 9);
      nodes.push(node);
      this.evs.push({ at, node, ttl: Math.max(750, 1150 - k * 8), by: -1, claimedAt: -1 });
      at += Math.max(420, 720 - k * 6);
    }
  }
  protected act(i: number, a: string, t: number) {
    if (!this.gap(i, t, 60)) return;
    const node = Number(a.slice(1));
    const ev = this.evs.find((e) => e.node === node && e.by < 0 && t >= e.at && t < e.at + e.ttl);
    if (ev) { ev.by = i; ev.claimedAt = t; this.pts[i] += t - ev.at < 350 ? 3 : 2; return; }
    if (this.evs.some((e) => e.node === node && e.by >= 0 && t - e.claimedAt < 350 && t >= e.at)) return; // someone just beat you to it: no penalty
    this.pts[i]--;
  }
  done() { return false; }
  scores() { return [...this.pts]; }
  view(_i: number, t: number) {
    const lit = new Array<number>(9).fill(0), by = new Array<number>(9).fill(-1);
    for (const e of this.evs) {
      if (t < e.at || t >= e.at + e.ttl + 300) continue;
      if (e.by < 0) { if (t < e.at + e.ttl) lit[e.node] = 1; } else if (t - e.claimedAt < 500) { lit[e.node] = 2; by[e.node] = e.by; }
    }
    return { lit, by, pts: [...this.pts] };
  }
  label(s: number) { return `${s} pts`; }
}

// ------------------------------------------------------------------------------------------------ 9. Sabotage Lane
class Sabotage extends Base {
  dist: number[]; charges: number[]; stun: number[]; immune: number[]; private nextCharge: number[]; private lastSab: number[];
  constructor(n: number, rng: Rng, ms: number) {
    super(n, rng, ms);
    this.lastSab = new Array(n).fill(-1e9); this.dist = new Array(n).fill(0); this.charges = new Array(n).fill(1); this.stun = new Array(n).fill(0); this.immune = new Array(n).fill(0); this.nextCharge = new Array(n).fill(6000);
  }
  protected advance(_f: number, to: number) { for (let i = 0; i < this.n; i++) while (this.nextCharge[i] <= to) { this.charges[i] = Math.min(2, this.charges[i] + 1); this.nextCharge[i] += 6000; } }
  protected act(i: number, a: string, t: number) {
    if (t < this.stun[i]) return;
    if (a === "run") { if (this.gap(i, t, 65)) this.dist[i]++; return; }
    if (this.charges[i] <= 0 || t - this.lastSab[i] < 300) return;
    this.lastSab[i] = t;
    let tgt = -1;
    for (let k = 0; k < this.n; k++) if (k !== i && this.dist[k] > this.dist[i] && (tgt < 0 || this.dist[k] < this.dist[tgt])) tgt = k; // the runner just ahead
    if (tgt < 0 || t < this.immune[tgt]) return;
    this.charges[i]--; this.stun[tgt] = t + 1500; this.immune[tgt] = t + 3500;
  }
  done() { return false; }
  scores() { return [...this.dist]; }
  view(i: number, t: number) { return { dist: [...this.dist], charges: this.charges[i], stunned: this.dist.map((_, k) => t < this.stun[k]), me: Math.max(0, Math.round(this.stun[i] - t)) }; }
  label(s: number) { return `${s} m`; }
}

// ------------------------------------------------------------------------------------------------ 10. Final Core
class Core extends Base {
  infl: number[]; hold: number[]; owner = -1;
  constructor(n: number, rng: Rng, ms: number) { super(n, rng, ms); this.infl = new Array(n).fill(0); this.hold = new Array(n).fill(0); }
  protected advance(from: number, to: number) {
    for (let t = from; t < to; ) {
      const dt = Math.min(50, to - t); t += dt;
      const f = Math.pow(0.55, dt / 1000);
      for (let i = 0; i < this.n; i++) this.infl[i] *= f;
      let lead = 0;
      for (let i = 1; i < this.n; i++) if (this.infl[i] > this.infl[lead]) lead = i;
      if (this.owner < 0) { if (this.infl[lead] >= 10) this.owner = lead; }
      else if (lead !== this.owner && this.infl[lead] > this.infl[this.owner] * 1.15 + 4) this.owner = lead;
      else if (this.infl[this.owner] < 3) this.owner = -1;
      if (this.owner >= 0) this.hold[this.owner] += dt;
    }
  }
  protected act(i: number, _a: string, t: number) { if (this.gap(i, t, 60)) this.infl[i] += 6; }
  done() { return false; }
  scores() { return this.hold.map((h) => Math.round(h)); }
  view() { return { infl: this.infl.map((x) => Math.round(x)), owner: this.owner, hold: this.hold.map((h) => Math.round(h / 100) / 10) }; }
  label(s: number) { return `${(s / 1000).toFixed(1)} s held`; }
}

const MAKERS: Record<PgGameId, new (n: number, rng: Rng, ms: number) => PgSim> = {
  freeze: Freeze, collapse: Collapse, hotcore: HotCore, overclock: Overclock, lasers: Lasers, heist: Heist, mirror: Mirror, surge: Surge, sabotage: Sabotage, core: Core,
};
/** A fresh round of trial `id` for `n` runners, seeded by `rng` (so a test can replay it exactly). `ms` is the round timer. */
export function makeSim(id: PgGameId, n: number, rng: Rng, ms: number): PgSim { return new MAKERS[id](n, rng, ms); }
