/* eslint-disable @typescript-eslint/no-explicit-any */
// The Bowling Alley: the roll physics (aim, power, gutters, chain reactions), ten-pin scoring, the payout table (and that it is never a
// money machine), and the server: lane rental, one bowler per lane, validated rolls, Cafe Bean payouts, and everyone on Floor 2 kept in sync.
import test from "node:test";
import assert from "node:assert/strict";
import { Room, type Conn } from "./room.ts";
import { MemoryRepository } from "./repository.ts";
import { Bowling, type BowlHost } from "./bowling.ts";
import { Wallets } from "./wallet.ts";
import { mulberry32 } from "../src/shared/arcade.ts";
import { STAIRS } from "../src/shared/floors.ts";
import {
  ALL_PINS, BEST_POWER, GAME_BONUS, LANES, PINS, POCKET, REWARD, STAKE, callout, gameBonus, nextBall, popcount, rollBall, scoreGame, standing, type LaneView,
} from "../src/shared/bowling.ts";

// ------------------------------------------------------------------------------------------------ physics
test("the ten pins are laid out in the usual triangle, numbered head pin first", () => {
  assert.equal(PINS.length, 10);
  assert.deepEqual(PINS.map((p) => p.row), [0, 1, 1, 2, 2, 2, 3, 3, 3, 3]);
  assert.deepEqual([PINS[0].x, PINS[0].y], [0, 0]);
  assert.ok(Math.abs(PINS[1].x + PINS[2].x) < 1e-9, "symmetric");
  assert.ok(PINS[6].y > PINS[3].y && PINS[3].y > PINS[1].y && PINS[1].y > 0, "rows run away from the bowler");
  assert.equal(popcount(ALL_PINS), 10); assert.deepEqual(standing(0b101), [0, 2]);
});

test("rolls: deterministic for a seed, only ever knock down standing pins, and report them in order with fall times", () => {
  const a = rollBall(ALL_PINS, POCKET, BEST_POWER, mulberry32(3)), b = rollBall(ALL_PINS, POCKET, BEST_POWER, mulberry32(3));
  assert.deepEqual(a, b);
  const rng = mulberry32(8);
  for (let i = 0; i < 400; i++) {
    const mask = Math.floor(rng() * 1024);
    const r = rollBall(mask, (rng() - 0.5) * 1.6, rng(), rng);
    assert.equal(r.count, r.knocked.length); assert.equal(r.delays.length, r.knocked.length);
    assert.equal(new Set(r.knocked).size, r.knocked.length, "no pin falls twice");
    for (const id of r.knocked) assert.ok(mask & (1 << id), "only a standing pin can be knocked down");
    for (const d of r.delays) assert.ok(d >= 0 && d < 2000);
    if (r.gutter) assert.equal(r.count, 0);
  }
  assert.equal(rollBall(0, 0, 0.8, mulberry32(1)).count, 0, "nothing to hit");
});

test("rolls: aiming at the edge ends in the gutter, aiming at the pocket with a good throw is far better, and a feeble or wild throw is worse", () => {
  const mean = (aim: number, power: number, n = 3000) => { const rng = mulberry32(21); let t = 0, g = 0, s = 0; for (let i = 0; i < n; i++) { const r = rollBall(ALL_PINS, aim, power, rng); t += r.count; if (r.gutter) g++; if (r.count === 10) s++; } return { pins: t / n, gutters: g / n, strikes: s / n }; };
  const edge = mean(1, BEST_POWER), pocket = mean(POCKET, BEST_POWER), soft = mean(POCKET, 0.1), wild = mean(POCKET, 1), off = mean(-0.7, BEST_POWER);
  assert.ok(edge.gutters > 0.4, `aiming at the rail is mostly gutters (${edge.gutters.toFixed(2)})`);
  assert.ok(pocket.pins > 7 && pocket.pins > edge.pins + 3, `the pocket knocks down most pins (${pocket.pins.toFixed(2)})`);
  assert.ok(pocket.strikes > 0.2 && pocket.strikes < 0.7, `strikes are real but never automatic (${pocket.strikes.toFixed(2)})`);
  assert.ok(soft.pins < pocket.pins - 1.5, "a feeble throw loses steam");
  assert.ok(wild.pins < pocket.pins, "a wild full-power throw is less accurate than the right power");
  assert.ok(off.pins < pocket.pins, "the far left isn't the pocket");
  assert.ok(mean(POCKET, BEST_POWER).gutters < 0.1, "a good throw almost never goes in the gutter");
});

