// The browser side of Pixelgram, as plain functions (no React, nothing that needs a real canvas, so they can be tested):
// where to crop, how big to draw, the colour filters, which format to encode, and a few small rules (the P key, double-tap, story steps).
// Every picture that leaves the browser is re-drawn on an off-screen canvas first: that is what strips EXIF and GPS data, because the
// new picture only contains pixels.
import { PG_LIMITS, PG_MIMES } from "../shared/pixelgram.ts";

export type Aspect = "square" | "portrait"; // 1:1 or 4:5, like the real thing
export const ASPECT_RATIO: Record<Aspect, number> = { square: 1, portrait: 4 / 5 };

/** The biggest centred rectangle of the source with the wanted shape (so nothing is stretched), shifted by `pan` (-1..1) along the long side. */
export function cropRect(srcW: number, srcH: number, aspect: Aspect, pan = 0): { x: number; y: number; w: number; h: number } {
  const want = ASPECT_RATIO[aspect];
  let w = srcW, h = srcH;
  if (srcW / srcH > want) w = Math.round(srcH * want); else h = Math.round(srcW / want);
  const slackX = srcW - w, slackY = srcH - h, p = Math.max(-1, Math.min(1, pan));
  return { x: Math.round(slackX / 2 + (slackX / 2) * (slackX > 0 ? p : 0)), y: Math.round(slackY / 2 + (slackY / 2) * (slackY > 0 ? p : 0)), w, h };
}

/** Scale a size down (never up) so it fits the 360x450 box, keeping its shape. */
export function fitWithin(w: number, h: number, maxW = PG_LIMITS.maxW, maxH = PG_LIMITS.maxH): { w: number; h: number } {
  const k = Math.min(1, maxW / w, maxH / h);
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

// ---- filters (on RGBA bytes, in place)
export const FILTERS = ["normal", "pixelate", "latte", "mono"] as const;
export type FilterId = (typeof FILTERS)[number];
export const FILTER_LABEL: Record<FilterId, string> = { normal: "Normal", pixelate: "Pixelate", latte: "Warm Latte", mono: "Retro Mono" };

export function applyFilter(d: Uint8ClampedArray, w: number, h: number, filter: FilterId): void {
  if (filter === "normal") return;
  if (filter === "pixelate") {
    const B = Math.max(2, Math.round(Math.min(w, h) / 60)); // ~60 big pixels across the short side
    for (let by = 0; by < h; by += B) for (let bx = 0; bx < w; bx += B) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let y = by; y < Math.min(h, by + B); y++) for (let x = bx; x < Math.min(w, bx + B); x++) { const i = (y * w + x) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
      r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n);
      for (let y = by; y < Math.min(h, by + B); y++) for (let x = bx; x < Math.min(w, bx + B); x++) { const i = (y * w + x) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = b; }
    }
    return;
  }
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2], lum = 0.299 * r + 0.587 * g + 0.114 * b;
    if (filter === "latte") { // warm, a little faded: the colour of milky coffee
      d[i] = Math.min(255, r * 0.9 + lum * 0.25 + 28); d[i + 1] = Math.min(255, g * 0.85 + lum * 0.2 + 14); d[i + 2] = Math.min(255, b * 0.7 + lum * 0.1);
    } else { // mono: four greens-of-grey like an old handheld screen
      const level = Math.min(3, Math.floor(lum / 64)), tone = [[15, 31, 15], [48, 98, 48], [139, 172, 15], [202, 220, 159]][level];
      d[i] = tone[0]; d[i + 1] = tone[1]; d[i + 2] = tone[2];
    }
  }
}

// ---- encoding
/** The size in bytes of the picture inside a `data:...;base64,` URL. */
export function dataUrlBytes(url: string): number {
  const i = url.indexOf(","); if (i < 0) return 0;
  const b64 = url.slice(i + 1), pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - pad;
}

export type Encoder = { toDataURL(type?: string, quality?: number): string };
/**
 * Encode to WebP, falling back to JPEG then PNG (iOS Safari can't encode WebP: it silently hands back a PNG, which is why the
 * answer's own type is checked, not the one we asked for). Tries lower qualities until it fits `limit` bytes. Null = nothing fits: draw smaller.
 */
export function encodeUnder(canvas: Encoder, limit: number = PG_LIMITS.imageBytes): string | null {
  const plan: [string, number[]][] = [["image/webp", [0.85, 0.7, 0.55, 0.4]], ["image/jpeg", [0.8, 0.65, 0.5, 0.35]], ["image/png", [1]]];
  for (const [mime, qualities] of plan) {
    for (const q of qualities) {
      let url = "";
      try { url = canvas.toDataURL(mime, q); } catch { break; }
      const got = /^data:([^;,]+)/.exec(url)?.[1];
      if (got !== mime) break; // this browser can't make that format: next
      if (dataUrlBytes(url) <= limit && (PG_MIMES as readonly string[]).includes(got)) return url;
    }
  }
  return null;
}

// ---- small rules
export type KeyInfo = { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; repeat?: boolean; target?: { tagName?: string; isContentEditable?: boolean } | null };
/** P opens or closes the phone, but never while you are typing somewhere (chat, a caption, a form) or holding a shortcut key. */
export function isPhoneKey(e: KeyInfo): boolean {
  if (e.key !== "p" && e.key !== "P") return false;
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return false;
  const tag = (e.target?.tagName ?? "").toUpperCase();
  return !(tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.target?.isContentEditable);
}
/** A press that counts as a TAP: short and barely moved. A finger that slid (a scroll or swipe) is not a tap, so double-tap-to-heart never fires while you scroll the feed. */
export const isTap = (down: { x: number; y: number; t: number }, up: { x: number; y: number; t: number }, slop = 10, maxMs = 350) =>
  Math.hypot(up.x - down.x, up.y - down.y) <= slop && up.t - down.t >= 0 && up.t - down.t <= maxMs;
export const isDoubleTap = (prev: number, now: number, ms = 320) => prev > 0 && now - prev <= ms && now >= prev;

/** Step through stories: the next index, or null when you walk off either end (the viewer closes at the end, stays on the first at the start). */
export function storyStep(i: number, dir: 1 | -1, len: number): number | null {
  if (dir === 1) return i + 1 >= len ? null : i + 1;
  return Math.max(0, i - 1);
}
export const STORY_MS = 5000;

/** The phone's badge: something went up since you last had the app open. */
export const hasNewPosts = (newest: number, lastSeen: number) => newest > 0 && newest > lastSeen;

/** "just now", "5m", "3h": how long ago, for the small grey text under a post. */
export function ago(at: number, now: number): string {
  const s = Math.max(0, Math.floor((now - at) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}
