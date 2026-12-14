// The ten Vault Circuit trials as pure, seeded simulations. The SERVER runs these; a browser only ever sends a button name (`input`) and
// receives what `view` says it may see. There is no way to send a score, a position or a time: everything is decided here from the server's
// clock `t` (milliseconds since the round began). Each sim also enforces its own per-runner cooldowns, so spamming buttons gains nothing.
import type { Rng } from "./arcade.ts";
import type { PgGameId } from "./pixelgames.ts";

export type PgSim = {
  input(i: number, act: string, t: number): void;
  step(t: number): void;
  /** True when the round can end before its timer (everyone out, finished or solved). */
  done(): boolean;
  /** Higher is better. Equal scores tie. */
  scores(): number[];
  /** What runner `i` is allowed to see right now. */
  view(i: number, t: number): Record<string, unknown>;
  label(score: number): string;
};

/** The only button names each trial accepts. Anything else is dropped before it can touch the sim. */
export const ACT_RE: Record<PgGameId, RegExp> = {
  freeze: /^(tap|dash|u|d)$/,
  collapse: /^(?:[udlr]|d[udlr])$/, // a direction walks one tile, "d"+direction dash-shatters two
  hotcore: /^(tap|dash|par)$/,
  overclock: /^(tap|zap)$/,
  lasers: /^[udlrp]$/,
  heist: /^[udlr]$/,
  mirror: /^[udlr]$/,
  surge: /^[udlrj]$/,
  sabotage: /^(run|u|d)$/,
  core: /^(tap|[udlr])$/,
};
export const ALIVE_SCORE = 100_000;
const pick = (rng: Rng, n: number) => Math.min(n - 1, Math.floor(rng() * n));
const range = (rng: Rng, lo: number, hi: number) => lo + rng() * (hi - lo);
const DIRS: Record<string, [number, number]> = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] };

abstract class Base implements PgSim {
  protected t = 0;
  protected last: number[];
  protected n: number; protected rng: Rng; protected ms: number;
  constructor(n: number, rng: Rng, ms: number) { this.n = n; this.rng = rng; this.ms = ms; this.last = new Array(n).fill(-1e9); }
  /** True (and remembers the time) if runner `i` may act now: at least `gap` ms since the last accepted press. */
  protected gap(i: number, t: number, ms: number) { if (t - this.last[i] < ms) return false; this.last[i] = t; return true; }
  step(t: number) { if (t > this.t) { const from = this.t; this.t = t; this.advance(from, t); } }
  input(i: number, act: string, t: number) { if (!Number.isInteger(i) || i < 0 || i >= this.n) return; this.step(t); this.act(i, act, Math.max(t, this.t)); }
  protected advance(from: number, to: number): void { void from; void to; }
  protected abstract act(i: number, act: string, t: number): void;
  abstract done(): boolean;
  abstract scores(): number[];
  abstract view(i: number, t: number): Record<string, unknown>;
  label(score: number) { return String(score); }
}

// ------------------------------------------------------------------------------------------------ 1. Signal Freeze
export const FREEZE_LANES = 3;
/** The pad (if any) at `pos` in `lane`: lane 0 is plain, lane 1 has small boosts, lane 2 has big boosts and traps. Shared so the screen can draw it. */
export function freezePad(lane: number, pos: number): number {
  if (pos <= 0) return 0;
  if (lane === 1 && pos % 10 === 5) return 3;
  if (lane === 2) { if (pos % 14 === 7) return 7; if (pos % 14 === 0) return -5; }
  return 0;
}
const DASH_COST = 35, DASH_M = 6;
class Freeze extends Base {
  dist: number[]; lane: number[]; stun: number[]; private stam: number[]; private stamAt: number[];
  private phases: { at: number; go: boolean; scan: number }[] = [];
  constructor(n: number, rng: Rng, ms: number) {
    super(n, rng, ms);
    this.dist = new Array(n).fill(0); this.stun = new Array(n).fill(0); this.stam = new Array(n).fill(100); this.stamAt = new Array(n).fill(0);
    this.lane = Array.from({ length: n }, (_, i) => i % FREEZE_LANES);
    for (let at = 0, go = true; at < ms + 5000; go = !go) {
      const len = go ? range(rng, 1400, 2800) : range(rng, 1000, 2000);
      this.phases.push({ at, go, scan: go && len > 1700 && rng() < 0.6 ? Math.round(at + range(rng, 500, len - 800)) : -1 }); // the Architect's fake-out scan
      at += len;
    }
  }
  private phase(t: number) { let p = this.phases[0]; for (const q of this.phases) { if (q.at <= t) p = q; else break; } return p; }
  private stamina(i: number, t: number) { return Math.min(100, this.stam[i] + (t - this.stamAt[i]) * 0.02); }
  private advanceTo(i: number, to: number) { // walk the runner forward, taking every pad they cross
    let d = this.dist[i];
    while (d < to) { d++; const v = freezePad(this.lane[i], d); if (v) { if (v > 0) d += v; else d = Math.max(0, d + v); } }
    this.dist[i] = d;
  }
  protected act(i: number, a: string, t: number) {
    if (a === "u" || a === "d") { if (t - this.last[i] >= 150) { this.last[i] = t; this.lane[i] = Math.max(0, Math.min(FREEZE_LANES - 1, this.lane[i] + (a === "u" ? -1 : 1))); } return; }
    if (t < this.stun[i] || !this.gap(i, t, a === "dash" ? 300 : 55)) return;
    let step = 1;
    if (a === "dash") { if (this.stamina(i, t) < DASH_COST) return; this.stam[i] = this.stamina(i, t) - DASH_COST; this.stamAt[i] = t; step = DASH_M; }
    const p = this.phase(t);
    if (p.go) this.advanceTo(i, this.dist[i] + step);
    else if (t - p.at >= 250) { this.dist[i] = Math.max(0, this.dist[i] - 5); this.stun[i] = t + 700; } // (a short grace after the flip covers lag)
  }
  done() { return false; }
  scores() { return [...this.dist]; }
  view(i: number, t: number) {
    const p = this.phase(t);
    return { go: p.go, since: Math.round(t - p.at), scan: p.scan >= 0 && t >= p.scan && t < p.scan + 450, dist: [...this.dist], lane: [...this.lane], stamina: Math.round(this.stamina(i, t)), dashCost: DASH_COST, lanes: FREEZE_LANES, stunned: Math.max(0, Math.round(this.stun[i] - t)) };
  }
  label(s: number) { return `${s} m`; }
}