test("a spare leave: with only a few pins standing the ball can only knock those", () => {
  const mask = (1 << 6) | (1 << 9); // the 7 and the 10: the famous split
  for (let i = 0; i < 200; i++) { const r = rollBall(mask, (i % 21) / 10 - 1, 0.8, mulberry32(i)); assert.ok(r.count <= 2); for (const id of r.knocked) assert.ok(id === 6 || id === 9); }
});

// ------------------------------------------------------------------------------------------------ scoring
test("scoring: a perfect game is 300, all gutters is 0, all spares of 5 is 150, and a classic sample game adds up", () => {
  assert.equal(scoreGame(Array(12).fill(10)).total, 300);
  assert.equal(scoreGame(Array(12).fill(10)).done, true);
  assert.equal(scoreGame(Array(20).fill(0)).total, 0);
  assert.equal(scoreGame(Array(21).fill(5)).total, 150);
  const sample = [10, 7, 3, 9, 0, 10, 0, 8, 8, 2, 0, 6, 10, 10, 10, 8, 1];
  const g = scoreGame(sample);
  assert.deepEqual(g.frames.map((f) => f.cum), [20, 39, 48, 66, 74, 84, 90, 120, 148, 167]);
  assert.equal(g.total, 167); assert.equal(g.done, true);
  assert.equal(g.frames[0].mark, "X"); assert.equal(g.frames[1].mark, "/");
});

test("scoring: a frame waits for its bonus balls, and a game that isn't finished says so", () => {
  const g = scoreGame([10, 7]);
  assert.equal(g.frames[0].cum, null, "a strike isn't scored until two more balls are thrown");
  const g2 = scoreGame([10, 7, 2]);
  assert.equal(g2.frames[0].cum, 19); assert.equal(g2.frames[1].cum, 28); assert.equal(g2.done, false);
  assert.equal(scoreGame([]).done, false);
  assert.equal(scoreGame([3, 4]).total, 7);
});

test("what ball is next: strikes skip the second ball, the tenth frame earns its bonus balls", () => {
  assert.deepEqual(nextBall([]), { frame: 1, ball: 1, fresh: true, done: false });
  assert.deepEqual(nextBall([4]), { frame: 1, ball: 2, fresh: false, done: false });
  assert.deepEqual(nextBall([10]), { frame: 2, ball: 1, fresh: true, done: false });
  assert.deepEqual(nextBall([4, 5]), { frame: 2, ball: 1, fresh: true, done: false });
  const nine = [10, 10, 10, 10, 10, 10, 10, 10, 10];
  assert.deepEqual(nextBall(nine), { frame: 10, ball: 1, fresh: true, done: false });
  assert.deepEqual(nextBall([...nine, 10]), { frame: 10, ball: 2, fresh: true, done: false }, "a strike resets the rack for the bonus ball");
  assert.deepEqual(nextBall([...nine, 10, 10]), { frame: 10, ball: 3, fresh: true, done: false });
  assert.equal(nextBall([...nine, 10, 10, 10]).done, true);
  assert.deepEqual(nextBall([...nine, 7]), { frame: 10, ball: 2, fresh: false, done: false });
  assert.deepEqual(nextBall([...nine, 7, 3]), { frame: 10, ball: 3, fresh: true, done: false }, "a spare earns one more ball on a fresh rack");
  assert.equal(nextBall([...nine, 7, 2]).done, true, "an open tenth frame ends the game");
  assert.equal(callout({ strike: true, spare: false, gutter: false, count: 10, firstBall: true, leftStanding: 0 }), "STRIKE!");
  assert.equal(callout({ strike: false, spare: true, gutter: false, count: 3, firstBall: false, leftStanding: 0 }), "SPARE!");
  assert.match(callout({ strike: false, spare: false, gutter: true, count: 0, firstBall: true, leftStanding: 10 }), /Gutter/);
});

