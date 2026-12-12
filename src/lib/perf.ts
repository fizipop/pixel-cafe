import { capDpr } from "./lifecycle.ts";
// Graphics / Performance mode: Low, Medium, High, or Auto. Pure logic (no Phaser, no DOM) so it can be tested; the game reads the
// current profile and scales its canvas resolution, effect density, frame-rate cap and background animation load to match.
// Auto picks a level from the device (cores, memory, pixel ratio, "reduce motion", data saver) and then watches the real frame rate:
// it steps down when the game keeps running slowly, and climbs back up (never past what the device looked able to do) when it is smooth.

export type PerfLevel = "low" | "medium" | "high";
export type PerfMode = PerfLevel | "auto";
export const PERF_MODES: PerfMode[] = ["auto", "low", "medium", "high"];
export const isPerfMode = (v: unknown): v is PerfMode => typeof v === "string" && (PERF_MODES as string[]).includes(v);

export type PerfProfile = {
  level: PerfLevel;
  /** The game renders into a canvas this fraction of the screen size and is stretched up (the camera zoom compensates, so the view is the same). */
  renderScale: number;
  /** Frame-rate cap (frames per second). */
  fpsCap: number;
  /** How many of the optional particles, falling beans, rising notes and little sparkles are made (0..1). */
  fx: number;
  /** Multiplier on how long ambient canvases (screens, tickers, clocks) wait between redraws. */
  ambient: number;
  /** Additive glow sprites (lamps, monitor glow): costly fill-rate on weak GPUs. */
  glow: boolean;
  /** The soft vignette over every floor. */
  vignette: boolean;
};

export const PROFILES: Record<PerfLevel, PerfProfile> = {
  low: { level: "low", renderScale: 0.6, fpsCap: 30, fx: 0.2, ambient: 3, glow: false, vignette: false },
  medium: { level: "medium", renderScale: 0.8, fpsCap: 60, fx: 0.6, ambient: 1.6, glow: true, vignette: true },
  high: { level: "high", renderScale: 1, fpsCap: 60, fx: 1, ambient: 1, glow: true, vignette: true },
};
export const LEVEL_ORDER: PerfLevel[] = ["low", "medium", "high"];
const stepDown = (l: PerfLevel): PerfLevel => LEVEL_ORDER[Math.max(0, LEVEL_ORDER.indexOf(l) - 1)];
const stepUp = (l: PerfLevel): PerfLevel => LEVEL_ORDER[Math.min(LEVEL_ORDER.length - 1, LEVEL_ORDER.indexOf(l) + 1)];

export type DeviceHints = { cores?: number; memoryGb?: number; dpr?: number; mobile?: boolean; reducedMotion?: boolean; saveData?: boolean };
/** A first guess from what the browser says about the device (everything is optional: no hints means "high"). */
export function detectLevel(h: DeviceHints = {}): PerfLevel {
  if (h.saveData) return "low";
  let score = 2; // start at high
  if (typeof h.cores === "number" && h.cores <= 2) score -= 2; else if (typeof h.cores === "number" && h.cores <= 4) score -= 1;
  if (typeof h.memoryGb === "number" && h.memoryGb <= 2) score -= 2; else if (typeof h.memoryGb === "number" && h.memoryGb <= 4) score -= 1;
  if (h.mobile) score -= 1;
  if (h.reducedMotion) score -= 1;
  return LEVEL_ORDER[Math.max(0, Math.min(2, score))];
}

/**
 * Watches frame times and decides when to change level. One-second windows: three slow windows in a row step down, twenty smooth
 * ones step up (never above `ceiling`), and a step up that is followed by a step down within a minute lowers the ceiling so it never flaps.
 */
export class AutoTuner {
  level: PerfLevel;
  ceiling: PerfLevel;
  private acc = 0;
  private frames = 0;
  private slow = 0;
  private smooth = 0;
  private lastUp = -Infinity;
  private clock = 0;
  constructor(start: PerfLevel, ceiling: PerfLevel = "high") { this.level = start; this.ceiling = ceiling; }

