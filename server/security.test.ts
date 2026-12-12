/* eslint-disable @typescript-eslint/no-explicit-any */
// Accounts, sessions, access control, injection and flood hardening, leak checks and safe saving.
// (Cafe Beans stay a fictional play currency throughout: nothing here buys, cashes out or trades them.)
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { io as connect } from "socket.io-client";
import { createCafeServer } from "./app.ts";
import { Accounts, hashPassword, sha256, verifyPassword, MAX_SESSIONS_PER_ACCOUNT, SESSION_TTL_MS } from "./accounts.ts";
import { JsonFileRepository, MemoryRepository, sanitizeData, emptyData } from "./repository.ts";
import { Room, type Conn } from "./room.ts";
import { RateLimiter, TokenBucket, checkPassword, checkUsername, dangerousPayload, isSafeProfileId } from "./security.ts";
import { START_BEANS } from "../src/shared/arcade.ts";
import { mulberry32 } from "../src/shared/arcade.ts";

const pixels = Array.from({ length: 1024 }, (_, i) => (i % 5 === 0 ? "#336699" : ""));
const fake = (id: string): Conn & { log: { event: string; payload: any }[] } => {
  const log: { event: string; payload: any }[] = [];
  return { id, log, emit: (event, payload) => void log.push({ event, payload }), emitVolatile: (event, payload) => void log.push({ event, payload }) };
};
const PW = "correct horse battery";

// ------------------------------------------------------------------------------------------------ passwords
test("passwords are salted scrypt hashes: unique per account, never the password, verified in constant time, and a damaged hash can't burn the CPU", async () => {
  const a = await hashPassword(PW), b = await hashPassword(PW);
  assert.match(a, /^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.notEqual(a, b, "a fresh random salt each time");
  assert.ok(!a.includes(PW));
  assert.equal(await verifyPassword(PW, a), true);
  assert.equal(await verifyPassword(PW + "x", a), false);
  assert.equal(await verifyPassword("", a), false);
  assert.equal(await verifyPassword(PW, "plaintext"), false);
  assert.equal(await verifyPassword(PW, "scrypt$4294967296$8$1$00$00"), false, "an absurd cost is refused, not run");
  assert.equal(await verifyPassword(PW, a.replace(/.$/, (c) => (c === "0" ? "1" : "0"))), false);
});

test("username and password rules", () => {
  for (const bad of ["ab", "a".repeat(21), "has space", "emoji😀", "<script>", "__proto__", "constructor", "guest_1", "Admin", "", null, 5]) assert.ok(checkUsername(bad), String(bad));
  for (const ok of ["alice", "Bob_99", "x_y_z"]) assert.equal(checkUsername(ok), null);
  assert.ok(checkPassword("short", "alice")); assert.ok(checkPassword("password", "alice")); assert.ok(checkPassword("alice12345", "alice12345")); assert.ok(checkPassword("x".repeat(129), "bob")); assert.ok(checkPassword(12345678, "bob"));
  assert.equal(checkPassword(PW, "alice"), null);
});

// ------------------------------------------------------------------------------------------------ accounts and sessions
test("register, log in, log out: sessions are random tokens, only their hashes are stored, and wrong or unknown logins look the same", async () => {
  const repo = new MemoryRepository();
  const acc = new Accounts(repo);
  const r = await acc.register("1.1.1.1", "Alice", PW);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.guest, false); assert.equal(r.username, "Alice");
  assert.match(r.token, /^[A-Za-z0-9_-]{43}$/);
  const json = JSON.stringify(repo.listWallets()) + JSON.stringify((repo as any).data);
  assert.ok(!json.includes(r.token), "the token itself is never stored");
  assert.ok(!json.includes(PW), "nor the password");
  assert.ok(json.includes(sha256(r.token)), "only its hash");
  const v = acc.verify(r.token)!;
  assert.equal(v.username, "Alice"); assert.match(v.accountId, /^a[0-9a-f]{32}$/);
  assert.equal(acc.verify(r.token + "x"), null); assert.equal(acc.verify(""), null); assert.equal(acc.verify(null), null); assert.equal(acc.verify({}), null);
  assert.equal((await acc.register("1.1.1.1", "alice", PW)).ok, false, "usernames are unique whatever the case");
  const l = await acc.login("2.2.2.2", "ALICE", PW);
  assert.ok(l.ok && acc.verify(l.token)!.accountId === v.accountId, "same account");
  const wrong = await acc.login("2.2.2.2", "alice", "not the password"), ghost = await acc.login("2.2.2.2", "nobody", "not the password");
  assert.ok(!wrong.ok && !ghost.ok);
  if (!wrong.ok && !ghost.ok) { assert.equal(wrong.reason, ghost.reason, "the same message either way"); assert.equal(wrong.status, 401); }
  acc.logout(r.token);
  assert.equal(acc.verify(r.token), null, "a logged-out token is dead");
  assert.ok(l.ok && acc.verify(l.token), "other sessions live on");
});

