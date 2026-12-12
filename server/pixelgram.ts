// Pixelgram on the server: anonymous posts and 24-hour stories with likes, comments, reactions and reports.
//
// Anonymity: every record keeps `by` (the poster's private key) for ONE reason each: cooldowns, "one like per player", and letting someone
// delete their own post. `view()` never copies it out, so no public payload (or picture URL) can lead back to a person.
// Pictures arrive as data URLs and are checked as hard as the poster wall checks files: the claimed type, the REAL file signature, the byte
// size, and the picture's own width and height. Captions and comments follow the Rumour Board's text rules.
import { randomBytes } from "node:crypto";
import { PG_DATA_URL_MAX, PG_DATA_URL_RE, PG_LIMITS, PG_REACTIONS, PG_REPORT_REASONS, locationTag, type PgFeed, type PgItemView, type PgKind, type PgQueueItem, type PgReportReason, type PgSource } from "../src/shared/pixelgram.ts";
import { validateText } from "../src/lib/rumours.ts";
import { escapeHtml } from "../src/shared/text.ts";
import type { Result } from "../src/shared/protocol.ts";
import { sniffMime } from "./posters.ts";
import type { PgRecord, Repository } from "./repository.ts";

const fail = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
const newId = () => randomBytes(9).toString("hex"); // 18 chars of [0-9a-f]

/** Width and height read from the picture's own header (PNG, JPEG, WebP), or null when the header is not a well-formed one. */
export function imageSize(b: Uint8Array): { w: number; h: number } | null {
  const mime = sniffMime(b);
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  if (mime === "image/png") {
    if (b.length < 24 || String.fromCharCode(b[12], b[13], b[14], b[15]) !== "IHDR") return null;
    return { w: ((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) >>> 0, h: ((b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]) >>> 0 };
  }
  if (mime === "image/jpeg") {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: u16(i + 5), w: u16(i + 7) };
      i += 2 + u16(i + 2);
    }
    return null;
  }
  if (mime === "image/webp") {
    const tag = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (tag === "VP8 " && b.length >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return { w: (b[26] | (b[27] << 8)) & 0x3fff, h: (b[28] | (b[29] << 8)) & 0x3fff };
    if (tag === "VP8L" && b.length >= 25 && b[20] === 0x2f) { const v = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0; return { w: (v & 0x3fff) + 1, h: ((v >>> 14) & 0x3fff) + 1 }; }
    if (tag === "VP8X" && b.length >= 30) return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
  }
  return null;
}

/** The whole check for a picture sent as a data URL. Returns the clean stored form, or why not. */
export function checkImage(raw: unknown): { ok: true; mime: string; data: string; bytes: Uint8Array } | { ok: false; reason: string } {
  if (typeof raw !== "string" || raw.length > PG_DATA_URL_MAX) return fail("That picture is too big. Pictures are shrunk to fit; try again.");
  const m = PG_DATA_URL_RE.exec(raw);
  if (!m) return fail("Only WebP, JPEG or PNG pictures can be posted.");
  const bytes = Buffer.from(m[2], "base64");
  if (bytes.length === 0) return fail("That picture looks empty.");
  if (bytes.length > PG_LIMITS.imageBytes) return fail("That picture is too big. Pictures are shrunk to fit; try again.");
  if (sniffMime(bytes) !== m[1]) return fail("That file is not really what it says it is.");
  const size = imageSize(bytes);
  if (!size) return fail("That picture could not be read.");
  if (size.w < PG_LIMITS.minSide || size.h < PG_LIMITS.minSide || size.w > PG_LIMITS.maxW || size.h > PG_LIMITS.maxH) return fail(`Pictures must be ${PG_LIMITS.maxW}x${PG_LIMITS.maxH} or smaller.`);
  return { ok: true, mime: m[1], data: m[2], bytes };
}

export class Pixelgram {
  private repo: Repository;
  private now: () => number;
  private last = new Map<string, number>(); // `${kind}:${clientId}` -> time of the last post, story or comment
  constructor(repo: Repository, now: () => number = Date.now) { this.repo = repo; this.now = now; this.prune(); }