// ------------------------------------------------------------------------------------------------ 2. Grid Collapse
export const GW = 5;
const COL_START = 1500, WARN_MS = 1000, GONE_MS = 1800, HEAL_MS = 7000, RING_AT = [12_000, 26_000], RING_WARN = 3000, DASH_CD = 3000;
const ringOf = (tile: number) => { const x = tile % GW, y = Math.floor(tile / GW); return Math.min(x, y, GW - 1 - x, GW - 1 - y); };
class Collapse extends Base {
  pos: number[]; alive: boolean[]; out: number[]; private dashAt: number[];
  private hp: number[]; private goneUntil: number[]; private healAt: number[];
  private waves: { start: number; T: number; set: Set<number> }[] = [];
  private ringDone = [false, false]; private finished = false;
  constructor(n: number, rng: Rng, ms: number) {
    super(n, rng, ms);
    this.pos = Array.from({ length: n }, () => pick(rng, GW * GW)); this.alive = new Array(n).fill(true); this.out = new Array(n).fill(0); this.dashAt = new Array(n).fill(0);
    this.hp = new Array(GW * GW).fill(2); this.goneUntil = new Array(GW * GW).fill(0); this.healAt = new Array(GW * GW).fill(0);
    for (let j = 0, at = COL_START; at < ms + 3000; j++) {
      const k = Math.min(13, 6 + Math.floor(j / 2)), set = new Set<number>();
      while (set.size < k) set.add(pick(rng, GW * GW));
      const T = Math.max(1800, 2600 - j * 70);
      this.waves.push({ start: at, T, set }); at += T;
    }
    for (let i = 0; i < n; i++) if (ringOf(this.pos[i]) === 0 && rng() < 0.5) this.pos[i] = 12; // some runners start in the middle
  }
  private void_(tile: number, t: number) { const r = ringOf(tile); return (r === 0 && t >= RING_AT[0]) || (r === 1 && t >= RING_AT[1]); }
  private tile(tile: number, t: number): 0 | 1 | 2 | 3 | 4 {
    if (this.void_(tile, t)) return 3;
    if (t < this.goneUntil[tile]) return 2;
    for (const w of this.waves) { if (t < w.start) break; if (t < w.start + WARN_MS && w.set.has(tile)) return 1; }
    return this.hp[tile] === 1 && t < this.healAt[tile] ? 4 : 0;
  }
  private kill(i: number, t: number) { if (!this.alive[i]) return; this.alive[i] = false; this.out[i] = Math.round(t); if (this.alive.filter(Boolean).length <= 1) this.finished = true; }
  /** One hit on a tile: the first cracks it, the second breaks it (and drops anyone standing on it). */
  private hit(tile: number, t: number) {
    if (this.hp[tile] === 1 && t >= this.healAt[tile]) this.hp[tile] = 2;
    if (--this.hp[tile] > 0) { this.healAt[tile] = t + HEAL_MS; return; }
    this.hp[tile] = 2; this.goneUntil[tile] = t + GONE_MS;
    for (let i = 0; i < this.n; i++) if (this.alive[i] && this.pos[i] === tile) this.kill(i, t);
  }
  protected advance(from: number, to: number) {
    const ev: { at: number; f: () => void }[] = [];
    for (const w of this.waves) { const f = w.start + WARN_MS; if (f > from && f <= to) ev.push({ at: f, f: () => { for (const tl of w.set) this.hit(tl, f); } }); }
    RING_AT.forEach((at, k) => { if (!this.ringDone[k] && at > from && at <= to) ev.push({ at, f: () => { this.ringDone[k] = true; for (let i = 0; i < this.n; i++) if (this.alive[i] && ringOf(this.pos[i]) === k) this.kill(i, at); } }); });
    ev.sort((a, b) => a.at - b.at).forEach((e) => e.f());
  }
  private place(i: number, to: number, t: number) { this.pos[i] = to; const s = this.tile(to, t); if (s === 2 || s === 3) this.kill(i, t); }
  protected act(i: number, a: string, t: number) {
    if (!this.alive[i] || this.finished) return;
    const dash = a.length === 2, [dx, dy] = DIRS[dash ? a[1] : a];
    if (dash ? t < this.dashAt[i] || t - this.last[i] < 130 : !this.gap(i, t, 130)) return;
    const x = this.pos[i] % GW, y = Math.floor(this.pos[i] / GW);
    let nx = x, ny = y;
    for (let s = 0; s < (dash ? 2 : 1); s++) { const cx = nx + dx, cy = ny + dy; if (cx < 0 || cy < 0 || cx >= GW || cy >= GW) break; nx = cx; ny = cy; }
    if (nx === x && ny === y) return;
    this.last[i] = t;
    const to = ny * GW + nx, from = this.pos[i];
    this.place(i, to, t);
    if (!dash) return;
    this.dashAt[i] = t + DASH_CD;
    this.hit(from, t); // the tile you launched from takes a hit
    if (this.alive[i]) for (let j = 0; j < this.n; j++) { // the landing shockwave knocks neighbours one tile away
      if (j === i || !this.alive[j]) continue;
      const jx = this.pos[j] % GW, jy = Math.floor(this.pos[j] / GW);
      if (Math.abs(jx - nx) + Math.abs(jy - ny) !== 1) continue;
      const kx = jx + (jx - nx), ky = jy + (jy - ny);
      if (kx >= 0 && ky >= 0 && kx < GW && ky < GW) this.place(j, ky * GW + kx, t);
    }
  }
  done() { return this.finished; }
  scores() { return this.alive.map((a, i) => (a ? ALIVE_SCORE : this.out[i])); }
  view(i: number, t: number) {
    const next = RING_AT.find((r) => r > t);
    return { tiles: Array.from({ length: GW * GW }, (_, k) => this.tile(k, t)), pos: [...this.pos], alive: [...this.alive], w: GW, dashIn: Math.max(0, Math.round(this.dashAt[i] - t)), ringIn: next !== undefined && next - t < RING_WARN ? Math.round(next - t) : null };
  }
  label(s: number) { return s >= ALIVE_SCORE ? "survived" : `${(s / 1000).toFixed(1)} s`; }
}