test("sessions expire, are capped per account, and failed logins lock a username out for a while (even for the right password)", async () => {
  const now = { t: 1_000_000 };
  const repo = new MemoryRepository();
  const acc = new Accounts(repo, { now: () => now.t });
  const r = await acc.register("9.9.9.1", "carol", PW);
  assert.ok(r.ok); if (!r.ok) return;
  now.t += SESSION_TTL_MS - 1;
  assert.ok(acc.verify(r.token));
  now.t += 2;
  assert.equal(acc.verify(r.token), null, "expired");
  const tokens: string[] = [];
  for (let i = 0; i < MAX_SESSIONS_PER_ACCOUNT + 3; i++) { const l = await acc.login(`8.8.8.${i}`, "carol", PW); assert.ok(l.ok); if (l.ok) tokens.push(l.token); }
  assert.equal(acc.verify(tokens[0]), null, "the oldest sessions are signed out");
  assert.ok(acc.verify(tokens[tokens.length - 1]));
  for (let i = 0; i < 9; i++) await acc.login(`7.7.${i}.1`, "carol", "wrong password!");
  const locked = await acc.login("6.6.6.6", "carol", PW);
  assert.ok(!locked.ok && locked.status === 429, "locked out after repeated failures");
  now.t += 16 * 60_000;
  assert.ok((await acc.login("6.6.6.6", "carol", PW)).ok, "and the lock lifts");
  // per address flooding
  const flood = new Accounts(new MemoryRepository());
  let last: any;
  for (let i = 0; i < 25; i++) last = await flood.login("5.5.5.5", "x" + i, "y");
  assert.equal(last.status, 429);
  const g = new Accounts(new MemoryRepository());
  let gl: any; for (let i = 0; i < 12; i++) gl = g.guest("4.4.4.4");
  assert.equal(gl.ok, false);
});

test("a guest is a real, token-only account that can be claimed with a password (keeping everything it owns), and old device profiles can be adopted once", async () => {
  const repo = new MemoryRepository();
  const acc = new Accounts(repo);
  const g = acc.guest("1.1.1.1");
  assert.ok(g.ok && g.guest && /^guest_[0-9a-f]{8}$/.test(g.username));
  if (!g.ok) return;
  const id = acc.verify(g.token)!.accountId;
  assert.equal((await acc.login("1.1.1.2", g.username, "anything at all")).ok, false, "a guest has no password to guess");
  repo.setWallet(id, { beans: 777, name: "guest", topupDay: "", updated: 0 });
  const claimed = await acc.register("1.1.1.1", "dana", PW, { guestToken: g.token });
  assert.ok(claimed.ok && !claimed.guest);
  if (!claimed.ok) return;
  assert.equal(acc.verify(claimed.token)!.accountId, id, "same id, so the wallet stays");
  assert.equal(repo.getWallet(id)!.beans, 777);
  assert.equal(acc.verify(claimed.token)!.guest, false);
  // a legacy device profile
  const legacy = "cabc123def456xyz";
  repo.setWallet(legacy, { beans: 4242, name: "old", topupDay: "", updated: 0 });
  assert.equal(acc.guest("1.1.1.3", "cshort").ok && repo.getAccount("cshort"), undefined, "short ids can't be adopted");
  const ad = await acc.register("1.1.1.4", "erin_old", PW, { legacyId: legacy });
  assert.ok(ad.ok && ad.adopted);
  if (ad.ok) assert.equal(acc.verify(ad.token)!.accountId, legacy);
  const again = acc.guest("1.1.1.5", legacy);
  assert.ok(again.ok && !again.adopted, "an adopted profile can't be taken a second time");
  assert.equal(acc.guest("1.1.1.6", "__proto__").ok && repo.getAccount("__proto__"), undefined);
  assert.equal(acc.guest("1.1.1.7", "c" + "9".repeat(20)).ok, true, "an unknown legacy id adopts nothing");
});

