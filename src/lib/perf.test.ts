// Graphics / Performance mode: the device guess, the Auto tuner that steps the level down when the game runs slowly (and back up when it is smooth),
// the saved setting, and the render-size maths. All pure, no browser needed.
import test from "node:test";
import assert from "node:assert/strict";
import { AutoTuner, LEVEL_ORDER, PERF_MODES, PROFILES, PerfStore, detectLevel, isPerfMode, renderSize } from "./perf.ts";

/** Run `seconds` of frames at `fps` (a little extra so every second's window closes); one entry per second, holding the level change if any. */
const feed = (t: AutoTuner, fps: number, seconds: number) => {
  const out: (string | null)[] = [];
  const frame = 1000 / fps;
  for (let s = 0; s < seconds; s++) { let r: string | null = null; for (let i = 0; i < Math.ceil(fps) + 1; i++) r = t.sample(frame) ?? r; out.push(r); }
  return out;
};
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), raw: m }; };

test("the modes and profiles: Auto, Low, Medium, High, each lighter than the next", () => {
  assert.deepEqual(PERF_MODES, ["auto", "low", "medium", "high"]);
  assert.ok(isPerfMode("auto") && isPerfMode("low") && !isPerfMode("ultra") && !isPerfMode(3) && !isPerfMode(null));
  const [l, m, h] = LEVEL_ORDER.map((k) => PROFILES[k]);
  assert.ok(l.renderScale < m.renderScale && m.renderScale < h.renderScale && h.renderScale === 1, "a smaller canvas on weaker settings");
  assert.ok(l.fx < m.fx && m.fx < h.fx && h.fx === 1, "fewer particles and effects");
  assert.ok(l.ambient > m.ambient && m.ambient > h.ambient && h.ambient === 1, "slower background animation");
  assert.ok(l.fpsCap <= m.fpsCap && h.fpsCap === 60);
  assert.equal(l.glow, false); assert.equal(h.glow, true); assert.equal(l.vignette, false);
  for (const p of Object.values(PROFILES)) assert.ok(p.renderScale >= 0.5 && p.renderScale <= 1 && p.fx >= 0.1);
});

test("the device guess: modest hardware starts lower, a data-saver or unknown device is handled, nothing known means high", () => {
  assert.equal(detectLevel({}), "high");
  assert.equal(detectLevel({ cores: 16, memoryGb: 16 }), "high");
  assert.equal(detectLevel({ cores: 4, memoryGb: 8 }), "medium");
  assert.equal(detectLevel({ cores: 2, memoryGb: 2 }), "low");
  assert.equal(detectLevel({ cores: 8, memoryGb: 8, mobile: true }), "medium");
  assert.equal(detectLevel({ cores: 4, memoryGb: 4, mobile: true, reducedMotion: true }), "low");
  assert.equal(detectLevel({ saveData: true, cores: 32 }), "low");
});

test("Auto steps down after three slow seconds, and never below Low", () => {
  const t = new AutoTuner("high");
  assert.deepEqual(feed(t, 20, 2), [null, null], "two slow seconds is a blip");
  assert.equal(feed(t, 20, 1)[0], "medium");
  assert.equal(t.level, "medium");
  assert.deepEqual(feed(t, 15, 3).filter(Boolean), ["low"]);
  assert.deepEqual(feed(t, 5, 10).filter(Boolean), [], "already on Low");
  assert.equal(t.level, "low");
});

test("Auto climbs back after twenty smooth seconds, never past what the device looked able to do, and a climb that fails lowers the ceiling", () => {
  const t = new AutoTuner("low", "medium");
  assert.deepEqual(feed(t, 30, 24).filter(Boolean), ["medium", "low"], "30fps looks smooth on Low (its cap), but is not enough for Medium: it falls straight back");
  assert.equal(t.ceiling, "low", "and Medium is not tried again");
  assert.deepEqual(feed(t, 30, 60).filter(Boolean), []);
  const v = new AutoTuner("low", "medium");
  assert.deepEqual(feed(v, 60, 20).filter(Boolean), ["medium"], "a device that really runs 60 fps keeps it");
  assert.deepEqual(feed(v, 60, 40).filter(Boolean), [], "but never goes past its ceiling");
  const u = new AutoTuner("medium", "high");
  assert.deepEqual(feed(u, 60, 20).filter(Boolean), ["high"]);
  assert.deepEqual(feed(u, 22, 3).filter(Boolean), ["medium"], "too much for this device");
  assert.equal(u.ceiling, "medium", "so it won't try again");
  assert.deepEqual(feed(u, 60, 60).filter(Boolean), []);
  assert.equal(u.level, "medium");
  assert.equal(new AutoTuner("high").sample(NaN), null);
  assert.equal(new AutoTuner("high").sample(-5), null);
});

