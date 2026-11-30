/* eslint-disable @typescript-eslint/no-explicit-any */
// Security hardening, round two: races and atomic state, access control and privacy, hostile input at every door, persisted-data shapes,
// upload and connection limits, and supply-chain / secret hygiene. (Cafe Beans stay a fictional play currency: nothing here buys or cashes out.)
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { AddressInfo } from "node:net";
import { io as connect } from "socket.io-client";
import { createCafeServer } from "./app.ts";
import { Accounts, hashPassword } from "./accounts.ts";
import { MemoryRepository, sanitizeData, emptyData } from "./repository.ts";
import { Room, type Conn } from "./room.ts";
import { sanitizeExchange } from "./exchangeData.ts";
import { STAIRS } from "../src/shared/floors.ts";
import { mulberry32, BEANS_MAX } from "../src/shared/arcade.ts";
import { ARCADE_EVENTS, EXCHANGE_EVENTS, HOME_EVENTS, MART_EVENTS, PARTY_EVENTS, POSTER_EVENTS, ROOFTOP_EVENTS } from "../src/shared/protocol.ts";
import { BOX_PRICE } from "../src/shared/mysterybox.ts";
import { EARN_PER_MIN } from "./wallet.ts";

const pixels = Array.from({ length: 1024 }, (_, i) => (i % 5 === 0 ? "#336699" : ""));
const PW = "correct horse battery";
const fake = (id: string): Conn & { log: { event: string; payload: any }[] } => {
  const log: { event: string; payload: any }[] = [];
  return { id, log, emit: (event, payload) => void log.push({ event, payload }), emitVolatile: (event, payload) => void log.push({ event, payload }) };
};
const A = "a" + "a".repeat(31) + "1", B = "a" + "b".repeat(31) + "2";
function lobby(seed = 11) {
  const room = new Room({ repo: new MemoryRepository(), rng: mulberry32(seed), exchangeRng: mulberry32(seed + 1) });
  room.tick();
  const conns = new Map<string, ReturnType<typeof fake>>();
  const join = (sock: string, account: string, name = sock) => { const c = fake(sock); conns.set(sock, c); const r = room.join(c, { name, pixels }, { accountId: account, admin: false }); assert.ok(r.ok, `join ${sock}`); return c; };
  const go = (sock: string, floor: number) => { const p = room.players.get(sock)!; const here = (STAIRS as any)[p.floor] ?? STAIRS[1]; p.state.x = here.spot.x; p.state.y = here.spot.y; assert.equal(room.goFloor(sock, { floor }).ok, true, `to floor ${floor}`); };
  const beans = (account: string) => room.arcade.wallets.balance(account);
  return { room, conns, join, go, beans };
}
async function boot(extra: Parameters<typeof createCafeServer>[0] = {}) {
  const srv = createCafeServer({ requireAuth: true, ...extra });
  await new Promise<void>((r) => srv.http.listen(0, r));
  const url = `http://localhost:${(srv.http.address() as AddressInfo).port}`;
  const post = (path: string, body: unknown) => fetch(url + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { srv, url, post, close: () => srv.close() };
}
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array.from({ length: 40 }, (_, i) => i)]);

// ------------------------------------------------------------------------------------------------ races
test("race: twelve registrations of the same username at once make exactly one account", async () => {
  const repo = new MemoryRepository();
  const acc = new Accounts(repo, { maxPerIp: { auth: 100, guest: 100 } });
  const results = await Promise.all(Array.from({ length: 12 }, (_, i) => acc.register(`10.0.0.${i}`, "racer_one", PW)));
  assert.equal(results.filter((r) => r.ok).length, 1);
  assert.equal(results.filter((r) => !r.ok && r.status === 409).length, 11);
  assert.equal(Object.values((repo as any).data.accounts).length, 1);
});