test("the account database survives a restart and a damaged file can't invent accounts or sessions", async () => {
  const repo = new MemoryRepository();
  const acc = new Accounts(repo);
  const r = await acc.register("1.1.1.1", "frank", PW);
  assert.ok(r.ok); if (!r.ok) return;
  const saved = JSON.parse(JSON.stringify((repo as any).data));
  const back = new MemoryRepository(sanitizeData(saved));
  const acc2 = new Accounts(back);
  assert.ok(acc2.verify(r.token));
  assert.ok((await acc2.login("1.1.1.9", "frank", PW)).ok);
  const bad = sanitizeData({
    accounts: {
      "__proto__": { id: "__proto__", username: "evil", guest: true, pw: null },
      aaa: { id: "bbb", username: "mismatch", guest: true, pw: null },
      a1: { id: "a1", username: "nohash", guest: false, pw: null },
      a2: { id: "a2", username: "bad name!", guest: true, pw: null },
      a3: { id: "a3", username: "okname", guest: true, pw: null },
      a4: { id: "a4", username: "OKNAME", guest: true, pw: null },
      a5: { id: "a5", username: "shady", guest: false, pw: "plaintext-password" },
    },
    sessions: { notahash: { account: "a3", created: 1, expires: 9e15 }, ["f".repeat(64)]: { account: "ghost", created: 1, expires: 9e15 }, ["e".repeat(64)]: { account: "a3", created: 1, expires: 9e15 } },
  });
  assert.deepEqual(Object.keys(bad.accounts), ["a3"]);
  assert.deepEqual(Object.keys(bad.sessions), ["e".repeat(64)]);
  assert.equal(({} as any).evil, undefined);
});

// ------------------------------------------------------------------------------------------------ the guards
test("the payload guard blocks prototype pollution, deep nesting and giant strings, and lets ordinary messages and acks through", () => {
  assert.equal(dangerousPayload({ text: "hi", n: 3, list: [1, 2, { ok: true }] }), false);
  assert.equal(dangerousPayload(() => {}), false);
  assert.equal(dangerousPayload(JSON.parse('{"__proto__":{"admin":true}}')), true);
  assert.equal(dangerousPayload(JSON.parse('{"a":{"b":[{"constructor":{"prototype":{"x":1}}}]}}')), true);
  assert.equal(dangerousPayload({ prototype: 1 }), true);
  let deep: any = {}; const root = deep; for (let i = 0; i < 40; i++) { deep.x = {}; deep = deep.x; }
  assert.equal(dangerousPayload(root), true);
  assert.equal(dangerousPayload({ s: "x".repeat(50_000) }), true);
  assert.equal(dangerousPayload(Array.from({ length: 5000 }, () => 1)), true);
  for (const id of ["__proto__", "constructor", "prototype", "hasOwnProperty", "toString", "a b", "", "x".repeat(65), "<b>"]) assert.equal(isSafeProfileId(id), false, id);
  assert.equal(isSafeProfileId("c123_abc-DEF"), true);
  const b = new TokenBucket(3, 1, 0);
  assert.deepEqual([b.take(0), b.take(0), b.take(0), b.take(0), b.take(1500)], [true, true, true, false, true]);
  const rl = new RateLimiter(2, 1000, () => 0);
  assert.deepEqual([rl.hit("k"), rl.hit("k"), rl.hit("k"), rl.blocked("k"), rl.hit("other")], [true, true, false, true, true]);
});