// ------------------------------------------------------------------------------------------------ 3. Hot Core
const PARRY_MS = 700, PARRY_CD = 3000, STEAL_CD = 2500, OVERTIME = 28_000;
class HotCore extends Base {
  alive: boolean[]; out: number[]; holder: number; charge = 0;
  private fuseAt: number; private fuseFrom = 0; private lockUntil = 800; private blasts = 0; private ended = false; private blastAt = -1;
  private stun: number[]; private stealAt: number[]; private parAt: number[]; private parUntil: number[];
  constructor(n: number, rng: Rng, ms: number) {
    super(n, rng, ms);
    this.alive = new Array(n).fill(true); this.out = new Array(n).fill(0); this.stun = new Array(n).fill(0); this.stealAt = new Array(n).fill(0); this.parAt = new Array(n).fill(0); this.parUntil = new Array(n).fill(0);
    this.holder = pick(rng, n); this.fuseAt = 5000 + rng() * 3000;
  }
  private living() { return this.alive.map((a, i) => (a ? i : -1)).filter((i) => i >= 0); }
  private need(t: number) { return t >= OVERTIME ? 5 : 7; }
  protected advance(_f: number, to: number) {
    while (!this.ended && this.fuseAt <= to) {
      const at = this.fuseAt;
      this.alive[this.holder] = false; this.out[this.holder] = Math.round(at); this.blasts++; this.blastAt = at;
      const l = this.living();
      if (l.length <= 1) { this.ended = true; return; }
      this.holder = l[pick(this.rng, l.length)]; this.charge = 0; this.lockUntil = at + 800; this.fuseFrom = at + 800;
      const len = Math.max(2600, 6000 - 500 * this.blasts) + this.rng() * 2000;
      this.fuseAt = this.fuseFrom + (at >= OVERTIME ? len * 0.55 : len); // overtime: the fuses surge
    }
  }
  protected act(i: number, a: string, t: number) {
    if (this.ended || !this.alive[i] || t < this.stun[i]) return;
    if (a === "par") { if (t >= this.parAt[i]) { this.parAt[i] = t + PARRY_CD; this.parUntil[i] = t + PARRY_MS; } return; }
    if (a === "dash") { // dash-steal: grab the core from whoever holds it, unless they parry
      if (i === this.holder || t < this.stealAt[i] || t < this.lockUntil) return;
      this.stealAt[i] = t + STEAL_CD;
      if (t < this.parUntil[this.holder]) { this.stun[i] = t + 1500; return; }
      this.stealAt[this.holder] = Math.max(this.stealAt[this.holder], t + 800);
      this.holder = i; this.charge = 0; this.lockUntil = t + 300;
      return;
    }
    if (i !== this.holder || t < this.lockUntil || !this.gap(i, t, 45)) return;
    if (++this.charge < this.need(t)) return;
    const others = this.living().filter((k) => k !== i);
    if (!others.length) return;
    this.holder = others[pick(this.rng, others.length)]; this.charge = 0; this.lockUntil = t + 300; // (the fuse keeps burning: a pass does not reset it)
  }
  done() { return this.ended; }
  scores() { return this.alive.map((a, i) => (a ? ALIVE_SCORE : this.out[i])); }
  view(i: number, t: number) {
    const total = Math.max(1, this.fuseAt - this.fuseFrom);
    return { holder: this.holder, alive: [...this.alive], charge: this.charge, need: this.need(t), locked: t < this.lockUntil, blast: this.blastAt >= 0 && t - this.blastAt < 700, fuse: Math.max(0, Math.min(1, (this.fuseAt - t) / total)), overtime: t >= OVERTIME, stealIn: Math.max(0, Math.round(this.stealAt[i] - t)), parryIn: Math.max(0, Math.round(this.parAt[i] - t)), parrying: t < this.parUntil[i], stunned: Math.max(0, Math.round(this.stun[i] - t)) };
  }
  label(s: number) { return s >= ALIVE_SCORE ? "survived" : `out ${(s / 1000).toFixed(1)} s`; }
}

