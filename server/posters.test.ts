/* eslint-disable @typescript-eslint/no-explicit-any */
// The Poster Wall: what may be pinned (real file signatures, size and caption rules), the two-step upload, caps and cleanup, likes and
// comments, persistence in the data file, and the real HTTP + Socket.IO path with a second player watching.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Room, type Conn } from "./room.ts";
import { JsonFileRepository, MemoryRepository, sanitizeData } from "./repository.ts";
import { MediaStore, Posters, sniffMime } from "./posters.ts";
import { createCafeServer } from "./app.ts";
import { MEDIA_FILE_RE, POSTER_LIMITS, POSTER_TYPES, maxBytesFor, mimeOfFile } from "../src/shared/posters.ts";
import { mulberry32 } from "../src/shared/arcade.ts";

// ---- tiny valid-looking files (just the signatures, padded)
const pad = (head: number[], n = 64) => Uint8Array.from([...head, ...Array(Math.max(0, n - head.length)).fill(7)]);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const PNG = pad([0x89, ...ascii("PNG"), 0x0d, 0x0a, 0x1a, 0x0a]);
const JPG = pad([0xff, 0xd8, 0xff, 0xe0]);
const GIF = pad(ascii("GIF89a"));
const WEBP = pad([...ascii("RIFF"), 1, 2, 3, 4, ...ascii("WEBP")]);
const MP4 = pad([0, 0, 0, 24, ...ascii("ftypmp42")]);
const WEBM = pad([0x1a, 0x45, 0xdf, 0xa3]);
const HTML = Uint8Array.from(ascii("<html><script>alert(1)</script></html>  "));
const SVG = Uint8Array.from(ascii('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'));

function unit(opts: { t?: number } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "posters-"));
  const clock = { t: opts.t ?? 1_000_000 }, repo = new MemoryRepository();
  const p = new Posters(repo, new MediaStore(dir), () => clock.t);
  return { p, repo, dir, clock, done: () => rmSync(dir, { recursive: true, force: true }) };
}
const ticket = (u: ReturnType<typeof unit>, who = "c1", d: any = {}) => u.p.ticket(who, who.toUpperCase(), { mime: "image/png", size: 64, caption: "My cat", ...d }) as any;
const pin = (u: ReturnType<typeof unit>, who = "c1", bytes: Uint8Array = PNG, d: any = {}) => { const t = ticket(u, who, { size: bytes.length, ...d }); assert.equal(t.ok, true, t.reason); const r = u.p.upload(t.token, bytes) as any; u.clock.t += POSTER_LIMITS.uploadCooldownMs + 1; return r; };

test("file signatures: the real type of the bytes decides, and anything that isn't a picture or video is refused", () => {
  assert.deepEqual([PNG, JPG, GIF, WEBP, MP4, WEBM].map(sniffMime), ["image/png", "image/jpeg", "image/gif", "image/webp", "video/mp4", "video/webm"]);
  for (const bad of [HTML, SVG, new Uint8Array(0), new Uint8Array(5), pad(ascii("MZ")), pad(ascii("%PDF-1.4")), pad([0xff, 0xd8]), pad(ascii("RIFF....WAVE"))]) assert.equal(sniffMime(bad), null);
  assert.deepEqual(Object.keys(POSTER_TYPES).sort(), ["image/gif", "image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm"]);
  assert.ok(!("image/svg+xml" in POSTER_TYPES) && !("text/html" in POSTER_TYPES), "SVG and HTML can run scripts, so they are never allowed");
  assert.equal(maxBytesFor("image/png"), 3 * 1024 * 1024); assert.equal(maxBytesFor("video/mp4"), 12 * 1024 * 1024); assert.equal(maxBytesFor("text/plain"), 0);
  assert.equal(mimeOfFile("abc.webm"), "video/webm"); assert.equal(mimeOfFile("abc.jpg"), "image/jpeg");
});

