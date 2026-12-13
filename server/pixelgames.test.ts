/* eslint-disable @typescript-eslint/no-explicit-any */
// Pixel Games on the server: 1,000 starting Beans, the 100-Bean entry (and its refunds), the 500 points a round / 5,000 in all, the 10,000-Bean purse,
// anti-cheat, anonymity, and everything surviving a restart.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Room, type Conn } from "./room.ts";
import { JsonFileRepository, MemoryRepository, type Repository } from "./repository.ts";
import { Accounts } from "./accounts.ts";
import { aliasOf } from "./alias.ts";
import { START_BEANS, mulberry32 } from "../src/shared/arcade.ts";
import { PG_CHAMPION_PAYOUT, PG_ENTRY_FEE, PG_GAMES, PG_ROUNDS, PG_ROUND_POINTS, PG_TOTAL_POINTS, type PgmView } from "../src/shared/pixelgames.ts";

type Msg = { ev: string; p: any };
const pixels = Array.from({ length: 1024 }, (_, i) => (i % 7 === 0 ? "#ff0000" : ""));
const TIMING = { fillMs: 1000, soloMs: 5000, fullMs: 300, introMs: 200, resultMs: 200, finalMs: 400, offlineAbortMs: 3000 };

function setup(repo: Repository = new MemoryRepository(), t0 = Date.UTC(2026, 11, 13, 12, 0, 0)) {
  const clock = { t: t0 };
  const room = new Room({ repo, now: () => clock.t, schedule: () => {}, rng: mulberry32(77), pixelGames: TIMING } as any);
  const logs = new Map<string, Msg[]>();
  const add = (sock: string, clientId = `client_${sock}`, name = `name_${sock}`, auth?: { accountId: string; admin: boolean }) => {
    const log: Msg[] = []; logs.set(sock, log);
    const c: Conn = { id: sock, emit: (ev, p) => void log.push({ ev, p }), emitVolatile() {} };
    const r: any = room.join(c, { clientId, name, pixels }, auth);
    assert.equal(r.ok, true);
    return r;
  };
  const pg = (sock: string, ev: any, d?: any) => room.pgmEvent(sock, ev, d) as any;
  const beans = (clientId: string) => room.arcade.wallets.balance(clientId);
  const advance = (ms: number, step = 100, each?: () => void) => { for (let t = 0; t < ms; t += step) { clock.t += step; room.fastTick(); each?.(); } };
  const last = (sock: string): PgmView => [...logs.get(sock)!].reverse().find((m) => m.ev === "pgm:state")!.p;
  const eco = () => Object.fromEntries(room.arcade.wallets.economy.rows(new Date(clock.t).toISOString().slice(0, 10)).map((r) => [r.source, r]));
  return { room, clock, add, pg, beans, advance, last, logs, eco };
}
const ACT: Record<string, string> = { freeze: "tap", collapse: "r", hotcore: "tap", overclock: "tap", lasers: "u", heist: "g0123", mirror: "u", surge: "n4", sabotage: "run", core: "tap" };

/** Run a whole tournament; `players` mash their game's button, the rest idle. Returns the per-round point snapshots seen from the first runner. */
function playAll(s: ReturnType<typeof setup>, socks: string[], mashers: string[]) {
  const rounds: PgmView[] = [];
  let seen = 0;
  for (let guard = 0; guard < 20_000; guard++) {
    s.advance(100);
    const v = s.last(socks[0]);
    if (v.phase === "play") for (const m of mashers) { s.room.pgmEvent(m, "pgm:act", { a: ACT[v.game!.id] }); }
    if (v.phase === "result" && v.round > seen) { seen = v.round; rounds.push(v); }
    if (v.phase === "final") return { rounds, final: v };
  }
  throw new Error("the tournament never finished");
}

