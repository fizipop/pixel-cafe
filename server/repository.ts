// Persistence for the shared boards: rumours, guestbook, outfit votes, wallets, arcade scores, star wishes and the Polaroid Wall.
//
// The rest of the server only talks to the `Repository` interface, so moving to Supabase later
// means writing one more class that implements it (the methods are the whole API). Two
// implementations live here:
//   MemoryRepository    - plain in-memory (tests, and the default when no file is given)
//   JsonFileRepository  - the same, plus a debounced atomic write to a local JSON file
//                         (server/data.json by default, gitignored)
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { cleanInventory, type Inventory } from "../src/shared/mart.ts";
import { cleanHome, emptyHome, type HomeRecord } from "../src/shared/decor.ts";
import { isPackedSprite, type PackedSprite } from "../src/shared/rooftop.ts";
import { MEDIA_FILE_RE, POSTER_LIMITS, POSTER_TYPES } from "../src/shared/posters.ts";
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
export type PosterRecord = { id: string; owner: string; author: string; caption: string; kind: "image" | "video"; mime: string; file: string; size: number; at: number; likes: string[]; comments: PosterCommentRecord[] };
export type PolaroidRecord = { id: string; ts: number; by: string; people: { name: string; sprite: PackedSprite }[] };

export interface Repository {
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
  lotteryTickets: LotteryTicketRecord[];
  lotteryDraws: LotteryDrawRecord[];
  sbTickets: SbTicketRecord[];
  sbHistory: SbTicketRecord[];
  exchange: ExchangeRecord;
};

export const emptyData = (): PersistedData => ({
  version: 1, rumours: [], rumourLikes: {}, guestbook: [], guestbookDays: {}, outfits: {}, votes: [],
  wallets: {}, inventories: {}, homes: {}, penguin: {}, moon: {}, drift: {}, beat: {}, fighter: {}, wishes: [], polaroids: [], posters: [], lotteryTickets: [], lotteryDraws: [], sbTickets: [], sbHistory: [], exchange: freshExchange(),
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
    if (isObj(r) && isStr(r.id) && isStr(r.text) && isNum(r.createdAt) && isStr(r.author)) out.rumours.push({ id: r.id, text: r.text, createdAt: r.createdAt, author: r.author });
  }
  if (isObj(raw.rumourLikes)) {
    for (const [id, who] of Object.entries(raw.rumourLikes)) out.rumourLikes[id] = list(who).filter(isStr);
  }
  for (const g of list(raw.guestbook)) {
    if (isObj(g) && isStr(g.id) && isStr(g.name) && isStr(g.text) && isNum(g.createdAt) && isStr(g.author)) out.guestbook.push({ id: g.id, name: g.name, text: g.text, createdAt: g.createdAt, author: g.author });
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
        out.wallets[id] = { beans: Math.max(0, Math.floor(w.beans)), name: w.name, topupDay: isStr(w.topupDay) ? w.topupDay : "", updated: isNum(w.updated) ? w.updated : 0 };
      }
    }
  }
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
  if (!isObj(t) || !isStr(t.id) || !isStr(t.clientId) || !isStr(t.name) || !Number.isInteger(t.stake) || (t.stake as number) <= 0 || !isNum(t.odds) || !Array.isArray(t.legs)) return null;
  const legs = t.legs.map(sbLeg);
  if (!legs.length || legs.some((l) => !l) || !STATUSES.includes(t.status as SbTicketRecord["status"])) return null;
  const results = list(t.results).filter((r): r is SbTicketRecord["results"][number] => STATUSES.includes(r as never));
  return {
    id: t.id, clientId: t.clientId, name: t.name, stake: t.stake as number, odds: t.odds, legs: legs as Leg[], placedAt: isNum(t.placedAt) ? t.placedAt : 0,
    status: t.status as SbTicketRecord["status"], payout: Number.isInteger(t.payout) ? (t.payout as number) : 0, settledAt: isNum(t.settledAt) ? t.settledAt : 0,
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
  rumourLikes(id: string) { return this.data.rumourLikes[id] ?? []; }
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
  lastSignDay(clientId: string) { return this.data.guestbookDays[clientId]; }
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

  getWallet(clientId: string) { return this.data.wallets[clientId]; }
  setWallet(clientId: string, w: WalletRecord) {
    this.data.wallets[clientId] = w;
    this.changed();
  }
  listWallets() { return Object.entries(this.data.wallets).map(([clientId, wallet]) => ({ clientId, wallet })); }
  getInventory(clientId: string) { return { ...(this.data.inventories[clientId] ?? {}) }; }
  setInventory(clientId: string, inv: Inventory) {
    if (Object.keys(inv).length) this.data.inventories[clientId] = { ...inv }; else delete this.data.inventories[clientId];
    this.changed();
  }
  getHome(clientId: string) { return structuredClone(this.data.homes[clientId] ?? emptyHome()); }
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

  getExchange() { return this.data.exchange; }
  setExchange(r: ExchangeRecord) { this.data.exchange = r; this.changed(); }

  flush() {}
}

export class JsonFileRepository extends MemoryRepository {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private file: string;
  private debounceMs: number;

  /** `sanitize` is how the loaded JSON is checked (tests may swap in one that fails, to prove a bug can never cost anyone their data). */
  constructor(file: string, debounceMs = 300, sanitize: (raw: unknown) => PersistedData = sanitizeData) {
    super(JsonFileRepository.read(file, sanitize));
    this.file = file;
    this.debounceMs = debounceMs;
  }

  private static read(file: string, sanitize: (raw: unknown) => PersistedData): PersistedData {
    if (!existsSync(file)) return emptyData();
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(file, "utf8"));
    } catch (err) {
      // the file really is unreadable (cut off, garbled): keep it for inspection instead of silently overwriting it
      const backup = `${file}.corrupt-${Date.now()}`;
      try { renameSync(file, backup); } catch { /* ignore */ }
      console.error(`Could not read ${file} (${(err as Error).message}). Moved it to ${backup} and starting empty.`);
      return emptyData();
    }
    // The file is fine JSON. If checking it then FAILS, that is a bug in the code (for instance a server restarted while its source was
    // half edited), never a reason to set a player's data aside and start empty: refuse to start, and leave the file exactly as it is.
    try {
      return sanitize(parsed);
    } catch (err) {
      throw new Error(`${file} is valid but the server could not load it (${(err as Error).message}). The file was left untouched; fix the error and start the server again.`);
    }
  }

  protected override changed() {
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), this.debounceMs);
    this.timer.unref?.();
  }

  override flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    try {
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, JSON.stringify(this.data));
      renameSync(tmp, this.file); // atomic: a crash mid-write never leaves half a file
    } catch (err) {
      console.error(`Could not save ${this.file}:`, err);
    }
  }
}