  /** Feed one frame's duration (ms). Returns the new level when it changes. Gaps over half a second (a hidden tab, a pause) are ignored. */
  sample(deltaMs: number): PerfLevel | null {
    if (!(deltaMs > 0) || deltaMs > 500) return null;
    this.acc += deltaMs; this.clock += deltaMs; this.frames++;
    if (this.acc < 1000) return null;
    const fps = (this.frames * 1000) / this.acc;
    this.acc = 0; this.frames = 0;
    const cap = PROFILES[this.level].fpsCap;
    if (fps < Math.min(40, cap * 0.8)) { this.slow++; this.smooth = 0; } else if (fps >= Math.min(57, cap * 0.93)) { this.smooth++; this.slow = 0; } else { this.slow = 0; this.smooth = 0; }
    if (this.slow >= 3 && this.level !== "low") {
      if (this.clock - this.lastUp < 60_000) this.ceiling = stepDown(this.level); // it climbed and fell straight back: that level is too much
      this.level = stepDown(this.level); this.slow = 0; this.smooth = 0;
      return this.level;
    }
    if (this.smooth >= 20 && LEVEL_ORDER.indexOf(this.level) < LEVEL_ORDER.indexOf(this.ceiling)) {
      this.level = stepUp(this.level); this.smooth = 0; this.slow = 0; this.lastUp = this.clock;
      return this.level;
    }
    return null;
  }
}

/** The canvas size for a parent of this size at this render scale (never zero), and the CSS zoom that stretches it back to the parent's size. */
export function renderSize(parentW: number, parentH: number, scale: number): { w: number; h: number; zoom: number } {
  const s = Number.isFinite(scale) ? Math.min(1, Math.max(0.25, scale)) : 1;
  return { w: Math.max(1, Math.round(parentW * s)), h: Math.max(1, Math.round(parentH * s)), zoom: 1 / s };
}

type Store = Pick<Storage, "getItem" | "setItem">;
const KEY = "pixelcafe.graphics.v1";

/** The page-wide graphics setting: the chosen mode, the level it resolves to right now, and a way to listen for changes. */
export class PerfStore {
  mode: PerfMode;
  level: PerfLevel;
  fps = 0;
  private tuner: AutoTuner;
  private base: PerfLevel;
  private subs = new Set<() => void>();
  private store: Store | null;
  private fpsAcc = 0;
  private fpsFrames = 0;

  constructor(hints: DeviceHints = {}, store: Store | null = null) {
    this.store = store;
    this.base = detectLevel(hints);
    let saved: unknown = null;
    try { saved = JSON.parse(store?.getItem(KEY) ?? "null"); } catch { /* ignore */ }
    this.mode = isPerfMode(saved) ? saved : "auto";
    this.tuner = new AutoTuner(this.base, this.base);
    this.level = this.mode === "auto" ? this.base : this.mode;
  }

  get profile(): PerfProfile { return PROFILES[this.level]; }
  subscribe = (fn: () => void) => { this.subs.add(fn); return () => { this.subs.delete(fn); }; };
  private emit() { this.subs.forEach((f) => f()); }
  getVersion = () => `${this.mode}:${this.level}`;

  setMode(mode: PerfMode) {
    if (!isPerfMode(mode)) return;
    this.mode = mode;
    try { this.store?.setItem(KEY, JSON.stringify(mode)); } catch { /* ignore */ }
    if (mode === "auto") { this.tuner = new AutoTuner(this.base, this.base); this.level = this.base; } else this.level = mode;
    this.emit();
  }

  /** Called once per frame by the game. In Auto mode this may change the level. Cheap: a few additions. */
  report(deltaMs: number) {
    if (deltaMs > 0 && deltaMs <= 500) {
      this.fpsAcc += deltaMs; this.fpsFrames++;
      if (this.fpsAcc >= 1000) { this.fps = Math.round((this.fpsFrames * 1000) / this.fpsAcc); this.fpsAcc = 0; this.fpsFrames = 0; }
    }
    if (this.mode !== "auto") return;
    const next = this.tuner.sample(deltaMs);
    if (next && next !== this.level) { this.level = next; this.emit(); }
  }
}

function browserHints(): DeviceHints {
  if (typeof navigator === "undefined") return {};
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return {
    cores: nav.hardwareConcurrency, memoryGb: nav.deviceMemory, dpr: typeof window !== "undefined" ? capDpr(window.devicePixelRatio) : undefined,
    mobile: /Android|iPhone|iPad|Mobile/i.test(nav.userAgent ?? ""),
    reducedMotion: typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches,
    saveData: !!nav.connection?.saveData,
  };
}
/** The one shared setting for this page. */
export const perfStore = new PerfStore(browserHints(), typeof localStorage === "undefined" ? null : localStorage);