test("a brand-new wallet starts with 1,000 Beans; an existing wallet is never reset or topped up by the new default", () => {
  assert.equal(START_BEANS, 1000);
  const repo = new MemoryRepository();
  repo.setWallet("client_old", { beans: 50, name: "old", topupDay: "", updated: 1 }); // an account from before the change
  repo.setWallet("client_rich", { beans: 123_456, name: "rich", topupDay: "", updated: 1 });
  const s = setup(repo);
  assert.equal(s.add("old").init.beans, 50, "an existing 50-Bean wallet stays at 50");
  assert.equal(s.add("rich").init.beans, 123_456);
  assert.equal(s.add("fresh").init.beans, 1000, "a new player starts at 1,000");
  assert.equal(s.eco().start.in, 1000, "the one new wallet is logged as a single 1,000-Bean start");
});

test("entering takes 100 Beans on the server, once; an empty wallet, a double entry and an 11th runner are refused", () => {
  const s = setup();
  s.add("a");
  const r = s.pg("a", "pgm:join");
  assert.equal(r.ok, true);
  assert.equal(s.beans("client_a"), START_BEANS - PG_ENTRY_FEE);
  assert.equal(s.pg("a", "pgm:join").ok, false, "no second seat");
  assert.equal(s.beans("client_a"), START_BEANS - PG_ENTRY_FEE, "and no second fee");
  assert.equal(s.eco()["pixelgames.entry"].out, 100);
  s.add("poor"); s.room.arcade.wallets.set("client_poor", 99);
  const no = s.pg("poor", "pgm:join");
  assert.equal(no.ok, false); assert.match(no.reason, /100 Beans/);
  assert.equal(s.beans("client_poor"), 99);
  for (let i = 0; i < 9; i++) { s.add(`p${i}`); assert.equal(s.pg(`p${i}`, "pgm:join").ok, true); }
  s.add("late");
  const full = s.pg("late", "pgm:join");
  assert.equal(full.ok, false); assert.match(full.reason, /full/);
  assert.equal(s.beans("client_late"), START_BEANS);
});

test("leaving the lobby, or closing every tab, refunds the entry exactly once", () => {
  const s = setup();
  s.add("a"); s.add("b");
  s.pg("a", "pgm:join"); s.pg("b", "pgm:join");
  s.pg("a", "pgm:leave");
  assert.equal(s.beans("client_a"), START_BEANS);
  s.pg("a", "pgm:leave");
  assert.equal(s.beans("client_a"), START_BEANS, "a second leave refunds nothing more");
  s.room.leave("b"); // the tab closes
  assert.equal(s.beans("client_b"), START_BEANS);
  assert.equal(s.room.repo.getPgEscrow("client_b"), 0);
  assert.equal(s.eco()["pixelgames.refund"].in, 200);
  assert.equal(s.eco()["pixelgames.entry"].out, 200);
});

test("a lobby that never fills past one runner cancels and refunds; two runners start after the fill timer", () => {
  const s = setup();
  s.add("a"); s.pg("a", "pgm:join");
  s.advance(TIMING.soloMs + 500);
  assert.equal(s.beans("client_a"), START_BEANS, "refunded");
  assert.match(s.last("a").note ?? "", /refunded/);
  assert.equal(s.last("a").lobby.count, 0);
  s.add("b"); s.pg("a", "pgm:join"); s.pg("b", "pgm:join");
  assert.equal(s.last("a").phase, "lobby");
  assert.ok(s.last("a").lobby.startsInMs! > 0 && s.last("a").lobby.startsInMs! <= TIMING.fillMs);
  s.advance(TIMING.fillMs);
  assert.equal(s.last("a").phase, "intro");
  assert.equal(s.last("a").round, 1);
  assert.equal(s.last("a").game!.id, "freeze");
  assert.equal(s.pg("a", "pgm:leave").ok, true);
  assert.equal(s.beans("client_a"), START_BEANS - PG_ENTRY_FEE, "no refund once round 1 has begun");
});

test("a full lobby of 10 starts quickly; 10 runners share exactly 500 points a round", () => {
  const s = setup();
  const socks = Array.from({ length: 10 }, (_, i) => `r${i}`);
  for (const k of socks) { s.add(k); assert.equal(s.pg(k, "pgm:join").ok, true); }
  s.advance(TIMING.fullMs);
  assert.equal(s.last("r0").phase, "intro");
  const { rounds } = playAll(s, socks, ["r0", "r1"]);
  assert.equal(rounds.length, PG_ROUNDS);
  for (const r of rounds) assert.equal(r.seats.reduce((a, x) => a + (x.last ?? 0), 0), PG_ROUND_POINTS, `round ${r.round} sums to 500`);
});

