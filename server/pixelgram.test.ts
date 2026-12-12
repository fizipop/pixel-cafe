/* eslint-disable @typescript-eslint/no-explicit-any */
// Pixelgram: picture validation (type, real signature, size, dimensions), anonymity of every payload, cooldowns, one like per player,
// comments, story reactions and 24h expiry, reports that hide, admin delete, caps, persistence, and the real HTTP + Socket.IO path.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Room, type Conn } from "./room.ts";
import { JsonFileRepository, MemoryRepository, sanitizeData } from "./repository.ts";
import { Pixelgram, checkImage, imageSize } from "./pixelgram.ts";
import { createCafeServer } from "./app.ts";
import { PG_LIMITS, locationTag, sortFeed, type PgItemView } from "../src/shared/pixelgram.ts";

// ---- tiny pictures with REAL headers (the server reads the width and height out of them)
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const fill = (head: number[], n: number) => Uint8Array.from([...head, ...Array(Math.max(0, n - head.length)).fill(9)]);
const png = (w: number, h: number, n = 80) => fill([0x89, ...ascii("PNG"), 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...ascii("IHDR"), ...u32(w), ...u32(h), 8, 6, 0, 0, 0], n);
const jpg = (w: number, h: number, n = 80) => fill([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0], n);
const webpLossy = (w: number, h: number, n = 80) => fill([...ascii("RIFF"), 1, 2, 3, 4, ...ascii("WEBP"), ...ascii("VP8 "), 0, 0, 0, 0, 0, 0, 0, 0x9d, 0x01, 0x2a, w & 255, w >> 8, h & 255, h >> 8], n);
const webpLossless = (w: number, h: number, n = 80) => { const v = ((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14); return fill([...ascii("RIFF"), 1, 2, 3, 4, ...ascii("WEBP"), ...ascii("VP8L"), 0, 0, 0, 0, 0x2f, v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255], n); };
const webpExt = (w: number, h: number, n = 80) => fill([...ascii("RIFF"), 1, 2, 3, 4, ...ascii("WEBP"), ...ascii("VP8X"), 0, 0, 0, 0, 0, 0, 0, 0, (w - 1) & 255, ((w - 1) >> 8) & 255, 0, (h - 1) & 255, ((h - 1) >> 8) & 255, 0], n);
const url = (mime: string, b: Uint8Array) => `data:${mime};base64,${Buffer.from(b).toString("base64")}`;
const OK = url("image/webp", webpLossy(300, 400));

function unit() {
  const clock = { t: 10_000_000 }, repo = new MemoryRepository();
  const pg = new Pixelgram(repo, () => clock.t);
  const wait = (ms = PG_LIMITS.postCooldownMs + 1) => { clock.t += ms; };
  return { pg, repo, clock, wait };
}
const post = (u: ReturnType<typeof unit>, who = "c1", d: any = {}) => u.pg.submit(who, { img: OK, caption: "hello", kind: "post", source: "camera", ...d }, "Floor 1 · Main Cafe") as any;

test("image sizes are read from the real headers (PNG, JPEG, lossy / lossless / extended WebP)", () => {
  assert.deepEqual(imageSize(png(360, 450)), { w: 360, h: 450 });
  assert.deepEqual(imageSize(jpg(123, 77)), { w: 123, h: 77 });
  assert.deepEqual(imageSize(webpLossy(300, 400)), { w: 300, h: 400 });
  assert.deepEqual(imageSize(webpLossless(321, 99)), { w: 321, h: 99 });
  assert.deepEqual(imageSize(webpExt(200, 150)), { w: 200, h: 150 });
  assert.equal(imageSize(fill([0x89, ...ascii("PNG"), 0x0d, 0x0a, 0x1a, 0x0a], 40)), null, "a PNG with no IHDR");
  assert.equal(imageSize(Uint8Array.from(ascii("<svg></svg>   "))), null);
});

test("pictures: only WebP, JPEG and PNG, only if the bytes really are that, and only inside the size box", () => {
  assert.equal(checkImage(OK).ok, true);
  for (const good of [url("image/png", png(10 + 6, 16)), url("image/jpeg", jpg(360, 450)), url("image/webp", webpLossless(360, 450)), url("image/png", png(360, 450))]) assert.equal((checkImage(good) as any).ok, true);
  const bad: [string, unknown][] = [
    ["svg", `data:image/svg+xml;base64,${Buffer.from("<svg onload=alert(1)>").toString("base64")}`],
    ["gif", url("image/gif", fill(ascii("GIF89a"), 80))],
    ["html as a png", url("image/png", Uint8Array.from(ascii("<html><script>alert(1)</script></html>  ")))],
    ["png bytes claiming jpeg", url("image/jpeg", png(100, 100))],
    ["parameters", `data:image/png;charset=utf-8;base64,${Buffer.from(png(100, 100)).toString("base64")}`],
    ["not base64", "data:image/png;base64,@@@@"],
    ["no prefix", Buffer.from(png(100, 100)).toString("base64")],
    ["a url", "https://example.com/x.png"],
    ["too wide", url("image/png", png(361, 100))], ["too tall", url("image/png", png(100, 451))], ["too tiny", url("image/png", png(15, 100))],
    ["empty data", "data:image/png;base64,"], ["a number", 7], ["null", null], ["an object", { x: 1 }],
  ];
  for (const [why, v] of bad) assert.equal((checkImage(v) as any).ok, false, why);
  assert.equal((checkImage(url("image/png", png(100, 100, PG_LIMITS.imageBytes))) as any).ok, true, "right at the byte limit is fine");
  assert.match((checkImage(url("image/png", png(100, 100, PG_LIMITS.imageBytes + 1))) as any).reason, /too big/);
  assert.equal((checkImage("data:image/png;base64," + "A".repeat(500_000)) as any).ok, false, "a huge string is refused without being decoded");
});

test("posting: captions follow the Rumour Board's rules, location is decided by the server, and cooldowns apply per player", () => {
  const u = unit();
  assert.equal(post(u).ok, true);
  assert.match(post(u).reason, /you can post again in/);
  assert.equal(post(u, "c2", { caption: "" }).ok, true, "a picture with no caption is fine");
  u.wait();
  for (const caption of ["x".repeat(121), "see www.example.com", "mail a@b.co", "call 555 123 4567", "hi @someone"]) { assert.equal(post(u, "c1", { caption }).ok, false, caption.slice(0, 20)); }
  assert.equal(post(u, "c1", { caption: "x".repeat(120) }).ok, true);
  assert.equal(post(u, "c3", { kind: "video" }).ok, false); assert.equal(post(u, "c3", { source: "x" }).ok, false); assert.equal(post(u, "c3", { img: "nope" }).ok, false);
  assert.equal(post(u, "c3", { caption: "<b>hi</b>" }).ok, true);
  const mine = u.pg.view("c3").posts[0];
  assert.equal(mine.caption, "&lt;b&gt;hi&lt;/b&gt;", "stored escaped, like every other board");
  assert.equal(mine.loc, "Floor 1 — Main Cafe");
  u.wait();
  post(u, "c4", { source: "upload" });
  assert.equal(u.pg.view("c4").posts[0].loc, "Cafe Upload", "device pictures are tagged Cafe Upload whatever the player says");
  assert.equal(locationTag("camera", "My Room"), "My Room");
});

test("anonymity: nothing in a public payload can lead back to a person", () => {
  const u = unit();
  post(u, "secret-client-id-1"); u.wait();
  post(u, "secret-client-id-2", { kind: "story" });
  const id = u.pg.view("x").posts[0].id;
  u.pg.like("secret-client-id-2", id); u.wait(6000); u.pg.comment("secret-client-id-2", id, "nice one");
  u.pg.react("secret-client-id-1", u.pg.view("x").stories[0].id, "🔥");
  const wire = JSON.stringify([u.pg.view("viewer"), u.pg.view("secret-client-id-1"), u.pg.view("secret-client-id-2")]);
  assert.ok(!wire.includes("secret-client-id"), "no player key in any view");
  for (const key of ["by", "author", "owner", "name", "user", "clientId", "reports", "hidden", "data"]) assert.ok(!new RegExp(`"${key}"`).test(wire), `no "${key}" field`);
  assert.equal(u.pg.view("secret-client-id-1").posts[0].mine, true); assert.equal(u.pg.view("viewer").posts[0].mine, false);
});

test("likes: one per player, tapping again takes it back; stories take reactions instead", () => {
  const u = unit(); post(u);
  const id = u.pg.view("a").posts[0].id;
  u.pg.like("a", id); u.pg.like("a", id); u.pg.like("a", id);
  assert.equal(u.pg.view("a").posts[0].likes, 1, "three taps from one player is one like");
  u.pg.like("b", id);
  assert.deepEqual([u.pg.view("a").posts[0].likes, u.pg.view("a").posts[0].liked], [2, true]);
  u.pg.like("a", id);
  assert.deepEqual([u.pg.view("a").posts[0].likes, u.pg.view("a").posts[0].liked], [1, false]);
  assert.equal((u.pg.like("a", "nope") as any).ok, false);
  u.wait(); post(u, "c1", { kind: "story" });
  const sid = u.pg.view("a").stories[0].id;
  assert.equal((u.pg.like("a", sid) as any).ok, false, "stories are not liked");
  assert.equal((u.pg.react("a", id, "🔥") as any).ok, false, "posts take likes, not reactions");
  assert.equal((u.pg.react("a", sid, "💩") as any).ok, false, "only the four reactions");
  u.pg.react("a", sid, "🔥"); u.pg.react("b", sid, "🔥"); u.pg.react("a", sid, "😂");
  const s = u.pg.view("a").stories[0];
  assert.deepEqual(s.reactions, { "🔥": 1, "😂": 1 }, "one reaction per player: a new choice replaces the old");
  assert.equal(s.myReaction, "😂");
  u.pg.react("a", sid, "😂");
  assert.equal(u.pg.view("a").stories[0].myReaction, null, "the same one again takes it back");
});

test("comments: 100 characters, the board's text rules, a cooldown, and the thread keeps the newest", () => {
  const u = unit(); post(u);
  const id = u.pg.view("a").posts[0].id;
  assert.equal((u.pg.comment("a", id, "great spot") as any).ok, true);
  assert.match((u.pg.comment("a", id, "again") as any).reason, /Slow down/);
  u.wait(5001);
  for (const bad of ["", "   ", "x".repeat(101), "www.example.com", "a@b.co", "@someone hi", 7, null]) assert.equal((u.pg.comment("a", id, bad) as any).ok, false, String(bad));
  assert.equal((u.pg.comment("a", id, "x".repeat(100)) as any).ok, true);
  assert.equal((u.pg.comment("a", "nope", "hello") as any).ok, false);
  for (let i = 0; i < PG_LIMITS.commentsPer + 5; i++) { u.wait(5001); u.pg.comment("b", id, `c${i}`); }
  const c = u.pg.view("a").posts[0].comments;
  assert.equal(c.length, PG_LIMITS.commentsPer); assert.equal(c.at(-1)!.text, `c${PG_LIMITS.commentsPer + 4}`);
});

test("stories: expire after 24 hours (picture too), a few per player, and capped overall; the feed is capped at 80", () => {
  const u = unit();
  const t0 = u.clock.t;
  for (let i = 0; i < PG_LIMITS.storiesPerPlayer; i++) { assert.equal(post(u, "c1", { kind: "story" }).ok, true); u.wait(PG_LIMITS.storyCooldownMs + 1); }
  assert.match(post(u, "c1", { kind: "story" }).reason, /already have 5 stories/);
  const id = u.pg.view("x").stories[0].id;
  assert.ok(u.pg.image(id), "the picture is served while the story is live");
  u.clock.t = t0 + PG_LIMITS.storyTtlMs + 1; // the first story is now a day old, the others are not
  assert.equal(u.pg.view("x").stories.length, PG_LIMITS.storiesPerPlayer - 1, "only the oldest one has faded");
  u.wait(PG_LIMITS.storyTtlMs);
  assert.equal(u.pg.view("x").stories.length, 0); assert.equal(u.pg.image(id), null, "and their pictures are gone");
  assert.equal(post(u, "c1", { kind: "story" }).ok, true, "faded stories free up the player's slots");
  const v = unit();
  for (let i = 0; i < PG_LIMITS.maxPosts + 10; i++) { post(v, `p${i}`, { caption: `n${i}` }); }
  const posts = v.pg.view("x").posts;
  assert.equal(posts.length, PG_LIMITS.maxPosts); assert.equal(posts[0].caption, `n${PG_LIMITS.maxPosts + 9}`, "newest first; the oldest were dropped");
  const w = unit();
  for (let i = 0; i < PG_LIMITS.maxStories + 5; i++) post(w, `s${i}`, { kind: "story" });
  assert.equal(w.pg.view("x").stories.length, PG_LIMITS.maxStories);
});

const R = { reason: "spam" as const };
test("reports: a reason is required, each player counts once, and NOTHING is hidden or removed however many reports pile up", () => {
  const u = unit(); post(u, "owner");
  const id = u.pg.view("a").posts[0].id;
  assert.match((u.pg.report("owner", id, R) as any).reason, /yours/);
  assert.match((u.pg.report("r1", id, {}) as any).reason, /reason/, "no reason, no report");
  assert.match((u.pg.report("r1", id, { reason: "banned!" }) as any).reason, /reason/, "only the listed reasons");
  assert.equal((u.pg.report("r1", id, R) as any).ok, true);
  assert.match((u.pg.report("r1", id, R) as any).reason, /already reported/);
  for (const [i, reason] of (["rude", "unsafe", "personal", "other", "spam"] as const).entries()) u.pg.report(`more${i}`, id, { reason });
  assert.equal(u.pg.view("a").posts.length, 1, "six reports later it is still up");
  assert.equal(u.pg.view("owner").posts.length, 1);
  assert.ok(u.pg.image(id), "and its picture is still served");
  assert.ok(u.pg.newest() > 0);
  assert.equal(u.pg.view("a").posts[0].reported, false); assert.equal(u.pg.view("r1").posts[0].reported, true, "you can see that YOU reported it");
});

test("reports: a note is optional, at most 160 characters, and follows the Rumour Board text rules", () => {
  const u = unit(); post(u, "owner");
  const id = u.pg.view("a").posts[0].id;
  assert.match((u.pg.report("r1", id, { reason: "rude", note: "x".repeat(PG_LIMITS.reportNote + 1) }) as any).reason, /160|long|characters/i);
  assert.match((u.pg.report("r1", id, { reason: "rude", note: "see https://evil.example" }) as any).ok === false ? "ok" : "bad", /ok/, "links are refused");
  assert.equal((u.pg.report("r1", id, { reason: "rude", note: "<b>mean</b> to me" }) as any).ok, true);
  const q = u.pg.queue();
  assert.equal(q.length, 1); assert.equal(q[0].reports[0].note, "&lt;b&gt;mean&lt;/b&gt; to me", "stored escaped");
});

test("admin queue: lists reported content with reasons, never who posted or who reported; Dismiss clears the reports and keeps the post", () => {
  const u = unit(); post(u, "owner");
  const id = u.pg.view("a").posts[0].id;
  assert.deepEqual(u.pg.queue(), []);
  u.pg.report("r1", id, { reason: "spam", note: "buy now" }); u.pg.report("r2", id, { reason: "rude" });
  const q = u.pg.queue();
  assert.equal(q.length, 1); assert.deepEqual(q[0].reports.map((r) => r.reason).sort(), ["rude", "spam"]);
  const wire = JSON.stringify(q);
  for (const key of ["by", "owner", "r1", "r2", "clientId", "data"]) assert.ok(!wire.includes(key === "by" ? '"by"' : key === "owner" || key === "r1" || key === "r2" ? `"${key}"` : `"${key}"`), `no ${key}`);
  assert.equal(u.pg.view("a").queue, undefined, "a normal player's feed never carries the queue count");
  assert.equal(u.pg.view("admin", true).queue, 1, "an admin's feed does");
  assert.match((u.pg.dismiss(false, id) as any).reason, /admin/);
  assert.equal(u.pg.queue().length, 1, "a player cannot dismiss");
  assert.equal((u.pg.dismiss(true, id) as any).ok, true);
  assert.deepEqual(u.pg.queue(), []); assert.equal(u.pg.view("a").posts.length, 1, "the post carries on");
  assert.equal((u.pg.report("r1", id, R) as any).ok, true, "after a dismiss the same player may report again if it gets worse");
  assert.equal((u.pg.remove("admin1", true, id) as any).ok, true); assert.deepEqual(u.pg.queue(), [], "Delete removes it from the queue too");
});

test("deleting: the poster can remove their own; a stranger can't; an admin can remove anyone's", () => {
  const u = unit(); post(u, "owner");
  const id = u.pg.view("a").posts[0].id;
  assert.match((u.pg.remove("stranger", false, id) as any).reason, /isn't yours/);
  assert.equal(u.pg.view("a").posts.length, 1);
  assert.equal((u.pg.remove("owner", false, id) as any).ok, true);
  u.wait(); post(u, "owner");
  const id2 = u.pg.view("a").posts[0].id;
  assert.equal((u.pg.remove("admin1", true, id2) as any).ok, true, "ADMIN_USERS can take anything down");
  assert.equal(u.pg.view("a").posts.length, 0);
  assert.equal((u.pg.remove("owner", false, id2) as any).ok, false);
});

test("sorting: latest is newest first; trending favours engagement but lets fresh posts compete", () => {
  const now = 1_000_000_000;
  const mk = (id: string, ago: number, likes: number, comments = 0): PgItemView => ({ id, kind: "post", caption: "", loc: "", at: now - ago * 3_600_000, mine: false, likes, liked: false, comments: Array.from({ length: comments }, (_, i) => ({ id: `${i}`, text: "", at: 0, mine: false })), reactions: {}, myReaction: null, reported: false });
  const list = [mk("old-hit", 20, 9), mk("new", 0, 0), mk("mid", 5, 2, 2)];
  assert.deepEqual(sortFeed(list, "latest", now).map((p) => p.id), ["new", "mid", "old-hit"]);
  assert.deepEqual(sortFeed(list, "trending", now).map((p) => p.id), ["old-hit", "mid", "new"]);
});

test("persistence: posts, stories, comments, likes and reports survive a restart; damaged records are dropped", () => {
  const dir = mkdtempSync(join(tmpdir(), "pg-"));
  try {
    const file = join(dir, "data.json"), clock = { t: 5_000_000 };
    const a = new JsonFileRepository(file), pg = new Pixelgram(a, () => clock.t);
    pg.submit("c1", { img: OK, caption: "kept", kind: "post", source: "camera" }, "Floor 1 · Main Cafe");
    clock.t += 31_000; pg.submit("c1", { img: OK, caption: "", kind: "story", source: "upload" }, "My Room");
    const post1 = pg.view("x").posts[0].id, story = pg.view("x").stories[0].id;
    pg.like("c2", post1); clock.t += 6000; pg.comment("c2", post1, "hi"); pg.react("c2", story, "❤️"); pg.report("c3", post1, { reason: "other", note: "hm" });
    a.flush();
    const b = new JsonFileRepository(file), pg2 = new Pixelgram(b, () => clock.t);
    const v = pg2.view("c2");
    assert.equal(v.posts[0].caption, "kept"); assert.deepEqual([v.posts[0].likes, v.posts[0].liked, v.posts[0].comments[0].text], [1, true, "hi"]);
    assert.equal(v.stories[0].loc, "Cafe Upload"); assert.deepEqual(v.stories[0].reactions, { "❤️": 1 });
    assert.ok(pg2.image(post1), "the picture is still there");
    // one more report from a different player continues the same count (the earlier report was saved)
    assert.equal(pg2.queue()[0].reports[0].reason, "other", "the report from before restart is still there");
    const dirty = sanitizeData({ pixelgram: [
      { id: "goodgoodgood", by: "c", kind: "post", mime: "image/webp", data: "AAAA", caption: "ok", loc: "x", at: 1, likes: ["a", "a", 3], comments: [], reactions: { z: "💩", y: "🔥" }, reports: ["old-reporter", { by: "n", reason: "bogus", note: "x", at: 5 }, { by: "n", reason: "rude", note: "dup", at: 6 }], hidden: true },
      { id: "BAD ID!", by: "c", kind: "post", mime: "image/webp", data: "AAAA", caption: "", loc: "", at: 1 },
      { id: "svgsvgsvgsvg", by: "c", kind: "post", mime: "image/svg+xml", data: "AAAA", caption: "", loc: "", at: 1 },
      { id: "scriptscript", by: "c", kind: "post", mime: "image/png", data: "<script>", caption: "", loc: "", at: 1 },
      { id: "hugehugehuge", by: "c", kind: "post", mime: "image/png", data: "A".repeat(200_000), caption: "", loc: "", at: 1 },
      { id: "kindkindkind", by: "c", kind: "reel", mime: "image/png", data: "AAAA", caption: "", loc: "", at: 1 },
      "junk", null,
    ] });
    assert.deepEqual(dirty.pixelgram.map((r) => r.id), ["goodgoodgood"]);
    assert.deepEqual(dirty.pixelgram[0].likes, ["a"]); assert.deepEqual(dirty.pixelgram[0].reactions, { y: "🔥" });
    assert.deepEqual(dirty.pixelgram[0].reports.map((r) => [r.by, r.reason]), [["old-reporter", "other"], ["n", "other"]], "an old plain reporter list becomes reports; an unknown reason becomes 'other'; one report per reporter");
    assert.equal((dirty.pixelgram[0] as any).hidden, undefined, "the old hidden flag is gone: reported content stays up");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ---- through the Room (admin flag, location) and over the real wire
const pixels = Array.from({ length: 1024 }, (_, i) => (i % 7 === 0 ? "#ff0000" : ""));
const fakeConn = (id: string) => { const log: { ev: string; p: any }[] = []; const c: Conn = { id, emit: (ev, p) => void log.push({ ev, p }), emitVolatile() {} }; return { c, log }; };

test("room: watchers get a personal feed, everyone gets the new-post tick, an admin can delete, and no event leaks a player key", () => {
  const clock = { t: 1_000_000 };
  const room = new Room({ repo: new MemoryRepository(), now: () => clock.t });
  const a = fakeConn("a"), b = fakeConn("b"), boss = fakeConn("boss");
  room.join(a.c, { clientId: "client_a", name: "Ann", pixels }); room.join(b.c, { clientId: "client_b", name: "Bo", pixels }); room.join(boss.c, { clientId: "client_boss", name: "Boss", pixels }, { accountId: "aboss0000001", admin: true });
  const ev = (id: string, e: any, d?: any) => room.pixelgramEvent(id, e, d) as any;
  assert.equal(ev("zzz", "pg:join").ok, false, "strangers are refused");
  assert.equal(ev("b", "pg:join").ok, true);
  assert.equal(ev("a", "pg:post", { img: OK, caption: "hi", kind: "post", source: "camera" }).ok, true);
  const feed = b.log.filter((l) => l.ev === "pg:feed").at(-1)!.p;
  assert.equal(feed.posts[0].loc, "Floor 1 — Main Cafe"); assert.equal(feed.posts[0].mine, false);
  assert.ok(a.log.some((l) => l.ev === "pg:newest" && l.p > 0) && b.log.some((l) => l.ev === "pg:newest"), "everyone's badge can light up");
  assert.ok(!a.log.some((l) => l.ev === "pg:feed"), "only people with the app open get the feed");
  const everything = JSON.stringify([a.log, b.log, boss.log].flat().filter((l) => l.ev.startsWith("pg:")));
  assert.ok(!everything.includes("client_a") && !everything.includes("Ann"), "no key or name in anything Pixelgram sent");
  const id = feed.posts[0].id;
  assert.equal(ev("b", "pg:delete", { id }).ok, false); assert.equal(ev("boss", "pg:delete", { id }).ok, true);
  assert.equal(room.pixelgram.view("x").posts.length, 0);
  assert.match(JSON.stringify(room.join(fakeConn("c").c, { clientId: "client_c", name: "Cy", pixels })), /"pixelgramNewest":0/);
});

test("HTTP + Socket.IO: a picture goes up over the wire, is served with locked-down headers by its random id, and never says who posted it", async () => {
  const { io: connect } = await import("socket.io-client");
  const srv = createCafeServer({ room: { repo: new MemoryRepository() } });
  await new Promise<void>((r) => srv.http.listen(0, r));
  const base = `http://localhost:${(srv.http.address() as any).port}`;
  const mk = () => connect(base, { transports: ["websocket"], forceNew: true });
  const a = mk(), b = mk();
  const ask = (s: any, ev: string, d?: any) => (d === undefined ? s.timeout(8000).emitWithAck(ev) : s.timeout(8000).emitWithAck(ev, d));
  const waitFor = (s: any, ev: string, pred: (p: any) => boolean = () => true) => new Promise<any>((res, rej) => { const t = setTimeout(() => rej(new Error(`timeout ${ev}`)), 8000); const h = (p: any) => { if (pred(p)) { clearTimeout(t); s.off(ev, h); res(p); } }; s.on(ev, h); });
  try {
    assert.equal((await ask(a, "join", { clientId: "ca_secret", name: "Ann", pixels, beans: 10 })).ok, true);
    assert.equal((await ask(b, "join", { clientId: "cb_secret", name: "Bo", pixels, beans: 10 })).ok, true);
    assert.equal((await ask(b, "pg:join")).ok, true);
    const big = url("image/webp", webpLossy(360, 450, PG_LIMITS.imageBytes)); // ~113 KB on the wire: fits the socket's limit
    const live = waitFor(b, "pg:feed", (f) => f.posts.length === 1);
    const tick = waitFor(b, "pg:newest", (n) => n > 0);
    const r = await ask(a, "pg:post", { img: big, caption: "from the cafe", kind: "post", source: "camera" });
    assert.equal(r.ok, true, r.reason);
    const feed = await live; await tick;
    assert.equal(feed.posts[0].caption, "from the cafe");
    assert.ok(!JSON.stringify(feed).includes("secret") && !JSON.stringify(feed).includes("Ann"));
    const res = await fetch(`${base}/pixelgram/${feed.posts[0].id}`);
    assert.equal(res.status, 200); assert.equal(res.headers.get("content-type"), "image/webp"); assert.equal(res.headers.get("x-content-type-options"), "nosniff"); assert.match(res.headers.get("content-security-policy") ?? "", /default-src 'none'/);
    assert.equal((await res.arrayBuffer()).byteLength, PG_LIMITS.imageBytes);
    for (const bad of ["/pixelgram/zzzzzzzzzz", "/pixelgram/..%2f..%2fdata.json", "/pixelgram/UPPERCASE12"]) assert.equal((await fetch(base + bad)).status, 404, bad);
    // refused over the wire
    assert.equal((await ask(a, "pg:post", { img: url("image/png", png(500, 500)), caption: "x", kind: "post", source: "camera" })).ok, false);
    assert.equal((await ask(b, "pg:like", { id: feed.posts[0].id })).ok, true);
    assert.equal((await ask(b, "pg:like", { id: { $ne: 1 } })).ok, false);
    assert.equal((await ask(b, "pg:comment", { id: feed.posts[0].id, text: "nice" })).ok, true);
    assert.equal((await ask(b, "pg:delete", { id: feed.posts[0].id })).ok, false, "only the poster (or an admin) can delete");
    assert.equal((await ask(a, "pg:delete", { id: feed.posts[0].id })).ok, true);
    assert.equal((await fetch(`${base}/pixelgram/${feed.posts[0].id}`)).status, 404, "deleted pictures are gone");
  } finally { a.close(); b.close(); srv.close(); }
});