test("race: one guest claimed by many people at once is claimed once, keeps its wallet, and no two accounts ever share an id", async () => {
  const repo = new MemoryRepository();
  const acc = new Accounts(repo, { maxPerIp: { auth: 100, guest: 100 } });
  const g = acc.guest("1.1.1.1");
  assert.ok(g.ok); if (!g.ok) return;
  const gid = acc.verify(g.token)!.accountId;
  repo.setWallet(gid, { beans: 999, name: "g", topupDay: "", updated: 0 });
  const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => acc.register(`2.2.2.${i}`, `claimer_${i}`, PW, { guestToken: g.token })));
  const accounts = Object.values((repo as any).data.accounts) as any[];
  assert.equal(new Set(accounts.map((a) => a.id)).size, accounts.length, "no shared ids");
  const owners = accounts.filter((a) => a.id === gid);
  assert.equal(owners.length, 1); assert.equal(owners[0].guest, false, "the guest became exactly one real account");
  assert.equal(repo.getWallet(gid)!.beans, 999);
  assert.equal(rs.filter((r) => r.ok && acc.verify(r.token)!.accountId === gid).length, 1, "only one claimer got that profile");
});

test("race: a login that is mid-check can't overwrite an account that changed under it", async () => {
  const repo = new MemoryRepository();
  const acc = new Accounts(repo);
  const r = await acc.register("1.1.1.1", "slowpoke", PW);
  assert.ok(r.ok);
  const id = repo.accountIdByName("slowpoke")!;
  const before = repo.getAccount(id)!;
  const newHash = await hashPassword("a brand new password");
  const pending = acc.login("2.2.2.2", "slowpoke", PW); // starts hashing...
  repo.putAccount({ ...before, pw: newHash }); // ...and the password changes meanwhile
  const res = await pending;
  assert.equal(res.ok, false, "the old password no longer works, even though it was right when the check began");
  assert.notEqual(repo.getAccount(id)!.lastLogin, -1);
  assert.match(repo.getAccount(id)!.pw ?? "", /^scrypt\$/);
  assert.ok(!(await acc.login("2.2.2.3", "slowpoke", PW)).ok);
  assert.ok((await acc.login("2.2.2.4", "slowpoke", "a brand new password")).ok);
});

test("race: two tabs of one account opening mystery boxes at the same time never double-spend or go below zero", () => {
  const L = lobby();
  L.join("tab1", A); L.join("tab2", A);
  L.go("tab1", 5); L.go("tab2", 5);
  L.room.arcade.wallets.set(A, BOX_PRICE * 7 + 400);
  const start = L.beans(A);
  let spent = 0, refunds = 0, opened = 0, refused = 0;
  for (let i = 0; i < 60; i++) {
    const r: any = L.room.homeEvent(i % 2 ? "tab1" : "tab2", "home:box", {});
    if (r.ok) { opened++; spent += BOX_PRICE; refunds += r.refund ?? 0; assert.equal(r.beans, L.beans(A), "the balance the player is told is the balance there is"); } else refused++;
    assert.ok(L.beans(A) >= 0 && Number.isInteger(L.beans(A)));
  }
  assert.equal(L.beans(A), start - spent + refunds, "every bean is accounted for");
  assert.ok(opened >= 7 && refused > 0, `opened ${opened}, refused ${refused}`);
});

test("race: beans earned from several tabs share one allowance: spamming earn from every tab can't mint beans", () => {
  const L = lobby();
  L.join("t1", A); L.join("t2", A); L.join("t3", A);
  const start = L.beans(A);
  for (let i = 0; i < 300; i++) L.room.earn(["t1", "t2", "t3"][i % 3], { amount: 20 });
  assert.ok(L.beans(A) - start <= EARN_PER_MIN, `earned ${L.beans(A) - start}`);
});

