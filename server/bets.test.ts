/* eslint-disable @typescript-eslint/no-explicit-any */
// Uncapped bets (up to what you can afford, safely, up to a trillion), and the /givebeans /setbeans /triggerflash test commands.
import test from "node:test";
import assert from "node:assert/strict";
import { Room, type Conn } from "./room.ts";
import { MemoryRepository, JsonFileRepository } from "./repository.ts";
import { BEANS_MAX, mulberry32 } from "../src/shared/arcade.ts";
import { STAIRS } from "../src/shared/floors.ts";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Msg = { event: string; payload: any };
const fake = (id: string): Conn & { log: Msg[] } => { const log: Msg[] = []; return { id, log, emit: (event, payload) => void log.push({ event, payload }), emitVolatile: () => {} }; };
const pixels = Array.from({ length: 1024 }, (_, i) => (i % 7 === 0 ? "#ff0000" : ""));
const sys = (c: { log: Msg[] }) => c.log.filter((m) => m.event === "system").map((m) => m.payload.text as string).filter((t) => t.startsWith("🧪")); // (the cafe's own "X entered" lines are not command replies)

function setup(opts: { devCommands?: boolean; repo?: any } = {}) {
  const now = { t: Date.UTC(2026, 10, 24, 15, 0, 0) };
  const room = new Room({ startBeans: 50, now: () => now.t, schedule: () => {}, repo: opts.repo ?? new MemoryRepository(), rng: mulberry32(7), devCommands: opts.devCommands });
  const conns = new Map<string, ReturnType<typeof fake>>();
  const add = (id: string, beans = 500) => { const c = fake(id); conns.set(id, c); room.join(c, { clientId: `dev-${id}`, name: id.toUpperCase(), pixels, beans }); return c; };
  const up = (id: string) => { const p = room.players.get(id)!; p.state.x = STAIRS[1].spot.x; p.state.y = STAIRS[1].spot.y; assert.equal(room.goFloor(id, { floor: 2 }).ok, true); };
  const call = (id: string, ev: any, d?: any) => room.arcadeEvent(id, ev, d) as any;
  const beans = (id: string) => room.arcade.wallets.balance(`dev-${id}`);
  return { room, add, up, call, beans, now, conns };
}

test("no 500 cap: a player can bet everything they have, in every solo game, and the server only checks the balance", () => {
  const games: [string, (b: number) => object][] = [
    ["slots:spin", (b) => ({ bet: b })], ["plinko:drop", (b) => ({ bet: b, gate: 1 })], ["wheel:spin", (b) => ({ bet: b, count: 1 })],
    ["huff:spin", (b) => ({ machine: "huff", bet: b })], ["mines:start", (b) => ({ bet: b, mines: 3 })], ["penguin:start", (b) => ({ bet: b, lane: "calm" })],
  ];
  // (a fresh room per attempt: mines and penguin keep a round open)
  const play = (ev: string, mk: (b: number) => object, balance: number, bet: number) => {
    const s = setup(); s.add("a"); s.up("a");
    s.room.arcade.wallets.set("dev-a", balance);
    return { r: s.call("a", ev, mk(bet)), s };
  };
  for (const [ev, mk] of games) {
    assert.equal(play(ev, mk, 100_000, 2500).r.ok, true, `${ev} accepts a 2500 bet`);
    assert.equal(play(ev, mk, 100_000, 100_000).r.ok, true, `${ev}: all-in`);
    const over = play(ev, mk, 99_999, 100_000);
    assert.equal(over.r.ok, false, `${ev}: one bean short is refused`);
    assert.equal(over.s.beans("a"), 99_999, "and costs nothing");
  }
  assert.equal(play("slots:spin", games[0][1], 50, 1).r.ok, true, "the minimum bet is 1 bean");
  assert.equal(play("slots:spin", games[0][1], 50, 0).r.ok, false);
});

