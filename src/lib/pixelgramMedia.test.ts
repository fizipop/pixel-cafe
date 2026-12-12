import assert from "node:assert/strict";
import { test } from "node:test";
import { applyFilter, cropRect, dataUrlBytes, encodeUnder, fitWithin, hasNewPosts, isDoubleTap, isPhoneKey, storyStep, type Encoder } from "./pixelgramMedia.ts";
import { PG_LIMITS } from "../shared/pixelgram.ts";

test("crop: the biggest centred 1:1 or 4:5 piece, never stretched, and panning stays inside the picture", () => {
  assert.deepEqual(cropRect(1600, 900, "square"), { x: 350, y: 0, w: 900, h: 900 });
  assert.deepEqual(cropRect(900, 1600, "portrait"), { x: 0, y: 238, w: 900, h: 1125 });
  assert.deepEqual(cropRect(1000, 1000, "portrait"), { x: 100, y: 0, w: 800, h: 1000 });
  assert.deepEqual(cropRect(500, 500, "square"), { x: 0, y: 0, w: 500, h: 500 });
  const left = cropRect(1600, 900, "square", -5), right = cropRect(1600, 900, "square", 5);
  assert.equal(left.x, 0); assert.equal(right.x + right.w, 1600);
});

test("fit: shrinks to inside 360x450 keeping its shape, and never enlarges", () => {
  assert.deepEqual(fitWithin(1000, 1000), { w: 360, h: 360 });
  assert.deepEqual(fitWithin(800, 1000), { w: 360, h: 450 });
  assert.deepEqual(fitWithin(3000, 100), { w: 360, h: 12 });
  assert.deepEqual(fitWithin(100, 80), { w: 100, h: 80 });
  for (const [w, h] of [[4032, 3024], [1, 5000], [361, 451]]) { const r = fitWithin(w, h); assert.ok(r.w <= PG_LIMITS.maxW && r.h <= PG_LIMITS.maxH && r.w >= 1 && r.h >= 1); }
});

const px = (w: number, h: number, f: (x: number, y: number) => [number, number, number]) => { const d = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = f(x, y), i = (y * w + x) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255; } return d; };
test("filters: normal leaves pixels alone; mono uses four tones; latte warms; pixelate makes flat blocks; alpha is kept", () => {
  const src = () => px(120, 120, (x, y) => [x * 2, y * 2, (x + y) % 256]);
  const base = src(), same = src(); applyFilter(same, 120, 120, "normal"); assert.deepEqual(same, base);
  const mono = src(); applyFilter(mono, 120, 120, "mono");
  const tones = new Set<string>(); for (let i = 0; i < mono.length; i += 4) { tones.add(`${mono[i]},${mono[i + 1]},${mono[i + 2]}`); assert.equal(mono[i + 3], 255); }
  assert.ok(tones.size >= 2 && tones.size <= 4, `tones: ${tones.size}`);
  const grey = px(4, 4, () => [100, 100, 100]); applyFilter(grey, 4, 4, "latte");
  assert.ok(grey[0] > grey[2], "warm: more red than blue");
  const pix = src(); applyFilter(pix, 120, 120, "pixelate");
  const block = Math.max(2, Math.round(120 / 60));
  for (let x = 0; x < block; x++) assert.deepEqual([pix[x * 4], pix[x * 4 + 1], pix[x * 4 + 2]], [pix[0], pix[1], pix[2]], "one flat colour across a block");
  const white = px(3, 3, () => [255, 255, 255]); applyFilter(white, 3, 3, "latte"); assert.ok(white.every((v) => v <= 255));
});

test("encoding: WebP first, then JPEG, then PNG; the type the browser really returned is what counts (iOS Safari answers PNG for WebP)", () => {
  const fake = (support: string[], size: (mime: string, q: number) => number): Encoder & { asked: string[] } => {
    const asked: string[] = [];
    return { asked, toDataURL: (type = "image/png", q = 1) => { asked.push(`${type}@${q}`); const real = support.includes(type) ? type : "image/png"; return `data:${real};base64,${"A".repeat(Math.ceil((size(real, q) * 4) / 3))}`; } };
  };
  const webp = fake(["image/webp", "image/jpeg", "image/png"], () => 20_000);
  assert.match(encodeUnder(webp)!, /^data:image\/webp/); assert.deepEqual(webp.asked, ["image/webp@0.85"]);
  const lowers = fake(["image/webp", "image/jpeg", "image/png"], (_m, q) => q * 200_000);
  assert.match(encodeUnder(lowers)!, /^data:image\/webp/); assert.ok(lowers.asked.length > 1, "lowers the quality until it fits");
  const safari = fake(["image/jpeg", "image/png"], (m) => (m === "image/jpeg" ? 30_000 : 200_000));
  assert.match(encodeUnder(safari)!, /^data:image\/jpeg/, "no WebP here: JPEG is used");
  const png = fake(["image/png"], () => 40_000); assert.match(encodeUnder(png)!, /^data:image\/png/);
  assert.equal(encodeUnder(fake(["image/png"], () => 500_000)), null, "nothing fits: the caller draws it smaller");
  assert.equal(encodeUnder({ toDataURL: () => { throw new Error("nope"); } }), null);
  assert.equal(dataUrlBytes("data:image/png;base64,QUJD"), 3); assert.equal(dataUrlBytes("data:image/png;base64,QUI="), 2); assert.equal(dataUrlBytes("nonsense"), 0);
  assert.ok(dataUrlBytes(encodeUnder(webp)!) <= PG_LIMITS.imageBytes);
});

test("the P key: toggles the phone, but never while typing or holding a shortcut", () => {
  assert.equal(isPhoneKey({ key: "p", target: { tagName: "DIV" } }), true);
  assert.equal(isPhoneKey({ key: "P", target: { tagName: "CANVAS" } }), true);
  for (const tagName of ["INPUT", "textarea", "SELECT"]) assert.equal(isPhoneKey({ key: "p", target: { tagName } }), false, tagName);
  assert.equal(isPhoneKey({ key: "p", target: { tagName: "DIV", isContentEditable: true } }), false);
  for (const m of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { repeat: true }]) assert.equal(isPhoneKey({ key: "p", target: null, ...m }), false);
  assert.equal(isPhoneKey({ key: "o" }), false);
});

test("double-tap, story stepping and the new-posts badge", () => {
  assert.equal(isDoubleTap(1000, 1200), true); assert.equal(isDoubleTap(1000, 1400), false); assert.equal(isDoubleTap(0, 100), false); assert.equal(isDoubleTap(1000, 900), false);
  assert.equal(storyStep(0, 1, 3), 1); assert.equal(storyStep(2, 1, 3), null, "past the last story the viewer closes");
  assert.equal(storyStep(1, -1, 3), 0); assert.equal(storyStep(0, -1, 3), 0, "back from the first restarts it");
  assert.equal(hasNewPosts(0, 0), false); assert.equal(hasNewPosts(500, 400), true); assert.equal(hasNewPosts(500, 500), false); assert.equal(hasNewPosts(300, 500), false);
});

test("ago: short, friendly times", async () => {
  const { ago } = await import("./pixelgramMedia.ts");
  assert.equal(ago(1000, 1000 + 10_000), "just now"); assert.equal(ago(0, 5 * 60_000), "5m"); assert.equal(ago(0, 3 * 3_600_000), "3h"); assert.equal(ago(0, 30 * 3_600_000), "1d"); assert.equal(ago(5000, 1000), "just now");
});
