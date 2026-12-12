// Multiplayer accounts: register, log in, guest play and sessions.
//   * passwords are stored ONLY as a salted scrypt hash (random 16-byte salt per account, constant-time comparison)
//   * a session token is 256 random bits shown to the player once; only its SHA-256 is kept, so a copy of data.json can't be used to log in
//   * the account id (the key of a player's wallet, portfolio, pets, rooms and posters) is random and never sent to anyone else
//   * login attempts are throttled per username and per address, and an unknown username costs the same time as a wrong password
// Cafe Beans are a fictional play currency and have nothing to do with any of this: no payments, no cash-outs.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { cleanGuideKeys, cleanSprite, GUIDES_MAX, type AccountRecord, type Repository } from "./repository.ts";
import { RateLimiter, checkPassword, checkUsername, isSafeProfileId } from "./security.ts";

export const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
export const MAX_SESSIONS_PER_ACCOUNT = 8;
const KEYLEN = 64;
const COST = { N: 16384, r: 8, p: 1 };

const scrypt = (pw: string, salt: Buffer, N: number, r: number, p: number): Promise<Buffer> =>
  new Promise((resolve, reject) => scryptCb(pw.normalize("NFKC"), salt, KEYLEN, { N, r, p, maxmem: 128 * N * r * 2 }, (err, key) => (err ? reject(err) : resolve(key))));

/** "scrypt$N$r$p$salt$hash": everything needed to verify later (and to upgrade the cost without breaking old passwords). */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, COST.N, COST.r, COST.p);
  return `scrypt$${COST.N}$${COST.r}$${COST.p}$${salt.toString("hex")}$${key.toString("hex")}`;
}
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const m = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([0-9a-f]+)\$([0-9a-f]+)$/.exec(stored);
  if (!m) return false;
  const [N, r, p] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (N > 2 ** 20 || r > 32 || p > 4) return false; // never let a damaged file make us burn the CPU
  const want = Buffer.from(m[5], "hex");
  const got = await scrypt(password, Buffer.from(m[4], "hex"), N, r, p);
  return want.length === got.length && timingSafeEqual(want, got);
}
let dummyHash: Promise<string> | null = null; // so an unknown name takes as long to reject as a wrong password