test("race: orders from two tabs keep one consistent portfolio and wallet", () => {
  const L = lobby();
  L.join("x1", A); L.join("x2", A);
  L.go("x1", 7); L.go("x2", 7);
  L.room.arcade.wallets.set(A, 5_000_000);
  let bought = 0, sold = 0;
  for (let i = 0; i < 80; i++) {
    const tab = i % 2 ? "x1" : "x2", buy = i % 3 !== 2, qty = 1 + (i % 4);
    const r: any = L.room.exchangeEvent(tab, "ex:order", { sym: "BBTC", side: buy ? "buy" : "sell", qty });
    if (r.ok) { if (buy) bought += qty; else sold += qty; }
    assert.ok(L.beans(A) >= 0);
  }
  const pos = L.room.exchange.account(A).pos.find((p) => p.sym === "BBTC");
  assert.equal(pos?.qty ?? 0, bought - sold, "units bought minus units sold is what you hold");
  assert.ok((pos?.qty ?? 0) >= 0);
});

test("race: one upload ticket used by two requests at once pins exactly one poster", async () => {
  const s = await boot();
  const socks: any[] = [];
  try {
    const tok = ((await (await s.post("/auth/guest", {})).json()) as any).token;
    const a = connect(s.url, { transports: ["websocket"], forceNew: true }); socks.push(a);
    assert.equal((await a.timeout(8000).emitWithAck("join", { token: tok, name: "Pinner", pixels })).ok, true);
    const t: any = await a.timeout(8000).emitWithAck("poster:ticket", { mime: "image/png", size: PNG.length, caption: "race" });
    assert.equal(t.ok, true);
    const go = () => fetch(`${s.url}/posters/upload/${t.token}`, { method: "POST", headers: { "content-type": "image/png" }, body: PNG });
    const rs = await Promise.all([go(), go(), go(), go()]);
    assert.equal(rs.filter((r) => r.status === 200).length, 1, "a ticket works once");
    assert.equal(s.srv.room.repo.listPosters().length, 1);
  } finally { socks.forEach((x) => x.close()); await s.close(); }
});

// ------------------------------------------------------------------------------------------------ access control and privacy
test("access control: you can't act in, decorate, close or kick people from somebody else's room, or read their portfolio, or sell their option", () => {
  const L = lobby();
  L.join("alice", A, "Alice"); L.join("bob", B, "Bob");
  // Alice's portfolio on Floor 7: a coin and an option
  L.go("alice", 7);
  L.room.arcade.wallets.set(A, 5_000_000);
  assert.equal((L.room.exchangeEvent("alice", "ex:order", { sym: "BBTC", side: "buy", qty: 3 }) as any).ok, true);
  const opt: any = L.room.exchangeEvent("alice", "ex:optbuy", { sym: "BBTC", call: true, k: 0, expiry: "1h", qty: 1 });
  assert.equal(opt.ok, true);
  L.go("bob", 7);
  const view: any = L.room.exchangeEvent("bob", "ex:join", {});
  assert.deepEqual(view.view.account.pos, [], "Bob doesn't see Alice's positions");
  assert.deepEqual(view.view.account.opts, []);
  assert.ok(!JSON.stringify(view).includes(opt.lot.id), "nor her option ids");
  const sell: any = L.room.exchangeEvent("bob", "ex:optsell", { id: opt.lot.id });
  assert.equal(sell.ok, false, "Bob can't sell Alice's option");
  assert.equal(L.room.exchange.account(A).opts.length, 1);
  L.room.exchangeEvent("bob", "ex:stop", { sym: "BBTC", price: 1 });
  assert.equal(L.room.exchange.account(A).pos[0].stop, null, "or set a stop on her coin");
  // rooms
  L.go("alice", 1); L.go("bob", 1);
  assert.equal(L.room.roomEnter("alice", {}).ok, true);
  assert.equal(L.room.roomEnter("bob", { owner: "alice" }).ok, false, "uninvited");
  assert.equal(L.room.roomInvite("alice", { to: "bob" }).ok, true);
  assert.equal(L.room.roomEnter("bob", { owner: "alice" }).ok, true, "invited");
  assert.equal(L.room.roomKick("bob", { id: "alice" }).ok, false, "a guest can't kick the owner");
  assert.equal(L.room.roomClose("bob").ok, false, "or close her room");
  assert.equal(L.room.roomInvite("bob", { to: "alice" }).ok, false, "or invite people into it");
  for (const ev of ["home:place", "home:move", "home:stow", "home:style", "home:expand"] as const) {
    const r: any = L.room.homeEvent("bob", ev, { uid: "x", id: "y", x: 1, y: 1 });
    assert.equal(r.ok, false, `${ev} in somebody else's room`);
  }
  assert.equal((L.room.homeEvent("bob", "home:state", {}) as any).home.credits, 0, "home:state is always your OWN home");
});