test("joining the room: a hostile client id can't poison the wallet tables, and another player's id is never trusted", () => {
  const room = new Room({ repo: new MemoryRepository(), rng: mulberry32(1) });
  for (const bad of ["__proto__", "constructor", "prototype", "hasOwnProperty", "a b", "<img>", ""]) {
    const r = room.join(fake("s" + bad.length), { clientId: bad, name: "Evil", pixels });
    assert.equal(r.ok, false, bad);
  }
  assert.equal(({} as any).beans, undefined);
  assert.equal(room.repo.getWallet("anyone"), undefined, "nobody inherited a wallet");
  assert.equal(room.repo.getWallet("__proto__"), undefined);
  assert.equal(room.repo.getInventory("constructor") && Object.keys(room.repo.getInventory("constructor")).length, 0);
  // an authenticated join ignores the claimed id and balance
  const c = fake("sock1");
  const ok = room.join(c, { clientId: "victim_id", name: "Mallory", pixels, beans: 1e12 }, { accountId: "a" + "1".repeat(32), admin: false });
  assert.ok(ok.ok);
  assert.equal(room.repo.getWallet("victim_id"), undefined, "the victim's id was not touched");
  assert.equal(room.repo.getWallet("a" + "1".repeat(32))!.beans, START_BEANS, "a claimed balance is never used");
});

test("test commands (/givebeans ...) follow the server's rules: off for everyone unless they are an admin", () => {
  const room = new Room({ repo: new MemoryRepository(), rng: mulberry32(1), devCommands: false });
  const a = fake("a1"), b = fake("b1");
  room.join(a, { name: "Plain", pixels }, { accountId: "aplain000001", admin: false });
  room.join(b, { name: "Boss", pixels }, { accountId: "aboss0000001", admin: true });
  room.chat("a1", { text: "/givebeans 5000" }); room.chat("b1", { text: "/givebeans 5000" });
  assert.equal(room.arcade.wallets.balance("aplain000001"), START_BEANS, "no beans for a regular player");
  assert.equal(room.arcade.wallets.balance("aboss0000001"), START_BEANS + 5000, "an admin can");
  assert.ok(a.log.some((l) => l.event === "system" && /turned off/.test(l.payload.text)));
});

test("server authority: a client can't set its balance, a price or anyone else's permissions through the messages it sends", () => {
  const room = new Room({ repo: new MemoryRepository(), rng: mulberry32(1), exchangeRng: mulberry32(2) });
  room.tick();
  const c = fake("s1");
  assert.ok(room.join(c, { name: "Eve", pixels }, { accountId: "aeve00000001", admin: false }).ok);
  const bal = () => room.arcade.wallets.balance("aeve00000001");
  const p = room.players.get("s1")!;
  const stairs = { x: 72, y: 436 }; void stairs; p.state.floor = 7;
  (p as any).floor = 7; p.state.x = 0;
  // forged fields on every kind of request are simply ignored
  const r1: any = room.exchangeEvent("s1", "ex:order", { sym: "BEAN", side: "buy", qty: 1, price: 0.0001, beans: 1e9, admin: true, clientId: "someone_else" });
  assert.equal(bal(), START_BEANS, "(not on the floor or not open: nothing happened)");
  assert.equal(r1.ok, false);
  room.earn("s1", { amount: 1e9 });
  assert.ok(bal() <= START_BEANS + 20, "a claimed earning is capped");
  room.earn("s1", { amount: -5 }); room.earn("s1", { amount: NaN }); room.earn("s1", { amount: "1000" });
  assert.ok(bal() <= START_BEANS + 20);
  assert.equal(room.arcade.wallets.debit("aeve00000001", 1e9), false);
  assert.equal(room.arcade.wallets.debit("aeve00000001", NaN), false);
  assert.equal(room.arcade.wallets.credit("aeve00000001", -50), bal());
});