// ------------------------------------------------------------------------------------------------ 4. Overclock Tug
export const OC = { period: 1400, green: 0.16, gold: 0.05, lockGap: 250, zapCd: 6000, zapFirst: 3000, zapFor: 3000, fast: 1.8 };
const tri = (ph: number) => 1 - Math.abs(2 * (ph - Math.floor(ph)) - 1);
class Overclock extends Base {
  pts: number[]; private ph: number[]; private streak: number[]; private fastUntil: number[]; private zapAt: number[]; private immune: number[];
  constructor(n: number, rng: Rng, ms: number) {
    super(n, rng, ms);
    this.pts = new Array(n).fill(0); this.ph = Array.from({ length: n }, () => rng()); this.streak = new Array(n).fill(0); this.fastUntil = new Array(n).fill(0);
    this.zapAt = new Array(n).fill(OC.zapFirst); this.immune = new Array(n).fill(0);
  }
  protected advance(from: number, to: number) { // each needle sweeps at its own speed (a rival's pulse makes yours jitter faster)
    for (let t = from; t < to; ) {
      const dt = Math.min(20, to - t); t += dt;
      for (let i = 0; i < this.n; i++) this.ph[i] += (dt / OC.period) * (t < this.fastUntil[i] ? OC.fast : 1);
    }
  }
  private mult(i: number) { return 1 + Math.min(3, Math.floor(this.streak[i] / 3)); }
  protected act(i: number, a: string, t: number) {
    if (a === "zap") {
      if (t < this.zapAt[i]) return;
      let tgt = -1;
      for (let k = 0; k < this.n; k++) if (k !== i && t >= this.immune[k] && (tgt < 0 || this.pts[k] > this.pts[tgt])) tgt = k; // the leading rival
      if (tgt < 0) return;
      this.zapAt[i] = t + OC.zapCd; this.fastUntil[tgt] = t + OC.zapFor; this.immune[tgt] = t + OC.zapFor + 2000;
      return;
    }
    if (t - this.last[i] < OC.lockGap) return;
    this.last[i] = t;
    const d = Math.abs(tri(this.ph[i]) - 0.5);
    if (d < OC.gold) { this.pts[i] += 5 * this.mult(i); this.streak[i]++; }
    else if (d < OC.green) { this.pts[i] += 2 * this.mult(i); this.streak[i]++; }
    else { this.pts[i] = Math.max(0, this.pts[i] - 2); this.streak[i] = 0; }
  }
  done() { return false; }
  scores() { return [...this.pts]; }
  view(i: number, t: number) { this.step(t); return { pts: [...this.pts], pos: Math.round(tri(this.ph[i]) * 1000) / 1000, streak: this.streak[i], mult: this.mult(i), green: OC.green, gold: OC.gold, zapIn: Math.max(0, Math.round(this.zapAt[i] - t)), jittered: t < this.fastUntil[i] }; }
  label(s: number) { return `${s} charge`; }
}

// ------------------------------------------------------------------------------------------------ 5. Laser Labyrinth
export const LR = 12, LC = 5;
const PHASE_CD = 3000, PHASE_MS = 600, SHARD = 150;
class Lasers extends Base {
  row: number[]; col: number[]; best: number[]; zaps: number[]; stun: number[]; fin: number[]; shards: number[]; private iframe: number[]; private phaseAt: number[];
  private beams: { a: number; b: number; step: number; dir: number; phase: number }[] = [];
  private shard: { col: number; by: number }[] = [];
  constructor(n: number, rng: Rng, ms: number) {
    super(n, rng, ms);
    this.row = new Array(n).fill(0); this.col = Array.from({ length: n }, (_, i) => i % LC); this.best = new Array(n).fill(0); this.shards = new Array(n).fill(0);
    this.zaps = new Array(n).fill(0); this.stun = new Array(n).fill(0); this.fin = new Array(n).fill(-1); this.iframe = new Array(n).fill(0); this.phaseAt = new Array(n).fill(0);
    for (let r = 0; r <= LR; r++) {
      const a = pick(rng, LC);
      this.beams.push({ a, b: (a + 1 + pick(rng, LC - 1)) % LC, step: Math.round(range(rng, 1200, 2000)), dir: r % 2 ? 1 : -1, phase: pick(rng, 4000) });
      this.shard.push({ col: r % 4 === 0 ? 0 : LC - 1, by: r >= 2 && r < LR && r % 2 === 0 ? -1 : -2 }); // by -2: no shard on this row
    }
  }
  private mask(r: number, t: number) {
    if (r <= 0 || r >= LR) return 0;
    const b = this.beams[r], s = Math.floor((t + b.phase) / b.step), sh = (x: number) => (((x + b.dir * s) % LC) + LC) % LC;
    return (1 << sh(b.a)) | (1 << sh(b.b));
  }
  private nextShift(r: number, t: number) { const b = this.beams[r]; return b.step - ((t + b.phase) % b.step); }
  private zapIf(i: number, t: number) {
    if (this.fin[i] >= 0 || t < this.iframe[i] || !(this.mask(this.row[i], t) & (1 << this.col[i]))) return;
    this.row[i] = Math.max(0, this.row[i] - 2); this.zaps[i]++; this.stun[i] = t + 800;
  }
  private grab(i: number) { const s = this.shard[this.row[i]]; if (s && s.by === -1 && s.col === this.col[i]) { s.by = i; this.shards[i]++; } }
  protected advance(from: number, to: number) { for (let t = Math.floor(from / 50) * 50 + 50; t <= to; t += 50) for (let i = 0; i < this.n; i++) this.zapIf(i, t); }
  protected act(i: number, a: string, t: number) {
    if (this.fin[i] >= 0) return;
    if (a === "p") { if (t >= this.phaseAt[i]) { this.phaseAt[i] = t + PHASE_CD; this.iframe[i] = t + PHASE_MS; } return; } // phase-dash: beams pass through you
    if (t < this.stun[i] || !this.gap(i, t, 100)) return;
    if (a === "l") this.col[i] = Math.max(0, this.col[i] - 1); else if (a === "r") this.col[i] = Math.min(LC - 1, this.col[i] + 1);
    else if (a === "u") { this.row[i]++; this.best[i] = Math.max(this.best[i], this.row[i]); if (this.row[i] >= LR) { this.fin[i] = Math.round(t); return; } }
    else this.row[i] = Math.max(0, this.row[i] - 1);
    this.zapIf(i, t); this.grab(i);
  }
  done() { return this.fin.every((f) => f >= 0); }
  scores() { return this.fin.map((f, i) => (f >= 0 ? ALIVE_SCORE + this.shards[i] * SHARD + Math.floor((this.ms - f) / 10) : this.best[i] * 100 + this.shards[i] * SHARD - this.zaps[i] * 10)); }
  view(i: number, t: number) {
    return {
      rows: Array.from({ length: LR + 1 }, (_, r) => ({ m: this.mask(r, t), n: r > 0 && r < LR ? Math.round(this.nextShift(r, t)) : 0 })),
      shard: this.shard.map((s) => (s.by === -1 ? s.col : -1)), shards: [...this.shards],
      row: [...this.row], col: [...this.col], fin: this.fin.map((f) => f >= 0), stunned: Math.max(0, Math.round(this.stun[i] - t)), phaseIn: Math.max(0, Math.round(this.phaseAt[i] - t)), phasing: t < this.iframe[i], rowsTotal: LR, cols: LC,
    };
  }
  label(s: number) { return s >= ALIVE_SCORE ? "escaped" : `row ${Math.max(0, Math.floor(s / 100))}`; }
}