// ------------------------------------------------------------------------------------------------ the payout table
function playGame(rng: () => number, aim: number, power: number, jitterA = 0, jitterP = 0) {
  const rolls: number[] = []; let mask = ALL_PINS, reward = 0;
  for (let n = 0; n < 30; n++) {
    const st = nextBall(rolls); if (st.done) break;
    if (st.fresh) mask = ALL_PINS;
    const r = rollBall(mask, aim + jitterA * (rng() - 0.5) * 2, Math.max(0, Math.min(1, power + jitterP * (rng() - 0.5) * 2)), rng);
    for (const id of r.knocked) mask &= ~(1 << id);
    rolls.push(r.count);
    if (mask === 0) reward += st.fresh ? REWARD.strike : REWARD.spare;
  }
  const s = scoreGame(rolls); return { total: s.total, pay: reward + gameBonus(s.total) };
}

test("payouts: a perfect game pays 1,500, the bonus ladder only goes up, and the numbers are whole Cafe Beans", () => {
  assert.equal(gameBonus(300), 1_500); assert.equal(gameBonus(299), 300); assert.equal(gameBonus(250), 300); assert.equal(gameBonus(99), 0);
  for (let i = 1; i < GAME_BONUS.length; i++) { assert.ok(GAME_BONUS[i][0] < GAME_BONUS[i - 1][0]); assert.ok(GAME_BONUS[i][1] < GAME_BONUS[i - 1][1]); }
  for (const [s, b] of GAME_BONUS) assert.ok(Number.isInteger(s) && Number.isInteger(b) && b > 0);
  assert.ok(REWARD.strike > REWARD.spare && REWARD.spare > 0); assert.equal(STAKE, 50); assert.equal(LANES, 6);
  let last = 0; for (let s = 0; s <= 300; s++) { assert.ok(gameBonus(s) >= last); last = gameBonus(s); }
});

test("payouts: skill pays, but even a flawless thrower (the same perfect aim and power every time) averages less than the 50-bean lane rental", () => {
  for (const seed of [1, 2, 3]) {
    const rng = mulberry32(seed); let pay = 0, total = 0; const N = 3000;
    for (let i = 0; i < N; i++) { const g = playGame(rng, POCKET, BEST_POWER); pay += g.pay; total += g.total; }
    assert.ok(pay / N < STAKE, `seed ${seed}: perfect thrower averages ${(pay / N).toFixed(1)} < ${STAKE}`);
    assert.ok(total / N > 130, `and bowls a respectable game (${(total / N).toFixed(0)})`);
  }
  const rng = mulberry32(9); let human = 0, random = 0; const N = 3000;
  for (let i = 0; i < N; i++) { human += playGame(rng, POCKET, 0.7, 0.3, 0.25).pay; random += playGame(rng, 0, 0.5, 0.8, 0.5).pay; }
  assert.ok(random / N < human / N && human / N < STAKE, `a careless bowler loses the most (${(random / N).toFixed(1)} vs ${(human / N).toFixed(1)})`);
});

