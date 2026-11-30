// The Poster Wall on the server: who may pin what, where the files live, and the likes and comments on each poster.
//
// How an upload works (so a stranger can never write to disk without being a connected player):
//   1. the player asks over Socket.IO for an upload TICKET, telling the server the type, size and caption it wants to pin;
//      the server checks all of that up front and hands back a random one-use token that is good for two minutes;
//   2. the browser POSTs the file bytes to /posters/upload/<token> (see app.ts);
//   3. the server checks the bytes themselves (the real file signature, not just the claimed type), saves the file under a random name it
//      makes up, records the poster in the data file, and tells everyone who is looking at the wall.
// Files are only ever read back by their server-made name. Posting is rate-limited, the wall is capped (the oldest poster comes down, and
// its file is deleted), and at start-up any file nobody refers to is cleaned up. Nothing here has anything to do with Cafe Beans.
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { MEDIA_FILE_RE, POSTER_LIMITS, POSTER_TYPES, maxBytesFor, type PosterLatest, type PosterTicket, type PosterView } from "../src/shared/posters.ts";
import { validateText } from "../src/lib/rumours.ts";
import { escapeHtml } from "../src/shared/text.ts";
import type { Result } from "../src/shared/protocol.ts";
import type { PosterRecord, Repository } from "./repository.ts";

type Fail = { ok: false; reason: string };
const fail = (reason: string): Fail => ({ ok: false, reason });
const token = () => randomBytes(16).toString("hex");
const fileId = () => randomBytes(10).toString("hex"); // 20 chars of [0-9a-f]: matches MEDIA_FILE_RE