test("access control: a poster can only be taken down by its owner, and nobody's id or token ever shows in what the wall sends", () => {
  const L = lobby();
  L.join("alice", A, "Alice"); L.join("bob", B, "Bob");
  const repo = L.room.repo;
  repo.setPosters([{ id: "p1", owner: A, author: "Alice", caption: "hi", kind: "image", mime: "image/png", file: "aaaaaaaaaaaaaaaaaaaa.png", size: 50, at: 1, likes: [A], comments: [{ id: "c1", by: A, name: "Alice", text: "mine", at: 1 }] }]);
  assert.equal((L.room.posterEvent("bob", "poster:delete", { id: "p1" }) as any).ok, false);
  assert.equal(repo.listPosters().length, 1);
  const seen = JSON.stringify(L.room.posterEvent("bob", "poster:join", {}));
  assert.ok(!seen.includes(A) && !seen.includes('"owner"') && !seen.includes('"by"'), "no account ids in the poster wall");
  assert.equal((L.room.posterEvent("alice", "poster:delete", { id: "p1" }) as any).ok, true);
});

test("privacy: the server keeps only what the game needs: no IP addresses, emails or raw passwords are stored anywhere", async () => {
  const s = await boot();
  try {
    await s.post("/auth/register", { username: "privacy_check", password: PW, email: "me@example.com", phone: "+1-202-555-0143", realName: "Pat Smith" });
    const data = JSON.stringify((s.srv.room.repo as any).data);
    assert.ok(!data.includes("me@example.com") && !data.includes("Pat Smith") && !data.includes("555-0143"), "unrequested fields are dropped");
    assert.ok(!/\b(?:\d{1,3}\.){3}\d{1,3}\b|::1|127\.0\.0\.1/.test(data), "no network addresses");
    assert.ok(!data.includes(PW));
    const acct = Object.values((s.srv.room.repo as any).data.accounts)[0] as any;
    assert.deepEqual(Object.keys(acct).sort(), ["created", "guest", "id", "lastLogin", "pw", "username"]);
  } finally { await s.close(); }
});

