/* eslint-disable @typescript-eslint/no-explicit-any */
import test from "node:test";
import assert from "node:assert/strict";
import { Room, type Conn } from "./room.ts";
import { MemoryRepository } from "./repository.ts";
import { BOX_LOSE_BEANS, BOX_WIN_BEANS } from "./boxing.ts";
import { CORNERS } from "../src/game/boxingLayout.ts";
import { STAIRS } from "../src/shared/floors.ts";
import { BTN, COUNTDOWN_MS, OVER_MS } from "../src/shared/boxing.ts";

type Msg = { event: string; payload: any };
const fake = (id: string): Conn & { log: Msg[] } => { const log: Msg[] = []; return { id, log, emit: (event, payload) => void log.push({ event, payload }), emitVolatile: (event, payload) => void log.push({ event, payload }) }; };
const pixels = Array.from({ length: 1024 }, (_, i) => (i % 7 === 0 ? "#ff0000" : ""));
const got = (c: { log: Msg[] }, ev: string) => c.log.filter((m) => m.event === ev);

function setup() {
  const now = { t: Date.UTC(2026, 10, 24, 21, 0, 0) };
  const room = new Room({ now: () => now.t, schedule: () => {}, repo: new MemoryRepository(), rng: () => 0.5 });
  const conns = new Map<string, ReturnType<typeof fake>>();
  const p = (id: string) => room.players.get(id)!;
  const add = (id: string) => { const c = fake(id); conns.set(id, c); assert.equal(room.join(c, { clientId: id, name: id, pixels }).ok, true); return c; };
  const toRing = (id: string) => { p(id).state.x = STAIRS[p(id).floor].spot.x; p(id).state.y = STAIRS[p(id).floor].spot.y; assert.equal(room.goFloor(id, { floor: 8 }).ok, true); };
  const at = (id: string, side: 0 | 1) => { p(id).state.x = CORNERS[side].spot.x; p(id).state.y = CORNERS[side].spot.y; };
  const call = (id: string, ev: any, d?: any) => room.boxEvent(id, ev, d) as any;
  /** Advance the shared clock in 33 ms frames, ticking the fast loop. */
  const run = (ms: number) => { for (let t = 0; t < ms; t += 33) { now.t += 33; room.fastTick(); } };
  const bal = (id: string) => room.arcade.wallets.balance(id);
  return { room, add, p, toRing, at, call, run, bal, conns, now };
}

test("the boxing club is Floor 8: you arrive by its elevator, and joining the floor shows you the ring", () => {
  const s = setup(); const a = s.add("a"); s.toRing("a");
  assert.equal(s.p("a").floor, 8);
  const v = got(a, "box:state").at(-1)!.payload;
  assert.equal(v.mode, "empty");
});

test("corners: you have to be on the floor and standing at the corner; one at a time; two fighters start a countdown", () => {
  const s = setup(); s.add("a"); s.add("b"); s.add("c");
  assert.equal(s.call("a", "box:corner", { side: 0 }).ok, false, "not on Floor 8 yet");
  s.toRing("a"); s.toRing("b"); s.toRing("c");
  assert.equal(s.call("a", "box:corner", { side: 0 }).ok, false, "too far from the corner");
  assert.equal(s.call("a", "box:corner", { side: 2 }).ok, false, "no such corner");
  s.at("a", 0); assert.equal(s.call("a", "box:corner", { side: 0 }).ok, true);
  assert.equal(s.call("a", "box:corner", { side: 0 }).ok, false, "already in the ring");
  s.at("c", 0); assert.equal(s.call("c", "box:corner", { side: 0 }).ok, false, "taken");
  assert.equal(s.call("a", "box:state").view.mode, "waiting");
  s.at("b", 1); assert.equal(s.call("b", "box:corner", { side: 1 }).ok, true);
  assert.equal(s.call("c", "box:state").view.mode, "countdown", "spectators see it too");
  s.at("c", 1); assert.equal(s.call("c", "box:corner", { side: 1 }).ok, false, "a bout is on: cheer from ringside");
});