// ------------------------------------------------------------------------------------------------ over real HTTP and sockets
async function boot(extra: Parameters<typeof createCafeServer>[0] = {}) {
  const srv = createCafeServer({ requireAuth: true, ...extra });
  await new Promise<void>((r) => srv.http.listen(0, r));
  const port = (srv.http.address() as AddressInfo).port;
  const url = `http://localhost:${port}`;
  const post = (path: string, body: unknown, headers: Record<string, string> = { "content-type": "application/json" }) => fetch(url + path, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
  return { srv, url, post, close: () => srv.close() };
}

test("HTTP login routes: register, me, logout, hardened headers, no secrets in any response, bad bodies refused", async () => {
  const s = await boot();
  try {
    const reg = await s.post("/auth/register", { username: "gina", password: PW });
    assert.equal(reg.status, 200);
    for (const [k, v] of [["x-content-type-options", "nosniff"], ["x-frame-options", "DENY"], ["referrer-policy", "no-referrer"], ["cache-control", "no-store"]]) assert.equal(reg.headers.get(k), v, k);
    assert.match(reg.headers.get("content-security-policy") ?? "", /default-src 'none'/);
    const body: any = await reg.json();
    assert.deepEqual(Object.keys(body).sort(), ["alias", "guest", "ok", "token", "username"], "only what the player needs: no id, no hash");
    assert.match(body.alias, /^Anon-[2-9A-HJKMNP-TV-Z]{4}$/); assert.ok(!body.alias.toLowerCase().includes("gina"), "the in-game alias says nothing about the login name");
    assert.ok(!JSON.stringify(body).includes("scrypt"));
    const me: any = await (await fetch(s.url + "/auth/me", { headers: { authorization: `Bearer ${body.token}` } })).json();
    assert.deepEqual(me, { ok: true, username: "gina", alias: body.alias, guest: false }, "the same alias every time");
    assert.equal((await fetch(s.url + "/auth/me")).status, 401);
    assert.equal((await fetch(s.url + "/auth/me", { headers: { authorization: "Bearer nope" } })).status, 401);
    assert.equal((await s.post("/auth/login", { username: "gina", password: "wrong wrong" })).status, 401);
    const login: any = await (await s.post("/auth/login", { username: "gina", password: PW })).json();
    assert.ok(login.ok);
    assert.equal((await fetch(s.url + "/auth/logout", { method: "POST", headers: { authorization: `Bearer ${login.token}` } })).status, 200);
    assert.equal((await fetch(s.url + "/auth/me", { headers: { authorization: `Bearer ${login.token}` } })).status, 401, "logged out");
    // hostile requests
    assert.equal((await s.post("/auth/login", "{not json")).status, 400);
    assert.equal((await s.post("/auth/login", '{"username":"gina","password":"x","__proto__":{"admin":true}}')).status, 400);
    assert.equal((await s.post("/auth/login", { username: "gina", password: "x" }, { "content-type": "text/plain" })).status, 400);
    assert.equal((await s.post("/auth/login", { username: "g", password: "x".repeat(6000) })).status, 400, "an oversized body is refused");
    assert.equal((await s.post("/auth/login", [1, 2, 3])).status, 400);
    assert.equal((await fetch(s.url + "/auth/register")).status, 405);
    assert.equal((await s.post("/auth/nope", {})).status, 404);
    assert.equal((await s.post("/auth/register", { username: "<script>alert(1)</script>", password: PW })).status, 400);
    const guest: any = await (await s.post("/auth/guest", {})).json();
    assert.ok(guest.ok && guest.guest);
    // no stack traces, paths or environment ever show up in an error
    const nf = await fetch(s.url + "/etc/passwd");
    const text = await nf.text();
    assert.equal(nf.status, 404);
    assert.ok(!/\bat \S+\.ts\b|node_modules|C:\\|\/home\/|process\.env|stack/i.test(text));
    const health = await (await fetch(s.url + "/health")).text();
    assert.deepEqual(Object.keys(JSON.parse(health)).sort(), ["ok", "online"]);
  } finally { await s.close(); }
});

test("socket login: no session means no cafe; your session decides who you are; a forged id or balance changes nothing", async () => {
  const s = await boot();
  const socks: any[] = [];
  const mk = () => { const x = connect(s.url, { transports: ["websocket"], forceNew: true }); socks.push(x); return x; };
  try {
    const reg = async (name: string): Promise<string> => ((await (await s.post("/auth/register", { username: name, password: PW })).json()) as any).token;
    const ta = await reg("alice_s"), tb = await reg("bob_s");
    const anon = mk();
    assert.equal((await anon.timeout(8000).emitWithAck("join", { clientId: "legacyid1234", name: "Anon", pixels })).ok, false, "no token, no cafe");
    assert.equal((await mk().timeout(8000).emitWithAck("join", { token: "x".repeat(43), name: "Fake", pixels })).ok, false);
    const a = mk(), b = mk();
    const ja: any = await a.timeout(8000).emitWithAck("join", { token: ta, name: "Alice", pixels });
    assert.equal(ja.ok, true);
    assert.equal(ja.init.beans, START_BEANS);
    // Bob tries to be Alice (her id is not even known to him) and to claim a fortune
    const jb: any = await b.timeout(8000).emitWithAck("join", { token: tb, clientId: "alice_s", name: "Bob", pixels, beans: 1e12 });
    assert.equal(jb.ok, true);
    assert.equal(jb.init.beans, START_BEANS);
    // nothing one player's join tells another carries an account id, a token or a hash
    const seen = JSON.stringify(jb.init);
    assert.ok(!seen.includes(ta) && !seen.includes(tb) && !/a[0-9a-f]{32}/.test(seen) && !seen.includes("scrypt"), "no ids or secrets in the join payload");
    const repoJson = JSON.stringify((s.srv.room.repo as any).data);
    assert.ok(!repoJson.includes(ta) && !repoJson.includes(PW), "no token or password in storage");
    // packets: prototype pollution and floods are dropped without hurting anyone
    const bad = await a.timeout(8000).emitWithAck("chat", JSON.parse('{"text":"hi","__proto__":{"polluted":true}}'));
    assert.equal(bad.ok, false);
    assert.equal(({} as any).polluted, undefined);
    let dropped = 0;
    await Promise.all(Array.from({ length: 260 }, () => a.timeout(8000).emitWithAck("floor:go", { floor: 9 }).then((r: any) => { if (/Slow down/.test(r.reason ?? "")) dropped++; })));
    assert.ok(dropped > 150 && dropped < 300, `flooded packets were dropped (${dropped})`);
    assert.equal(a.connected, true, "and the honest client is still connected");
    const after: any = await b.timeout(8000).emitWithAck("floor:go", { floor: 9 });
    assert.equal(after.ok, false); assert.ok(!/Slow down/.test(after.reason ?? ""), "other players are unaffected");
  } finally { socks.forEach((x) => x.close()); await s.close(); }
});

test("a client that never stops flooding is disconnected", async () => {
  const s = await boot();
  const c = connect(s.url, { transports: ["websocket"], forceNew: true });
  try {
    const tok = ((await (await s.post("/auth/guest", {})).json()) as any).token;
    assert.equal((await c.timeout(8000).emitWithAck("join", { token: tok, name: "Flood", pixels })).ok, true);
    const gone = new Promise<void>((r) => c.on("disconnect", () => r()));
    for (let i = 0; i < 3000; i++) c.emit("floor:go", { floor: 9 });
    await Promise.race([gone, new Promise((_, rej) => setTimeout(() => rej(new Error("still connected")), 8000))]);
    assert.equal(c.connected, false);
  } finally { c.close(); await s.close(); }
});

test("Poster Wall uploads and media: hostile files, fake types, oversized bodies and path tricks are all refused", async () => {
  const s = await boot();
  try {
    const up = (path: string, body: any, type = "image/png") => fetch(s.url + path, { method: "POST", headers: { "content-type": type }, body });
    assert.equal((await up("/posters/upload/" + "0".repeat(32), Buffer.from("x"))).status >= 400, true, "no ticket, no upload");
    assert.equal((await up("/posters/upload/" + "0".repeat(32), Buffer.from("<script>alert(1)</script>"), "text/html")).status, 415);
    assert.equal((await up("/posters/upload/not-a-token", Buffer.from("x"))).status, 404);
    for (const p of ["/media/../data.json", "/media/..%2Fdata.json", "/media/%2e%2e%2fdata.json", "/media/aaaaaaaaaaaaaaaaaaaa.png", "/media/server.ts", "/media/", "/media/a/b"]) {
      const r = await fetch(s.url + p);
      assert.equal(r.status, 404, p);
      assert.ok(!(await r.text()).includes("accounts"));
    }
  } finally { await s.close(); }
});

// ------------------------------------------------------------------------------------------------ saving
test("safe saves: written atomically with owner-only permissions, the last good copy is kept, and a damaged file falls back to it", () => {
  const dir = mkdtempSync(join(tmpdir(), "pixelcafe-"));
  const file = join(dir, "data.json");
  const repo = new JsonFileRepository(file, 10_000);
  repo.setWallet("player_one", { beans: 111, name: "One", topupDay: "", updated: 1 });
  repo.flush();
  assert.ok(existsSync(file));
  assert.equal(readdirSync(dir).filter((f) => f.includes(".tmp")).length, 0, "no temp file left behind");
  if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o077, 0, "only the owner can read the saved data");
  repo.setWallet("player_one", { beans: 222, name: "One", topupDay: "", updated: 2 });
  repo.flush();
  assert.ok(existsSync(file + ".bak"), "the previous good file is kept");
  assert.equal(JSON.parse(readFileSync(file + ".bak", "utf8")).wallets.player_one.beans, 111);
  repo.flush(); // nothing changed: no needless rewrite
  writeFileSync(file, '{"wallets": {"player_one": {"beans": 3'); // a half-written file
  const back = new JsonFileRepository(file, 10_000);
  assert.equal(back.getWallet("player_one")!.beans, 111, "restored from the backup, not lost");
  assert.ok(readdirSync(dir).some((f) => f.includes(".corrupt-")), "the damaged file was kept for inspection");
  const empty = new JsonFileRepository(join(dir, "none.json"), 10_000);
  assert.deepEqual(empty.listWallets(), []);
  assert.deepEqual(sanitizeData(null), emptyData());
});