// ------------------------------------------------------------------------------------------------ the server
function unit(rolls: number[] = [], balance = 1000, roller?: typeof rollBall) {
  const bal = { v: balance }, t = { now: 1_000_000 }; const lanesLog: LaneView[][] = [], calls: any[] = [];
  const queue = [...rolls]; const fallback = mulberry32(77);
  const host: BowlHost = { lanes: (l) => lanesLog.push(l), callout: (c) => calls.push(c) };
  const wallets = { balance: () => bal.v, debit: (_i: string, n: number) => { if (!Number.isInteger(n) || n < 0 || bal.v < n) return false; bal.v -= n; return true; }, credit: (_i: string, n: number) => { bal.v += n; return bal.v; } } as unknown as Wallets;
  const g = new Bowling({ now: () => t.now, rng: () => (queue.length ? (queue.shift() as number) : fallback()), wallets, touch: () => {} }, host, roller);
  const who = (id: string, name = id) => ({ sockId: id, clientId: `c-${id}`, name });
  return { g, bal, t, lanesLog, calls, who };
}

test("lanes: renting costs the stake once, one bowler per lane, one lane per bowler, and a refusal costs nothing", () => {
  const u = unit(), a = u.who("a", "Ann"), b = u.who("b", "Bo");
  assert.equal((u.g.start(a, 9) as any).ok, false); assert.equal((u.g.start(a, -1) as any).ok, false); assert.equal((u.g.start(a, "2") as any).ok, false); assert.equal((u.g.start(a, 1.5) as any).ok, false);
  assert.equal(u.bal.v, 1000);
  const r = u.g.start(a, 2) as any;
  assert.equal(r.ok, true); assert.equal(u.bal.v, 1000 - STAKE); assert.equal(r.mine.lane, 2); assert.equal(r.stake, STAKE);
  assert.equal((u.g.start(a, 2) as any).ok, true, "asking for your own lane brings your game back"); assert.equal(u.bal.v, 1000 - STAKE, "...without charging again");
  assert.match((u.g.start(a, 3) as any).reason, /already bowling on lane 3/);
  assert.match((u.g.start(b, 2) as any).reason, /taken/);
  assert.equal(u.bal.v, 1000 - STAKE);
  const lanes = u.g.view(); assert.equal(lanes[2].bowler, "Ann"); assert.equal(lanes.filter((l) => l.bowler).length, 1);
  assert.equal((u.g.start(b, 0) as any).ok, true); assert.equal(u.g.view().filter((l) => l.bowler).length, 2);
  const poor = unit([], STAKE - 1);
  assert.equal((poor.g.start(poor.who("p"), 0) as any).ok, false); assert.equal(poor.bal.v, STAKE - 1); assert.equal(poor.g.view()[0].bowler, null);
});

test("rolling: bad input is refused, you need a lane, the result carries the whole replay, and aim and power are clamped", () => {
  const u = unit(), a = u.who("a");
  assert.match((u.g.roll(a, 0, 0.8) as any).reason, /Rent a lane/);
  u.g.start(a, 0);
  for (const [x, y] of [["0", 0.8], [0, "0.8"], [NaN, 0.8], [0, Infinity], [undefined, 0.5], [null, null]] as const) assert.equal((u.g.roll(a, x, y) as any).ok, false);
  const r = u.g.roll(a, 50, -9) as any;
  assert.equal(r.ok, true); assert.equal(r.aim, 1); assert.equal(r.power, 0);
  for (const k of ["roll", "text", "standing", "frames", "total", "next", "beans", "lane"]) assert.ok(k in r, k);
  assert.equal(r.roll.knocked.length, r.roll.count); assert.equal(popcount(r.standing), 10 - r.roll.count);
});