// ------------------------------------------------------------------------------------------------ 6. Vault Heist
export const HW = 7, HH = 5, HEIST_PADS: [number, number][] = [[0, 2], [HW - 1, 2]], HEIST_CARRY = 4;
export const bankValue = (c: number) => 100 * c + 50 * ((c * (c - 1)) / 2); // 1 core 100, 2 -> 250, 3 -> 450, 4 -> 700: carrying more is worth the risk
const isPad = (x: number, y: number) => HEIST_PADS.some(([px, py]) => px === x && py === y);
class Heist extends Base {
  px: number[]; py: number[]; carry: number[]; pts: number[]; private immune: number[]; private cores: { x: number; y: number }[] = []; private nextSpawn = 2500;
  constructor(n: number, rng: Rng, ms: number) {
    super(n, rng, ms);
    this.px = new Array(n).fill(-1); this.py = new Array(n).fill(-1); this.carry = new Array(n).fill(0); this.pts = new Array(n).fill(0); this.immune = new Array(n).fill(0);
    for (let i = 0; i < n; i++) { let x = 0, y = 0; do { x = pick(rng, HW); y = pick(rng, HH); } while (isPad(x, y) || this.at(x, y) >= 0); this.px[i] = x; this.py[i] = y; }
    for (let k = 0; k < 4; k++) this.spawn();
  }
  private at(x: number, y: number) { for (let i = 0; i < this.n; i++) if (this.px[i] === x && this.py[i] === y) return i; return -1; }
  private spawn() {
    if (this.cores.length >= 6) return;
    for (let tries = 0; tries < 20; tries++) {
      const x = pick(this.rng, HW), y = pick(this.rng, HH);
      if (!isPad(x, y) && !this.cores.some((c) => c.x === x && c.y === y) && this.at(x, y) < 0) { this.cores.push({ x, y }); return; }
    }
  }
  protected advance(_f: number, to: number) { while (this.nextSpawn <= to) { this.spawn(); this.nextSpawn += 2500; } }
  protected act(i: number, a: string, t: number) {
    if (!this.gap(i, t, 110 + 70 * this.carry[i])) return; // heavy cores: every one you carry slows you
    const [dx, dy] = DIRS[a], x = this.px[i] + dx, y = this.py[i] + dy;
    if (x < 0 || y < 0 || x >= HW || y >= HH) return;
    const j = this.at(x, y);
    if (j >= 0) { // bump-steal
      if (this.carry[j] > 0 && t >= this.immune[j] && this.carry[i] < HEIST_CARRY) { this.carry[j]--; this.carry[i]++; this.immune[j] = t + 1500; }
      return;
    }
    this.px[i] = x; this.py[i] = y;
    const c = this.cores.findIndex((k) => k.x === x && k.y === y);
    if (c >= 0 && this.carry[i] < HEIST_CARRY) { this.cores.splice(c, 1); this.carry[i]++; }
    if (isPad(x, y) && this.carry[i] > 0) { this.pts[i] += bankValue(this.carry[i]); this.carry[i] = 0; } // extraction: banked for good
  }
  done() { return false; }
  scores() { return [...this.pts]; }
  view(i: number, t: number) { return { w: HW, h: HH, pads: HEIST_PADS, cores: this.cores.map((c) => ({ ...c })), px: [...this.px], py: [...this.py], carry: [...this.carry], pts: [...this.pts], immune: this.immune.map((m) => t < m), max: HEIST_CARRY, slow: 110 + 70 * this.carry[i] }; }
  label(s: number) { return `${s} banked`; }
}