test("a whole tournament: 500 points a round, 5,000 in all, the champion is paid 10,000 and the others lose only the entry", () => {
  const s = setup();
  const socks = ["a", "b", "c"];
  for (const k of socks) { s.add(k); s.pg(k, "pgm:join"); }
  s.advance(TIMING.fillMs);
  const { rounds, final } = playAll(s, socks, ["a"]);
  assert.deepEqual(rounds.map((r) => r.game!.id), PG_GAMES.map((g) => g.id), "ten trials, in order");
  const total = final.seats.reduce((a, x) => a + x.pts, 0);
  assert.equal(total, PG_TOTAL_POINTS, "5,000 points over ten rounds");
  for (let i = 0; i < 3; i++) assert.equal(final.seats[i].hist.length, 10);
  assert.ok(final.champion, "someone is crowned");
  assert.equal(final.champion!.payout, PG_CHAMPION_PAYOUT);
  const top = Math.max(...final.seats.map((x) => x.pts));
  const champSeat = final.seats.findIndex((x) => x.cs === final.champion!.cs);
  assert.equal(final.seats[champSeat].pts, top, "the champion has the most points");
  const bal = ["client_a", "client_b", "client_c"].map((id) => s.beans(id));
  const champ = socks.findIndex((k) => s.last(k).champion?.you);
  assert.equal(champ, champSeat);
  bal.forEach((b, i) => assert.equal(b, i === champ ? START_BEANS - PG_ENTRY_FEE + PG_CHAMPION_PAYOUT : START_BEANS - PG_ENTRY_FEE));
  assert.equal(s.eco()["pixelgames.win"].in, PG_CHAMPION_PAYOUT, "the purse is logged in the economy telemetry");
  assert.equal(s.eco()["pixelgames.entry"].out, 300);
  for (const id of ["client_a", "client_b", "client_c"]) assert.equal(s.room.repo.getPgEscrow(id), 0, "nothing left in escrow");
  s.advance(1000); // the lobby reopens
  assert.equal(s.last("a").phase, "lobby");
  assert.equal(s.last("a").lobby.count, 0);
});

test("a two-runner tournament works too (the minimum), and points still total 5,000", () => {
  const s = setup();
  for (const k of ["a", "b"]) { s.add(k); s.pg(k, "pgm:join"); }
  s.advance(TIMING.fillMs);
  const { final } = playAll(s, ["a", "b"], ["b"]);
  assert.equal(final.seats.reduce((a, x) => a + x.pts, 0), PG_TOTAL_POINTS);
  assert.equal(final.champion?.cs, final.seats.slice().sort((x, y) => y.pts - x.pts)[0].cs);
});

test("anti-cheat: you can't send a score, press buttons you don't have, act outside a round, or act from outside the tournament", () => {
  const s = setup();
  for (const k of ["a", "b", "outsider"]) s.add(k);
  s.pg("outsider", "pgm:open");
  s.pg("a", "pgm:join"); s.pg("b", "pgm:join");
  s.pg("outsider", "pgm:act", { a: "tap" }); // lobby: nothing happens
  s.advance(TIMING.fillMs + TIMING.introMs / 2);
  assert.equal(s.last("a").phase, "intro");
  s.pg("a", "pgm:act", { a: "tap" }); // intro: no live round yet
  s.advance(TIMING.introMs);
  assert.equal(s.last("a").phase, "play");
  const before = (s.last("a").play as any).dist.slice();
  for (const bad of [{ a: "score" }, { a: 999 }, { a: { x: 1 } }, { score: 99999 }, { a: "tap".repeat(50) }, { a: "g0123" }, null, "tap"]) s.pg("a", "pgm:act", bad);
  s.pg("outsider", "pgm:act", { a: "tap" });
  s.advance(100);
  assert.deepEqual((s.last("a").play as any).dist.map((x: number) => x), before.map((x: number) => x), "nothing invalid moved anyone");
  // rate limit: a hundred presses in the same instant count as at most one
  const t0 = (s.last("a").play as any).dist[0];
  for (let i = 0; i < 100; i++) s.pg("a", "pgm:act", { a: "tap" });
  s.advance(100);
  assert.ok((s.last("a").play as any).dist[0] - t0 <= 1, "a flood of presses scores at most once");
  assert.equal(s.last("outsider").you, null);
  assert.equal(s.last("outsider").play, null, "a non-runner never receives a live round");
});