test("a whole game: every strike and spare pays, the final score pays its bonus, and the wallet moves by exactly what was reported", () => {
  for (const seed of [4, 5, 6, 7]) {
    const u = unit(), a = u.who("a"); (u.g as any).ctx.rng = mulberry32(seed);
    u.g.start(a, 1);
    let paid = 0, strikes = 0, spares = 0, last: any = null, n = 0;
    while (n++ < 30) {
      const r = u.g.roll(a, POCKET, BEST_POWER) as any;
      if (!r.ok) break;
      last = r; paid += r.reward + r.bonus; if (r.strike) strikes++; if (r.spare) spares++;
      assert.equal(r.reward, r.strike ? REWARD.strike : r.spare ? REWARD.spare : 0);
      assert.equal(r.beans, u.bal.v);
      if (r.next.done) break;
    }
    assert.ok(last.next.done, "a game ends after the tenth frame");
    assert.equal(u.bal.v, 1000 - STAKE + paid, `seed ${seed}: the wallet moved by exactly the reported payouts`);
    assert.equal(last.bonus, gameBonus(last.total));
    assert.equal(paid, strikes * REWARD.strike + spares * REWARD.spare + gameBonus(last.total));
    assert.match((u.g.roll(a, 0, 0.8) as any).reason, /game is over/, "no more balls once it is over");
    assert.ok(u.bal.v >= 0);
  }
});

test("a perfect game (scripted dice) pays strikes all the way and the 1,500 jackpot", () => {
  const allDown: typeof rollBall = (mask) => ({ x: 0.13, gutter: false, knocked: standing(mask), delays: standing(mask).map((_, i) => i * 60), count: popcount(mask) }); // a scripted ball that always clears the deck
  const u = unit([], 1000, allDown), a = u.who("a");
  u.g.start(a, 0);
  let r: any, n = 0, total = 0;
  while (n++ < 12) { r = u.g.roll(a, POCKET, BEST_POWER); total += r.reward + r.bonus; if (r.next.done) break; }
  assert.equal(r.total, 300); assert.equal(r.bonus, 1_500); assert.equal(n, 12);
  assert.equal(total, 12 * REWARD.strike + 1_500);
});

test("the alley is shared: every lane change and callout is broadcast, a lane frees up when you leave or finish, and idle lanes are given up", () => {
  const u = unit(), a = u.who("a", "Ann");
  u.g.start(a, 4);
  assert.equal(u.lanesLog.at(-1)![4].bowler, "Ann", "everyone sees who rented the lane");
  const r = u.g.roll(a, POCKET, BEST_POWER) as any;
  const v = u.lanesLog.at(-1)![4];
  assert.equal(v.seq, 1); assert.equal(v.standing, r.standing); assert.deepEqual(v.roll, { x: r.roll.x, gutter: r.roll.gutter, knocked: r.roll.knocked, delays: r.roll.delays }, "the roll is sent so others can watch it");
  assert.equal(v.frame, Math.min(10, r.next.frame)); assert.equal(v.total, r.total);
  u.g.leave("a");
  assert.equal(u.g.view()[4].bowler, null); assert.equal(u.lanesLog.at(-1)![4].bowler, null);
  assert.equal((u.g.start(u.who("b"), 4) as any).ok, true, "the lane is free for the next bowler");
  // a finished game keeps its scoreboard up for a moment, then frees the lane
  const allDown2: typeof rollBall = (mask) => ({ x: 0, gutter: false, knocked: standing(mask), delays: [], count: popcount(mask) });
  const f = unit([], 1000, allDown2), c = f.who("c");
  f.g.start(c, 0); for (let i = 0; i < 12; i++) f.g.roll(c, POCKET, BEST_POWER);
  assert.equal(f.g.view()[0].done, true); assert.ok(f.calls.some((x) => /300/.test(x.text)), "a 300 is announced to the whole alley");
  f.t.now += 5_000; f.g.tick(); assert.ok(f.g.view()[0].bowler, "still showing the final score");
  f.t.now += 10_000; f.g.tick(); assert.equal(f.g.view()[0].bowler, null);
  const idle = unit(), d = idle.who("d"); idle.g.start(d, 2); idle.t.now += 200_000; idle.g.tick(); assert.equal(idle.g.view()[2].bowler, null);
  const calls = unit([], 1000, allDown2); const e = calls.who("e"); calls.g.start(e, 0); calls.g.roll(e, POCKET, BEST_POWER);
  assert.deepEqual({ lane: calls.calls[0].lane, name: calls.calls[0].name, text: calls.calls[0].text, strike: calls.calls[0].strike }, { lane: 0, name: "e", text: "STRIKE!", strike: true });
});