// ------------------------------------------------------------------------------------------------ hostile input everywhere
const NASTY: unknown[] = [
  undefined, null, 0, -1, 1.5, NaN, Infinity, -Infinity, 1e300, 2 ** 53, -(2 ** 53), "", " ", "x".repeat(20_000), "<script>alert(1)</script>", "../../etc/passwd", "__proto__", true, false, [], [1, 2, 3], [[[[]]]], {},
  { amount: 1e300 }, { id: {} }, { id: [] }, { qty: -5, sym: "BEAN", side: "buy" }, { x: {}, y: [], flip: "no", moving: 3 }, { text: { a: 1 } }, { floor: "7" }, { floor: NaN }, { owner: {} }, { to: 5 }, { sym: "constructor", side: "buy", qty: 1 },
  JSON.parse('{"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted":"yes"}},"id":"x","qty":1}'), () => 1, Symbol.iterator,
];
test("fuzz: every kind of request, with every kind of nasty value, never throws, never leaks a stack or path, and never corrupts a balance or the prototype chain", () => {
  const L = lobby(21);
  L.join("f1", A, "Fuzzer"); L.join("f2", B, "Other");
  const START = L.beans(A);
  const R: any = L.room;
  const calls: [string, (d: unknown) => unknown][] = [
    ...ARCADE_EVENTS.map((e): [string, (d: unknown) => unknown] => [e, (d) => R.arcadeEvent("f1", e, d)]),
    ...EXCHANGE_EVENTS.map((e): [string, (d: unknown) => unknown] => [e, (d) => R.exchangeEvent("f1", e, d)]),
    ...HOME_EVENTS.map((e): [string, (d: unknown) => unknown] => [e, (d) => R.homeEvent("f1", e, d)]),
    ...MART_EVENTS.map((e): [string, (d: unknown) => unknown] => [e, (d) => R.martEvent("f1", e, d)]),
    ...PARTY_EVENTS.map((e): [string, (d: unknown) => unknown] => [e, (d) => R.partyEvent("f1", e, d)]),
    ...POSTER_EVENTS.map((e): [string, (d: unknown) => unknown] => [e, (d) => R.posterEvent("f1", e, d)]),
    ...ROOFTOP_EVENTS.map((e): [string, (d: unknown) => unknown] => [e, (d) => R.rooftopEvent("f1", e, d)]),
    ["room:enter", (d) => R.roomEnter("f1", d)], ["room:invite", (d) => R.roomInvite("f1", d)], ["room:kick", (d) => R.roomKick("f1", d)], ["room:who", () => R.roomWho("f1")], ["room:close", () => R.roomClose("f1")], ["room:leave", () => R.roomLeave("f1")],
    ["move", (d) => R.move("f1", d)], ["profile", (d) => R.profile("f1", d)], ["drink", (d) => R.drink("f1", d)], ["emote", (d) => R.emote("f1", d)], ["afk", (d) => R.afk("f1", d)],
    ["sit", (d) => R.sit("f1", d)], ["chat", (d) => R.chat("f1", d)], ["world:action", (d) => R.worldAction("f1", d)], ["rumour:post", (d) => R.rumourPost("f1", d)], ["rumour:like", (d) => R.rumourLike("f1", d)],
    ["guestbook:sign", (d) => R.guestbookSign("f1", d)], ["table:lock", (d) => R.tableLock("f1", d)], ["outfit:vote", (d) => R.outfitVote("f1", d)], ["floor:go", (d) => R.goFloor("f1", d)], ["beans:earn", (d) => R.earn("f1", d)],
  ];
  assert.ok(ARCADE_EVENTS.length > 20 && calls.length > 100, `${calls.length} request kinds`);
  const leak = /\bat [^\n]*\(.*:\d+:\d+\)|node_modules|[A-Z]:\\\\|\\Users\\|\/home\/|\/Users\/|process\.env|TypeError|ReferenceError|RangeError/;
  let n = 0;
  for (const floor of [1, 7]) {
    if (floor !== 1) L.go("f1", floor);
    for (const [name, call] of calls) {
      for (const v of NASTY) {
        let out: unknown;
        try { out = call(v); } catch (err) { assert.fail(`${name} threw on ${typeof v === "object" ? JSON.stringify(v)?.slice(0, 60) : String(v)?.slice(0, 40)}: ${(err as Error).message}`); }
        n++;
        let json = "";
        try { json = JSON.stringify(out) ?? ""; } catch { assert.fail(`${name} returned something that can't be sent`); }
        assert.ok(!leak.test(json), `${name} leaked: ${json.slice(0, 120)}`);
        const bal = L.beans(A);
        assert.ok(Number.isSafeInteger(bal) && bal >= 0 && bal <= BEANS_MAX, `${name}: bad balance ${bal}`);
      }
    }
  }
  assert.ok(n > 8000, `${n} hostile requests`);
  assert.equal(({} as any).polluted, undefined, "no prototype was polluted");
  assert.equal(Object.keys(Object.prototype).length, 0);
  assert.ok(L.beans(A) <= START + 100_000, "garbage didn't mint a fortune");
  for (const t of Object.values(L.room.exchange.rec.t)) assert.ok(Number.isFinite(t.p) && t.p > 0);
  const acct = L.room.exchange.account(A);
  for (const p of acct.pos) assert.ok(Number.isSafeInteger(p.qty) && Number.isSafeInteger(p.cost));
});

