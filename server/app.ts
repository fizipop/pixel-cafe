// Builds the HTTP + Socket.IO server around a Room. index.ts starts it; tests start it on port 0.
import { aliasOf } from "./alias.ts";
import { createServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from "node:http";
import { createReadStream } from "node:fs";
import { Server, type Socket } from "socket.io";
import type { ClientToServer, JoinPayload, ServerToClient } from "../src/shared/protocol.ts";
import { ARCADE_EVENTS, EXCHANGE_EVENTS, HOME_EVENTS, ROOM_EVENTS, MART_EVENTS, MOVE_HZ, PARTY_EVENTS, POSTER_EVENTS, PG_EVENTS, PHONE_EVENTS, ROOFTOP_EVENTS, BOX_EVENTS, PGM_EVENTS } from "../src/shared/protocol.ts";
import { MEDIA_FILE_RE, POSTER_TYPES, mimeOfFile } from "../src/shared/posters.ts";
import { Room, type Conn, type RoomOptions } from "./room.ts";
import { Accounts } from "./accounts.ts";
import { PAYLOAD_LIMITS, RateLimiter, SECURITY_HEADERS, TokenBucket, clientIp, dangerousPayload } from "./security.ts";
import { PG_DATA_URL_MAX } from "../src/shared/pixelgram.ts";

export type CafeServer = { room: Room; accounts: Accounts; http: HttpServer; io: Server<ClientToServer, ServerToClient>; close: () => Promise<void> };
export type CafeServerOptions = {
  origins?: string[];
  room?: RoomOptions;
  /** Everyone must log in (or play as a guest through a server-issued session) before joining. Off only for tests and legacy local play. */
  requireAuth?: boolean;
  /** Usernames (lowercase compared) that may use the test commands when they are otherwise off. */
  admins?: string[];
  /** Read the client address from the last x-forwarded-for hop (only behind a proxy you control). */
  trustProxy?: boolean;
  /** Most sockets one address may hold open at once (default 25). */
  maxSocketsPerIp?: number;
  /** A socket that hasn't joined the cafe within this long is dropped (default 15 s). */
  joinTimeoutMs?: number;
};

/** Per-event packet budgets (a token bucket each): [burst, per second]. Anything not listed gets the default. */
const EVENT_BUDGET: Record<string, [number, number]> = { join: [4, 0.3], chat: [8, 2], "rumour:post": [4, 0.5], "guestbook:sign": [3, 0.2], "floor:go": [10, 2], "poster:ticket": [4, 0.5], "pg:post": [3, 0.1], "phone:warp": [4, 0.4] };
const DEFAULT_BUDGET: [number, number] = [150, 100];
/** Families of events that move money or broadcast to many people get tighter budgets than movement and game input. */
const PREFIX_BUDGET: [string, [number, number]][] = [["poster:", [12, 3]], ["pg:", [20, 4]], ["room:", [12, 3]], ["home:", [40, 15]], ["mart:", [40, 15]], ["ex:", [60, 25]], ["rumour:", [6, 1]], ["outfit:", [10, 2]]];
const budgetFor = (event: string): [number, number] => EVENT_BUDGET[event] ?? PREFIX_BUDGET.find(([p]) => event.startsWith(p))?.[1] ?? DEFAULT_BUDGET;
const PG_PAYLOAD = { ...PAYLOAD_LIMITS, str: PG_DATA_URL_MAX };
const MAX_AUTH_BODY = 4096;
const MAX_SPRITE_BODY = 32 * 1024; // only /auth/character: a 32x32 sprite is up to ~12 KB of JSON

export function createCafeServer(opts: CafeServerOptions = {}): CafeServer {
  const room = new Room(opts.room);
  const accounts = new Accounts(room.repo, { now: opts.room?.now, admins: opts.admins });
  const authIp = new RateLimiter(120, 60_000); // every /auth request, per address
  const uploadIp = new RateLimiter(30, 60_000);
  const trust = !!opts.trustProxy;

  // CORS for the poster endpoints: the same origins the socket accepts (any, when none are configured)
  const allowOrigin = (req: IncomingMessage) => { const o = req.headers.origin; return !opts.origins?.length ? "*" : o && opts.origins.includes(o) ? o : opts.origins[0]; };
const json = (req: IncomingMessage, res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, { ...SECURITY_HEADERS, "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": allowOrigin(req), vary: "origin" }); res.end(JSON.stringify(body)); };

  /** Read a small JSON body (hard size limit, short timeout) and refuse anything that could poison an object. */
  const readJson = (req: IncomingMessage, max = MAX_AUTH_BODY): Promise<Record<string, unknown> | null> => new Promise((resolve) => {
    const type = String(req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
    if (type !== "application/json" || Number(req.headers["content-length"] ?? 0) > max) { req.resume(); return resolve(null); }
    const chunks: Buffer[] = []; let total = 0, done = false;
    const finish = (v: Record<string, unknown> | null) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const timer = setTimeout(() => { finish(null); req.destroy(); }, 8000);
    req.on("data", (c: Buffer) => { total += c.length; if (total > max) { finish(null); req.destroy(); return; } chunks.push(c); });
    req.on("end", () => {
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        finish(v && typeof v === "object" && !Array.isArray(v) && !dangerousPayload(v) ? (v as Record<string, unknown>) : null);
      } catch { finish(null); }
    });
    req.on("error", () => finish(null));
  });
  const bearer = (req: IncomingMessage) => { const m = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(String(req.headers.authorization ?? "")); return m ? m[1] : undefined; };

  /** /auth/register, /auth/login, /auth/guest, /auth/logout, /auth/me: sessions are bearer tokens, hashed on the server; nothing secret ever comes back but your own new token. */
  const handleAuth = async (req: IncomingMessage, res: ServerResponse, path: string) => {
    const ip = clientIp(req, trust);
    if (!authIp.hit(ip)) return json(req, res, 429, { ok: false, reason: "Too many requests. Slow down." });
    if (path === "/auth/me" && req.method === "GET") {
      const v = accounts.verify(bearer(req));
      return v ? json(req, res, 200, { ok: true, username: v.username, alias: aliasOf(v.accountId), guest: v.guest, ...accounts.saved(bearer(req)) }) : json(req, res, 401, { ok: false, reason: "Please log in." });
    }
    if (req.method !== "POST") return json(req, res, 405, { ok: false, reason: "Not allowed." });
    if (path === "/auth/logout") { accounts.logout(bearer(req)); req.resume(); return json(req, res, 200, { ok: true }); }
    const body = await readJson(req, path === "/auth/character" ? MAX_SPRITE_BODY : MAX_AUTH_BODY);
    if (!body) return json(req, res, 400, { ok: false, reason: "Bad request." });
    if (path === "/auth/guides") { // finished tutorials, kept with the account so a new device or a login does not replay them
      const g = accounts.saveGuides(bearer(req), body.seen, body.reset === true);
      return g ? json(req, res, 200, { ok: true, guides: g }) : json(req, res, 401, { ok: false, reason: "Please log in." });
    }
    if (path === "/auth/character") { // the character just drawn in the studio, kept with the account before the player walks in
      return accounts.saveCharacter(bearer(req), body.pixels) ? json(req, res, 200, { ok: true }) : json(req, res, 400, { ok: false, reason: "Please log in and send a valid character." });
    }
    const r = path === "/auth/register" ? await accounts.register(ip, body.username, body.password, { guestToken: body.guestToken, legacyId: body.legacyId })
      : path === "/auth/login" ? await accounts.login(ip, body.username, body.password)
      : path === "/auth/guest" ? accounts.guest(ip, body.legacyId)
      : null;
    if (!r) return json(req, res, 404, { ok: false, reason: "Not found." });
    const who = r.ok ? accounts.verify(r.token) : null; // the in-game name for this account (the login username never goes in the game)
    return r.ok ? json(req, res, 200, who ? { ...r, alias: aliasOf(who.accountId) } : r) : json(req, res, r.status, { ok: false, reason: r.reason });
  };

  /** POST /posters/upload/<token>: the bytes for an upload ticket. Read with a hard size limit, then the Room checks and saves them. */
  const handleUpload = (req: IncomingMessage, res: ServerResponse, tok: string) => {
    if (!uploadIp.hit(clientIp(req, trust))) { req.resume(); return json(req, res, 429, { ok: false, reason: "Too many uploads. Wait a minute." }); }
    const type = String(req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
    if (!POSTER_TYPES[type]) { req.resume(); return json(req, res, 415, { ok: false, reason: "Pictures (PNG, JPEG, GIF, WebP) and short videos (MP4, WebM) only." }); }
    // look at the ticket BEFORE reading a single byte: no live ticket, a different file type, or a size past what it promised is refused unread
    const info = room.posters.ticketInfo(tok);
    if (!info) { req.resume(); return json(req, res, 404, { ok: false, reason: "That upload ticket has run out. Pick the file again." }); }
    if (type !== info.mime) { req.resume(); return json(req, res, 415, { ok: false, reason: "That is not the kind of file the ticket was for." }); }
    const limit = info.maxBytes;
    if (Number(req.headers["content-length"] ?? 0) > limit) { json(req, res, 413, { ok: false, reason: "That file is too big." }); req.destroy(); return; }
    const chunks: Buffer[] = []; let total = 0, over = false;
    req.on("data", (c: Buffer) => { total += c.length; if (total > limit) { over = true; chunks.length = 0; return; } if (!over) chunks.push(c); });
    req.on("end", () => {
      if (over) return json(req, res, 413, { ok: false, reason: "That file is too big." });
      const r = room.posterUpload(tok, Buffer.concat(chunks));
      json(req, res, r.ok ? 200 : 400, r.ok ? { ok: true } : r);
    });
    req.on("error", () => { try { json(req, res, 400, { ok: false, reason: "The upload was interrupted." }); } catch { /* the connection is gone */ } });
  };

  /** GET /pixelgram/<id>: a post's picture. Only by the random id; hidden, expired and deleted ones are a 404. */
  const handlePixelgramImage = (req: IncomingMessage, res: ServerResponse, id: string) => {
    const img = room.pixelgram.image(id);
    if (!img) { res.writeHead(404, { "access-control-allow-origin": "*" }).end("Not found"); return; }
    res.writeHead(200, { "content-type": img.mime, "content-length": img.bytes.length, "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox", "cache-control": "public, max-age=3600", "access-control-allow-origin": "*", "cross-origin-resource-policy": "cross-origin" });
    res.end(req.method === "HEAD" ? undefined : img.bytes);
  };

  /** GET /media/<file>: a poster's picture or video, only by the random name the server made (anything else is a 404). */
  const handleMedia = (req: IncomingMessage, res: ServerResponse, file: string) => {
    if (!MEDIA_FILE_RE.test(file) || !room.posters.store.has(file)) { res.writeHead(404, { "access-control-allow-origin": "*" }).end("Not found"); return; }
    const size = room.posters.store.size(file), mime = mimeOfFile(file) ?? "application/octet-stream";
    const base = { "content-type": mime, "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox", "cache-control": "public, max-age=86400, immutable", "access-control-allow-origin": "*", "cross-origin-resource-policy": "cross-origin", "accept-ranges": "bytes" };
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ""));
    let start = 0, end = size - 1, status = 200;
    if (m && (m[1] || m[2])) { // a byte range (so videos can seek)
      if (m[1] === "") { start = Math.max(0, size - Number(m[2])); } else { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); }
      if (start > end || start >= size) { res.writeHead(416, { ...base, "content-range": `bytes */${size}` }).end(); return; }
      status = 206;
    }
    res.writeHead(status, { ...base, "content-length": end - start + 1, ...(status === 206 ? { "content-range": `bytes ${start}-${end}/${size}` } : {}) });
    if (req.method === "HEAD") { res.end(); return; }
    createReadStream(room.posters.store.path(file), { start, end }).on("error", () => res.destroy()).pipe(res);
  };

  const http = createServer((req, res) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    if ((req.url ?? "").length > 2048) { res.writeHead(414, { "content-type": "text/plain" }).end("Too long"); return; }
    const path = (req.url ?? "").split("?")[0];
    if (req.method === "OPTIONS" && (path.startsWith("/posters/upload/") || path.startsWith("/auth/"))) { res.writeHead(204, { ...SECURITY_HEADERS, "access-control-allow-origin": allowOrigin(req), "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "content-type, authorization", "access-control-max-age": "600", vary: "origin" }).end(); return; }
    if (path.startsWith("/auth/")) { void handleAuth(req, res, path).catch(() => { try { json(req, res, 500, { ok: false, reason: "Something went wrong." }); } catch { /* the connection is gone */ } }); return; }
    const up = /^\/posters\/upload\/([0-9a-f]{32})$/.exec(path);
    if (req.method === "POST" && up) return handleUpload(req, res, up[1]);
    const pg = /^\/pixelgram\/([a-z0-9]{8,40})$/.exec(path);
    if ((req.method === "GET" || req.method === "HEAD") && pg) return handlePixelgramImage(req, res, pg[1]);
    const media = /^\/media\/([^/]+)$/.exec(path);
    if ((req.method === "GET" || req.method === "HEAD") && media) return handleMedia(req, res, media[1]);
    if (req.url === "/health") {
      res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
      res.end(JSON.stringify({ ok: true, online: room.online }));
      return;
    }
    res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
  });

  const io = new Server<ClientToServer, ServerToClient>(http, {
    serveClient: false, // the page brings its own client: don't serve one
    connectTimeout: 10_000,
    cors: { origin: opts.origins && opts.origins.length ? opts.origins : true },
    maxHttpBufferSize: 128 * 1024, // a 32x32 sprite is ~10 KB; a Pixelgram picture (85 KB, sent as base64) is ~113 KB, and pg:post has its own tight rate limit
  });

  const asConn = (socket: Socket<ClientToServer, ServerToClient>): Conn => ({
    id: socket.id,
    emit: (event, payload) => (socket as Socket).emit(event, payload),
    emitVolatile: (event, payload) => (socket as Socket).volatile.emit(event, payload),
  });

  const open = new Map<string, number>(); // sockets currently open, per address
  const maxPerIp = opts.maxSocketsPerIp ?? 25;
  io.use((socket, next) => {
    const ip = (trust ? String(socket.handshake.headers["x-forwarded-for"] ?? "").split(",").pop()?.trim() : "") || socket.handshake.address || "unknown";
    if ((open.get(ip) ?? 0) >= maxPerIp) return next(new Error("Too many connections."));
    open.set(ip, (open.get(ip) ?? 0) + 1);
    socket.once("disconnect", () => { const n = (open.get(ip) ?? 1) - 1; if (n <= 0) open.delete(ip); else open.set(ip, n); });
    next();
  });

  io.on("connection", (socket) => {
    const conn = asConn(socket);
    const id = socket.id;
    // a connection that never joins (no login, no id) is not allowed to sit there holding a slot
    let joined = false;
    const joinTimer = setTimeout(() => { if (!joined) socket.disconnect(true); }, opts.joinTimeoutMs ?? 15_000);
    joinTimer.unref?.();
    socket.once("disconnect", () => clearTimeout(joinTimer));

    // Every handler is wrapped: a bad packet from one client must never crash the server.
    const safe = <A extends unknown[]>(fn: (...a: A) => void) => (...a: A) => {
      try { fn(...a); } catch (err) {
        console.error(`[${id}]`, err); // (the details stay in the server log: the player only ever hears that something went wrong)
        const ack = a[a.length - 1];
        if (typeof ack === "function") { try { (ack as (v: unknown) => void)({ ok: false, reason: "Something went wrong. Try again." }); } catch { /* the socket is gone */ } }
      }
    };

    // flood control: a budget for all packets, a budget per event, and a guard against poisoned or giant payloads
    const now0 = Date.now();
    const all = new TokenBucket(400, 250, now0);
    const per = new Map<string, TokenBucket>();
    let drops = 0, dropWindow = now0;
    socket.use((packet, next) => {
      const [event, ...args] = packet as [string, ...unknown[]];
      const t = Date.now();
      let bad = "";
      if (typeof event !== "string" || event.length > 40) bad = "Bad request.";
      else if (!all.take(t)) bad = "Slow down.";
      else {
        const [cap, rate] = budgetFor(event);
        let b = per.get(event);
        if (!b) { if (per.size > 200) bad = "Bad request."; else { b = new TokenBucket(cap, rate, t); per.set(event, b); } }
        if (!bad && b && !b.take(t)) bad = "Slow down.";
        if (!bad && args.some((a) => dangerousPayload(a, event === "pg:post" ? PG_PAYLOAD : undefined))) bad = "Bad request."; // (only a Pixelgram picture may be a long string)
      }
      if (!bad) return next();
      if (t - dropWindow > 10_000) { dropWindow = t; drops = 0; }
      if (++drops > 300) socket.disconnect(true); // a client that keeps flooding is cut off
      const ack = args[args.length - 1];
      if (typeof ack === "function") { try { (ack as (v: unknown) => void)({ ok: false, reason: bad }); } catch { /* gone */ } }
    });
    const reply = (ack: unknown, value: unknown) => { if (typeof ack === "function") (ack as (v: unknown) => void)(value); };

    socket.on("join", safe((p, ack) => {
      const pl = (p && typeof p === "object" ? p : {}) as JoinPayload;
      if (opts.requireAuth || pl.token !== undefined) { // who you are comes from your session, never from what the page says about itself
        const v = accounts.verify(pl.token);
        if (!v) return reply(ack, { ok: false, reason: "Please log in again." });
        const r = room.join(conn, pl, { accountId: v.accountId, admin: v.admin });
        if (r.ok) joined = true;
        return reply(ack, r);
      }
      const r = room.join(conn, pl);
      if (r.ok) joined = true;
      reply(ack, r);
    }));
    socket.on("move", safe((d) => room.move(id, d)));
    socket.on("profile", safe((d) => room.profile(id, d)));
    socket.on("drink", safe((d) => room.drink(id, d)));
    socket.on("emote", safe((d) => room.emote(id, d)));
    socket.on("afk", safe((d) => room.afk(id, d)));
    socket.on("sit", safe((d, ack) => reply(ack, room.sit(id, d))));
    socket.on("stand", safe(() => room.stand(id)));
    socket.on("chat", safe((d, ack) => reply(ack, room.chat(id, d))));
    socket.on("world:action", safe((d, ack) => reply(ack, room.worldAction(id, d))));
    socket.on("rumour:post", safe((d, ack) => reply(ack, room.rumourPost(id, d))));
    socket.on("rumour:like", safe((d) => room.rumourLike(id, d)));
    socket.on("guestbook:sign", safe((d, ack) => reply(ack, room.guestbookSign(id, d))));
    socket.on("table:lock", safe((d, ack) => reply(ack, room.tableLock(id, d))));
    socket.on("outfit:list", safe((ack) => reply(ack, room.outfitList(id))));
    socket.on("outfit:vote", safe((d, ack) => reply(ack, room.outfitVote(id, d))));
    socket.on("floor:go", safe((d, ack) => reply(ack, room.goFloor(id, d))));
    socket.on("beans:earn", safe((d) => room.earn(id, d)));
    // every Floor 2 mini-game request goes to the arcade, which answers through the ack
    for (const ev of ARCADE_EVENTS) {
      (socket as Socket).on(ev, safe((...args: unknown[]) => {
        const ack = args.at(-1);
        const payload = typeof args[0] === "function" ? undefined : args[0];
        reply(ack, room.arcadeEvent(id, ev, payload));
      }));
    }
    // every Floor 3 request goes to the rooftop, which answers through the ack
    // the Poster Wall (tickets, likes, comments; the file bytes themselves arrive over HTTP above)
    for (const ev of POSTER_EVENTS) {
      (socket as Socket).on(ev, safe((...args: unknown[]) => {
        const ack = args.at(-1);
        reply(ack, room.posterEvent(id, ev, typeof args[0] === "function" ? undefined : args[0]));
      }));
    }
    // Pixelgram, the Pocket Phone's anonymous photo app
    for (const ev of PG_EVENTS) {
      (socket as Socket).on(ev, safe((...args: unknown[]) => {
        const ack = args.at(-1);
        reply(ack, room.pixelgramEvent(id, ev, typeof args[0] === "function" ? undefined : args[0]));
      }));
    }
    // the Pocket Phone's Floor Map (anonymous headcounts, fast warp)
    for (const ev of PHONE_EVENTS) {
      (socket as Socket).on(ev, safe((...args: unknown[]) => {
        const ack = args.at(-1);
        reply(ack, room.phoneEvent(id, ev, typeof args[0] === "function" ? undefined : args[0]));
      }));
    }
    for (const ev of PGM_EVENTS) { // Pixel Games: the Vault Circuit tournament
      (socket as Socket).on(ev, safe((...args: unknown[]) => {
        const ack = args.at(-1);
        reply(ack, room.pgmEvent(id, ev, typeof args[0] === "function" ? undefined : args[0]));
      }));
    }
    for (const ev of BOX_EVENTS) {
      (socket as Socket).on(ev, safe((...args: unknown[]) => {
        const ack = args.at(-1);
        reply(ack, room.boxEvent(id, ev, typeof args[0] === "function" ? undefined : args[0]));
      }));
    }
    for (const ev of ROOFTOP_EVENTS) {
      (socket as Socket).on(ev, safe((...args: unknown[]) => {
        const ack = args.at(-1);
        const payload = typeof args[0] === "function" ? undefined : args[0];
        reply(ack, room.rooftopEvent(id, ev, payload));
      }));
    }
    // homes (buying and decorating decor) and private rooms (enter, invite, kick, close)
    for (const ev of HOME_EVENTS) {
      (socket as Socket).on(ev, safe((...args: unknown[]) => {
        const ack = args.at(-1);
        reply(ack, room.homeEvent(id, ev, typeof args[0] === "function" ? undefined : args[0]));
      }));
    }
    for (const ev of ROOM_EVENTS) {
      (socket as Socket).on(ev, safe((...args: unknown[]) => {
        const ack = args.at(-1);
        const d = typeof args[0] === "function" ? undefined : args[0];
        reply(ack, ev === "room:enter" ? room.roomEnter(id, d as never) : ev === "room:leave" ? room.roomLeave(id) : ev === "room:invite" ? room.roomInvite(id, d as never) : ev === "room:kick" ? room.roomKick(id, d as never) : ev === "room:who" ? room.roomWho(id) : room.roomClose(id));
      }));
    }
    // the Pixel Mart, bean pickups and the event trigger
    for (const ev of MART_EVENTS) {
      (socket as Socket).on(ev, safe((...args: unknown[]) => {
        const ack = args.at(-1);
        const payload = typeof args[0] === "function" ? undefined : args[0];
        reply(ack, room.martEvent(id, ev, payload));
      }));
    }
    // Bean Street Exchange (Floor 7): orders, stops and options
    for (const ev of EXCHANGE_EVENTS) {
      (socket as Socket).on(ev, safe((...args: unknown[]) => {
        const ack = args.at(-1);
        const payload = typeof args[0] === "function" ? undefined : args[0];
        reply(ack, room.exchangeEvent(id, ev, payload));
      }));
    }
    // every Floor 4 party-table request goes to the party games, which answer through the ack
    for (const ev of PARTY_EVENTS) {
      (socket as Socket).on(ev, safe((...args: unknown[]) => {
        const ack = args.at(-1);
        const payload = typeof args[0] === "function" ? undefined : args[0];
        reply(ack, room.partyEvent(id, ev, payload));
      }));
    }
    socket.on("disconnect", safe(() => room.leave(id)));
  });

  const timers = [
    setInterval(() => room.tick(), Math.round(1000 / MOVE_HZ)),
    setInterval(() => room.fastTick(), 33), // Pixel Fighter II runs at 60 steps a second, sent ~30 times a second
    setInterval(() => { const t = (opts.room?.now ?? Date.now)(); room.sweep(); room.repo.purgeSessions(t); room.repo.pruneGuests(t - 90 * 24 * 3600 * 1000, t); }, 60_000),
  ];

  return {
    room, accounts, http, io,
    close: () => new Promise<void>((resolve) => {
      timers.forEach(clearInterval);
      room.repo.flush(); // make sure the last votes/posts reach disk
      void io.close(() => resolve());
    }),
  };
}
