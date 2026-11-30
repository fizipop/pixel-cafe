// Small, dependency-free security helpers for the Pixel Cafe server: rate limiting, a payload guard against prototype pollution and
// giant or deeply nested messages, safe response headers, and the identity rules for ids and names. Nothing in here ever sees a secret.
import type { IncomingMessage } from "node:http";

/** A token bucket: `cap` actions at once, refilled at `perSec`. */
export class TokenBucket {
  private tokens: number;
  private last: number;
  private cap: number;
  private perSec: number;
  constructor(cap: number, perSec: number, now: number) { this.cap = cap; this.perSec = perSec; this.tokens = cap; this.last = now; }
  take(now: number, n = 1): boolean {
    this.tokens = Math.min(this.cap, this.tokens + ((now - this.last) / 1000) * this.perSec);
    this.last = now;
    if (this.tokens < n) return false;
    this.tokens -= n;
    return true;
  }
}

/** A fixed-window counter per key (an IP, a username): `hit` is false once the key has used `max` attempts in the window. */
export class RateLimiter {
  private hits = new Map<string, { n: number; reset: number }>();
  private max: number;
  private windowMs: number;
  private now: () => number;
  constructor(max: number, windowMs: number, now: () => number = Date.now) { this.max = max; this.windowMs = windowMs; this.now = now; }
  hit(key: string): boolean {
    const t = this.now();
    const h = this.hits.get(key);
    if (!h || t >= h.reset) { this.hits.set(key, { n: 1, reset: t + this.windowMs }); this.prune(t); return true; }
    h.n++;
    return h.n <= this.max;
  }
  /** Is the key already over its limit (without counting another attempt)? */
  blocked(key: string): boolean { const h = this.hits.get(key); return !!h && this.now() < h.reset && h.n > this.max; }
  reset(key: string) { this.hits.delete(key); }
  private prune(t: number) { if (this.hits.size > 5000) for (const [k, v] of this.hits) if (t >= v.reset) this.hits.delete(k); }
}

const BAD_KEYS = new Set(["__proto__", "constructor", "prototype"]);
export type PayloadLimits = { depth: number; nodes: number; str: number };
export const PAYLOAD_LIMITS: PayloadLimits = { depth: 12, nodes: 4000, str: 40_000 };
/**
 * True when a message is not safe to hand to the game: it has a key that could poison an object's prototype (`__proto__`,
 * `constructor`, `prototype`), it nests too deeply, has too many values or carries an enormous string. Functions (the socket's ack) are fine.
 */
export function dangerousPayload(v: unknown, lim: PayloadLimits = PAYLOAD_LIMITS): boolean {
  let nodes = 0;
  const walk = (x: unknown, depth: number): boolean => {
    if (++nodes > lim.nodes) return true;
    if (typeof x === "string") return x.length > lim.str;
    if (typeof x === "number") return false;
    if (x === null || typeof x !== "object") return typeof x === "bigint" || typeof x === "symbol";
    if (depth > lim.depth) return true;
    if (Array.isArray(x)) { for (const y of x) if (walk(y, depth + 1)) return true; return false; }
    for (const k of Object.keys(x)) { if (BAD_KEYS.has(k)) return true; if (walk((x as Record<string, unknown>)[k], depth + 1)) return true; }
    return false;
  };
  return walk(v, 0);
}

/** The peer's address for rate limiting (behind a trusted proxy, the last x-forwarded-for hop). */
export function clientIp(req: IncomingMessage, trustProxy = false): string {
  if (trustProxy) { const xf = String(req.headers["x-forwarded-for"] ?? "").split(",").map((s) => s.trim()).filter(Boolean); if (xf.length) return xf[xf.length - 1]; }
  return req.socket.remoteAddress ?? "unknown";
}

/** Headers for every HTTP response: no sniffing, no framing, no referrers, no caching of anything private, nothing runs from our responses. */
export const SECURITY_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  "cross-origin-opener-policy": "same-origin",
  "permissions-policy": "geolocation=(), microphone=(), camera=()",
};

// ------------------------------------------------------------------------------------------------ identities
/** A profile id: what every wallet, portfolio, pet, room and poster is keyed by. Never a name a client can pick freely. */
export const PROFILE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const RESERVED = new Set(["__proto__", "constructor", "prototype", "hasownproperty", "tostring", "valueof", "__definegetter__", "__lookupgetter__"]);
export const isSafeProfileId = (v: unknown): v is string => typeof v === "string" && PROFILE_ID_RE.test(v) && !RESERVED.has(v.toLowerCase());

export const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
const COMMON = new Set(["password", "password1", "12345678", "123456789", "1234567890", "qwertyui", "qwerty123", "iloveyou", "letmein1", "11111111", "abcd1234", "pixelcafe", "passw0rd"]);
export function checkUsername(v: unknown): string | null {
  if (typeof v !== "string" || !USERNAME_RE.test(v)) return "Usernames are 3 to 20 letters, numbers or underscores.";
  if (RESERVED.has(v.toLowerCase()) || /^guest/i.test(v) || /^(admin|root|system|moderator|staff)$/i.test(v)) return "That username is reserved.";
  return null;
}
export function checkPassword(v: unknown, username: string): string | null {
  if (typeof v !== "string" || v.length < 8) return "Passwords are at least 8 characters.";
  if (v.length > 128) return "Passwords are at most 128 characters.";
  if (COMMON.has(v.toLowerCase()) || v.toLowerCase() === username.toLowerCase()) return "That password is too easy to guess.";
  return null;
}