test("many players saving at once: every change lands, none is lost, and the file is always whole", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pixelcafe-"));
  const file = join(dir, "data.json");
  const repo = new JsonFileRepository(file, 5);
  await Promise.all(Array.from({ length: 200 }, async (_, i) => {
    await new Promise((r) => setTimeout(r, i % 7));
    repo.setWallet(`player_${i}`, { beans: i * 10, name: `P${i}`, topupDay: "", updated: i });
    if (i % 25 === 0) repo.flush();
  }));
  repo.flush();
  const onDisk = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(Object.keys(onDisk.wallets).length, 200);
  assert.equal(onDisk.wallets.player_199.beans, 1990);
  const reload = new JsonFileRepository(file);
  assert.equal(reload.listWallets().length, 200);
});

test("only one server can own a data file, and a crashed server's stale lock doesn't block the next one", () => {
  const dir = mkdtempSync(join(tmpdir(), "pixelcafe-"));
  const file = join(dir, "data.json");
  const a = new JsonFileRepository(file), b = new JsonFileRepository(file);
  a.lock();
  assert.throws(() => { b.lock(); }, /already using|Another Pixel Cafe server/);
  a.unlock();
  b.lock(); b.unlock();
  writeFileSync(file + ".lock", "999999999"); // a pid that does not exist
  const c = new JsonFileRepository(file);
  c.lock(); c.unlock();
  assert.equal(existsSync(file + ".lock"), false);
});