test("pauses and hidden tabs (huge frame gaps) are ignored: they never push the level down", () => {
  const t = new AutoTuner("high");
  for (let i = 0; i < 20; i++) assert.equal(t.sample(5000), null);
  assert.deepEqual(feed(t, 60, 10).filter(Boolean), []);
  assert.equal(t.level, "high");
});

test("the setting is saved, restored, and Auto only changes the level while in Auto mode", () => {
  const s = mem();
  const a = new PerfStore({ cores: 4, memoryGb: 8 }, s);
  assert.equal(a.mode, "auto"); assert.equal(a.level, "medium");
  let hits = 0; a.subscribe(() => { hits++; });
  a.setMode("low");
  assert.equal(a.level, "low"); assert.equal(hits, 1); assert.equal(JSON.parse(s.raw.get("pixelcafe.graphics.v1")!), "low");
  for (let i = 0; i < 500; i++) a.report(100); // very slow frames
  assert.equal(a.level, "low");
  a.setMode("high");
  for (let i = 0; i < 100; i++) a.report(100);
  assert.equal(a.level, "high", "a chosen mode stays put however slow it is");
  assert.equal(a.profile.renderScale, 1);
  a.setMode("bogus" as never);
  assert.equal(a.mode, "high");
  const b = new PerfStore({ cores: 4, memoryGb: 8 }, s);
  assert.equal(b.mode, "high", "remembered");
  b.setMode("auto");
  assert.equal(b.level, "medium", "Auto starts from the device guess");
  for (let i = 0; i < 4 * 16; i++) b.report(1000 / 15);
  assert.equal(b.level, "low", "steps down when it is slow");
  for (let i = 0; i < 25 * 61; i++) b.report(1000 / 60);
  assert.equal(b.level, "medium", "and climbs back when it is smooth, up to the guess");
  const bad = mem(); bad.setItem("pixelcafe.graphics.v1", "{broken"); assert.equal(new PerfStore({}, bad).mode, "auto");
  bad.setItem("pixelcafe.graphics.v1", JSON.stringify("ultra")); assert.equal(new PerfStore({}, bad).mode, "auto");
  assert.equal(new PerfStore({}, null).mode, "auto");
});

test("the store reports the frame rate once a second, and Auto mode switches level with a notification", () => {
  const s = new PerfStore({}, null);
  for (let i = 0; i < 61; i++) s.report(1000 / 60);
  assert.ok(s.fps >= 58 && s.fps <= 62, `fps ${s.fps}`);
  const seen: string[] = [];
  s.subscribe(() => seen.push(s.level));
  for (let i = 0; i < 3 * 20; i++) s.report(50);
  assert.deepEqual(seen, ["medium"]);
  assert.equal(s.getVersion(), "auto:medium");
});

test("the render size: a smaller canvas stretched back to the parent's size, never zero or silly", () => {
  assert.deepEqual(renderSize(1000, 600, 1), { w: 1000, h: 600, zoom: 1 });
  const r = renderSize(1920, 1080, 0.6);
  assert.deepEqual([r.w, r.h], [1152, 648]);
  assert.ok(Math.abs(r.w * r.zoom - 1920) < 1e-6);
  assert.deepEqual(renderSize(0, 0, 0.8), { w: 1, h: 1, zoom: 1.25 });
  assert.equal(renderSize(1000, 1000, 0.01).w, 250, "never smaller than a quarter");
  assert.equal(renderSize(1000, 1000, 5).w, 1000, "never bigger than the screen");
  assert.equal(renderSize(1000, 1000, NaN).w, 1000);
});
