/* eslint-disable @typescript-eslint/no-explicit-any */
// Pocket Phone: the Floor Map's anonymous headcounts and fast warp, the anonymous in-game alias for logged-in players (the login username never
// reaches the game), and the Stonks quick-trade path being the exchange's own order handler.
import test from "node:test";
import assert from "node:assert/strict";
import { Room, type Conn } from "./room.ts";
import { MemoryRepository } from "./repository.ts";
import { aliasOf } from "./alias.ts";
import { Accounts } from "./accounts.ts";
import { STAIRS, FLOORS } from "../src/shared/floors.ts";
import { PG_LIMITS } from "../src/shared/pixelgram.ts";

const pixels = Array.from({ length: 1024 }, (_, i) => (i % 7 === 0 ? "#ff0000" : ""));
const fakeConn = (id: string) => { const log: { ev: string; p: any }[] = []; const c: Conn = { id, emit: (ev, p) => void log.push({ ev, p }), emitVolatile() {} }; return { c, log }; };
function setup() {
  const clock = { t: 5_000_000 };
  const room = new Room({ repo: new MemoryRepository(), now: () => clock.t, schedule: () => {} });
  const conns = new Map<string, ReturnType<typeof fakeConn>>();
  const add = (id: string, name = id, auth?: { accountId: string; admin: boolean }) => { const c = fakeConn(id); conns.set(id, c); assert.equal(room.join(c.c, { clientId: `client_${id}`, name, pixels }, auth).ok, true); return c; };
  const ph = (id: string, e: any, d?: any) => room.phoneEvent(id, e, d) as any;
  return { room, clock, add, ph, conns };
}

test("alias: a logged-in player is always their alias; the login username and any name the page sends never go in the game", () => {
  const s = setup();
  s.add("a", "ann_login_name", { accountId: "a0000000000000000000000000000001", admin: false });
  const alias = aliasOf("a0000000000000000000000000000001");
  assert.match(alias, /^Anon-[2-9A-HJKMNP-TV-Z]{4}$/);
  assert.equal(s.room.players.get("a")!.state.name, alias);
  s.add("b", "ann_login_name"); // not logged in (solo/legacy): still just what they typed
  const watcher = s.add("w", "Watcher");
  s.room.join(fakeConn("a2").c, { clientId: "x", name: "SECRET_LOGIN", pixels }, { accountId: "a0000000000000000000000000000002", admin: false });
  const wire = JSON.stringify(watcher.log);
  assert.ok(!wire.includes("SECRET_LOGIN"), "nobody else is ever sent a typed name for a logged-in player");
  assert.ok(wire.includes(aliasOf("a0000000000000000000000000000002")));
  assert.equal(aliasOf("a0000000000000000000000000000001"), alias, "stable");
  assert.notEqual(aliasOf("a0000000000000000000000000000002"), alias);
});

test("alias: the auth responses carry the alias, and it is not derived from the username", async () => {
  const repo = new MemoryRepository();
  const acc = new Accounts(repo, { now: () => 1 } as any);
  const r = await acc.register("1.1.1.1", "SuperSecretLogin", "a good password 123");
  assert.ok(r.ok);
  const v = acc.verify((r as any).token)!;
  assert.equal(v.username, "SuperSecretLogin");
  const alias = aliasOf(v.accountId);
  assert.ok(!alias.toLowerCase().includes("secret") && !alias.toLowerCase().includes("login"));
});

test("floor map: headcounts are numbers per floor, and say nothing about who", () => {
  const s = setup();
  s.add("a", "Ann"); s.add("b", "Bob"); s.add("c", "Cy");
  s.room.players.get("c")!.state.x = STAIRS[1].spot.x; s.room.players.get("c")!.state.y = STAIRS[1].spot.y;
  assert.equal(s.room.goFloor("c", { floor: 2 }).ok, true);
  const r = s.ph("a", "phone:floors");
  assert.equal(r.ok, true); assert.equal(r.here, 1);
  assert.deepEqual(r.floors.map((f: any) => f.floor), FLOORS);
  assert.equal(r.floors.find((f: any) => f.floor === 1).count, 2); assert.equal(r.floors.find((f: any) => f.floor === 2).count, 1); assert.equal(r.floors.find((f: any) => f.floor === 7).count, 0);
  const wire = JSON.stringify(r);
  for (const name of ["Ann", "Bob", "Cy", "client_", "pixels"]) assert.ok(!wire.includes(name), `no ${name}`);
  assert.deepEqual(Object.keys(r.floors[0]).sort(), ["count", "floor"]);
  assert.equal(s.ph("nobody", "phone:floors").ok, false);
});

test("fast warp: any floor from anywhere, with the elevator's own rules and a cooldown", () => {
  const s = setup();
  s.add("a");
  assert.equal(s.room.players.get("a")!.floor, 1);
  assert.equal(s.ph("a", "phone:warp", { floor: 7 }).ok, true, "no need to walk to the elevator");
  assert.equal(s.room.players.get("a")!.floor, 7);
  const log = s.conns.get("a")!.log.filter((l) => l.ev === "floor:state").at(-1)!;
  assert.equal(log.p.floor, 7, "the same floor:state the scene already uses to change floor");
  assert.match(s.ph("a", "phone:warp", { floor: 2 }).reason, /Hold on/, "cooldown");
  s.clock.t += 3001;
  assert.match(s.ph("a", "phone:warp", { floor: 7 }).reason, /already/);
  for (const bad of [{ floor: 6 }, { floor: 99 }, { floor: "2" }, { floor: -1 }, {}, null]) assert.equal(s.ph("a", "phone:warp", bad).ok, false, JSON.stringify(bad));
  assert.equal(s.room.players.get("a")!.floor, 7, "bad requests move nobody");
  assert.equal(s.ph("a", "phone:warp", { floor: 8 }).ok, true);
  assert.equal(s.ph("ghost", "phone:warp", { floor: 1 }).ok, false);
  assert.equal(s.ph("a", "phone:bogus" as any).ok, false);
});