/** What kind of file are these bytes REALLY? (Looking at the signature at the start of the file, never at a name or a header.) */
export function sniffMime(b: Uint8Array): string | null {
  const at = (i: number, s: string) => s.split("").every((ch, k) => b[i + k] === ch.charCodeAt(0));
  if (b.length < 12) return null;
  if (b[0] === 0x89 && at(1, "PNG") && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (at(0, "GIF87a") || at(0, "GIF89a")) return "image/gif";
  if (at(0, "RIFF") && at(8, "WEBP")) return "image/webp";
  if (at(4, "ftyp")) return "video/mp4";
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "video/webm";
  return null;
}

/** The folder the files live in. Created the first time something is saved. */
export class MediaStore {
  readonly dir: string;
  constructor(dir: string) { this.dir = dir; }
  private ensure() { if (!existsSync(this.dir)) mkdirSync(this.dir, { recursive: true }); }
  write(file: string, bytes: Uint8Array) { if (!MEDIA_FILE_RE.test(file)) throw new Error("bad media name"); this.ensure(); writeFileSync(join(this.dir, file), bytes); }
  remove(file: string) { if (!MEDIA_FILE_RE.test(file)) return; try { unlinkSync(join(this.dir, file)); } catch { /* already gone */ } }
  has(file: string) { return MEDIA_FILE_RE.test(file) && existsSync(join(this.dir, file)); }
  path(file: string) { return join(this.dir, file); }
  size(file: string) { try { return statSync(this.path(file)).size; } catch { return -1; } }
  list(): string[] { try { return readdirSync(this.dir); } catch { return []; } }
}

type Pending = { clientId: string; name: string; mime: string; size: number; caption: string; until: number };

export class Posters {
  private repo: Repository;
  private now: () => number;
  readonly store: MediaStore;
  private tickets = new Map<string, Pending>();
  private lastUpload = new Map<string, number>();
  private lastComment = new Map<string, number>();

  constructor(repo: Repository, store: MediaStore, now: () => number = Date.now) {
    this.repo = repo; this.store = store; this.now = now;
    this.tidy();
  }

  /** At start-up: forget posters whose file went missing, and delete files no poster refers to (left behind by a crash). */
  tidy() {
    const have = this.repo.listPosters(), keep = have.filter((p) => this.store.has(p.file));
    if (keep.length !== have.length) this.repo.setPosters(keep);
    const used = new Set(keep.map((p) => p.file));
    for (const f of this.store.list()) if (MEDIA_FILE_RE.test(f) && !used.has(f)) this.store.remove(f);
  }

  private mineCount(clientId: string) { return this.repo.listPosters().filter((p) => p.owner === clientId).length; }

  /** Step 1: may this player pin this? On yes, a one-use token for the upload. */
  ticket(clientId: string, name: string, d: { mime?: unknown; size?: unknown; caption?: unknown }): ({ ok: true } & PosterTicket) | Fail {
    const mime = typeof d?.mime === "string" ? d.mime : "", size = d?.size;
    if (!POSTER_TYPES[mime]) return fail("Pictures (PNG, JPEG, GIF, WebP) and short videos (MP4, WebM) only.");
    if (typeof size !== "number" || !Number.isInteger(size) || size <= 0) return fail("That file looks empty.");
    const max = maxBytesFor(mime);
    if (size > max) return fail(`That ${POSTER_TYPES[mime].kind} is too big: the limit is ${Math.floor(max / (1024 * 1024))} MB.`);
    const v = validateText(typeof d?.caption === "string" ? d.caption : "", POSTER_LIMITS.caption);
    if (!v.ok) return fail(v.reason);
    const t = this.now();
    const last = this.lastUpload.get(clientId) ?? -Infinity;
    if (t - last < POSTER_LIMITS.uploadCooldownMs) return fail(`Give it a moment: you can pin another in ${Math.ceil((POSTER_LIMITS.uploadCooldownMs - (t - last)) / 1000)}s.`);
    if (this.mineCount(clientId) >= POSTER_LIMITS.perPlayer) return fail(`You already have ${POSTER_LIMITS.perPlayer} posters up. Take one down to pin a new one.`);
    for (const [k, p] of this.tickets) if (p.until <= t) this.tickets.delete(k);
    for (const [k, p] of this.tickets) if (p.clientId === clientId) this.tickets.delete(k); // one open ticket per player
    const tok = token();
    this.tickets.set(tok, { clientId, name, mime, size, caption: escapeHtml(v.text), until: t + POSTER_LIMITS.ticketMs });
    return { ok: true, token: tok, maxBytes: max };
  }

  /** What the upload endpoint may accept for this ticket (checked BEFORE any bytes are read), or null if there is no live ticket. */
  ticketInfo(tok: string): { mime: string; maxBytes: number } | null {
    const p = this.tickets.get(tok);
    return p && p.until > this.now() ? { mime: p.mime, maxBytes: Math.min(p.size, maxBytesFor(p.mime)) } : null;
  }

  /** Step 2 (called by the HTTP upload): the bytes have arrived. Check them for real, save the file, pin the poster. */
  upload(tok: string, bytes: Uint8Array): ({ ok: true; poster: PosterRecord; removed: PosterRecord[] }) | Fail {
    const p = this.tickets.get(tok);
    if (!p || p.until <= this.now()) { this.tickets.delete(tok); return fail("That upload ticket has run out. Pick the file again."); }
    this.tickets.delete(tok); // one use only
    if (bytes.length === 0) return fail("That file looks empty.");
    if (bytes.length > maxBytesFor(p.mime)) return fail("That file is bigger than allowed.");
    if (bytes.length > p.size) return fail("That file is not the one you said you were sending.");
    const real = sniffMime(bytes);
    if (real !== p.mime) return fail(real ? `That file is really ${real.split("/")[1].toUpperCase()}, not what it claims to be.` : "That does not look like a real picture or video.");
    if (this.mineCount(p.clientId) >= POSTER_LIMITS.perPlayer) return fail(`You already have ${POSTER_LIMITS.perPlayer} posters up.`);
    const type = POSTER_TYPES[real];
    const t = this.now(), id = fileId(), file = `${id}.${type.ext}`;
    this.store.write(file, bytes);
    const poster: PosterRecord = { id, owner: p.clientId, author: p.name, caption: p.caption, kind: type.kind, mime: real, file, size: bytes.length, at: t, likes: [], comments: [] };
    const all = [poster, ...this.repo.listPosters()];
    const removed = all.splice(POSTER_LIMITS.maxPosters); // the wall is full: the oldest come down
    this.repo.setPosters(all);
    for (const r of removed) this.store.remove(r.file);
    this.lastUpload.set(p.clientId, t);
    return { ok: true, poster, removed };
  }

  /** Likes toggle. */
  like(clientId: string, id: unknown): boolean {
    const p = typeof id === "string" ? this.repo.listPosters().find((q) => q.id === id) : undefined;
    if (!p) return false;
    p.likes = p.likes.includes(clientId) ? p.likes.filter((c) => c !== clientId) : [...p.likes, clientId];
    this.repo.setPosters(this.repo.listPosters());
    return true;
  }

  comment(clientId: string, name: string, id: unknown, raw: unknown): Result {
    const p = typeof id === "string" ? this.repo.listPosters().find((q) => q.id === id) : undefined;
    if (!p) return fail("That poster is gone.");
    const v = validateText(typeof raw === "string" ? raw : "", POSTER_LIMITS.comment);
    if (!v.ok) return fail(v.reason);
    const t = this.now(), last = this.lastComment.get(clientId) ?? -Infinity;
    if (t - last < POSTER_LIMITS.commentCooldownMs) return fail("Slow down a little: one comment every few seconds.");
    if (p.comments.length >= POSTER_LIMITS.commentsPer) p.comments.shift(); // the thread keeps the newest
    p.comments.push({ id: `c${t.toString(36)}${randomBytes(3).toString("hex")}`, by: clientId, name, text: escapeHtml(v.text), at: t });
    this.lastComment.set(clientId, t);
    this.repo.setPosters(this.repo.listPosters());
    return { ok: true };
  }

  /** Only the person who pinned a poster can take it down (its file is deleted too). */
  remove(clientId: string, id: unknown): Result {
    const all = this.repo.listPosters(), p = typeof id === "string" ? all.find((q) => q.id === id) : undefined;
    if (!p) return fail("That poster is already gone.");
    if (p.owner !== clientId) return fail("That isn't your poster.");
    this.repo.setPosters(all.filter((q) => q.id !== p.id));
    this.store.remove(p.file);
    return { ok: true };
  }

  view(clientId: string): PosterView[] {
    return this.repo.listPosters().map((p) => ({
      id: p.id, kind: p.kind, mime: p.mime, file: p.file, caption: p.caption, author: p.author, at: p.at, mine: p.owner === clientId,
      likes: p.likes.length, liked: p.likes.includes(clientId),
      comments: p.comments.map((c) => ({ id: c.id, name: c.name, text: c.text, at: c.at, mine: c.by === clientId })),
    }));
  }
  latest(n = 4): PosterLatest[] { return this.repo.listPosters().slice(0, n).map((p) => ({ id: p.id, kind: p.kind, file: p.file })); }
}