  /** Stories older than 24 hours go (picture and all); the feed and the story list stay within their caps. True if anything changed. */
  prune(): boolean {
    const cut = this.now() - PG_LIMITS.storyTtlMs, all = this.repo.listPixelgram();
    const keep: PgRecord[] = [];
    let posts = 0, stories = 0;
    for (const r of all) { // newest first, so the oldest are the ones dropped over the cap
      if (r.kind === "story") { if (r.at <= cut || ++stories > PG_LIMITS.maxStories) continue; } else if (++posts > PG_LIMITS.maxPosts) continue;
      keep.push(r);
    }
    if (keep.length === all.length) return false;
    this.repo.setPixelgram(keep);
    return true;
  }

  private visible() { return this.repo.listPixelgram(); } // reported content stays up until an admin decides
  private find(id: unknown) { return typeof id === "string" ? this.repo.listPixelgram().find((r) => r.id === id) : undefined; }
  private save() { this.repo.setPixelgram(this.repo.listPixelgram()); }

  submit(clientId: string, d: { img?: unknown; caption?: unknown; kind?: unknown; source?: unknown }, floorName: string): ({ ok: true; id: string }) | { ok: false; reason: string } {
    this.prune();
    const kind: PgKind | null = d?.kind === "post" || d?.kind === "story" ? d.kind : null;
    const source: PgSource | null = d?.source === "camera" || d?.source === "upload" ? d.source : null;
    if (!kind || !source) return fail("Something went wrong. Try again.");
    const img = checkImage(d.img);
    if (!img.ok) return img;
    let caption = "";
    const rawCaption = typeof d.caption === "string" ? d.caption : "";
    if (rawCaption.trim() !== "") { const v = validateText(rawCaption, PG_LIMITS.caption); if (!v.ok) return v; caption = escapeHtml(v.text); }
    const t = this.now(), key = `${kind}:${clientId}`, wait = kind === "post" ? PG_LIMITS.postCooldownMs : PG_LIMITS.storyCooldownMs;
    const since = t - (this.last.get(key) ?? -Infinity);
    if (since < wait) return fail(`Give it a moment: you can ${kind === "post" ? "post" : "add a story"} again in ${Math.ceil((wait - since) / 1000)}s.`);
    if (kind === "story" && this.repo.listPixelgram().filter((r) => r.kind === "story" && r.by === clientId).length >= PG_LIMITS.storiesPerPlayer) return fail(`You already have ${PG_LIMITS.storiesPerPlayer} stories up. They fade after 24 hours.`);
    const id = newId();
    this.last.set(key, t);
    this.repo.setPixelgram([{ id, by: clientId, kind, mime: img.mime, data: img.data, caption, loc: locationTag(source, floorName), at: t, likes: [], comments: [], reactions: {}, reports: [] }, ...this.repo.listPixelgram()]);
    this.prune();
    return { ok: true, id };
  }

  like(clientId: string, id: unknown): Result {
    this.prune();
    const r = this.find(id);
    if (!r || r.kind !== "post") return fail("That post is gone.");
    r.likes = r.likes.includes(clientId) ? r.likes.filter((c) => c !== clientId) : [...r.likes, clientId]; // one like per player, a second tap takes it back
    this.save();
    return { ok: true };
  }

  comment(clientId: string, id: unknown, raw: unknown): Result {
    this.prune();
    const r = this.find(id);
    if (!r || r.kind !== "post") return fail("That post is gone.");
    const v = validateText(typeof raw === "string" ? raw : "", PG_LIMITS.comment);
    if (!v.ok) return v;
    const t = this.now(), key = `comment:${clientId}`, since = t - (this.last.get(key) ?? -Infinity);
    if (since < PG_LIMITS.commentCooldownMs) return fail("Slow down a little: one comment every few seconds.");
    if (r.comments.length >= PG_LIMITS.commentsPer) r.comments.shift();
    r.comments.push({ id: newId(), by: clientId, text: escapeHtml(v.text), at: t });
    this.last.set(key, t);
    this.save();
    return { ok: true };
  }

  /** An emoji reaction on a story. One per player: choosing another swaps it, choosing the same one takes it back. */
  react(clientId: string, id: unknown, emoji: unknown): Result {
    this.prune();
    const r = this.find(id);
    if (!r || r.kind !== "story") return fail("That story is gone.");
    if (typeof emoji !== "string" || !(PG_REACTIONS as readonly string[]).includes(emoji)) return fail("Pick one of the four reactions.");
    if (r.reactions[clientId] === emoji) delete r.reactions[clientId]; else r.reactions[clientId] = emoji;
    this.save();
    return { ok: true };
  }