// ------------------------------------------------------------------------------------------------ 7. Mirror Sequence
const MIR_LEN = 40, SHOW_MS = 450, DECOY_FROM = 5;
const MIRROR: Record<string, string> = { u: "d", d: "u", l: "r", r: "l" };
class Mirror extends Base {
  private seq: string[]; private decoy: boolean[]; pts: number[]; level: number[]; prog: number[]; lives: number[]; ready: number[]; cleared: number[]; out: boolean[];
  constructor(n: number, rng: Rng, ms: number) {
    super(n, rng, ms);
    this.seq = Array.from({ length: MIR_LEN }, () => "udlr"[pick(rng, 4)]);
    this.decoy = this.seq.map((_, k) => k >= DECOY_FROM - 1 && rng() < 0.3); // later waves flash decoys you must NOT enter
    this.pts = new Array(n).fill(0); this.level = new Array(n).fill(1); this.prog = new Array(n).fill(0); this.lives = new Array(n).fill(3); this.ready = new Array(n).fill(900 + SHOW_MS);
    this.cleared = new Array(n).fill(0); this.out = new Array(n).fill(false);
  }
  private expected(level: number) { return this.seq.slice(0, level).filter((_, k) => !this.decoy[k]).map((a) => MIRROR[a]); }
  private shown(level: number) { return this.seq.slice(0, level).map((a, k) => (this.decoy[k] ? a.toUpperCase() : a)).join(""); }
  protected act(i: number, a: string, t: number) {
    if (this.out[i] || t < this.ready[i] || !this.gap(i, t, 70)) return;
    const exp = this.expected(this.level[i]);
    if (a === exp[this.prog[i]]) {
      if (++this.prog[i] >= exp.length) {
        const lvl = this.level[i];
        this.pts[i] += lvl * 100 + Math.max(0, Math.round((4000 - (t - this.ready[i])) / 40)); // clear it fast for a speed bonus
        this.cleared[i] = lvl;
        if (++this.level[i] > MIR_LEN) { this.out[i] = true; return; }
        this.prog[i] = 0; this.ready[i] = t + 400 + this.level[i] * SHOW_MS;
      }
    } else {
      this.prog[i] = 0;
      if (--this.lives[i] <= 0) this.out[i] = true; else this.ready[i] = t + 600 + this.level[i] * SHOW_MS; // the pattern is shown again
    }
  }
  done() { return this.out.every(Boolean); }
  scores() { return [...this.pts]; }
  view(i: number, t: number) {
    return { level: this.level[i], show: this.out[i] ? "" : this.shown(this.level[i]), need: this.expected(this.level[i]).length, prog: this.prog[i], lives: this.lives[i], readyIn: Math.max(0, Math.round(this.ready[i] - t)), showMs: SHOW_MS, cleared: [...this.cleared], pts: [...this.pts], out: [...this.out] };
  }
  label(s: number) { return `${s} pts`; }
}

// ------------------------------------------------------------------------------------------------ 8. Surge Blitz
export const SW = 4;
const STRIKE_WARN = 900, JUMP_MS = 500, JUMP_CD = 2500;
type Strike = { at: number; fall: number; tiles: number[]; dead: boolean };
class Surge extends Base {
  pos: number[]; pts: number[]; private stun: number[]; private airUntil: number[]; private jumpAt: number[]; private strikes: Strike[] = [];
  private cells: { tile: number; until: number }[] = []; private nextCell = 1200; private landings: { i: number; at: number }[] = [];
  constructor(n: number, rng: Rng, ms: number) {
    super(n, rng, ms);
    this.pos = Array.from({ length: n }, () => pick(rng, SW * SW)); this.pts = new Array(n).fill(0); this.stun = new Array(n).fill(0); this.airUntil = new Array(n).fill(0); this.jumpAt = new Array(n).fill(0);
    for (let k = 0, at = 1500; at < ms; k++) {
      const count = 1 + (k % 4 === 3 ? 2 : k > 6 ? 1 : 0), tiles: number[] = [];
      while (tiles.length < count) { const x = pick(rng, SW * SW); if (!tiles.includes(x)) tiles.push(x); }
      this.strikes.push({ at, fall: at + STRIKE_WARN, tiles, dead: false });
      at += Math.max(500, 1100 - k * 25);
    }
  }
  private near(a: number, b: number) { return Math.max(Math.abs((a % SW) - (b % SW)), Math.abs(Math.floor(a / SW) - Math.floor(b / SW))) <= 1; }
  protected advance(from: number, to: number) {
    const ev: { at: number; f: () => void }[] = [];
    for (const s of this.strikes) if (s.fall > from && s.fall <= to) ev.push({ at: s.fall, f: () => { if (s.dead) return; for (let i = 0; i < this.n; i++) if (s.tiles.includes(this.pos[i]) && s.fall >= this.airUntil[i]) { this.pts[i] -= 15; this.stun[i] = s.fall + 1000; } } });
    for (const l of this.landings) if (l.at > from && l.at <= to) ev.push({ at: l.at, f: () => { // landing shockwave: breaks nearby strikes and staggers neighbours
      for (const s of this.strikes) if (!s.dead && s.at <= l.at && s.fall > l.at && s.tiles.some((tl) => this.near(tl, this.pos[l.i]))) { s.dead = true; this.pts[l.i] += 3; }
      for (let j = 0; j < this.n; j++) if (j !== l.i && this.near(this.pos[j], this.pos[l.i])) this.stun[j] = Math.max(this.stun[j], l.at + 600);
    } });
    while (this.nextCell <= to) { const at = this.nextCell; ev.push({ at, f: () => { if (this.cells.length < 3) { const tile = pick(this.rng, SW * SW); if (!this.cells.some((c) => c.tile === tile)) this.cells.push({ tile, until: at + 6000 }); } } }); this.nextCell += 1200; }
    ev.sort((a, b) => a.at - b.at).forEach((e) => e.f());
    this.cells = this.cells.filter((c) => c.until > to);
    this.landings = this.landings.filter((l) => l.at > to);
  }
  protected act(i: number, a: string, t: number) {
    if (t < this.stun[i]) return;
    if (a === "j") { if (t >= this.jumpAt[i]) { this.jumpAt[i] = t + JUMP_CD; this.airUntil[i] = t + JUMP_MS; this.landings.push({ i, at: t + JUMP_MS }); } return; }
    if (t < this.airUntil[i] || !this.gap(i, t, 110)) return;
    const [dx, dy] = DIRS[a], x = (this.pos[i] % SW) + dx, y = Math.floor(this.pos[i] / SW) + dy;
    if (x < 0 || y < 0 || x >= SW || y >= SW) return;
    this.pos[i] = y * SW + x;
    const c = this.cells.findIndex((k) => k.tile === this.pos[i]);
    if (c >= 0) { this.cells.splice(c, 1); this.pts[i] += 10; } // collectible charge cell
  }
  done() { return false; }
  scores() { return [...this.pts]; }
  view(i: number, t: number) {
    const warn = new Array<number>(SW * SW).fill(0);
    for (const s of this.strikes) if (!s.dead && t >= s.at && t < s.fall) for (const tl of s.tiles) warn[tl] = Math.max(warn[tl], Math.round(s.fall - t));
    return { w: SW, warn, cells: this.cells.map((c) => c.tile), pos: [...this.pos], pts: [...this.pts], air: this.airUntil.map((u) => t < u), jumpIn: Math.max(0, Math.round(this.jumpAt[i] - t)), stunned: Math.max(0, Math.round(this.stun[i] - t)) };
  }
  label(s: number) { return `${s} pts`; }
}