test("a bout: the countdown runs, the fighters punch with their buttons, everyone on the floor gets snapshots, and a KO pays the winner", () => {
  const s = setup(); const a = s.add("a"), b = s.add("b"), w = s.add("w"); s.toRing("a"); s.toRing("b"); s.toRing("w");
  const outsider = s.add("o"); // stays on Floor 1: never hears the fight
  s.at("a", 0); s.call("a", "box:corner", { side: 0 }); s.at("b", 1); s.call("b", "box:corner", { side: 1 });
  s.run(COUNTDOWN_MS + 200);
  assert.equal(s.call("w", "box:state").view.mode, "fight");
  const bean0 = s.bal("a"), loseBean0 = s.bal("b");
  // red walks up to blue and throws jabs until blue is down for the count and stays there
  s.call("a", "box:input", { bits: BTN.RIGHT }); s.run(1500);
  s.call("a", "box:input", { bits: BTN.JAB }); s.call("b", "box:input", { bits: 0 });
  let guard = 0;
  while (s.call("w", "box:state").view.mode === "fight" && guard++ < 4000) { s.run(100); s.call("a", "box:input", { bits: BTN.RIGHT | BTN.JAB | BTN.HEAVY }); }
  s.run(1000);
  const v = s.call("w", "box:state").view;
  assert.equal(v.mode, "over", JSON.stringify(v.fighters) + v.how);
  assert.equal(v.winner, 0);
  assert.ok(["KO", "TKO"].includes(v.how), String(v.how) + v.winner);
  assert.ok(got(w, "box:state").length > 50, "spectators get a stream of snapshots");
  assert.ok(got(w, "box:state").some((m) => m.payload.events.some((e: any) => e.k === "knockdown")));
  assert.equal(got(outsider, "box:state").length, 0);
  assert.equal(s.bal("a") - bean0, BOX_WIN_BEANS);
  assert.equal(s.bal("b") - loseBean0, BOX_LOSE_BEANS);
  assert.ok(got(w, "system").some((m) => /KO|TKO/.test(m.payload.text)), "the result is announced in chat");
  void a; void b;
  s.run(OVER_MS + 500);
  assert.equal(s.call("w", "box:state").view.mode, "empty", "the ring frees up after the banner");
});

test("leaving mid-fight forfeits (no beans), and leaving before it starts frees the corner", () => {
  const s = setup(); s.add("a"); s.add("b"); s.toRing("a"); s.toRing("b");
  s.at("a", 0); s.call("a", "box:corner", { side: 0 });
  s.call("a", "box:leave"); assert.equal(s.call("b", "box:state").view.mode, "empty");
  s.call("a", "box:corner", { side: 0 }); s.at("b", 1); s.call("b", "box:corner", { side: 1 });
  s.run(COUNTDOWN_MS + 12_000);
  const before = s.bal("b");
  s.call("a", "box:leave");
  const v = s.call("b", "box:state").view;
  assert.equal(v.mode, "over"); assert.equal(v.winner, 1); assert.equal(v.how, "forfeit");
  assert.equal(s.bal("b"), before, "a forfeit pays nothing");
});

test("riding the elevator away mid-bout is a forfeit too, and input from spectators is ignored", () => {
  const s = setup(); s.add("a"); s.add("b"); s.add("w"); s.toRing("a"); s.toRing("b"); s.toRing("w");
  s.at("a", 0); s.call("a", "box:corner", { side: 0 }); s.at("b", 1); s.call("b", "box:corner", { side: 1 });
  s.run(COUNTDOWN_MS + 500);
  s.call("w", "box:input", { bits: BTN.JAB });
  s.p("b").state.x = STAIRS[8].spot.x; s.p("b").state.y = STAIRS[8].spot.y;
  assert.equal(s.room.goFloor("b", { floor: 1 }).ok, true);
  assert.equal(s.call("w", "box:state").view.how, "forfeit");
  assert.equal(s.call("w", "box:state").view.winner, 0);
});

test("practice bots: a lone fighter calls one in, it fights back, and it pays no beans", () => {
  const s = setup(); s.add("a"); s.toRing("a"); s.at("a", 0);
  assert.equal(s.call("a", "box:corner", { side: 0, bot: "ultra" }).ok, false, "unknown difficulty");
  assert.equal(s.call("a", "box:corner", { side: 0 }).ok, true);
  assert.equal(s.call("a", "box:state").view.mode, "waiting");
  assert.equal(s.call("a", "box:corner", { side: 0, bot: "pro" }).ok, true, "call in the bot from your corner");
  const v = s.call("a", "box:state").view;
  assert.equal(v.mode, "countdown");
  assert.equal(v.names[1], "Pro Sparring Bot");
  const before = s.bal("a");
  s.run(COUNTDOWN_MS + 500);
  s.run(20_000); // stand still: the bot walks over and hits back
  const f = s.call("a", "box:state").view.fighters;
  assert.ok(f[0].hp < 100, "the bot landed punches on a passive fighter");
  s.call("a", "box:input", { bits: BTN.JAB });
  s.call("a", "box:leave");
  assert.equal(s.call("a", "box:state").view.mode, "over");
  assert.equal(s.bal("a"), before, "no beans against a bot");
  s.run(OVER_MS + 500);
  assert.equal(s.call("a", "box:state").view.mode, "empty", "the ring is free again");
});