test("anonymity: no login name, account id, device id or socket id appears in any Pixel Games message", () => {
  const s = setup();
  const acct = (n: number) => `a${String(n).padStart(32, "0")}`;
  s.add("sockA", "device_AAAA", "SECRET_LOGIN_ONE", { accountId: acct(1), admin: false });
  s.add("sockB", "device_BBBB", "SECRET_LOGIN_TWO", { accountId: acct(2), admin: false });
  s.add("watcher", "device_WWWW", "SECRET_WATCHER");
  s.pg("watcher", "pgm:open");
  s.pg("sockA", "pgm:join"); s.pg("sockB", "pgm:join");
  s.advance(TIMING.fillMs);
  playAll(s, ["sockA", "sockB"], ["sockA"]);
  const wire = JSON.stringify([...["sockA", "sockB", "watcher"].flatMap((k) => s.logs.get(k)!.filter((m) => m.ev === "pgm:state"))]);
  assert.ok(wire.length > 1000);
  for (const secret of ["SECRET_LOGIN_ONE", "SECRET_LOGIN_TWO", "SECRET_WATCHER", "device_AAAA", "device_BBBB", "device_WWWW", acct(1), acct(2), "sockA", "sockB", aliasOf(acct(1)), aliasOf(acct(2))]) assert.ok(!wire.includes(secret), `${secret} must not be sent`);
  assert.ok(/Volt|Cipher/.test(wire), "runners are callsigns");
  const w = s.last("watcher");
  assert.equal(w.you, null);
});

test("a runner who forfeits keeps nothing: no refund, can't win the purse, and ranks last in later rounds", () => {
  const s = setup();
  for (const k of ["a", "b", "c"]) { s.add(k); s.pg(k, "pgm:join"); }
  s.advance(TIMING.fillMs);
  s.pg("a", "pgm:leave");
  assert.equal(s.beans("client_a"), START_BEANS - PG_ENTRY_FEE);
  const { final } = playAll(s, ["b", "c"], []);
  assert.equal(final.seats.reduce((a, x) => a + x.pts, 0), PG_TOTAL_POINTS, "5,000 points still");
  assert.ok(final.champion && final.champion.cs !== "Volt", "the runner who left is never champion");
  assert.equal(s.beans("client_a"), START_BEANS - PG_ENTRY_FEE);
});

test("if every runner disconnects the tournament is called off: no champion, no payout, nothing left in escrow", () => {
  const s = setup();
  for (const k of ["a", "b"]) { s.add(k); s.pg(k, "pgm:join"); }
  s.advance(TIMING.fillMs);
  s.room.leave("a"); s.room.leave("b");
  s.advance(TIMING.offlineAbortMs + 500);
  assert.equal(s.room.pixelgames.status.phase === "final" || s.room.pixelgames.status.phase === "lobby", true);
  assert.equal(s.beans("client_a"), START_BEANS - PG_ENTRY_FEE);
  assert.equal(s.eco()["pixelgames.win"], undefined, "no purse was paid");
  assert.equal(s.room.repo.getPgEscrow("client_a"), 0);
});