// ------------------------------------------------------------------------------------------------ over the wire
function fake(id: string): Conn & { log: { event: string; payload: any }[] } { const log: { event: string; payload: any }[] = []; return { id, log, emit: (event, payload) => void log.push({ event, payload }), emitVolatile: () => {} }; }
const pixels = Array.from({ length: 1024 }, (_, i) => (i % 7 === 0 ? "#ff0000" : ""));
function setup() {
  const room = new Room({ startBeans: 50, now: () => Date.UTC(2026, 10, 24, 15, 0, 0), schedule: () => {}, repo: new MemoryRepository(), rng: mulberry32(12) });
  const conns = new Map<string, ReturnType<typeof fake>>();
  const add = (id: string) => { const c = fake(id); conns.set(id, c); assert.equal(room.join(c, { clientId: id, name: id.toUpperCase(), pixels, beans: 500 }).ok, true); return c; };
  const up = (id: string) => { const p = room.players.get(id)!; p.state.x = STAIRS[1].spot.x; p.state.y = STAIRS[1].spot.y; assert.equal(room.goFloor(id, { floor: 2 }).ok, true); };
  const call = (id: string, ev: any, d?: any) => room.arcadeEvent(id, ev, d) as any;
  return { room, add, up, call, conns, beans: (id: string) => room.arcade.wallets.balance(id) };
}
const evs = (c: { log: { event: string; payload: any }[] }, ev: string) => c.log.filter((m) => m.event === ev).map((m) => m.payload);

test("over the wire: bowling needs Floor 2, takes the stake, and every player on the floor (and only them) sees the lanes change", () => {
  const s = setup(); const a = s.add("a"), b = s.add("b"), c = s.add("c");
  assert.match(s.call("a", "bowl:start", { lane: 0 }).reason, /stairs/, "not from Floor 1");
  s.up("a"); s.up("b");
  assert.ok(evs(a, "bowl:lanes").length >= 1, "arriving on the floor sends you the lanes");
  const start = s.call("a", "bowl:start", { lane: 3 });
  assert.equal(start.ok, true); assert.equal(s.beans("a"), 500 - STAKE);
  assert.equal(evs(b, "bowl:lanes").at(-1)[3].bowler, "A", "the other player sees lane 4 taken");
  assert.equal(evs(c, "bowl:lanes").length, 0, "but someone on Floor 1 is not told");
  assert.match(s.call("b", "bowl:start", { lane: 3 }).reason, /taken/);
  const r = s.call("a", "bowl:roll", { aim: POCKET, power: BEST_POWER });
  assert.equal(r.ok, true);
  assert.equal(evs(b, "bowl:lanes").at(-1)[3].seq, 1, "b watches a's ball");
  assert.deepEqual(evs(b, "bowl:lanes").at(-1)[3].roll.knocked, r.roll.knocked);
  const st = s.call("a", "bowl:state"); assert.equal(st.mine.lane, 3); assert.equal(st.lanes.length, LANES);
  assert.equal(s.call("a", "bowl:leave").ok, true);
  assert.equal(evs(b, "bowl:lanes").at(-1)[3].bowler, null);
  // leaving the floor gives the lane up (the stake is not refunded)
  assert.equal(s.call("b", "bowl:start", { lane: 0 }).ok, true);
  assert.equal(s.room.arcade.bowling.view()[0].bowler, "B");
  const p = s.room.players.get("b")!; p.state.x = STAIRS[2].spot.x; p.state.y = STAIRS[2].spot.y;
  assert.equal(s.room.goFloor("b", { floor: 1 }).ok, true);
  assert.equal(s.room.arcade.bowling.view()[0].bowler, null, "walking out forfeits the lane");
});