// ------------------------------------------------------------------------------------------------ persisted data shapes
test("a tampered data file can't mint beans or corrupt the market: absurd numbers are clamped or dropped, strings are bounded", () => {
  const evil = JSON.parse(`{
    "wallets": { "rich": { "beans": 1e300, "name": "${"N".repeat(500)}" }, "inf": { "beans": 1e999, "name": "x" } },
    "rumours": [ { "id": "${"i".repeat(500)}", "text": "${"t".repeat(5000)}", "createdAt": 1, "author": "a" } ],
    "exchange": { "gm": 5, "t": { "BEAN": { "p": 1e999 }, "BBTC": { "p": 4200 } },
      "accts": { "p1": { "pos": [ { "sym": "BBTC", "side": "long", "qty": 1e300, "cost": 1, "stop": null, "opened": 0 }, { "sym": "BBTC", "side": "long", "qty": 3, "cost": 9, "stop": null, "opened": 0 } ],
        "opts": [ { "id": "o1", "sym": "BBTC", "call": true, "strike": 1, "qty": 1, "size": 1, "paid": 1e300, "expiry": 9, "opened": 0 } ], "realized": 1e300, "trades": 1e300, "history": [] } },
      "tipper": { "burns": 1e300, "hits": -3, "sold": 2.5, "by": {}, "plans": [] } } }`);
  const d = sanitizeData(evil);
  assert.equal(d.wallets.rich.beans, BEANS_MAX, "clamped to the cap");
  assert.ok(d.wallets.rich.name.length <= 60);
  assert.equal(d.wallets.inf, undefined, "Infinity is not a balance");
  assert.ok(d.rumours[0].text.length <= 600 && d.rumours[0].id.length <= 80);
  const ex = d.exchange;
  assert.ok(Number.isFinite(ex.t.BEAN.p) && ex.t.BEAN.p > 0, "a broken price falls back to a sane one");
  assert.deepEqual(ex.accts.p1.pos.map((p) => p.qty), [3], "the 1e300-share position is gone");
  assert.equal(ex.accts.p1.opts.length, 0);
  assert.equal(ex.accts.p1.realized, 0); assert.equal(ex.accts.p1.trades, 0);
  assert.equal(ex.tipper.burns, 0); assert.equal(ex.tipper.hits, 0); assert.equal(ex.tipper.sold, 0);
  const room = new Room({ repo: new MemoryRepository(d), rng: mulberry32(1), exchangeRng: mulberry32(2) });
  for (let i = 0; i < 30; i++) room.tick();
  for (const t of Object.values(room.exchange.rec.t)) assert.ok(Number.isFinite(t.p));
  assert.equal(sanitizeExchange({ accts: { "__proto__": { pos: [] } } }).accts.constructor, Object.prototype.constructor, "the accounts table has no poisoned keys");
  assert.deepEqual(sanitizeData(emptyData()), emptyData());
});

// ------------------------------------------------------------------------------------------------ doors: uploads, connections, budgets, headers
test("uploads are judged before a byte is read: no ticket, wrong type, or a bigger file than promised is turned away at the door", async () => {
  const s = await boot();
  const socks: any[] = [];
  try {
    const tok = ((await (await s.post("/auth/guest", {})).json()) as any).token;
    const a = connect(s.url, { transports: ["websocket"], forceNew: true }); socks.push(a);
    await a.timeout(8000).emitWithAck("join", { token: tok, name: "Up", pixels });
    const big = new Uint8Array(3_000_000);
    // (a server that turns a big upload away may also hang up on the sender: that counts as refused, status 0)
    const up = (token: string, type: string, body: Uint8Array) => fetch(`${s.url}/posters/upload/${token}`, { method: "POST", headers: { "content-type": type }, body: body as any }).then((r) => r.status, () => 0);
    const refused = (status: number, want: number) => assert.ok(status === want || status === 0, `status ${status}, wanted ${want}`);
    refused(await up("f".repeat(32), "image/png", big), 404);
    const t: any = await a.timeout(8000).emitWithAck("poster:ticket", { mime: "image/png", size: PNG.length, caption: "x" });
    assert.equal(await up(t.token, "image/gif", PNG), 415, "a ticket for a PNG isn't good for a GIF");
    refused(await up(t.token, "image/png", big), 413); // three megabytes when you promised fifty bytes
    assert.equal(s.srv.room.repo.listPosters().length, 0, "none of that pinned anything");
    assert.equal(await up(t.token, "image/png", PNG), 200, "and the real file still goes through (the refusals didn't burn the ticket)");
    const long = await fetch(`${s.url}/media/${"a".repeat(3000)}`);
    assert.equal(long.status, 414);
  } finally { socks.forEach((x) => x.close()); await s.close(); }
});