test("tickets: the type, size and caption are checked before a single byte is sent", () => {
  const u = unit();
  try {
    for (const mime of ["image/svg+xml", "text/html", "application/pdf", "application/x-msdownload", "", undefined, 7]) assert.equal((u.p.ticket("c1", "C1", { mime, size: 10, caption: "x" } as any) as any).ok, false, String(mime));
    for (const size of [0, -5, 1.5, "10", NaN, undefined, null]) assert.match((u.p.ticket("c1", "C1", { mime: "image/png", size, caption: "x" } as any) as any).reason, /empty/, String(size));
    assert.match(ticket(u, "c1", { size: maxBytesFor("image/png") + 1 }).reason, /too big.*3 MB/);
    assert.match(ticket(u, "c1", { mime: "video/mp4", size: maxBytesFor("video/mp4") + 1 }).reason, /too big.*12 MB/);
    assert.equal(ticket(u, "c1", { mime: "video/mp4", size: maxBytesFor("video/mp4") }).ok, true, "right at the limit is fine");
    for (const caption of ["", "   ", "x".repeat(141), "see www.example.com", "mail me a@b.co", "call 555 123 4567", "hi @someone"]) assert.equal(ticket(u, "c1", { caption }).ok, false, `caption ${JSON.stringify(caption.slice(0, 20))}`);
    assert.equal(ticket(u, "c1", { caption: "x".repeat(140) }).ok, true);
    assert.equal(readdirSync(u.dir).length, 0, "a ticket saves nothing");
  } finally { u.done(); }
});

test("uploading: the bytes are checked for real, saved under a server-made name, and recorded; a ticket works once", () => {
  const u = unit();
  try {
    const t = ticket(u, "c1", { caption: "<b>My</b> cat & me" });
    assert.match(t.token, /^[0-9a-f]{32}$/); assert.equal(t.maxBytes, 3 * 1024 * 1024);
    const r = u.p.upload(t.token, PNG) as any;
    assert.equal(r.ok, true);
    assert.match(r.poster.file, MEDIA_FILE_RE); assert.ok(r.poster.file.endsWith(".png"));
    assert.deepEqual([...readFileSync(join(u.dir, r.poster.file))], [...PNG], "the bytes on disk are exactly what was sent");
    assert.equal(r.poster.caption, "&lt;b&gt;My&lt;/b&gt; cat &amp; me", "the caption is stored escaped");
    assert.equal(r.poster.kind, "image"); assert.equal(u.repo.listPosters().length, 1); assert.equal(u.repo.listPosters()[0].owner, "c1");
    assert.match((u.p.upload(t.token, PNG) as any).reason, /ticket/, "a ticket is single-use");
    assert.match((u.p.upload("0".repeat(32), PNG) as any).reason, /ticket/, "an unknown ticket gets nothing");
    // a ticket runs out after two minutes
    u.clock.t += POSTER_LIMITS.uploadCooldownMs + 1;
    const t2 = ticket(u, "c1"); u.clock.t += POSTER_LIMITS.ticketMs + 1;
    assert.match((u.p.upload(t2.token, PNG) as any).reason, /run out/);
    assert.equal(readdirSync(u.dir).length, 1, "only the one real poster is on disk");
  } finally { u.done(); }
});