test("huge bets are safe: wallets top out at a trillion, balances stay whole numbers and never go negative", () => {
  const s = setup();
  s.add("a"); s.up("a");
  const w = s.room.arcade.wallets;
  assert.equal(w.set("dev-a", BEANS_MAX), BEANS_MAX);
  assert.equal(w.credit("dev-a", BEANS_MAX), BEANS_MAX, "a wallet can't go past the ceiling");
  assert.equal(w.credit("dev-a", Number.MAX_SAFE_INTEGER), BEANS_MAX);
  assert.equal(w.set("dev-a", 1e30), BEANS_MAX);
  assert.equal(w.set("dev-a", -50), 0, "never negative");
  assert.equal(w.set("dev-a", Number.NaN), null);
  w.set("dev-a", BEANS_MAX);
  assert.equal(s.call("a", "slots:spin", { bet: BEANS_MAX + 1 }).ok, false, "a bet past the ceiling is refused outright");
  assert.equal(s.call("a", "slots:spin", { bet: 1e300 }).ok, false);
  assert.equal(s.call("a", "slots:spin", { bet: 2 ** 53 }).ok, false);
  for (let i = 0; i < 40; i++) {
    w.set("dev-a", BEANS_MAX);
    const kind = i % 4;
    const r = kind === 0 ? s.call("a", "slots:spin", { bet: BEANS_MAX }) : kind === 1 ? s.call("a", "plinko:batch", { bet: BEANS_MAX / 25, gate: 1, count: 25 }) : kind === 2 ? s.call("a", "wheel:spin", { bet: BEANS_MAX / 10, count: 10 }) : s.call("a", "huff:spin", { machine: "huffBonus", bet: BEANS_MAX });
    assert.equal(r.ok, true);
    const b = s.beans("a");
    assert.ok(Number.isSafeInteger(b) && b >= 0 && b <= BEANS_MAX, `balance ${b}`);
    assert.equal(r.beans, b, "the reply and the wallet agree");
  }
  // an all-in on a table game
  w.set("dev-a", 1_000_000_000);
  assert.equal(s.call("a", "crash:join").ok, true);
  assert.equal(s.call("a", "crash:bet", { amount: 1_000_000_000 }).ok, true);
  assert.equal(s.beans("a"), 0);
  assert.equal(s.call("a", "crash:bet", { amount: 1 }).ok, false, "nothing left to bet");
});

test("the roulette table has no cap either (only your balance), and a sportsbook stake can be any whole number you can afford", () => {
  const s = setup();
  s.add("a"); s.up("a");
  s.room.arcade.wallets.set("dev-a", 60_000);
  s.call("a", "roulette:join");
  const hold = (amount: number) => s.call("a", "roulette:bet", { kind: "red", amount });
  assert.equal(hold(20_000).ok, true);
  assert.equal(hold(20_000).ok, true, "past the old 1000-bean table limit");
  assert.equal(hold(20_001).ok, false, "but not past your balance");
  const sb = s.call("a", "sb:join", { sport: "basketball" });
  assert.equal(sb.ok, true);
  assert.equal(sb.view.limits.min, 1);
  assert.ok(sb.view.limits.max >= 1_000_000_000_000);
});