test("connection limits: too many sockets from one address are refused, and a socket that never joins is dropped", async () => {
  const s = await boot({ maxSocketsPerIp: 3, joinTimeoutMs: 300 });
  const socks: any[] = [];
  try {
    const mk = () => { const x = connect(s.url, { transports: ["websocket"], forceNew: true, reconnection: false }); socks.push(x); return x; };
    const first = [mk(), mk(), mk()];
    await Promise.all(first.map((x) => new Promise<void>((r) => x.on("connect", () => r()))));
    const fourth = mk();
    const refused = await new Promise<string>((resolve) => { fourth.on("connect_error", (e) => resolve(e.message)); fourth.on("connect", () => resolve("connected")); });
    assert.match(refused, /Too many connections/);
    const gone = new Promise<void>((r) => first[0].on("disconnect", () => r()));
    await Promise.race([gone, new Promise((_, rej) => setTimeout(() => rej(new Error("an idle socket was never dropped")), 4000))]);
    assert.equal(first[0].connected, false);
  } finally { socks.forEach((x) => x.close()); await s.close(); }
});

test("money and broadcast events have tighter packet budgets than movement", async () => {
  const s = await boot();
  const c = connect(s.url, { transports: ["websocket"], forceNew: true });
  try {
    const tok = ((await (await s.post("/auth/guest", {})).json()) as any).token;
    assert.equal((await c.timeout(8000).emitWithAck("join", { token: tok, name: "Spam", pixels })).ok, true);
    const results = await Promise.all(Array.from({ length: 60 }, () => c.timeout(8000).emitWithAck("poster:like", { id: "nope" })));
    const slow = results.filter((r: any) => /Slow down/.test(r.reason ?? "")).length;
    assert.ok(slow >= 40, `poster:like was throttled (${slow}/60)`);
    const moves = await Promise.all(Array.from({ length: 60 }, () => c.timeout(8000).emitWithAck("floor:go", { floor: 9 })));
    assert.ok(moves.filter((r: any) => /Slow down/.test(r.reason ?? "")).length >= 40, "floor:go too");
  } finally { c.close(); await s.close(); }
});

test("login and registration are rate limited per address and per username, over real HTTP too", async () => {
  const s = await boot();
  try {
    await s.post("/auth/register", { username: "limited_one", password: PW });
    let locked = 0;
    for (let i = 0; i < 12; i++) { const r = await s.post("/auth/login", { username: "limited_one", password: "wrong password " + i }); if (r.status === 429) locked++; }
    assert.ok(locked >= 3, `the username was locked after repeated failures (${locked} refusals)`);
    assert.equal((await s.post("/auth/login", { username: "limited_one", password: PW })).status, 429, "even the right password waits");
    let flood = 0;
    for (let i = 0; i < 140; i++) { const r = await fetch(s.url + "/auth/me"); if (r.status === 429) flood++; }
    assert.ok(flood > 0, "hammering the auth routes gets throttled");
  } finally { await s.close(); }
});

// ------------------------------------------------------------------------------------------------ supply chain and secrets
const ROOT = join(import.meta.dirname, "..");
const walk = (dir: string, out: string[] = []): string[] => {
  for (const e of readdirSync(dir)) {
    if (["node_modules", ".next", ".git", "media"].includes(e)) continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out); else if (/\.(ts|tsx|js|mjs|json|css|md)$/.test(e) && e !== "package-lock.json") out.push(p);
  }
  return out;
};