test("uploading: lies are caught: the wrong kind of file, a bigger file than promised, scripts dressed up as pictures, empty files", () => {
  const u = unit();
  try {
    const attempts: [string, Uint8Array, string][] = [["a JPEG claiming to be a PNG", JPG, "image/png"], ["HTML claiming to be a PNG", HTML, "image/png"], ["SVG claiming to be a PNG", SVG, "image/png"], ["a PNG claiming to be an MP4", PNG, "video/mp4"], ["nothing", new Uint8Array(0), "image/png"], ["random junk", pad([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), "image/png"]];
    for (const [name, bytes, mime] of attempts) {
      const t = u.p.ticket("c1", "C1", { mime, size: Math.max(1, bytes.length), caption: "x" }) as any; assert.equal(t.ok, true);
      const r = u.p.upload(t.token, bytes) as any; assert.equal(r.ok, false, name);
      u.clock.t += POSTER_LIMITS.uploadCooldownMs + 1;
    }
    const t = ticket(u, "c1", { size: 10 }); assert.match((u.p.upload(t.token, PNG) as any).reason, /not the one you said/, "bigger than the size it announced");
    assert.equal(readdirSync(u.dir).length, 0, "nothing refused was ever written to disk");
    assert.equal(u.repo.listPosters().length, 0);
  } finally { u.done(); }
});

test("all six types can be pinned: pictures and videos", () => {
  const u = unit();
  try {
    for (const [i, [bytes, mime, kind, ext]] of ([[PNG, "image/png", "image", "png"], [JPG, "image/jpeg", "image", "jpg"], [GIF, "image/gif", "image", "gif"], [WEBP, "image/webp", "image", "webp"], [MP4, "video/mp4", "video", "mp4"], [WEBM, "video/webm", "video", "webm"]] as const).entries()) {
      u.repo.setPosters([]); // (the three-poster limit is tested separately)
      const r = pin(u, `c${i}`, bytes, { mime }); assert.equal(r.ok, true, mime); assert.equal(r.poster.kind, kind); assert.ok(r.poster.file.endsWith(`.${ext}`));
    }
  } finally { u.done(); }
});

test("limits: the cooldown, three posters per player, one open ticket per player, and a full wall takes the oldest poster (and its file) down", () => {
  const u = unit();
  try {
    pin(u, "c1"); u.clock.t -= POSTER_LIMITS.uploadCooldownMs + 1; // (pin() moves the clock on; step back to test the cooldown)
    assert.match(ticket(u, "c1").reason, /moment/, "30 seconds between posters");
    u.clock.t += POSTER_LIMITS.uploadCooldownMs + 1;
    pin(u, "c1"); pin(u, "c1");
    assert.match(ticket(u, "c1").reason, /3 posters/, "three at a time");
    assert.equal(ticket(u, "c2").ok, true, "someone else can still pin");
    const first = ticket(u, "c3"), second = ticket(u, "c3");
    assert.match((u.p.upload(first.token, PNG) as any).reason, /ticket/, "asking again cancelled the first ticket");
    assert.equal((u.p.upload(second.token, PNG) as any).ok, true);
    // fill the whole wall
    for (let i = 0; i < POSTER_LIMITS.maxPosters + 2; i++) pin(u, `bulk${i}`);
    const all = u.repo.listPosters();
    assert.equal(all.length, POSTER_LIMITS.maxPosters, "the wall holds 36");
    assert.ok(all.every((p, i) => i === 0 || all[i - 1].at >= p.at), "newest first");
    assert.equal(readdirSync(u.dir).length, POSTER_LIMITS.maxPosters, "the files of posters that came down are deleted");
    assert.ok(!all.some((p) => p.owner === "c1"), "the oldest are gone");
  } finally { u.done(); }
});

test("likes and comments: likes toggle, comments are checked and kept tidy, and only the owner can take a poster down", () => {
  const u = unit();
  try {
    const id = (pin(u, "c1") as any).poster.id;
    assert.equal(u.p.like("c2", id), true); assert.equal(u.p.view("c2")[0].likes, 1); assert.equal(u.p.view("c2")[0].liked, true); assert.equal(u.p.view("c1")[0].liked, false);
    u.p.like("c2", id); assert.equal(u.p.view("c2")[0].likes, 0, "liking again takes it back");
    u.p.like("c1", id); u.p.like("c2", id); assert.equal(u.p.view("c3")[0].likes, 2);
    assert.equal(u.p.like("c2", "nope"), false); assert.equal(u.p.like("c2", 5), false);
    for (const bad of ["", "   ", "y".repeat(141), "go to https://x.io", "a@b.com", "hi @bob"]) assert.equal((u.p.comment("c2", "C2", id, bad) as any).ok, false, bad.slice(0, 15));
    assert.equal((u.p.comment("c2", "C2", "nope", "hi") as any).ok, false);
    assert.equal((u.p.comment("c2", "C2", id, "<img src=x onerror=1> nice!") as any).ok, true);
    assert.match((u.p.comment("c2", "C2", id, "again") as any).reason, /Slow down/, "one comment every few seconds");
    u.clock.t += POSTER_LIMITS.commentCooldownMs + 1;
    const v = u.p.view("c2")[0];
    assert.equal(v.comments.length, 1); assert.equal(v.comments[0].text, "&lt;img src=x onerror=1&gt; nice!", "stored escaped"); assert.equal(v.comments[0].mine, true); assert.equal(u.p.view("c1")[0].comments[0].mine, false);
    for (let i = 0; i < POSTER_LIMITS.commentsPer + 5; i++) { u.p.comment("c3", "C3", id, `comment ${i}`); u.clock.t += POSTER_LIMITS.commentCooldownMs + 1; }
    const kept = u.p.view("c1")[0].comments; assert.equal(kept.length, POSTER_LIMITS.commentsPer); assert.equal(kept.at(-1)!.text, `comment ${POSTER_LIMITS.commentsPer + 4}`, "the thread keeps the newest");
    assert.match((u.p.remove("c2", id) as any).reason, /isn't your/); assert.equal(u.repo.listPosters().length, 1);
    const file = u.repo.listPosters()[0].file;
    assert.equal((u.p.remove("c1", id) as any).ok, true);
    assert.equal(existsSync(join(u.dir, file)), false, "taking a poster down deletes its file"); assert.equal(u.repo.listPosters().length, 0);
    assert.match((u.p.remove("c1", id) as any).reason, /already gone/);
  } finally { u.done(); }
});

test("saved data: posters survive a restart, orphan files are cleaned up, and a doctored data file can't point the server at other files", () => {
  const dir = mkdtempSync(join(tmpdir(), "post-persist-")), file = join(dir, "data.json"), media = join(dir, "media");
  try {
    const repo = new JsonFileRepository(file); const clock = { t: 5_000_000 };
    const p = new Posters(repo, new MediaStore(media), () => clock.t);
    const t = p.ticket("c1", "Kim", { mime: "image/png", size: PNG.length, caption: "Hello wall" }) as any;
    const r = p.upload(t.token, PNG) as any; p.like("c2", r.poster.id); clock.t += 60_000; p.comment("c2", "Bo", r.poster.id, "Love it");
    repo.flush();
    const saved = JSON.parse(readFileSync(file, "utf8")).posters[0];
    assert.equal(saved.caption, "Hello wall"); assert.deepEqual(saved.likes, ["c2"]); assert.equal(saved.comments[0].name, "Bo"); assert.equal(saved.file, r.poster.file);
    writeFileSync(join(media, "orphan0000000000.png"), PNG); // a file nobody refers to (say, from a crash)
    writeFileSync(join(media, "notes.txt"), "keep"); // and something that is not ours at all: left alone
    const repo2 = new JsonFileRepository(file);
    const p2 = new Posters(repo2, new MediaStore(media), () => clock.t);
    assert.equal(repo2.listPosters().length, 1, "still on the wall after a restart"); assert.equal(p2.view("c2")[0].liked, true); assert.equal(p2.view("c2")[0].comments.length, 1);
    assert.equal(existsSync(join(media, "orphan0000000000.png")), false, "the orphan was deleted"); assert.ok(existsSync(join(media, "notes.txt")), "unrelated files are never touched");
    rmSync(join(media, r.poster.file)); // the file goes missing: the poster is dropped at the next start
    const repo3 = new JsonFileRepository(file); new Posters(repo3, new MediaStore(media), () => clock.t);
    assert.equal(repo3.listPosters().length, 0);
    // a tampered file: path tricks, wrong extensions, impossible types and junk are all dropped
    const good = { id: "a", owner: "o", author: "A", caption: "c", kind: "image", mime: "image/png", file: "abcdef0123456789abcd.png", size: 5, at: 1, likes: ["x", "x", 5], comments: [] };
    const bads = [{ ...good, file: "../data.json" }, { ...good, file: "../../etc/passwd" }, { ...good, file: "abcdef0123456789abcd.exe" }, { ...good, file: "abcdef0123456789abcd.jpg" }, { ...good, mime: "image/svg+xml" }, { ...good, kind: "video" }, { ...good, file: "x.png" }, { ...good, at: "now" }, 7, null];
    const clean = sanitizeData({ posters: [good, ...bads] });
    assert.equal(clean.posters.length, 1); assert.deepEqual(clean.posters[0].likes, ["x"]);
    assert.deepEqual(sanitizeData({}).posters, [], "a data file from before the wall existed still loads");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ------------------------------------------------------------------------------------------------ over Socket.IO + HTTP
type Msg = { event: string; payload: any };
const fake = (id: string): Conn & { log: Msg[] } => { const log: Msg[] = []; return { id, log, emit: (event, payload) => void log.push({ event, payload }), emitVolatile: () => {} }; };
const pixels = Array.from({ length: 1024 }, (_, i) => (i % 7 === 0 ? "#ff0000" : ""));

test("room events: watching the wall is opt-in, updates reach only the people watching (each seeing their own likes), and the newest few reach everyone", () => {
  const dir = mkdtempSync(join(tmpdir(), "post-room-"));
  try {
    const room = new Room({ now: () => 2_000_000, schedule: () => {}, repo: new MemoryRepository(), rng: mulberry32(1), mediaDir: dir });
    const a = fake("a"), b = fake("b"), c = fake("c");
    const joinA = room.join(a, { clientId: "ca", name: "Ann", pixels, beans: 10 }) as any;
    room.join(b, { clientId: "cb", name: "Bo", pixels, beans: 10 }); room.join(c, { clientId: "cc", name: "Cy", pixels, beans: 10 });
    assert.deepEqual(joinA.init.posterLatest, [], "an empty wall to begin with");
    const ev = (id: string, e: any, d?: any) => room.posterEvent(id, e, d) as any;
    assert.equal(ev("a", "poster:join").ok, true); assert.equal(ev("b", "poster:join").ok, true); // c is not watching
    const t = ev("a", "poster:ticket", { mime: "image/png", size: PNG.length, caption: "First!" });
    assert.equal(t.ok, true);
    const up = room.posterUpload(t.token, PNG) as any; assert.equal(up.ok, true);
    assert.equal(a.log.filter((m) => m.event === "posters").at(-1)!.payload[0].mine, true, "Ann sees it is hers");
    assert.equal(b.log.filter((m) => m.event === "posters").at(-1)!.payload[0].mine, false);
    assert.equal(c.log.filter((m) => m.event === "posters").length, 0, "Cy has the wall closed: no full updates");
    for (const x of [a, b, c]) assert.deepEqual(x.log.filter((m) => m.event === "posters:latest").at(-1)!.payload.map((l: any) => l.id), [up.poster.id], "everyone gets the newest few");
    const id = up.poster.id;
    assert.equal(ev("b", "poster:like", { id }).ok, true);
    assert.equal(b.log.filter((m) => m.event === "posters").at(-1)!.payload[0].liked, true, "Bo sees his own like");
    assert.equal(a.log.filter((m) => m.event === "posters").at(-1)!.payload[0].liked, false); assert.equal(a.log.filter((m) => m.event === "posters").at(-1)!.payload[0].likes, 1, "but Ann sees the count go up");
    assert.equal(ev("b", "poster:comment", { id, text: "Great poster" }).ok, true);
    assert.equal(a.log.filter((m) => m.event === "posters").at(-1)!.payload[0].comments[0].text, "Great poster");
    assert.equal(ev("c", "poster:delete", { id }).ok, false); assert.equal(ev("b", "poster:delete", { id }).ok, false, "only the owner");
    ev("b", "poster:leave"); const n = b.log.filter((m) => m.event === "posters").length;
    assert.equal(ev("a", "poster:delete", { id }).ok, true);
    assert.equal(b.log.filter((m) => m.event === "posters").length, n, "Bo closed the wall: nothing more for him");
    assert.deepEqual(c.log.filter((m) => m.event === "posters:latest").at(-1)!.payload, [], "the display empties for everyone");
    assert.equal(readdirSync(dir).length, 0);
    room.leave("a"); // leaving stops updates, and unknown players are refused
    assert.equal(ev("a", "poster:join").ok, false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("HTTP + Socket.IO end to end: ticket, upload, view, range requests, and every wrong request refused", async () => {
  const dir = mkdtempSync(join(tmpdir(), "post-http-"));
  const { io: connect } = await import("socket.io-client");
  const srv = createCafeServer({ room: { mediaDir: dir, repo: new MemoryRepository() } });
  await new Promise<void>((r) => srv.http.listen(0, r));
  const base = `http://localhost:${(srv.http.address() as any).port}`;
  const mk = () => connect(base, { transports: ["websocket"], forceNew: true });
  const a = mk(), b = mk();
  const ask = (s: any, ev: string, d?: any) => (d === undefined ? s.timeout(8000).emitWithAck(ev) : s.timeout(8000).emitWithAck(ev, d));
  const waitFor = (s: any, ev: string, pred: (p: any) => boolean = () => true) => new Promise<any>((res, rej) => { const t = setTimeout(() => rej(new Error(`timeout ${ev}`)), 8000); const h = (p: any) => { if (pred(p)) { clearTimeout(t); s.off(ev, h); res(p); } }; s.on(ev, h); });
  try {
    assert.equal((await ask(a, "join", { clientId: "ca", name: "Ann", pixels, beans: 10 })).ok, true);
    assert.equal((await ask(b, "join", { clientId: "cb", name: "Bo", pixels, beans: 10 })).ok, true);
    assert.equal((await ask(b, "poster:join")).ok, true);
    const t = await ask(a, "poster:ticket", { mime: "image/png", size: PNG.length, caption: "Hello from Ann" });
    assert.equal(t.ok, true);
    // refused requests
    const post = (token: string, type: string, body: Uint8Array | string, extra: Record<string, string> = {}) => fetch(`${base}/posters/upload/${token}`, { method: "POST", headers: { "content-type": type, ...extra }, body: body as any });
    assert.equal((await post(t.token, "text/html", PNG)).status, 415, "an HTML upload is refused outright");
    assert.equal((await post(t.token, "image/png", HTML)).status, 400, "HTML bytes claiming to be a PNG are refused");
    // (a refused upload uses its ticket up, so the player needs a fresh one: the 30s cooldown only starts when a poster is really pinned)
    const gone = await post("0".repeat(32), "image/png", PNG); assert.equal(gone.status, 404, "an unknown ticket is refused before a byte is read"); assert.match((await gone.json()).reason, /ticket/);
    assert.equal((await fetch(`${base}/posters/upload/not-a-token`, { method: "POST", headers: { "content-type": "image/png" }, body: PNG as any })).status, 404);
    const tBig = await ask(a, "poster:ticket", { mime: "image/png", size: 1000, caption: "Too big" });
    assert.equal(tBig.ok, true);
    const big = await post(tBig.token, "image/png", new Uint8Array(POSTER_LIMITS.videoBytes + 10_000)).then((r) => r.status, () => 0);
    assert.ok(big === 413 || big === 0, `an enormous body is cut off (status ${big})`);
    const tk = await ask(a, "poster:ticket", { mime: "image/png", size: PNG.length, caption: "Hello from Ann" });
    assert.equal(tk.ok, true);
    const tok = tk.token;
    const watching = waitFor(b, "posters", (p) => p.length === 1);
    const ok = await post(tok, "image/png", PNG);
    assert.equal(ok.status, 200); assert.deepEqual(await ok.json(), { ok: true });
    const wall = await watching;
    assert.equal(wall[0].caption, "Hello from Ann"); assert.equal(wall[0].author, "Ann"); assert.equal(wall[0].mine, false);
    assert.match(wall[0].file, MEDIA_FILE_RE);
    // serving: the right type, locked-down headers, and byte ranges
    const res = await fetch(`${base}/media/${wall[0].file}`);
    assert.equal(res.status, 200); assert.equal(res.headers.get("content-type"), "image/png"); assert.equal(res.headers.get("x-content-type-options"), "nosniff"); assert.match(res.headers.get("content-security-policy") ?? "", /default-src 'none'/);
    assert.ok(res.headers.get("access-control-allow-origin")); assert.equal(res.headers.get("accept-ranges"), "bytes");
    assert.deepEqual([...new Uint8Array(await res.arrayBuffer())], [...PNG]);
    const part = await fetch(`${base}/media/${wall[0].file}`, { headers: { range: "bytes=2-9" } });
    assert.equal(part.status, 206); assert.equal(part.headers.get("content-range"), `bytes 2-9/${PNG.length}`); assert.deepEqual([...new Uint8Array(await part.arrayBuffer())], [...PNG.slice(2, 10)]);
    assert.equal((await fetch(`${base}/media/${wall[0].file}`, { headers: { range: `bytes=${PNG.length + 10}-` } })).status, 416);
    assert.equal((await fetch(`${base}/media/${wall[0].file}`, { method: "HEAD" })).status, 200);
    for (const bad of ["../data.json", "..%2Fdata.json", "data.json", "abcdef0123456789abcd.png", "abcdef0123456789abcd.svg", `${wall[0].file}/../x`, "%2e%2e%2fsecret"]) assert.equal((await fetch(`${base}/media/${bad}`)).status, 404, bad);
    assert.equal((await fetch(`${base}/media/`)).status, 404);
    const pre = await fetch(`${base}/posters/upload/${"a".repeat(32)}`, { method: "OPTIONS" });
    assert.equal(pre.status, 204); assert.match(pre.headers.get("access-control-allow-methods") ?? "", /POST/);
    // likes and comments sync live to the other player
    const liked = waitFor(a, "posters", (p) => p[0]?.likes === 1); await ask(a, "poster:join");
    assert.equal((await ask(b, "poster:like", { id: wall[0].id })).ok, true); assert.equal((await liked)[0].likes, 1);
    // the same poster file is deleted from disk when its owner takes it down
    assert.ok(readdirSync(dir).length >= 1);
    assert.equal((await ask(a, "poster:delete", { id: wall[0].id })).ok, true);
    assert.equal(readdirSync(dir).filter((f) => MEDIA_FILE_RE.test(f)).length, 0);
    assert.equal((await fetch(`${base}/media/${wall[0].file}`)).status, 404, "and it can no longer be fetched");
  } finally { a.close(); b.close(); await srv.close(); rmSync(dir, { recursive: true, force: true }); }
});