// ------------------------------------------------------------------------------------------------ the test commands
test("/givebeans adds beans, saves them, and confirms privately; /setbeans sets the exact balance", () => {
  const s = setup();
  const a = s.add("a"), b = s.add("b");
  const before = s.beans("a");
  assert.equal(s.room.chat("a", { text: "/givebeans 50000" }).ok, true);
  assert.equal(s.beans("a"), before + 50_000);
  assert.match(sys(a).at(-1)!, /\+50,000 Cafe Beans\. Balance: [\d,]+\./);
  assert.equal(sys(b).length, 0, "nobody else sees it");
  assert.equal(b.log.some((m) => m.event === "chat"), false, "and it is not chat");
  assert.equal(a.log.some((m) => m.event === "wallet" && m.payload.beans === before + 50_000), true, "the HUD balance was pushed");
  s.room.chat("a", { text: "/givebeans 2k" });
  assert.equal(s.beans("a"), before + 52_000);
  s.room.chat("a", { text: "/setbeans 7" });
  assert.equal(s.beans("a"), 7);
  assert.match(sys(a).at(-1)!, /Balance set to 7 Cafe Beans/);
  s.room.chat("a", { text: "/setbeans 0" });
  assert.equal(s.beans("a"), 0);
  s.room.chat("a", { text: "/givebeans 9999999999999999" });
  assert.equal(s.beans("a"), BEANS_MAX);
  assert.match(sys(a).at(-1)!, /capped/);
  assert.equal(s.beans("b"), 500, "other players are untouched");
  // commands skip the 1-message-per-second chat cooldown, so tests can chain them
  assert.equal(s.room.chat("a", { text: "/setbeans 5" }).ok, true);
  assert.equal(s.room.chat("a", { text: "/givebeans 5" }).ok, true);
  assert.equal(s.beans("a"), 10);
});

test("bad or unknown commands change nothing and say why", () => {
  const s = setup();
  const a = s.add("a");
  const b0 = s.beans("a");
  for (const t of ["/givebeans", "/givebeans abc", "/givebeans -5", "/givebeans 0", "/givebeans 1.5.2", "/setbeans", "/setbeans x", "/setbeans -1"]) {
    s.room.chat("a", { text: t });
    assert.match(sys(a).at(-1)!, /Usage: \/(givebeans|setbeans)/, t);
    assert.equal(s.beans("a"), b0, t);
  }
  s.room.chat("a", { text: "/nope" });
  assert.match(sys(a).at(-1)!, /Unknown command/);
  s.room.chat("a", { text: "/help" });
  assert.match(sys(a).at(-1)!, /givebeans.*setbeans.*triggerflash/);
  s.room.chat("a", { text: "hello /givebeans 5" });
  assert.equal(s.beans("a"), b0, "only a message that STARTS with / is a command");
});

test("/triggerflash starts a Golden Bean Rain (and a Happy Hour) on demand, even back to back", () => {
  const s = setup();
  const a = s.add("a");
  s.room.chat("a", { text: "/triggerflash" });
  const rain = a.log.filter((m) => m.event === "flash:rain").map((m) => m.payload);
  assert.equal(rain[0].phase, "countdown");
  assert.ok(a.log.some((m) => m.event === "flash:happy" && m.payload), "a Happy Hour started too");
  assert.match(sys(a).at(-1)!, /Flash events started/);
  s.room.chat("a", { text: "/triggerflash" });
  assert.match(sys(a).at(-1)!, /already going/, "a second rain isn't stacked on a running one");
  assert.equal(a.log.filter((m) => m.event === "flash:rain" && m.payload.phase === "countdown").length, 1);
});

test("test commands can be switched off for a real server (PIXEL_CAFE_DEV_COMMANDS=off)", () => {
  const s = setup({ devCommands: false });
  const a = s.add("a");
  const b0 = s.beans("a");
  s.room.chat("a", { text: "/givebeans 99999" });
  assert.equal(s.beans("a"), b0);
  assert.match(sys(a).at(-1)!, /turned off/);
});

test("a /givebeans balance is saved to the data file", () => {
  const dir = mkdtempSync(join(tmpdir(), "pixelcafe-"));
  try {
    const file = join(dir, "data.json");
    const s = setup({ repo: new JsonFileRepository(file) });
    s.add("a");
    s.room.chat("a", { text: "/setbeans 123456" });
    s.room.repo.flush();
    assert.equal(JSON.parse(readFileSync(file, "utf8")).wallets["dev-a"].beans, 123456);
    const again = setup({ repo: new JsonFileRepository(file) });
    again.add("a");
    assert.equal(again.beans("a"), 123456, "still there after a restart");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