// ------------------------------------------------------------------------------------------------ 9. Sabotage Lane
export const SAB_LANES = 3;
class Sabotage extends Base {
  dist: number[]; lane: number[]; stun: number[]; private hitBar: Set<number>[]; private barriers: { id: number; lane: number; at: number; until: number; owner: number }[] = []; private nextId = 1;
  private blocked = new Map<number, number>(); private switches = new Map<number, number>();
  constructor(n: number, rng: Rng, ms: number) {
    super(n, rng, ms);
    this.dist = new Array(n).fill(0); this.stun = new Array(n).fill(0); this.lane = Array.from({ length: n }, (_, i) => i % SAB_LANES); this.hitBar = Array.from({ length: n }, () => new Set<number>());
    for (let p = 14; p < 700; p += 11 + pick(rng, 7)) { const free = pick(rng, SAB_LANES); this.blocked.set(p, (7 & ~(1 << free)) & (rng() < 0.4 ? ~(1 << ((free + 1) % SAB_LANES)) : 7)); } // never all lanes blocked
    for (let p = 28; p < 700; p += 30 + pick(rng, 12)) this.switches.set(p, pick(rng, SAB_LANES));
  }
  private stunFor(i: number, t: number, ms: number) { this.stun[i] = Math.max(this.stun[i], t + ms); }
  protected act(i: number, a: string, t: number) {
    if (a === "u" || a === "d") { if (t - this.last[i] >= 120 && t >= this.stun[i]) { this.last[i] = t; this.lane[i] = Math.max(0, Math.min(SAB_LANES - 1, this.lane[i] + (a === "u" ? -1 : 1))); } return; }
    if (t < this.stun[i] || !this.gap(i, t, 65)) return;
    const p = ++this.dist[i];
    const m = this.blocked.get(p);
    if (m !== undefined && m & (1 << this.lane[i])) this.stunFor(i, t, 800); // an obstacle in your lane
    for (const b of this.barriers) if (b.at === p && b.lane === this.lane[i] && b.owner !== i && t < b.until && !this.hitBar[i].has(b.id)) { this.hitBar[i].add(b.id); this.stunFor(i, t, 1000); }
    if (this.switches.get(p) === this.lane[i]) { // a switch: it drops a barrier in front of the nearest rival ahead (or ahead of the chasers, if you lead)
      let ahead = -1;
      for (let k = 0; k < this.n; k++) if (k !== i && this.dist[k] > p && (ahead < 0 || this.dist[k] < this.dist[ahead])) ahead = k;
      const lane = pick(this.rng, SAB_LANES), at = ahead >= 0 ? this.dist[ahead] + 6 : p + 10;
      this.barriers.push({ id: this.nextId++, lane, at, until: t + 6000, owner: i });
      this.barriers = this.barriers.filter((b) => b.until > t - 1000);
    }
  }
  done() { return false; }
  scores() { return [...this.dist]; }
  view(i: number, t: number) {
    const p = this.dist[i];
    const obstacles: { at: number; m: number }[] = [], sw: { at: number; lane: number }[] = [];
    for (let q = p - 2; q <= p + 28; q++) { const m = this.blocked.get(q); if (m !== undefined) obstacles.push({ at: q, m }); const s = this.switches.get(q); if (s !== undefined) sw.push({ at: q, lane: s }); }
    return { dist: [...this.dist], lane: [...this.lane], stunned: this.stun.map((s) => t < s), me: Math.max(0, Math.round(this.stun[i] - t)), obstacles, switches: sw, barriers: this.barriers.filter((b) => t < b.until).map((b) => ({ lane: b.lane, at: b.at, mine: b.owner === i })), lanes: SAB_LANES };
  }
  label(s: number) { return `${s} m`; }
}

