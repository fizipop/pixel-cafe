/* eslint-disable @typescript-eslint/no-explicit-any */
// The Party Games floor on the server: seating opens a lobby, NPC bots fill in for solo players, entry fees and the
// pot (all fictional Cafe Beans), free play, multiplayer sync, and leaving mid-game.
import test from "node:test";
import assert from "node:assert/strict";
import { Room, type Conn } from "./room.ts";
import { MemoryRepository } from "./repository.ts";
import { buildSeats } from "../src/game/layout.ts";
import { STAIRS } from "../src/shared/floors.ts";
import { mulberry32 } from "../src/shared/arcade.ts";
import { PARTY_INFO, potFor } from "../src/shared/party/common.ts";
import type { PartyView } from "../src/shared/protocol.ts";

type Msg = { event: string; payload: any };
function fake(id: string): Conn & { log: Msg[] } {
  const log: Msg[] = [];
  return { id, log, emit: (event, payload) => void log.push({ event, payload }), emitVolatile: (event, payload) => void log.push({ event, payload }) };
}
const pixels = Array.from({ length: 1024 }, (_, i) => (i % 7 === 0 ? "#ff0000" : ""));
const lastView = (c: { log: Msg[] }): PartyView | null => c.log.filter((m) => m.event === "pty:state").at(-1)?.payload ?? null;

function setup(seed = 3) {
  const now = { t: Date.UTC(2026, 10, 24, 15, 0, 0) };
  const room = new Room({ startBeans: 50, now: () => now.t, schedule: () => {}, repo: new MemoryRepository(), rng: mulberry32(seed) });
  const conns = new Map<string, ReturnType<typeof fake>>();
  const add = (id: string, name = id, beans = 500) => {
    const c = fake(id); conns.set(id, c);
    assert.equal(room.join(c, { clientId: `dev-${id}`, name, pixels, beans }).ok, true);
    return c;
  };
  const up = (id: string, floor = 4) => {
    const p = room.players.get(id)!;
    const here = p.floor;
    p.state.x = STAIRS[here].spot.x; p.state.y = STAIRS[here].spot.y;
    assert.equal(room.goFloor(id, { floor: floor as any }).ok, true);
  };
  const sit = (id: string, seatId: string) => {
    const s = buildSeats().find((x) => x.id === seatId)!;
    const p = room.players.get(id)!;
    p.state.x = s.exit.x; p.state.y = s.exit.y;
    return room.sit(id, { seatId });
  };
  const call = (id: string, ev: any, d?: any) => room.partyEvent(id, ev, d) as any;
  const beans = (id: string) => room.arcade.wallets.balance(`dev-${id}`);
  const tick = (ms: number, step = 100) => { for (let i = 0; i < ms / step; i++) { now.t += step; room.tick(); } };
  return { room, add, up, sit, call, beans, now, tick, conns };
}

test("floor 4 exists: the elevator goes there, and its table seats belong to it", () => {
  const { room, add, up, sit } = setup();
  add("a");
  assert.equal(sit("a", "f4-uno-1").ok, false, "not on Floor 4 yet");
  up("a", 4);
  assert.equal(room.players.get("a")!.floor, 4);
  assert.equal(sit("a", "f4-uno-1").ok, true);
  for (const kind of ["spell", "uno", "sketch", "trivia", "bomb"] as const) {
    assert.equal(buildSeats().filter((s) => s.id.startsWith(`f4-${kind}-`)).length, PARTY_INFO[kind].seats);
  }
});

test("sitting at a table opens a lobby: you are the host, NPC bots fill the table when you are solo", () => {
  const { add, up, sit, conns } = setup();
  add("a", "Ann"); up("a");
  sit("a", "f4-uno-2");
  const v = lastView(conns.get("a")!)!;
  assert.equal(v.kind, "uno");
  assert.equal(v.phase, "lobby");
  assert.equal(v.host, true);
  assert.equal(v.stake, 0, "free play is the default");
  assert.equal(v.botCount, 3, "solo: three NPCs ready to join");
  assert.deepEqual(v.roster.map((r) => r.bot), [false, true, true, true]);
  assert.ok(v.canStart);
  assert.equal(v.roster[0].name, "Ann");
});

