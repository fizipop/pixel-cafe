import assert from "node:assert/strict";
import { test } from "node:test";
import { audioNeedsResume, capDpr, isTouchDevice, lastRecoverAt, markRecovered, shouldRecover } from "./lifecycle.ts";
import { isTap } from "./pixelgramMedia.ts";

test("audio: anything but running (suspended, iOS 'interrupted') gets resumed; closed is left alone", () => {
  assert.equal(audioNeedsResume("running"), false); assert.equal(audioNeedsResume("suspended"), true);
  assert.equal(audioNeedsResume("interrupted"), true); assert.equal(audioNeedsResume("closed"), false);
});

test("recovery: reload on return only when the connection died, and never in a loop", () => {
  const base = { visible: true, hadConnection: true, closed: true, now: 100_000, lastRecoverAt: 0 };
  assert.equal(shouldRecover(base), true);
  assert.equal(shouldRecover({ ...base, visible: false }), false, "not while still in the background");
  assert.equal(shouldRecover({ ...base, closed: false }), false, "the connection is fine");
  assert.equal(shouldRecover({ ...base, hadConnection: false }), false, "playing solo: nothing to rejoin");
  assert.equal(shouldRecover({ ...base, lastRecoverAt: 90_000 }), false, "just reloaded 10s ago: the server is really down, don't loop");
  assert.equal(shouldRecover({ ...base, lastRecoverAt: 60_000 }), true);
  const mem = new Map<string, string>(); const st = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  assert.equal(lastRecoverAt(st), 0); markRecovered(123, st); assert.equal(lastRecoverAt(st), 123);
  assert.equal(lastRecoverAt({ getItem: () => { throw new Error("blocked"); } }), 0, "blocked storage is not an error");
});

test("dpr is capped at 2 and never below 1, whatever the device says", () => {
  assert.equal(capDpr(3), 2); assert.equal(capDpr(2.625), 2); assert.equal(capDpr(1.5), 1.5); assert.equal(capDpr(0.5), 1);
  for (const bad of [undefined, NaN, 0, -2, Infinity]) assert.equal(capDpr(bad as number), bad === Infinity ? 1 : 1);
});

test("touch devices: iPhone, iPad (even when it says it is a Mac) and Android; not a desktop Mac", () => {
  assert.equal(isTouchDevice({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" }), true);
  assert.equal(isTouchDevice({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 5 }), true, "iPadOS desktop mode");
  assert.equal(isTouchDevice({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 0 }), false);
  assert.equal(isTouchDevice({ userAgent: "Mozilla/5.0 (Linux; Android 14)" }), true);
  assert.equal(isTouchDevice({ userAgent: "Mozilla/5.0 (Windows NT 10.0)" , maxTouchPoints: 0 }), false);
});

test("double-tap to heart: only a short, nearly still press is a tap, so scrolling the feed never hearts a post", () => {
  const d = { x: 100, y: 100, t: 1000 };
  assert.equal(isTap(d, { x: 103, y: 102, t: 1120 }), true);
  assert.equal(isTap(d, { x: 100, y: 160, t: 1120 }), false, "a vertical scroll");
  assert.equal(isTap(d, { x: 100, y: 100, t: 1600 }), false, "a long press");
  assert.equal(isTap(d, { x: 100, y: 100, t: 900 }), false, "clock going backwards");
});