test("fast warp: not while seated; My Room works, and from inside a room you use the door", () => {
  const s = setup();
  s.add("a");
  const p = s.room.players.get("a")!;
  p.seat = "somewhere" as any;
  assert.match(s.ph("a", "phone:warp", { floor: 2 }).reason, /Stand up/);
  p.seat = null;
  assert.equal(s.ph("a", "phone:warp", { room: true }).ok, true);
  assert.equal(p.floor, 6);
  s.clock.t += 3001;
  assert.match(s.ph("a", "phone:warp", { floor: 1 }).reason, /door/, "leaving a private room keeps its own rule");
  assert.equal(s.ph("a", "phone:warp", { room: true }).ok, false, "already there");
});

test("pixelgram review: only an admin can open the queue or dismiss, and the queue never names anyone", () => {
  const s = setup();
  s.add("a", "Ann"); s.add("b", "Bob"); s.add("boss", "Boss", { accountId: "aboss0000000000000000000000000001", admin: true });
  const img = (() => { const h = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 1, 0x2c, 0, 0, 1, 0x90, 8, 6, 0, 0, 0]; return `data:image/png;base64,${Buffer.from([...h, ...Array(40).fill(7)]).toString("base64")}`; })();
  const pg = (id: string, e: any, d?: any) => s.room.pixelgramEvent(id, e, d) as any;
  assert.equal(pg("a", "pg:post", { img, caption: "hello", kind: "post", source: "camera" }).ok, true);
  const id = (pg("b", "pg:join") as any).feed.posts[0].id;
  assert.equal(pg("b", "pg:report", { id, reason: "spam", note: "buy my stuff" }).ok, true);
  assert.equal(pg("b", "pg:report", { id, reason: "rude" }).ok, false, "deduplicated per reporter");
  assert.match(pg("b", "pg:queue").reason, /admin/); assert.match(pg("a", "pg:queue").reason, /admin/);
  assert.match(pg("b", "pg:dismiss", { id }).reason, /admin/);
  const q = pg("boss", "pg:queue");
  assert.equal(q.ok, true); assert.equal(q.items.length, 1); assert.equal(q.items[0].reports[0].reason, "spam"); assert.equal(q.items[0].reports[0].note, "buy my stuff");
  const wire = JSON.stringify(q);
  for (const bad of ["Ann", "Bob", "client_", '"by"']) assert.ok(!wire.includes(bad), bad);
  assert.equal(pg("boss", "pg:join").feed.queue, 1, "the admin's feed shows the badge count");
  assert.equal(pg("b", "pg:join").feed.queue, undefined, "a normal player's never does");
  assert.equal(s.room.pixelgram.view("x").posts.length, 1, "reported but still up");
  const live = s.conns.get("b")!.log.filter((l) => l.ev === "pg:feed").at(-1);
  assert.ok(!live || live.p.queue === undefined);
  assert.equal(pg("boss", "pg:dismiss", { id }).ok, true);
  assert.equal(pg("boss", "pg:queue").items.length, 0);
  void PG_LIMITS;
});

test("stonks: quick buy / sell are the exchange's own order handler: same gate, same pricing, same wallet and economy telemetry", () => {
  const s = setup();
  s.add("a");
  const w = s.room.arcade.wallets;
  w.set("client_a", 5000);
  const ex = (e: any, d?: any) => s.room.exchangeEvent("a", e, d) as any;
  const sym = Object.keys((s.room.exchange.rec as any).t)[0];
  assert.match(ex("ex:order", { sym, side: "buy", qty: 1 }).reason, /trading desk/, "away from the exchange floor the server refuses, phone or not");
  assert.equal(w.balance("client_a"), 5000, "and nothing is charged");
  assert.equal(s.ph("a", "phone:warp", { floor: 7 }).ok, true);
  s.room.tick();
  const j = ex("ex:join"); assert.equal(j.ok, true);
  const i = j.view.prices.findIndex((p: number, k: number) => p > 0 && (j.view.halts[k] ?? 0) <= j.view.gm);
  const px = j.view.prices[i], tsym = Object.keys((s.room.exchange.rec as any).t)[i];
  const qty = Math.max(1, Math.min(5, Math.floor(5000 / px / 2)));
  const before = w.balance("client_a");
  const buy = ex("ex:order", { sym: tsym, side: "buy", qty });
  assert.equal(buy.ok, true, buy.reason);
  {
    assert.ok(w.balance("client_a") < before, "the Beans came out of the same wallet");
    assert.equal(buy.beans, w.balance("client_a"), "and the reply carries the new balance the phone shows");
    assert.equal(buy.account.pos.find((p: any) => p.sym === tsym).qty, qty);
    const day = Object.keys(w.economy.days).at(-1)!;
    assert.ok(w.economy.rows(day).some((r) => r.source === "exchange.trades" && r.out > 0), "counted in the economy telemetry like any desk trade");
    assert.equal(ex("ex:order", { sym: tsym, side: "sell", qty: qty + 1 }).ok, false, "selling more than you hold is refused");
    assert.equal(ex("ex:order", { sym: tsym, side: "sell", qty }).ok, true);
  }
  for (const bad of [0, -1, 1.5, NaN, "5", null]) assert.equal(ex("ex:order", { sym: tsym, side: "buy", qty: bad }).ok, false, `qty ${String(bad)}`);
});