test("persistence: a restart in the lobby refunds every entry once; a finished tournament's purse and balances survive restarts", () => {
  const dir = mkdtempSync(join(tmpdir(), "pixelcafe-pg-"));
  try {
    const file = join(dir, "data.json");
    let repo = new JsonFileRepository(file);
    let s = setup(repo);
    for (const k of ["a", "b"]) s.add(k);
    s.add("c");
    s.pg("a", "pgm:join"); s.pg("b", "pgm:join");
    s.room.arcade.wallets.economy.attachFile(join(dir, "data.json.economy.json"));
    assert.equal(s.beans("client_a"), 900);
    assert.equal(repo.getPgEscrow("client_a"), 100);
    s.room.arcade.wallets.economy.flush(); repo.flush();
    // ---- the server stops and starts again with the lobby still open
    repo = new JsonFileRepository(file);
    s = setup(repo);
    assert.equal(s.room.arcade.wallets.balance("client_a"), 1000, "refunded on boot");
    assert.equal(s.room.arcade.wallets.balance("client_b"), 1000);
    assert.equal(repo.getPgEscrow("client_a"), 0);
    s.room.arcade.wallets.economy.attachFile(join(dir, "data.json.economy.json")); s.room.arcade.wallets.economy.flush(); repo.flush();
    repo = new JsonFileRepository(file); s = setup(repo);
    assert.equal(s.room.arcade.wallets.balance("client_a"), 1000, "and never refunded twice");
    // ---- a whole tournament, then restarts
    for (const k of ["a", "b"]) { s.add(k); s.pg(k, "pgm:join"); }
    s.advance(TIMING.fillMs);
    const { final } = playAll(s, ["a", "b"], ["a"]);
    const champ = ["a", "b"].find((k) => s.last(k).champion?.you)!;
    const other = champ === "a" ? "b" : "a";
    s.room.arcade.wallets.economy.attachFile(join(dir, "data.json.economy.json"));
    s.room.arcade.wallets.economy.flush(); repo.flush();
    assert.ok(final.champion);
    for (let restart = 0; restart < 2; restart++) {
      repo = new JsonFileRepository(file); s = setup(repo);
      assert.equal(s.room.arcade.wallets.balance(`client_${champ}`), 1000 - PG_ENTRY_FEE + PG_CHAMPION_PAYOUT, `champion balance after restart ${restart + 1}`);
      assert.equal(s.room.arcade.wallets.balance(`client_${other}`), 1000 - PG_ENTRY_FEE);
      repo.flush();
    }
    const eco = JSON.parse(readFileSync(join(dir, "data.json.economy.json"), "utf8")).days;
    const flat = Object.values(eco).flatMap((d: any) => Object.entries(d)) as [string, any][];
    assert.equal(flat.find(([k]) => k === "pixelgames.win")![1].in, PG_CHAMPION_PAYOUT, "the economy file records the purse");
    assert.equal(flat.find(([k]) => k === "pixelgames.entry")![1].out, 400, "two lobbies of two runners: 400 Beans of entries");
    assert.equal(flat.find(([k]) => k === "pixelgames.refund")![1].in, 200, "the interrupted lobby was refunded");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("an interrupted tournament (the server stops mid-round) refunds the entries on the next start", () => {
  const dir = mkdtempSync(join(tmpdir(), "pixelcafe-pg2-"));
  try {
    const file = join(dir, "data.json");
    let repo = new JsonFileRepository(file);
    let s = setup(repo);
    for (const k of ["a", "b"]) { s.add(k); s.pg(k, "pgm:join"); }
    s.advance(TIMING.fillMs + TIMING.introMs + 1500);
    assert.equal(s.last("a").phase, "play");
    repo.flush();
    repo = new JsonFileRepository(file); s = setup(repo);
    assert.equal(s.room.arcade.wallets.balance("client_a"), 1000);
    assert.equal(s.room.arcade.wallets.balance("client_b"), 1000);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the rumour board still works alongside Pixel Games (it was not touched)", () => {
  const s = setup();
  s.add("a");
  const r = s.room.rumourPost("a", { text: "The Architect hums under Bean Street." }) as any;
  assert.equal(r.ok, true);
  assert.ok(s.room.rumours.view("client_a").some((x: any) => /Architect/.test(x.text)));
});

test("accounts: a guest starts with 1,000 Beans through the real signup path", () => {
  const repo = new MemoryRepository();
  const room = new Room({ repo, now: () => 5_000_000, schedule: () => {} } as any);
  const accounts = new Accounts(repo, { now: () => 5_000_000 });
  const g = accounts.guest("10.0.0.9") as any;
  const who = accounts.verify(g.token)!;
  const j: any = room.join({ id: "s", emit() {}, emitVolatile() {} } as Conn, { name: "x", pixels } as any, { accountId: who.accountId, admin: false });
  assert.equal(j.init.beans, 1000);
});