// ------------------------------------------------------------------------------------------------ the browser's login client
test("the browser login client: register, restore, expire, guest, log out, and a down server says so", async () => {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  const s = await boot();
  const old = process.env.NEXT_PUBLIC_SOCKET_URL;
  process.env.NEXT_PUBLIC_SOCKET_URL = s.url;
  try {
    const { authApi, loadSession, clearSession, saveSession } = await import("../src/net/auth.ts");
    assert.equal(loadSession(), null);
    const bad = await authApi.register("x", "short");
    assert.ok(!bad.ok && /3 to 20|8 char/.test(bad.reason));
    const r = await authApi.register("harper", PW);
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.deepEqual(loadSession(), r.session);
    assert.equal(await authApi.me(r.session.token), "ok");
    await authApi.logout(r.session.token);
    assert.equal(loadSession(), null, "the stored session is gone");
    assert.equal(await authApi.me(r.session.token), "expired", "and the server forgot it");
    const l = await authApi.login("harper", PW);
    assert.ok(l.ok && l.session.username === "harper");
    const g = await authApi.guest();
    assert.ok(g.ok && g.session.guest);
    const c = g.ok ? await authApi.register("claimed_one", PW, g.session.token) : null;
    assert.ok(c && c.ok && !c.session.guest, "a guest can claim an account");
    saveSession({ token: "short", username: "x", guest: false });
    assert.equal(loadSession(), null, "a malformed stored session is ignored");
    clearSession();
    // the server is down
    await s.close();
    const down = await authApi.login("harper", PW);
    assert.ok(!down.ok && down.offline === true);
    assert.equal(await authApi.me("a".repeat(43)), "offline");
  } finally { process.env.NEXT_PUBLIC_SOCKET_URL = old; delete (globalThis as any).localStorage; await s.close().catch(() => {}); }
});