test("solo vs bots, free play: it starts, nothing is charged, and it plays out to a result (every table)", () => {
  for (const kind of ["spell", "uno", "sketch", "trivia", "bomb"] as const) {
    const { add, up, sit, call, beans, tick, conns } = setup(5);
    add("a", "Ann", 100); up("a");
    sit("a", `f4-${kind}-1`);
    const r = call("a", "pty:start");
    assert.equal(r.ok, true, `${kind}: ${r.reason}`);
    const v = lastView(conns.get("a")!)!;
    assert.equal(v.phase, "play");
    assert.ok(v.game, "game view present");
    assert.equal(v.roster.length, 4);
    assert.equal(v.mySeat, 0);
    assert.equal(beans("a"), 100, "a free game moves no beans");
    // let the bots play; the human just idles (timeouts end their turns)
    tick(1_500_000, 250);
    const end = lastView(conns.get("a")!)!;
    assert.ok(end.phase === "over" || end.phase === "lobby", `${kind} finished (${end.phase})`);
    assert.equal(beans("a"), 100, "still no beans moved");
  }
});

test("entry fee and pot: humans pay, bots are covered by the house, the winner takes the pot minus the rake", () => {
  const { room, add, up, sit, call, beans, tick, conns } = setup();
  add("a", "Ann", 200); up("a");
  sit("a", "f4-trivia-1");
  assert.equal(call("a", "pty:cfg", { stake: 25 }).ok, true);
  assert.equal(lastView(conns.get("a")!)!.pot, potFor(25, 4));
  assert.equal(call("a", "pty:start").ok, true);
  assert.equal(beans("a"), 175, "entry fee taken once");
  const t = room.party.tables.get("trivia") as any;
  assert.equal(t.pot, 90);
  // make Ann the winner and finish: she is paid exactly once
  t.engine = { over: true, winners: () => [0], tick: () => false, view: () => ({ game: "trivia" }), act: () => null, takeOver: () => {} };
  tick(200);
  assert.equal(beans("a"), 175 + 90);
  const v = lastView(conns.get("a")!)!;
  assert.equal(v.phase, "over");
  assert.deepEqual(v.result, { winners: ["Ann"], pot: 90, mine: 90, won: true });
  tick(2000);
  assert.equal(beans("a"), 265, "never paid twice");
  // a bot winning pays nobody
  assert.equal(call("a", "pty:again").ok, true);
  assert.equal(beans("a"), 240);
  t.engine = { over: true, winners: () => [2], tick: () => false, view: () => ({ game: "trivia" }), act: () => null, takeOver: () => {} };
  tick(200);
  assert.equal(beans("a"), 240, "house keeps it");
  assert.equal(lastView(conns.get("a")!)!.result!.won, false);
});

test("a tie splits the pot between the human winners", () => {
  const { room, add, up, sit, call, beans, tick } = setup();
  add("a", "Ann", 100); add("b", "Bob", 100); up("a"); up("b");
  sit("a", "f4-bomb-1"); sit("b", "f4-bomb-2");
  call("a", "pty:cfg", { stake: 50, bots: 0 });
  assert.equal(call("a", "pty:start").ok, true);
  const t = room.party.tables.get("bomb") as any;
  assert.equal(t.pot, potFor(50, 2));
  t.engine = { over: true, winners: () => [0, 1], tick: () => false, view: () => ({ game: "bomb" }), act: () => null, takeOver: () => {} };
  tick(200);
  assert.equal(beans("a"), 50 + 45);
  assert.equal(beans("b"), 50 + 45);
});

