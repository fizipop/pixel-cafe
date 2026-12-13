// Persistence for the shared boards: rumours, guestbook, outfit votes, wallets, arcade scores, star wishes and the Polaroid Wall.
//
// The rest of the server only talks to the `Repository` interface, so moving to Supabase later
// means writing one more class that implements it (the methods are the whole API). Two
// implementations live here:
//   MemoryRepository    - plain in-memory (tests, and the default when no file is given)
//   JsonFileRepository  - the same, plus a debounced atomic write to a local JSON file
//                         (server/data.json by default, gitignored)
import { closeSync, copyFileSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from "node:fs";
import { isSafeProfileId } from "./security.ts";
import { BEANS_MAX } from "../src/shared/arcade.ts";
import { cleanInventory, type Inventory } from "../src/shared/mart.ts";
import { cleanHome, emptyHome, type HomeRecord } from "../src/shared/decor.ts";
import { isPackedSprite, type PackedSprite } from "../src/shared/rooftop.ts";
import { MEDIA_FILE_RE, POSTER_LIMITS, POSTER_TYPES } from "../src/shared/posters.ts";
import { PG_IMG_ID_RE, PG_LIMITS, PG_MIMES, PG_REACTIONS, PG_REPORT_REASONS } from "../src/shared/pixelgram.ts";
import { SPORTS, type Sport } from "../src/shared/sports.ts";
import type { Leg, MarketKind } from "../src/shared/sportsbook.ts";
import { freshExchange, sanitizeExchange, type ExchangeRecord } from "./exchangeData.ts";

export type RumourRecord = { id: string; text: string; createdAt: number; author: string };
export type GuestRecord = { id: string; name: string; text: string; createdAt: number; author: string };
export type OutfitRecord = { id: string; clientId: string; name: string; pixels: string[]; lastSeen: number };
export type VoteRecord = { day: string; voter: string; target: string }; // client ids; one vote per voter per day
/** Cafe Beans: fictional, non-purchasable, non-redeemable tokens. One wallet per device (client id). */
export type WalletRecord = { beans: number; name: string; topupDay: string; updated: number };
/** A personal best on an arcade board: biggest multiplier, fastest lap (ms, lower is better), top score or longest win streak. */
export type ScoreRecord = { name: string; value: number; ts: number };
export type BoardId = "penguin" | "moon" | "drift" | "beat" | "fighter";
export const BOARD_IDS: BoardId[] = ["penguin", "moon", "drift", "beat", "fighter"];
/** Fastest lap is the only board where a smaller number is better. */
export const LOWER_IS_BETTER: Record<BoardId, boolean> = { penguin: false, moon: false, drift: true, beat: false, fighter: false };
/** Floor 3: an anonymous star wish (`author` is the device id, used only to rate limit and mark "mine"). */
export type WishRecord = { id: string; text: string; ts: number; author: string };
/** Floor 3: one group Polaroid pinned to the Rooftop Polaroid Wall (sprites are stored run-length packed). */
/** An hourly lottery ticket waiting for its draw (removed once settled). */
export type LotteryTicketRecord = { id: string; clientId: string; name: string; pick: number; drawAt: number; boughtAt: number };
/** A finished hourly draw, with every ticket that was in it. */
export type LotteryDrawRecord = { at: number; number: number; entries: { clientId: string; name: string; pick: number; won: boolean }[] };
/** A Pixel Sportsbook ticket (a single or a parlay), staked in Cafe Beans with its odds locked at placement. */
export type SbTicketRecord = {
  id: string; clientId: string; name: string; stake: number; odds: number; legs: Leg[]; placedAt: number;
  status: "open" | "won" | "lost" | "void"; payout: number; settledAt: number; results: ("won" | "lost" | "open" | "void")[];
};
/** Poster Wall: the media itself lives in a file on disk (see posters.ts); this is everything about it that is saved in the data file. */
export type PosterCommentRecord = { id: string; by: string; name: string; text: string; at: number };
/** Pixelgram: a post or a 24h story. `by` and the keys of `reactions` / the entries of `likes`, `reports` and comments' `by` are private player keys: they never leave the server. */
export type PgCommentRecord = { id: string; by: string; text: string; at: number };
export type PgReportRecord = { by: string; reason: string; note: string; at: number };
export type PgRecord = {
  id: string; by: string; kind: "post" | "story"; mime: string; data: string; caption: string; loc: string; at: number;
  likes: string[]; comments: PgCommentRecord[]; reactions: Record<string, string>; reports: PgReportRecord[];
};
export type PosterRecord = { id: string; owner: string; author: string; caption: string; kind: "image" | "video"; mime: string; file: string; size: number; at: number; likes: string[]; comments: PosterCommentRecord[] };
export type PolaroidRecord = { id: string; ts: number; by: string; people: { name: string; sprite: PackedSprite }[] };

/** A login: the password is only ever stored as a salted scrypt hash (`pw`), and a guest has none. Never sent to any client. */
/** pixels = the account's current character (a 32x32 sprite); guides = the tutorials this account has finished ("intro", "floor2", ...). Both optional: older accounts have neither. */
export type AccountRecord = { id: string; username: string; guest: boolean; pw: string | null; created: number; lastLogin: number; pixels?: string[]; guides?: string[] };
export const GUIDE_KEY_RE = /^[A-Za-z0-9_-]{1,40}$/;
export const GUIDES_MAX = 64;
/** A list of tutorial keys from a client or a file: only well-formed, unique keys, at most GUIDES_MAX. */
export function cleanGuideKeys(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const k of raw) if (typeof k === "string" && GUIDE_KEY_RE.test(k) && !out.includes(k)) { out.push(k); if (out.length >= GUIDES_MAX) break; }
  return out;
}
/** A 32x32 sprite: 1024 entries, each "" or a hex colour. Anything else is not a character. */
export function cleanSprite(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw) || raw.length !== 1024) return undefined;
  return raw.map((c) => (typeof c === "string" && /^#[0-9a-fA-F]{3,8}$/.test(c) ? c : ""));
}
/** A login session, stored under the SHA-256 of its token (the token itself is never kept). */
export type SessionRecord = { account: string; created: number; expires: number };

export interface Repository {
  // accounts and sessions (multiplayer logins)
  getAccount(id: string): AccountRecord | undefined;
  accountIdByName(lowerName: string): string | undefined;
  putAccount(a: AccountRecord): void;
  getSession(hash: string): SessionRecord | undefined;
  putSession(hash: string, s: SessionRecord): void;
  deleteSession(hash: string): void;
  sessionHashesOf(account: string): string[];
  purgeSessions(now: number): void;
  /** Delete guest accounts nobody has used since `before` (and that hold no live session): old throwaway accounts don't pile up. Returns how many. */
  pruneGuests(before: number, now: number): number;
  // rumours (newest first)
  listRumours(): RumourRecord[];
  addRumour(r: RumourRecord, cap: number): void;
  removeRumours(ids: string[]): void;
  rumourLikes(id: string): string[];
  setRumourLike(id: string, clientId: string, liked: boolean): void;
  // guestbook (newest first)
  listGuestbook(): GuestRecord[];
  addGuestEntry(e: GuestRecord, cap: number): void;
  lastSignDay(clientId: string): string | undefined;
  setLastSignDay(clientId: string, day: string): void;
  // outfit leaderboard
  listOutfits(): OutfitRecord[];
  upsertOutfit(o: OutfitRecord): void;
  removeOutfitsSeenBefore(cutoff: number): void;
  listVotes(day: string): VoteRecord[];
  addVote(v: VoteRecord): void;
  removeVotesBefore(day: string): void;
  // Floor 2: bean wallets and arcade high scores
  getWallet(clientId: string): WalletRecord | undefined;
  setWallet(clientId: string, w: WalletRecord): void;
  listWallets(): { clientId: string; wallet: WalletRecord }[];
  // Pixel Games: entry fees held for a tournament that has not finished (refunded if the server restarts first)
  getPgEscrow(clientId: string): number;
  setPgEscrow(clientId: string, beans: number): void; // 0 clears it
  listPgEscrow(): { clientId: string; beans: number }[];
  // Yes Frills & Beyond: what each device owns and how their private room is laid out
  getHome(clientId: string): HomeRecord;
  setHome(clientId: string, h: HomeRecord): void;
  // the Pixel Mart backpack (one per device)
  getInventory(clientId: string): Inventory;
  setInventory(clientId: string, inv: Inventory): void;
  getBest(board: BoardId, clientId: string): ScoreRecord | undefined;
  setBest(board: BoardId, clientId: string, r: ScoreRecord): void;
  listBest(board: BoardId): { clientId: string; record: ScoreRecord }[];
  // Floor 3: star wishes and the Polaroid Wall (both newest first)
  listWishes(): WishRecord[];
  addWish(w: WishRecord, cap: number): void;
  removeWishesBefore(ts: number): void;
  listPolaroids(): PolaroidRecord[];
  addPolaroid(p: PolaroidRecord, cap: number): void;
  // the Poster Wall (newest first)
  listPosters(): PosterRecord[];
  setPosters(list: PosterRecord[]): void;
  // Pixelgram (newest first; posts and stories together)
  listPixelgram(): PgRecord[];
  setPixelgram(list: PgRecord[]): void;
  // the hourly lottery: pending tickets and recent draws
  listLotteryTickets(): LotteryTicketRecord[];
  setLotteryTickets(t: LotteryTicketRecord[]): void;
  listLotteryDraws(): LotteryDrawRecord[];
  addLotteryDraw(d: LotteryDrawRecord, cap: number): void;
  // the Pixel Sportsbook: open tickets, and settled ones (newest first)
  listSbTickets(): SbTicketRecord[];
  setSbTickets(t: SbTicketRecord[]): void;
  listSbHistory(): SbTicketRecord[];
  addSbHistory(t: SbTicketRecord[], cap: number): void;
  // Bean Street Exchange: the whole market (prices, candles, news) and every player's portfolio, in one record
  getExchange(): ExchangeRecord;
  setExchange(r: ExchangeRecord): void;
  /** Write anything pending to durable storage (no-op for memory). */
  flush(): void;
}

export type PersistedData = {
  version: 1;
  rumours: RumourRecord[];
  rumourLikes: Record<string, string[]>;
  guestbook: GuestRecord[];
  guestbookDays: Record<string, string>;
  outfits: Record<string, OutfitRecord>; // by client id
  votes: VoteRecord[];
  wallets: Record<string, WalletRecord>;
  pgEscrow: Record<string, number>;
  inventories: Record<string, Inventory>;
  homes: Record<string, HomeRecord>;
  penguin: Record<string, ScoreRecord>;
  moon: Record<string, ScoreRecord>;
  drift: Record<string, ScoreRecord>;
  beat: Record<string, ScoreRecord>;
  fighter: Record<string, ScoreRecord>;
  wishes: WishRecord[];
  polaroids: PolaroidRecord[];
  posters: PosterRecord[];
  pixelgram: PgRecord[];
  lotteryTickets: LotteryTicketRecord[];
  lotteryDraws: LotteryDrawRecord[];
  sbTickets: SbTicketRecord[];
  sbHistory: SbTicketRecord[];
  exchange: ExchangeRecord;
  accounts: Record<string, AccountRecord>;
  sessions: Record<string, SessionRecord>;
};

export const emptyData = (): PersistedData => ({
  version: 1, rumours: [], rumourLikes: {}, guestbook: [], guestbookDays: {}, outfits: {}, votes: [],
  wallets: {}, pgEscrow: {}, inventories: {}, homes: {}, penguin: {}, moon: {}, drift: {}, beat: {}, fighter: {}, wishes: [], polaroids: [], posters: [], pixelgram: [], lotteryTickets: [], lotteryDraws: [], sbTickets: [], sbHistory: [], exchange: freshExchange(), accounts: {}, sessions: {},
});

const isStr = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Turn whatever was on disk into valid data, dropping anything malformed (never throws). */
export function sanitizeData(raw: unknown): PersistedData {
  const out = emptyData();
  if (!isObj(raw)) return out;
  for (const r of list(raw.rumours)) {
    if (isObj(r) && isStr(r.id) && isStr(r.text) && isNum(r.createdAt) && isStr(r.author)) out.rumours.push({ id: r.id.slice(0, 80), text: r.text.slice(0, 600), createdAt: r.createdAt, author: r.author.slice(0, 80) });
  }
  if (isObj(raw.rumourLikes)) {
    for (const [id, who] of Object.entries(raw.rumourLikes)) out.rumourLikes[id] = list(who).filter(isStr);
  }
  for (const g of list(raw.guestbook)) {
    if (isObj(g) && isStr(g.id) && isStr(g.name) && isStr(g.text) && isNum(g.createdAt) && isStr(g.author)) out.guestbook.push({ id: g.id.slice(0, 80), name: g.name.slice(0, 60), text: g.text.slice(0, 600), createdAt: g.createdAt, author: g.author.slice(0, 80) });
  }
  if (isObj(raw.guestbookDays)) {
    for (const [id, day] of Object.entries(raw.guestbookDays)) if (isStr(day)) out.guestbookDays[id] = day;
  }
  if (isObj(raw.outfits)) {
    for (const o of Object.values(raw.outfits)) {
      if (isObj(o) && isStr(o.id) && isStr(o.clientId) && isStr(o.name) && isNum(o.lastSeen) && Array.isArray(o.pixels) && o.pixels.length === 1024 && o.pixels.every(isStr)) {
        out.outfits[o.clientId] = { id: o.id, clientId: o.clientId, name: o.name, pixels: o.pixels as string[], lastSeen: o.lastSeen };
      }
    }
  }
  for (const v of list(raw.votes)) {
    if (isObj(v) && isStr(v.day) && isStr(v.voter) && isStr(v.target)) out.votes.push({ day: v.day, voter: v.voter, target: v.target });
  }
  if (isObj(raw.homes)) for (const [id, h] of Object.entries(raw.homes)) { const c = cleanHome(h); if (c.placed.length || Object.keys(c.owned).length || c.styles.length || c.wall !== "cream" || c.floor !== "hardwood" || c.scenery !== "suburban" || c.wings.length || c.credits || c.pets.length || Object.keys(c.snacks).length) out.homes[id] = c; }
  if (isObj(raw.inventories)) for (const [id, inv] of Object.entries(raw.inventories)) { const c = cleanInventory(inv); if (Object.keys(c).length) out.inventories[id] = c; }
  if (isObj(raw.wallets)) {
    for (const [id, w] of Object.entries(raw.wallets)) {
      if (isObj(w) && isNum(w.beans) && isStr(w.name)) {
        out.wallets[id] = { beans: Math.max(0, Math.min(BEANS_MAX, Math.floor(w.beans))), name: w.name.slice(0, 60), topupDay: isStr(w.topupDay) ? w.topupDay : "", updated: isNum(w.updated) ? w.updated : 0 };
      }
    }
  }
  if (isObj(raw.pgEscrow)) for (const [id, n] of Object.entries(raw.pgEscrow)) if (isNum(n) && n > 0) out.pgEscrow[id] = Math.min(1_000_000, Math.floor(n));
  for (const board of BOARD_IDS) {
    const src = raw[board];
    if (!isObj(src)) continue;
    for (const [id, r] of Object.entries(src)) {
      if (isObj(r) && isStr(r.name) && isNum(r.value) && r.value >= 0) out[board][id] = { name: r.name, value: r.value, ts: isNum(r.ts) ? r.ts : 0 };
    }
  }
  for (const w of list(raw.wishes)) {
    if (isObj(w) && isStr(w.id) && isStr(w.text) && isNum(w.ts) && isStr(w.author)) out.wishes.push({ id: w.id, text: w.text, ts: w.ts, author: w.author });
  }
  for (const p of list(raw.polaroids)) {
    if (!isObj(p) || !isStr(p.id) || !isNum(p.ts) || !isStr(p.by) || !Array.isArray(p.people)) continue;
    const people: PolaroidRecord["people"] = [];
    for (const q of p.people) if (isObj(q) && isStr(q.name) && isPackedSprite(q.sprite)) people.push({ name: q.name, sprite: q.sprite });
    if (people.length > 0 && people.length <= 6) out.polaroids.push({ id: p.id, ts: p.ts, by: p.by, people });
  }
  for (const p of list(raw.posters)) { // the Poster Wall: keep only well-formed posters whose file name is one the server could have made
    if (!isObj(p) || !isStr(p.id) || !isStr(p.owner) || !isStr(p.author) || !isStr(p.caption) || !isNum(p.at) || !isNum(p.size) || !isStr(p.file) || !isStr(p.mime)) continue;
    const t = POSTER_TYPES[p.mime];
    if (!t || !MEDIA_FILE_RE.test(p.file) || !p.file.endsWith(`.${t.ext}`) || (p.kind !== "image" && p.kind !== "video") || p.kind !== t.kind) continue;
    const likes = list(p.likes).filter(isStr).slice(0, 2000);
    const comments: PosterCommentRecord[] = [];
    for (const c of list(p.comments)) if (isObj(c) && isStr(c.id) && isStr(c.by) && isStr(c.name) && isStr(c.text) && isNum(c.at) && comments.length < POSTER_LIMITS.commentsPer) comments.push({ id: c.id, by: c.by, name: c.name, text: c.text.slice(0, 400), at: c.at });
    out.posters.push({ id: p.id, owner: p.owner, author: p.author.slice(0, 60), caption: p.caption.slice(0, 600), kind: p.kind, mime: p.mime, file: p.file, size: p.size, at: p.at, likes: [...new Set(likes)], comments });
  }
  out.posters = out.posters.slice(0, POSTER_LIMITS.maxPosters);
  const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
  for (const r of list(raw.pixelgram)) { // Pixelgram: only well-formed records survive a restart (a damaged file can't smuggle in a bad picture or type)
    if (!isObj(r) || !isStr(r.id) || !PG_IMG_ID_RE.test(r.id) || !isStr(r.by) || (r.kind !== "post" && r.kind !== "story") || !isStr(r.mime) || !(PG_MIMES as readonly string[]).includes(r.mime)) continue;
    if (!isStr(r.data) || !B64.test(r.data) || r.data.length > Math.ceil((PG_LIMITS.imageBytes * 4) / 3) + 4 || !isStr(r.caption) || !isStr(r.loc) || !isNum(r.at)) continue;
    const comments: PgCommentRecord[] = [];
    for (const c of list(r.comments)) if (isObj(c) && isStr(c.id) && isStr(c.by) && isStr(c.text) && isNum(c.at) && comments.length < PG_LIMITS.commentsPer) comments.push({ id: c.id, by: c.by, text: c.text.slice(0, 400), at: c.at });
    const reactions: Record<string, string> = {};
    if (isObj(r.reactions)) for (const [who, e] of Object.entries(r.reactions)) if (isStr(e) && (PG_REACTIONS as readonly string[]).includes(e)) reactions[who] = e;
    const reports: PgReportRecord[] = [], seenBy = new Set<string>(); // one per reporter; an old file's plain list of reporters becomes reports with no reason
    for (const x of list(r.reports)) {
      const rep = isStr(x) ? { by: x, reason: "other", note: "", at: 0 } : isObj(x) && isStr(x.by) ? { by: x.by, reason: isStr(x.reason) && (PG_REPORT_REASONS as readonly string[]).includes(x.reason) ? x.reason : "other", note: isStr(x.note) ? x.note.slice(0, 400) : "", at: isNum(x.at) ? x.at : 0 } : null;
      if (rep && !seenBy.has(rep.by) && reports.length < PG_LIMITS.maxReports) { seenBy.add(rep.by); reports.push(rep); }
    }
    out.pixelgram.push({ id: r.id, by: r.by, kind: r.kind, mime: r.mime, data: r.data, caption: r.caption.slice(0, 600), loc: r.loc.slice(0, 60), at: r.at, likes: [...new Set(list(r.likes).filter(isStr))].slice(0, 5000), comments, reactions, reports });
  }
  out.pixelgram = out.pixelgram.slice(0, PG_LIMITS.maxPosts + PG_LIMITS.maxStories);
  const isPick = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 1000;
  for (const t of list(raw.lotteryTickets)) {
    if (isObj(t) && isStr(t.id) && isStr(t.clientId) && isStr(t.name) && isPick(t.pick) && isNum(t.drawAt)) out.lotteryTickets.push({ id: t.id, clientId: t.clientId, name: t.name, pick: t.pick, drawAt: t.drawAt, boughtAt: isNum(t.boughtAt) ? t.boughtAt : 0 });
  }
  for (const d of list(raw.lotteryDraws)) {
    if (!isObj(d) || !isNum(d.at) || !isPick(d.number)) continue;
    const entries: LotteryDrawRecord["entries"] = [];
    for (const e of list(d.entries)) if (isObj(e) && isStr(e.clientId) && isStr(e.name) && isPick(e.pick)) entries.push({ clientId: e.clientId, name: e.name, pick: e.pick, won: e.pick === d.number });
    out.lotteryDraws.push({ at: d.at, number: d.number, entries });
  }
  for (const t of list(raw.sbTickets)) { const ok = sbTicket(t); if (ok) out.sbTickets.push(ok); }
  for (const t of list(raw.sbHistory)) { const ok = sbTicket(t); if (ok && ok.status !== "open") out.sbHistory.push(ok); }
  out.exchange = sanitizeExchange(raw.exchange);
  if (isObj(raw.accounts)) {
    for (const [id, a] of Object.entries(raw.accounts)) {
      if (!isSafeProfileId(id) || !isObj(a) || a.id !== id || !isStr(a.username) || !/^[A-Za-z0-9_]{3,24}$/.test(a.username) || typeof a.guest !== "boolean") continue;
      const pw = isStr(a.pw) && /^scrypt\$\d+\$\d+\$\d+\$[0-9a-f]+\$[0-9a-f]+$/.test(a.pw) ? a.pw : null;
      if (!a.guest && !pw) continue; // a real account without a password hash can never log in: drop it
      const uname = a.username.toLowerCase();
      if (Object.values(out.accounts).some((o) => o.username.toLowerCase() === uname)) continue; // names are unique
      const pixels = cleanSprite(a.pixels), guides = cleanGuideKeys(a.guides);
      out.accounts[id] = { id, username: a.username, guest: a.guest, pw, created: isNum(a.created) ? a.created : 0, lastLogin: isNum(a.lastLogin) ? a.lastLogin : 0, ...(pixels ? { pixels } : {}), ...(guides.length ? { guides } : {}) };
    }
  }
  if (isObj(raw.sessions)) {
    for (const [h, s] of Object.entries(raw.sessions)) if (/^[0-9a-f]{64}$/.test(h) && isObj(s) && isStr(s.account) && Object.hasOwn(out.accounts, s.account) && isNum(s.expires) && isNum(s.created)) out.sessions[h] = { account: s.account, created: s.created, expires: s.expires };
  }
  return out;
}

const KINDS: MarketKind[] = ["ml", "spread", "total", "ou", "anytime"];
const STATUSES = ["open", "won", "lost", "void"] as const;
function sbLeg(l: unknown): Leg | null {
  if (!isObj(l) || !isStr(l.matchId) || !SPORTS.includes(l.sport as Sport) || !isStr(l.market) || !KINDS.includes(l.kind as MarketKind) || !isStr(l.sel) || !isNum(l.odds) || l.odds < 1 || !isStr(l.label) || !isStr(l.match)) return null;
  return {
    matchId: l.matchId, sport: l.sport as Sport, market: l.market, kind: l.kind as MarketKind, sel: l.sel, odds: l.odds, label: l.label, match: l.match,
    ...(isNum(l.line) ? { line: l.line } : {}), ...(isStr(l.player) ? { player: l.player } : {}), ...(isStr(l.stat) ? { stat: l.stat as Leg["stat"] } : {}),
  };
}
/** A stored ticket, or null if anything about it is malformed (so a bad file can never pay out). */
function sbTicket(t: unknown): SbTicketRecord | null {
  if (!isObj(t) || !isStr(t.id) || !isStr(t.clientId) || !isStr(t.name) || !Number.isSafeInteger(t.stake) || (t.stake as number) <= 0 || !isNum(t.odds) || !Array.isArray(t.legs)) return null;
  const legs = t.legs.map(sbLeg);
  if (!legs.length || legs.some((l) => !l) || !STATUSES.includes(t.status as SbTicketRecord["status"])) return null;
  const results = list(t.results).filter((r): r is SbTicketRecord["results"][number] => STATUSES.includes(r as never));
  return {
    id: t.id, clientId: t.clientId, name: t.name, stake: t.stake as number, odds: t.odds, legs: legs as Leg[], placedAt: isNum(t.placedAt) ? t.placedAt : 0,
    status: t.status as SbTicketRecord["status"], payout: Number.isSafeInteger(t.payout) ? (t.payout as number) : 0, settledAt: isNum(t.settledAt) ? t.settledAt : 0,
    results: results.length === legs.length ? results : legs.map(() => "open" as const),
  };
}

export class MemoryRepository implements Repository {
  protected data: PersistedData;

  constructor(initial: PersistedData = emptyData()) {
    this.data = initial;
  }

  /** Called after every mutation; the file repository uses it to schedule a save. */
  protected changed(): void {}

  listRumours() { return this.data.rumours; }
  addRumour(r: RumourRecord, cap: number) {
    this.data.rumours.unshift(r);
    if (this.data.rumours.length > cap) this.removeRumours(this.data.rumours.slice(cap).map((x) => x.id));
    this.changed();
  }
  removeRumours(ids: string[]) {
    if (ids.length === 0) return;
    const gone = new Set(ids);
    this.data.rumours = this.data.rumours.filter((r) => !gone.has(r.id));
    for (const id of ids) delete this.data.rumourLikes[id];
    this.changed();
  }
  rumourLikes(id: string) { return Object.hasOwn(this.data.rumourLikes, id) ? this.data.rumourLikes[id] : []; }
  setRumourLike(id: string, clientId: string, liked: boolean) {
    const set = new Set(this.data.rumourLikes[id] ?? []);
    if (liked) set.add(clientId); else set.delete(clientId);
    this.data.rumourLikes[id] = [...set];
    this.changed();
  }

  listGuestbook() { return this.data.guestbook; }
  addGuestEntry(e: GuestRecord, cap: number) {
    this.data.guestbook.unshift(e);
    if (this.data.guestbook.length > cap) this.data.guestbook.length = cap;
    this.changed();
  }
  lastSignDay(clientId: string) { return Object.hasOwn(this.data.guestbookDays, clientId) ? this.data.guestbookDays[clientId] : undefined; }
  setLastSignDay(clientId: string, day: string) {
    this.data.guestbookDays[clientId] = day;
    this.changed();
  }

  listOutfits() { return Object.values(this.data.outfits); }
  upsertOutfit(o: OutfitRecord) {
    this.data.outfits[o.clientId] = o;
    this.changed();
  }
  removeOutfitsSeenBefore(cutoff: number) {
    let any = false;
    for (const [k, o] of Object.entries(this.data.outfits)) if (o.lastSeen < cutoff) { delete this.data.outfits[k]; any = true; }
    if (any) this.changed();
  }
  listVotes(day: string) { return this.data.votes.filter((v) => v.day === day); }
  addVote(v: VoteRecord) {
    this.data.votes.push(v);
    this.changed();
  }
  removeVotesBefore(day: string) {
    const keep = this.data.votes.filter((v) => v.day >= day); // "YYYY-MM-DD" sorts as text
    if (keep.length === this.data.votes.length) return;
    this.data.votes = keep;
    this.changed();
  }

  getWallet(clientId: string) { return Object.hasOwn(this.data.wallets, clientId) ? this.data.wallets[clientId] : undefined; }
  setWallet(clientId: string, w: WalletRecord) {
    this.data.wallets[clientId] = w;
    this.changed();
  }
  listWallets() { return Object.entries(this.data.wallets).map(([clientId, wallet]) => ({ clientId, wallet })); }
  getPgEscrow(clientId: string) { return Object.hasOwn(this.data.pgEscrow, clientId) ? this.data.pgEscrow[clientId] : 0; }
  setPgEscrow(clientId: string, beans: number) {
    if (beans > 0) this.data.pgEscrow[clientId] = Math.floor(beans); else delete this.data.pgEscrow[clientId];
    this.changed();
  }
  listPgEscrow() { return Object.entries(this.data.pgEscrow).map(([clientId, beans]) => ({ clientId, beans })); }
  getInventory(clientId: string) { return { ...(Object.hasOwn(this.data.inventories, clientId) ? this.data.inventories[clientId] : {}) }; }
  setInventory(clientId: string, inv: Inventory) {
    if (Object.keys(inv).length) this.data.inventories[clientId] = { ...inv }; else delete this.data.inventories[clientId];
    this.changed();
  }
  getHome(clientId: string) { return structuredClone(Object.hasOwn(this.data.homes, clientId) ? this.data.homes[clientId] : emptyHome()); }
  setHome(clientId: string, h: HomeRecord) { this.data.homes[clientId] = structuredClone(h); this.changed(); }
  getBest(board: BoardId, clientId: string) { return this.data[board][clientId]; }
  setBest(board: BoardId, clientId: string, r: ScoreRecord) {
    this.data[board][clientId] = r;
    this.changed();
  }
  listBest(board: BoardId) { return Object.entries(this.data[board]).map(([clientId, record]) => ({ clientId, record })); }

  listWishes() { return this.data.wishes; }
  addWish(w: WishRecord, cap: number) {
    this.data.wishes.unshift(w);
    if (this.data.wishes.length > cap) this.data.wishes.length = cap;
    this.changed();
  }
  removeWishesBefore(ts: number) {
    const keep = this.data.wishes.filter((w) => w.ts >= ts);
    if (keep.length === this.data.wishes.length) return;
    this.data.wishes = keep;
    this.changed();
  }
  listPolaroids() { return this.data.polaroids; }
  addPolaroid(p: PolaroidRecord, cap: number) {
    this.data.polaroids.unshift(p);
    if (this.data.polaroids.length > cap) this.data.polaroids.length = cap;
    this.changed();
  }
  listPixelgram() { return this.data.pixelgram; }
  setPixelgram(list: PgRecord[]) { this.data.pixelgram = list; this.changed(); }
  listPosters() { return this.data.posters; }
  setPosters(list: PosterRecord[]) { this.data.posters = list; this.changed(); }
  listLotteryTickets() { return this.data.lotteryTickets; }
  setLotteryTickets(t: LotteryTicketRecord[]) { this.data.lotteryTickets = t; this.changed(); }
  listLotteryDraws() { return this.data.lotteryDraws; }
  addLotteryDraw(d: LotteryDrawRecord, cap: number) {
    this.data.lotteryDraws.unshift(d);
    if (this.data.lotteryDraws.length > cap) this.data.lotteryDraws.length = cap;
    this.changed();
  }

  listSbTickets() { return this.data.sbTickets; }
  setSbTickets(t: SbTicketRecord[]) { this.data.sbTickets = t; this.changed(); }
  listSbHistory() { return this.data.sbHistory; }
  addSbHistory(t: SbTicketRecord[], cap: number) {
    this.data.sbHistory.unshift(...t);
    if (this.data.sbHistory.length > cap) this.data.sbHistory.length = cap;
    this.changed();
  }

  getAccount(id: string) { return Object.hasOwn(this.data.accounts, id) ? this.data.accounts[id] : undefined; }
  accountIdByName(lower: string) { for (const a of Object.values(this.data.accounts)) if (a.username.toLowerCase() === lower) return a.id; return undefined; }
  putAccount(a: AccountRecord) { this.data.accounts[a.id] = { ...a }; this.changed(); }
  getSession(hash: string) { return Object.hasOwn(this.data.sessions, hash) ? this.data.sessions[hash] : undefined; }
  putSession(hash: string, s: SessionRecord) { this.data.sessions[hash] = { ...s }; this.changed(); }
  deleteSession(hash: string) { if (Object.hasOwn(this.data.sessions, hash)) { delete this.data.sessions[hash]; this.changed(); } }
  sessionHashesOf(account: string) { return Object.entries(this.data.sessions).filter(([, s]) => s.account === account).sort((a, b) => a[1].created - b[1].created).map(([h]) => h); }
  pruneGuests(before: number, now: number) {
    const live = new Set(Object.values(this.data.sessions).filter((s) => s.expires > now).map((s) => s.account));
    let n = 0;
    for (const [id, a] of Object.entries(this.data.accounts)) if (a.guest && a.lastLogin < before && !live.has(id)) { delete this.data.accounts[id]; n++; }
    if (n) this.changed();
    return n;
  }
  purgeSessions(now: number) { let any = false; for (const [h, s] of Object.entries(this.data.sessions)) if (s.expires <= now) { delete this.data.sessions[h]; any = true; } if (any) this.changed(); }

  getExchange() { return this.data.exchange; }
  setExchange(r: ExchangeRecord) { this.data.exchange = r; this.changed(); }

  flush() {}
}

export class JsonFileRepository extends MemoryRepository {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private file: string;
  private debounceMs: number;
  private writing = false;
  private dirty = false;
  private lockFd: number | null = null;
  private static held = new Set<string>(); // lock files this very process holds

  /** `sanitize` is how the loaded JSON is checked (tests may swap in one that fails, to prove a bug can never cost anyone their data). */
  constructor(file: string, debounceMs = 300, sanitize: (raw: unknown) => PersistedData = sanitizeData) {
    super(JsonFileRepository.read(file, sanitize));
    this.file = file;
    this.debounceMs = debounceMs;
  }

  /** Take an exclusive lock on the data file so two servers can never write over each other. Throws if another live server holds it. */
  lock(): void {
    const lockFile = `${this.file}.lock`;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        this.lockFd = openSync(lockFile, "wx", 0o600);
        writeSync(this.lockFd, String(process.pid));
        JsonFileRepository.held.add(lockFile);
        return;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
        let pid = 0;
        try { pid = Number(readFileSync(lockFile, "utf8")); } catch { /* unreadable: treat as stale */ }
        let alive = false;
        if (JsonFileRepository.held.has(lockFile)) throw new Error(`Another Pixel Cafe server (pid ${process.pid}) is already using this data file. Stop it first.`);
        if (pid > 0 && pid !== process.pid) { try { process.kill(pid, 0); alive = true; } catch (e) { alive = (e as NodeJS.ErrnoException).code === "EPERM"; } }
        if (alive) throw new Error(`Another Pixel Cafe server (pid ${pid}) is already using ${this.file}. Stop it first.`);
        try { unlinkSync(lockFile); } catch { /* raced with another starter */ }
      }
    }
    throw new Error(`Could not lock ${this.file}.`);
  }
  unlock(): void {
    if (this.lockFd === null) return;
    try { closeSync(this.lockFd); } catch { /* already closed */ }
    try { unlinkSync(`${this.file}.lock`); } catch { /* already gone */ }
    JsonFileRepository.held.delete(`${this.file}.lock`);
    this.lockFd = null;
  }

  private static parse(file: string): { ok: true; value: unknown } | { ok: false; err: Error } {
    try { return { ok: true, value: JSON.parse(readFileSync(file, "utf8")) }; } catch (err) { return { ok: false, err: err as Error }; }
  }

  private static read(file: string, sanitize: (raw: unknown) => PersistedData): PersistedData {
    const bak = `${file}.bak`;
    if (!existsSync(file) && !existsSync(bak)) return emptyData();
    let parsed = existsSync(file) ? JsonFileRepository.parse(file) : { ok: false as const, err: new Error("the data file is missing") };
    if (!parsed.ok) {
      // the main file is unreadable (cut off, garbled). Keep it for inspection, and fall back to the last good copy if there is one.
      const backup = `${file}.corrupt-${Date.now()}`;
      if (existsSync(file)) { try { renameSync(file, backup); } catch { /* ignore */ } }
      const b = existsSync(bak) ? JsonFileRepository.parse(bak) : null;
      if (b && b.ok) { console.error(`Could not read the data file (${parsed.err.message}). Moved it aside and restored the last good backup.`); parsed = b; }
      else { console.error(`Could not read the data file (${parsed.err.message}). Moved it aside and starting empty.`); return emptyData(); }
    }
    // The file is fine JSON. If checking it then FAILS, that is a bug in the code (for instance a server restarted while its source was
    // half edited), never a reason to set a player's data aside and start empty: refuse to start, and leave the file exactly as it is.
    try {
      return sanitize(parsed.value);
    } catch (err) {
      throw new Error(`The data file is valid but the server could not load it (${(err as Error).message}). The file was left untouched; fix the error and start the server again.`);
    }
  }

  protected override changed() {
    this.dirty = true;
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), this.debounceMs);
    this.timer.unref?.();
  }

  /**
   * Save to disk: written to a private temp file (owner-only), flushed to the device, the previous good file kept as a backup, then
   * renamed into place, which is atomic: a crash or a full disk never leaves half a file. Writes never overlap, and a failed write
   * leaves the data marked unsaved so the next change tries again.
   */
  override flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.writing || !this.dirty) return;
    this.writing = true;
    try {
      const json = JSON.stringify(this.data);
      const tmp = `${this.file}.tmp-${process.pid}`;
      const fd = openSync(tmp, "w", 0o600);
      try { writeSync(fd, json); fsyncSync(fd); } finally { closeSync(fd); }
      if (existsSync(this.file)) { try { copyFileSync(this.file, `${this.file}.bak`); } catch { /* the backup is best effort */ } }
      renameSync(tmp, this.file);
      this.dirty = false;
    } catch (err) {
      console.error("Could not save the data file:", (err as Error).message);
      this.timer = setTimeout(() => this.flush(), 2000); // try again shortly
      this.timer.unref?.();
    } finally {
      this.writing = false;
    }
  }
}