// ------------------------------------------------------------------------------------------------ 10. Final Core
export const CW = 5;
const CORE_RINGS = [10_000, 28_000], CORE_OVERTIME = 28_000, CORE_HAZARD_FROM = 3000, CORE_HAZARD_EVERY = 4000, CORE_WARN = 1000;
type Zap = { at: number; fall: number; line: "row" | "col"; idx: number };
class Core extends Base {
  pos: number[]; alive: boolean[]; infl: number[]; hold: number[]; owner = -1; private stun: number[]; private zaps: Zap[] = []; private ringDone = [false, false];
  constructor(n: number, rng: Rng, ms: number) {
    super(n, rng, ms);
    this.pos = Array.from({ length: n }, () => pick(rng, CW * CW)); this.alive = new Array(n).fill(true); this.infl = new Array(n).fill(0); this.hold = new Array(n).fill(0); this.stun = new Array(n).fill(0);
    for (let at = CORE_HAZARD_FROM; at < ms; at += CORE_HAZARD_EVERY) this.zaps.push({ at, fall: at + CORE_WARN, line: rng() < 0.5 ? "row" : "col", idx: pick(rng, CW) });
  }
  private inner(p: number) { return Math.max(Math.abs((p % CW) - 2), Math.abs(Math.floor(p / CW) - 2)) <= 1; }
  private ring(p: number) { const x = p % CW, y = Math.floor(p / CW); return Math.min(x, y, CW - 1 - x, CW - 1 - y); }
  private gone(p: number, t: number) { const r = this.ring(p); return (r === 0 && t >= CORE_RINGS[0]) || (r === 1 && t >= CORE_RINGS[1]); }
  private kill(i: number) { if (!this.alive[i]) return; this.alive[i] = false; this.infl[i] = 0; if (this.owner === i) this.owner = -1; }
  protected advance(from: number, to: number) {
    const ev: { at: number; f: () => void }[] = [];
    CORE_RINGS.forEach((at, k) => { if (!this.ringDone[k] && at > from && at <= to) ev.push({ at, f: () => { this.ringDone[k] = true; for (let i = 0; i < this.n; i++) if (this.alive[i] && this.ring(this.pos[i]) === k) this.kill(i); } }); });
    for (const z of this.zaps) if (z.fall > from && z.fall <= to) ev.push({ at: z.fall, f: () => { for (let i = 0; i < this.n; i++) { const x = this.pos[i] % CW, y = Math.floor(this.pos[i] / CW); if (this.alive[i] && (z.line === "row" ? y : x) === z.idx) { this.stun[i] = z.fall + 1000; this.infl[i] *= 0.4; } } } });
    ev.sort((a, b) => a.at - b.at).forEach((e) => e.f());
    for (let t = from; t < to; ) { // influence fades; whoever leads holds the core and scores the time (double in overtime)
      const dt = Math.min(50, to - t); t += dt;
      const f = Math.pow(0.55, dt / 1000);
      for (let i = 0; i < this.n; i++) this.infl[i] *= f;
      let lead = -1;
      for (let i = 0; i < this.n; i++) if (this.alive[i] && (lead < 0 || this.infl[i] > this.infl[lead])) lead = i;
      if (lead < 0) { this.owner = -1; continue; }
      if (this.owner < 0) { if (this.infl[lead] >= 10) this.owner = lead; }
      else if (lead !== this.owner && this.infl[lead] > this.infl[this.owner] * 1.15 + 4) this.owner = lead;
      else if (this.infl[this.owner] < 3) this.owner = -1;
      if (this.owner >= 0) this.hold[this.owner] += dt * (t >= CORE_OVERTIME ? 2 : 1);
    }
  }
  protected act(i: number, a: string, t: number) {
    if (!this.alive[i] || t < this.stun[i]) return;
    if (a === "tap") { if (this.inner(this.pos[i]) && this.gap(i, t, 60)) this.infl[i] += 6; return; } // you must stand near the core to charge it
    if (!this.gap(i, t, 130)) return;
    const [dx, dy] = DIRS[a], x = (this.pos[i] % CW) + dx, y = Math.floor(this.pos[i] / CW) + dy;
    if (x < 0 || y < 0 || x >= CW || y >= CW) return;
    this.pos[i] = y * CW + x;
    if (this.gone(this.pos[i], t)) this.kill(i);
  }
  done() { return false; }
  scores() { return this.hold.map((h) => Math.round(h)); }
  view(i: number, t: number) {
    const warn = new Array<number>(CW * CW).fill(0);
    for (const z of this.zaps) if (t >= z.at && t < z.fall) for (let k = 0; k < CW * CW; k++) if ((z.line === "row" ? Math.floor(k / CW) : k % CW) === z.idx) warn[k] = Math.round(z.fall - t);
    const next = CORE_RINGS.findIndex((r) => r > t);
    return { w: CW, pos: [...this.pos], alive: [...this.alive], infl: this.infl.map((x) => Math.round(x)), owner: this.owner, hold: this.hold.map((h) => Math.round(h / 100) / 10), warn, void: Array.from({ length: CW * CW }, (_, k) => this.gone(k, t)), ringIn: next >= 0 && CORE_RINGS[next] - t < 3000 ? Math.round(CORE_RINGS[next] - t) : null, overtime: t >= CORE_OVERTIME, near: this.inner(this.pos[i]), stunned: Math.max(0, Math.round(this.stun[i] - t)) };
  }
  label(s: number) { return `${(s / 1000).toFixed(1)} s held`; }
}

const MAKERS: Record<PgGameId, new (n: number, rng: Rng, ms: number) => PgSim> = {
  freeze: Freeze, collapse: Collapse, hotcore: HotCore, overclock: Overclock, lasers: Lasers, heist: Heist, mirror: Mirror, surge: Surge, sabotage: Sabotage, core: Core,
};
/** A fresh round of trial `id` for `n` runners, seeded by `rng` (so a test can replay it exactly). `ms` is the round timer. */
export function makeSim(id: PgGameId, n: number, rng: Rng, ms: number): PgSim { return new MAKERS[id](n, rng, ms); }