/** Remember this account's current character (a no-op for anything that is not a saved account, or when nothing changed). */
export function saveAccountPixels(repo: Repository, accountId: string, pixels: unknown): void {
  const acc = repo.getAccount(accountId), px = cleanSprite(pixels);
  if (!acc || !px || (acc.pixels && acc.pixels.length === px.length && acc.pixels.every((c, i) => c === px[i]))) return;
  repo.putAccount({ ...acc, pixels: px });
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");
const newId = () => `a${randomBytes(16).toString("hex")}`;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export type AuthOk = { ok: true; token: string; username: string; guest: boolean; adopted?: boolean };
export type AuthFail = { ok: false; reason: string; status: number };
export type Verified = { accountId: string; username: string; guest: boolean; admin: boolean };

export type AccountsOptions = { now?: () => number; admins?: string[]; maxPerIp?: { auth: number; guest: number } };

export class Accounts {
  private repo: Repository;
  private now: () => number;
  private admins: Set<string>;
  private byIp: RateLimiter;
  private guestsByIp: RateLimiter;
  private byName: RateLimiter;

  constructor(repo: Repository, opts: AccountsOptions = {}) {
    this.repo = repo;
    this.now = opts.now ?? Date.now;
    this.admins = new Set((opts.admins ?? []).map((s) => s.toLowerCase()));
    this.byIp = new RateLimiter(opts.maxPerIp?.auth ?? 20, 60_000, this.now);
    this.guestsByIp = new RateLimiter(opts.maxPerIp?.guest ?? 10, 3600_000, this.now);
    this.byName = new RateLimiter(8, 15 * 60_000, this.now); // failed logins per username
  }

  private fail(reason: string, status = 400): AuthFail { return { ok: false, reason, status }; }

  private issue(account: AccountRecord): string {
    const t = this.now();
    this.repo.purgeSessions(t);
    const token = newToken();
    this.repo.putSession(sha256(token), { account: account.id, created: t, expires: t + SESSION_TTL_MS });
    const all = this.repo.sessionHashesOf(account.id);
    for (const h of all.slice(0, Math.max(0, all.length - MAX_SESSIONS_PER_ACCOUNT))) this.repo.deleteSession(h); // the oldest sessions are signed out
    return token;
  }

  /** A legacy device id (from before accounts) may be adopted once, by whoever still holds it: their wallet and progress carry over. */
  private adoptable(legacyId: unknown): string | null {
    if (!isSafeProfileId(legacyId) || legacyId.length < 12 || /^a[0-9a-f]{32}$/.test(legacyId)) return null; // (a real device id is long and random)
    if (this.repo.getAccount(legacyId) || !this.repo.getWallet(legacyId)) return null;
    return legacyId;
  }

  /** Play as a guest: a real account with no password, reachable only through the token you are handed. Claim it later with a username and password. */
  guest(ip: string, legacyId?: unknown): AuthOk | AuthFail {
    if (!this.guestsByIp.hit(ip)) return this.fail("Too many guest accounts from this address. Try again later.", 429);
    const adopt = this.adoptable(legacyId);
    let username = "";
    do { username = `guest_${randomBytes(4).toString("hex")}`; } while (this.repo.accountIdByName(username.toLowerCase()));
    const acc: AccountRecord = { id: adopt ?? newId(), username, guest: true, pw: null, created: this.now(), lastLogin: this.now() };
    this.repo.putAccount(acc);
    return { ok: true, token: this.issue(acc), username, guest: true, ...(adopt ? { adopted: true } : {}) };
  }

  /** Create a login. With a guest token, that guest account (and everything it owns) becomes the new account; with a legacy id, that old device profile does. */
  async register(ip: string, username: unknown, password: unknown, o: { guestToken?: unknown; legacyId?: unknown } = {}): Promise<AuthOk | AuthFail> {
    if (!this.byIp.hit(ip)) return this.fail("Too many attempts. Wait a minute and try again.", 429);
    const badName = checkUsername(username);
    if (badName) return this.fail(badName);
    const name = username as string;
    const badPw = checkPassword(password, name);
    if (badPw) return this.fail(badPw);
    if (this.repo.accountIdByName(name.toLowerCase())) return this.fail("That username is taken.", 409);
    const pw = await hashPassword(password as string);
    if (this.repo.accountIdByName(name.toLowerCase())) return this.fail("That username is taken.", 409); // (someone registered it while we were hashing)
    const g = typeof o.guestToken === "string" ? this.lookup(o.guestToken) : null;
    let acc: AccountRecord;
    if (g && g.guest) acc = { ...g, username: name, guest: false, pw, lastLogin: this.now() }; // claim the guest: same id, so every save stays
    else {
      const adopt = this.adoptable(o.legacyId);
      acc = { id: adopt ?? newId(), username: name, guest: false, pw, created: this.now(), lastLogin: this.now() };
      if (adopt) return { ok: true, token: this.persist(acc), username: name, guest: false, adopted: true };
    }
    return { ok: true, token: this.persist(acc), username: name, guest: false };
  }
  private persist(acc: AccountRecord): string { this.repo.putAccount(acc); return this.issue(acc); }

  async login(ip: string, username: unknown, password: unknown): Promise<AuthOk | AuthFail> {
    if (!this.byIp.hit(ip)) return this.fail("Too many attempts. Wait a minute and try again.", 429);
    if (typeof username !== "string" || typeof password !== "string" || password.length > 128 || username.length > 40) return this.fail("Wrong username or password.", 401);
    const key = username.toLowerCase();
    if (this.byName.blocked(key)) return this.fail("Too many failed logins for that username. Try again in a few minutes.", 429);
    const id = this.repo.accountIdByName(key);
    const acc = id ? this.repo.getAccount(id) : undefined;
    const real = !!acc && !acc.guest && !!acc.pw;
    const stored = real ? acc!.pw! : await (dummyHash ??= hashPassword("not-a-real-password"));
    const good = await verifyPassword(password, stored);
    if (!real || !good) { this.byName.hit(key); return this.fail("Wrong username or password.", 401); }
    const cur = this.repo.getAccount(acc!.id); // (read it again: it may have changed while the slow hash check ran)
    if (!cur || cur.guest || cur.pw !== acc!.pw) return this.fail("Wrong username or password.", 401);
    this.byName.reset(key);
    const next = { ...cur, lastLogin: this.now() };
    this.repo.putAccount(next);
    return { ok: true, token: this.issue(next), username: acc!.username, guest: false };
  }

  private lookup(token: unknown): AccountRecord | null {
    if (typeof token !== "string" || !TOKEN_RE.test(token)) return null;
    const s = this.repo.getSession(sha256(token));
    if (!s || s.expires <= this.now()) return null;
    return this.repo.getAccount(s.account) ?? null;
  }

  /** Who is this token? (Null for anything that isn't a live session.) The account id is for the server's eyes only. */
  verify(token: unknown): Verified | null {
    const a = this.lookup(token);
    if (!a) return null;
    return { accountId: a.id, username: a.username, guest: a.guest, admin: !a.guest && this.admins.has(a.username.toLowerCase()) };
  }

  /** What this account has saved that the browser needs at login: its character and the tutorials it has finished. */
  saved(token: unknown): { pixels?: string[]; guides?: string[] } | null {
    const a = this.lookup(token);
    return a ? { ...(a.pixels ? { pixels: a.pixels } : {}), ...(a.guides?.length ? { guides: a.guides } : {}) } : null;
  }

  /** Add finished tutorials to the account (or, with reset, forget them all first: Replay Tutorials). Returns the new list, or null for a bad session. */
  saveGuides(token: unknown, keys: unknown, reset = false): string[] | null {
    const a = this.lookup(token);
    if (!a) return null;
    const next = cleanGuideKeys([...(reset ? [] : a.guides ?? []), ...cleanGuideKeys(keys)]).slice(0, GUIDES_MAX);
    if (reset || next.length !== (a.guides ?? []).length) this.repo.putAccount({ ...a, guides: next });
    return next;
  }

  /** Keep this sprite as the account's character (same validation as joining the cafe). False for a bad session or an invalid sprite. */
  saveCharacter(token: unknown, pixels: unknown): boolean {
    const a = this.lookup(token);
    if (!a || !cleanSprite(pixels)) return false;
    saveAccountPixels(this.repo, a.id, pixels);
    return true;
  }

  logout(token: unknown): void {
    if (typeof token === "string" && TOKEN_RE.test(token)) this.repo.deleteSession(sha256(token));
  }
}