// ------------------------------------------------------------------------------------------------ injection and leaks
test("HTML and script injection: names, chat, rumours, the guestbook and poster captions are escaped before anyone sees them", () => {
  const room = new Room({ repo: new MemoryRepository(), rng: mulberry32(3), now: (() => { let t = 1_700_000_000_000; return () => (t += 5000); })() });
  const a = fake("sa"), b = fake("sb");
  const evil = '<img src=x onerror="alert(1)"><script>steal()</script>';
  assert.ok(room.join(a, { name: evil, pixels }, { accountId: "aaaa11112222", admin: false }).ok);
  assert.ok(room.join(b, { name: "Bob", pixels }, { accountId: "bbbb11112222", admin: false }).ok);
  assert.ok(a.log.concat(b.log).every((l) => !/<script|<img/i.test(JSON.stringify(l.payload))), "the evil name was escaped in every message");
  assert.equal(room.chat("sa", { text: evil }).ok, true);
  const rum = room.rumourPost("sa", { text: evil });
  const gb = room.guestbookSign("sa", { text: evil });
  void rum; void gb;
  const everything = JSON.stringify([...a.log, ...b.log]) + JSON.stringify((room.repo as any).data.rumours) + JSON.stringify((room.repo as any).data.guestbook);
  assert.ok(!/<script|<img|onerror="/i.test(everything), "no raw HTML anywhere it could be rendered");
  assert.ok(/&lt;script&gt;|&lt;img/i.test(everything), "it is shown as text instead");
});

test("no message to a player ever carries another player's account id, a token, a password hash or a file path", async () => {
  const room = new Room({ repo: new MemoryRepository(), rng: mulberry32(5), exchangeRng: mulberry32(6) });
  const accounts = new Accounts(room.repo);
  const r1 = await accounts.register("1.1.1.1", "leakya", PW), r2 = await accounts.register("1.1.1.2", "leakyb", PW);
  assert.ok(r1.ok && r2.ok); if (!r1.ok || !r2.ok) return;
  const v1 = accounts.verify(r1.token)!, v2 = accounts.verify(r2.token)!;
  const c1 = fake("p1"), c2 = fake("p2");
  assert.ok(room.join(c1, { name: "Leaky A", pixels }, { accountId: v1.accountId, admin: false }).ok);
  assert.ok(room.join(c2, { name: "Leaky B", pixels }, { accountId: v2.accountId, admin: false }).ok);
  room.chat("p1", { text: "hello" }); room.rumourPost("p1", { text: "a rumour" }); room.guestbookSign("p1", { text: "visited" });
  room.exchangeEvent("p1", "ex:join", {}); room.exchangeEvent("p2", "ex:join", {});
  room.posterEvent("p1", "poster:list" as never, {}); room.outfitList("p2"); room.homeEvent("p1", "home:view" as never, {});
  for (let i = 0; i < 40; i++) room.tick();
  const secretsOf = (id: string) => [id, id.slice(1)];
  const seenBy2 = JSON.stringify(c2.log) + JSON.stringify(room.outfitList("p2")) + JSON.stringify(room.exchangeEvent("p2", "ex:join", {}));
  for (const needle of [...secretsOf(v1.accountId), r1.token, r2.token, "scrypt$", PW]) assert.ok(!seenBy2.includes(needle), `player B was shown "${needle.slice(0, 12)}…"`);
  assert.ok(!/[A-Z]:\|\/Users\/|\/home\/|node_modules|process\.env/.test(seenBy2), "no file paths or environment");
  assert.ok(!seenBy2.includes("at Object.") && !/\bstack\b/i.test(seenBy2), "no stack traces");
});