  /**
   * Report a post or story, with a quick reason and an optional short note. A player counts once. NOTHING happens to the content: it is not hidden,
   * blurred or removed at any number of reports. The reports wait in the admin queue (ADMIN_USERS) for a Delete or a Dismiss.
   */
  report(clientId: string, id: unknown, d: { reason?: unknown; note?: unknown } | null | undefined): Result {
    const r = this.find(id);
    if (!r) return fail("That one is already gone.");
    const reason = (PG_REPORT_REASONS as readonly unknown[]).includes(d?.reason) ? (d!.reason as PgReportReason) : null;
    if (!reason) return fail("Pick a reason for the report.");
    let note = "";
    const rawNote = typeof d?.note === "string" ? d.note : "";
    if (rawNote.trim() !== "") { const v = validateText(rawNote, PG_LIMITS.reportNote); if (!v.ok) return v; note = escapeHtml(v.text); }
    if (r.by === clientId) return fail("That one is yours: delete it instead.");
    if (r.reports.some((x) => x.by === clientId)) return fail("You already reported that one.");
    if (r.reports.length >= PG_LIMITS.maxReports) return { ok: true }; // plenty for an admin to act on already
    r.reports.push({ by: clientId, reason, note, at: this.now() });
    this.save();
    return { ok: true };
  }

  /** The admin queue: every post or story with reports waiting, oldest report first. Never says who posted or who reported. */
  queue(): PgQueueItem[] {
    return this.repo.listPixelgram().filter((r) => r.reports.length > 0)
      .map((r) => ({ id: r.id, kind: r.kind, caption: r.caption, loc: r.loc, at: r.at, reports: r.reports.map((x) => ({ reason: x.reason as PgReportReason, note: x.note, at: x.at })) }))
      .sort((a, b) => Math.min(...a.reports.map((x) => x.at)) - Math.min(...b.reports.map((x) => x.at)));
  }
  /** An admin looked and decided it is fine: the reports are cleared and the content carries on as it was. */
  dismiss(admin: boolean, id: unknown): Result {
    if (!admin) return fail("Only an admin can review reports.");
    const r = this.find(id);
    if (!r) return fail("That one is already gone.");
    r.reports = [];
    this.save();
    return { ok: true };
  }

  /** The poster can take their own down; an admin (ADMIN_USERS) can remove anyone's. */
  remove(clientId: string, admin: boolean, id: unknown): Result {
    const all = this.repo.listPixelgram(), r = typeof id === "string" ? all.find((x) => x.id === id) : undefined;
    if (!r) return fail("That one is already gone.");
    if (r.by !== clientId && !admin) return fail("That isn't yours.");
    this.repo.setPixelgram(all.filter((x) => x.id !== r.id));
    return { ok: true };
  }

  /** The picture for GET /pixelgram/<id>. Hidden, expired and deleted ones are simply not there. */
  image(id: string): { mime: string; bytes: Buffer } | null {
    this.prune();
    const r = this.find(id);
    return r ? { mime: r.mime, bytes: Buffer.from(r.data, "base64") } : null;
  }

  view(clientId: string, admin = false): PgFeed {
    this.prune();
    const item = (r: PgRecord): PgItemView => {
      const reactions: Record<string, number> = {};
      for (const e of Object.values(r.reactions)) reactions[e] = (reactions[e] ?? 0) + 1;
      return {
        id: r.id, kind: r.kind, caption: r.caption, loc: r.loc, at: r.at, mine: r.by === clientId,
        likes: r.likes.length, liked: r.likes.includes(clientId),
        comments: r.comments.map((c) => ({ id: c.id, text: c.text, at: c.at, mine: c.by === clientId })),
        reactions, myReaction: r.reactions[clientId] ?? null,
        reported: r.reports.some((x) => x.by === clientId),
      };
    };
    const v = this.visible();
    const feed: PgFeed = { posts: v.filter((r) => r.kind === "post").map(item), stories: v.filter((r) => r.kind === "story").map(item) };
    if (admin) feed.queue = v.filter((r) => r.reports.length > 0).length; // only an admin's feed carries the badge count
    return feed;
  }

  /** Time of the newest post or story (0 if none): all the phone's "new posts" badge needs to know. */
  newest(): number { return this.visible().reduce((m, r) => Math.max(m, r.at), 0); }
}