test("can't afford the fee? it is refused clearly, nobody is charged, and a free game works for broke friends", () => {
  const { room, add, up, sit, call, beans } = setup();
  add("a", "Ann", 500); add("b", "Broke", 0); up("a"); up("b");
  room.arcade.wallets.debit("dev-b", beans("b")); // a brand new wallet starts with a few beans: spend them
  assert.equal(beans("b"), 0);
  const wa = beans("a"), wb = beans("b");
  sit("a", "f4-spell-1"); sit("b", "f4-spell-2");
  assert.equal(call("a", "pty:cfg", { stake: 50 }).ok, true);
  const r = call("a", "pty:start");
  assert.equal(r.ok, false);
  assert.match(r.reason, /Broke doesn't have 50/);
  assert.equal(beans("a"), wa); assert.equal(beans("b"), wb, "an all-or-nothing start: no partial charges");
  assert.equal(call("a", "pty:cfg", { stake: 0 }).ok, true);
  assert.equal(call("a", "pty:start").ok, true, "free play works for everyone");
  assert.equal(beans("a"), wa);
  assert.equal(beans("b"), wb);
});

test("multiplayer: only the host configures and starts; both players are synced and each sees only their own cards", () => {
  const { add, up, sit, call, conns } = setup();
  add("a", "Ann"); add("b", "Bob"); up("a"); up("b");
  sit("a", "f4-uno-1"); sit("b", "f4-uno-3");
  const va = lastView(conns.get("a")!)!, vb = lastView(conns.get("b")!)!;
  assert.equal(va.host, true); assert.equal(vb.host, false);
  assert.equal(va.botCount, 0, "two friends: no bots needed");
  assert.deepEqual(va.roster.map((r) => r.name), ["Ann", "Bob"]);
  assert.deepEqual(vb.roster.map((r) => r.mine), [false, true]);
  assert.equal(call("b", "pty:start").ok, false, "only the host starts");
  assert.equal(call("b", "pty:cfg", { stake: 10 }).ok, false);
  assert.equal(call("a", "pty:cfg", { stake: 7 }).ok, false, "only the offered fees");
  assert.equal(call("a", "pty:cfg", { bots: 9 }).ok, false);
  assert.equal(call("a", "pty:start").ok, true);
  const ga = lastView(conns.get("a")!)!.game as any, gb = lastView(conns.get("b")!)!.game as any;
  assert.equal(ga.hand.length, 7); assert.equal(gb.hand.length, 7);
  assert.notDeepEqual(ga.hand, gb.hand, "different hands");
  assert.equal(lastView(conns.get("a")!)!.mySeat, 0); assert.equal(lastView(conns.get("b")!)!.mySeat, 1);
  assert.deepEqual(ga.counts, gb.counts);
  assert.equal(ga.turn, gb.turn);
  // a move by whoever's turn it is reaches both
  const mover = ga.turn === 0 ? "a" : "b";
  const other = mover === "a" ? "b" : "a";
  assert.equal(call(other, "pty:act", { type: "draw" }).ok, false, "not your turn");
  const before = lastView(conns.get(other)!)!.game as any;
  assert.equal(call(mover, "pty:act", { type: "draw" }).ok, true);
  const after = lastView(conns.get(other)!)!.game as any;
  assert.notEqual(after.msg, before.msg, "the other player was told");
  // a third person sitting down mid-game only watches
  add("c", "Cy"); up("c"); sit("c", "f4-uno-2");
  const vc = lastView(conns.get("c")!)!;
  assert.equal(vc.phase, "play"); assert.equal(vc.mySeat, -1);
  assert.deepEqual((vc.game as any).hand, [], "spectators see no hands");
  assert.equal(call("c", "pty:act", { type: "draw" }).ok, false);
});

test("you can only use a table you are sitting at, on Floor 4", () => {
  const { room, add, up, sit, call } = setup();
  add("a");
  assert.equal(call("a", "pty:start").ok, false, "wrong floor");
  up("a");
  assert.equal(call("a", "pty:start").ok, false, "not seated");
  sit("a", "f4-lounge-a-1");
  assert.equal(call("a", "pty:start").ok, false, "the lounge couch is not a game table");
  room.stand("a");
  sit("a", "f4-bomb-1");
  assert.equal(call("a", "pty:bogus" as any).ok, false);
  assert.equal(call("a", "pty:start").ok, true);
});

test("leaving mid-game forfeits the entry and a bot takes the seat; the last human leaving resets the table", () => {
  const { room, add, up, sit, call, beans, tick, conns } = setup();
  add("a", "Ann", 100); add("b", "Bob", 100); up("a"); up("b");
  sit("a", "f4-trivia-1"); sit("b", "f4-trivia-2");
  call("a", "pty:cfg", { stake: 10 });
  call("a", "pty:start");
  assert.equal(beans("b"), 90);
  room.stand("b");
  assert.equal(lastView(conns.get("b")!), null, "the leaver's window gets null");
  assert.equal(beans("b"), 90, "no refund for walking out");
  const v = lastView(conns.get("a")!)!;
  assert.equal(v.phase, "play");
  assert.equal(v.roster[1].bot, true, "Bob's seat is now a bot");
  tick(300_000, 500);
  assert.equal(lastView(conns.get("a")!)!.phase === "play", false, "the game still ran to its end");
  // the only human walks out of a fresh game: the table resets
  const t = room.party.tables.get("trivia") as any;
  t.phase = "over"; call("a", "pty:again");
  assert.equal(t.phase, "play");
  room.stand("a");
  assert.equal(t.phase, "lobby");
  assert.equal(room.party.tables.get("trivia")!.members.size, 0);
});

test("pixel sketch syncs the canvas: strokes go to the other player, not back to the drawer, and a late joiner can fetch the picture", () => {
  const { room, add, up, sit, call, tick, conns } = setup(9);
  add("a", "Ann"); add("b", "Bob"); up("a"); up("b");
  sit("a", "f4-sketch-1"); sit("b", "f4-sketch-2");
  call("a", "pty:cfg", { bots: 0 });
  assert.equal(call("a", "pty:start").ok, true);
  const eng = (room.party.tables.get("sketch") as any).engine;
  const drawer: number = (eng.view(0, 0) as any).drawer;
  const [d, g] = drawer === 0 ? ["a", "b"] : ["b", "a"];
  assert.equal(call(d, "pty:act", { type: "pick", i: 0 }).ok, true);
  const stroke = { c: 2, w: 1, e: false, p: [5, 5, 40, 40, 80, 10] };
  const dBefore = conns.get(d)!.log.filter((m) => m.event === "pty:draw").length;
  assert.equal(call(d, "pty:act", { type: "stroke", stroke }).ok, true);
  tick(200);
  const drawMsgs = conns.get(g)!.log.filter((m) => m.event === "pty:draw");
  assert.ok(drawMsgs.length >= 1);
  const ops = drawMsgs.flatMap((m) => m.payload.ops);
  assert.ok(ops.some((o: any) => o.k === "stroke" && o.s.p.join() === stroke.p.join()), "the stroke arrived");
  assert.equal(conns.get(d)!.log.filter((m) => m.event === "pty:draw").length, dBefore, "the drawer is not sent their own strokes");
  assert.equal(call(g, "pty:act", { type: "stroke", stroke }).ok, false, "a guesser can't draw");
  const full = call(g, "pty:canvas");
  assert.equal(full.ok, true);
  assert.ok(full.ops.some((o: any) => o.k === "stroke"));
  assert.equal((lastView(conns.get(g)!)!.game as any).drawN, full.ops.length);
  // the guesser guesses the secret word, and scores
  const word = eng.word as string;
  assert.equal(call(g, "pty:act", { type: "guess", text: word }).ok, true);
  const gi = drawer === 0 ? 1 : 0;
  assert.ok((lastView(conns.get(g)!)!.game as any).scores[gi] > 0);
});