test("secrets: no keys, tokens, private keys or passwords are committed in the source, and env files and data are git-ignored", () => {
  const patterns: [string, RegExp][] = [
    ["AWS key", /AKIA[0-9A-Z]{16}/], ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/], ["GitHub token", /gh[pousr]_[A-Za-z0-9]{30,}/], ["API key", /\bsk-[A-Za-z0-9]{30,}/], ["Slack token", /xox[baprs]-[A-Za-z0-9-]{10,}/],
    ["hardcoded credential", /(?:password|passwd|secret|api[_-]?key|auth[_-]?token)\s*[:=]\s*["'][A-Za-z0-9_\-+/=]{16,}["']/i],
  ];
  const files = [...walk(join(ROOT, "src")), ...walk(join(ROOT, "server")), ...["package.json", "next.config.ts", "tsconfig.json", "eslint.config.mjs", "AGENTS.md"].map((f) => join(ROOT, f)).filter(existsSync)];
  assert.ok(files.length > 200, `${files.length} files scanned`);
  for (const f of files) {
    if (/\.test\.ts$/.test(f)) continue; // tests carry sample passwords on purpose
    const text = readFileSync(f, "utf8");
    for (const [name, re] of patterns) assert.ok(!re.test(text), `${name} in ${relative(ROOT, f)}`);
  }
  const ignore = readFileSync(join(ROOT, ".gitignore"), "utf8");
  for (const line of [".env*", "/server/data.json", "/server/media/", "/node_modules"]) assert.ok(ignore.includes(line), `.gitignore has ${line}`);
  for (const f of readdirSync(ROOT)) assert.ok(!/^\.env/.test(f) || f === ".env.example", `no real env file in the project: ${f}`);
  // the only environment variables the browser can see are the public ones
  const clientEnv = new Set<string>();
  for (const f of walk(join(ROOT, "src"))) if (!/\.test\.ts$/.test(f)) for (const m of readFileSync(f, "utf8").matchAll(/process\.env\.([A-Z0-9_]+)/g)) clientEnv.add(m[1]);
  for (const v of clientEnv) assert.ok(v.startsWith("NEXT_PUBLIC_") || v === "NODE_ENV", `client code reads ${v}`);
});

test("supply chain: dependencies come only from the npm registry with integrity hashes, there are no git/URL/file deps and no install scripts", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  const lock = JSON.parse(readFileSync(join(ROOT, "package-lock.json"), "utf8"));
  assert.ok(lock.lockfileVersion >= 2, "a lockfile pins every version");
  for (const k of ["preinstall", "install", "postinstall", "prepare", "prepublish"]) assert.equal(pkg.scripts?.[k], undefined, `no ${k} script runs on install`);
  for (const group of ["dependencies", "devDependencies", "optionalDependencies"]) for (const [name, range] of Object.entries(pkg[group] ?? {})) assert.match(range as string, /^[\^~]?\d+(?:\.\d+){0,2}(?:-[\w.]+)?$/, `${name}@${range} is a plain registry version`);
  let checked = 0;
  for (const [path, p] of Object.entries<any>(lock.packages)) {
    if (!path || p.link) continue;
    assert.match(p.resolved ?? "", /^https:\/\/registry\.npmjs\.org\//, `${path} resolves from the npm registry`);
    assert.match(p.integrity ?? "", /^sha(256|384|512)-/, `${path} has an integrity hash`);
    checked++;
  }
  assert.ok(checked > 100, `${checked} locked packages`);
  assert.equal(lock.packages[""].dependencies?.["socket.io"] !== undefined, true);
});

test("the web app sends safe security headers and hides its framework, and the cafe server never serves its own client", () => {
  const cfg = readFileSync(join(ROOT, "next.config.ts"), "utf8");
  for (const needle of ["poweredByHeader: false", "X-Content-Type-Options", "nosniff", "X-Frame-Options", "DENY", "Referrer-Policy", "Permissions-Policy", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'"]) assert.ok(cfg.includes(needle), needle);
  const app = readFileSync(join(ROOT, "server", "app.ts"), "utf8");
  assert.ok(app.includes("serveClient: false"));
});
