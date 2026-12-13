/* eslint-disable @typescript-eslint/no-explicit-any */
// The Pixel Sportsbook's server side: Cafe Bean tickets on the four live fictional sports. Stakes are validated and
// taken once, odds are locked when the ticket is placed (and refused if they moved against you), markets close on
// time, tickets settle exactly once from the final box score, and a restart voids and refunds what was in play.
import test from "node:test";
import assert from "node:assert/strict";
import { Room, type Conn } from "./room.ts";
import { MemoryRepository, sanitizeData, type SbTicketRecord } from "./repository.ts";
import { STAIRS } from "../src/shared/floors.ts";
import { mulberry32 } from "../src/shared/arcade.ts";
import { SPORTS } from "../src/shared/sports.ts";
import { SB, legWon, payoutFor } from "../src/shared/sportsbook.ts";

function fake(id: string): Conn & { log: { event: string; payload: any }[] } {
  const log: { event: string; payload: any }[] = [];
  return { id, log, emit: (event, payload) => void log.push({ event, payload }), emitVolatile: (event, payload) => void log.push({ event, payload }) };
}
const pixels = Array.from({ length: 1024 }, (_, i) => (i % 7 === 0 ? "#ff0000" : ""));
const MATCH_MS = 60_000, BREAK_MS = 15_000;

// (wallets start at no more than SEED_MAX beans, whatever the browser claims)
function setup(repo = new MemoryRepository(), seed = 42) {
  const now = { t: Date.UTC(2026, 10, 25, 18, 0, 0) };
  const room = new Room({ startBeans: 50, now: () => now.t, schedule: () => {}, repo, rng: mulberry32(seed), sports: { matchMs: MATCH_MS, breakMs: BREAK_MS, mcRuns: 60, rng: mulberry32(seed * 7 + 1) } });
  const conns = new Map<string, ReturnType<typeof fake>>();
  const add = (id: string, beans = 2000) => { const c = fake(id); conns.set(id, c); assert.equal(room.join(c, { clientId: id, name: id, pixels, beans }).ok, true); };
  const up = (id: string) => {
    const p = room.players.get(id)!;
    p.state.x = STAIRS[1].spot.x; p.state.y = STAIRS[1].spot.y;
    assert.equal(room.goFloor(id, { floor: 2 }).ok, true);
  };
  const call = (id: string, ev: any, d?: any) => room.arcadeEvent(id, ev, d) as any;
  const beans = (id: string) => room.arcade.wallets.balance(id);
  /** Let the clock run: the server ticks every `step` ms. */
  const run = (ms: number, step = 1000) => { for (let t = 0; t < ms; t += step) { now.t += step; room.tick(); } };
  return { room, add, up, call, beans, now, run, conns, repo };
}
const sel = (view: any, sport: string, slot: "live" | "next", market: string, s: string) => {
  const m = view.board[sport][slot];
  const k = m.markets.find((x: any) => x.id === market);
  const o = k?.sels.find((x: any) => x.id === s);
  return { m: m.id, k: market, s, o: o?.odds as number };
};

test("sportsbook: four live sports with a match on air and the next on the schedule, priced markets and player props", () => {
  const { add, up, call } = setup();
  add("a"); up("a");
  const r = call("a", "sb:join", { sport: "soccer" });
  assert.equal(r.ok, true);
  const v = r.view;
  for (const sp of SPORTS) {
    assert.ok(v.board[sp].live && v.board[sp].next, sp);
    assert.notEqual(v.board[sp].live.id, v.board[sp].next.id);
    assert.ok(v.board[sp].next.kickoffAt > v.now, `${sp}: the next match is in the future`);
  }
  const next = v.board.soccer.next;
  assert.ok(next.open && next.markets.length >= 6, "pre-match markets are open");
  const ml = next.markets.find((k: any) => k.id === "ml");
  assert.deepEqual(ml.sels.map((s: any) => s.id), ["home", "draw", "away"], "soccer has a draw");
  const implied = ml.sels.reduce((n: number, s: any) => n + 1 / s.odds, 0);
  assert.ok(implied > 1 && implied < 1.25, `a small house margin (${implied.toFixed(3)})`);
  for (const k of next.markets) {
    if (k.line !== undefined && k.kind !== "spread") assert.equal(Math.abs(k.line % 1), 0.5, `${k.id}: half-point line, no pushes`);
    for (const s of k.sels) assert.ok(s.odds === 0 || (s.odds >= SB.MIN_ODDS && s.odds <= SB.MAX_ODDS), `${k.id}/${s.id}`);
  }
  assert.ok(next.markets.some((k: any) => k.kind === "anytime"), "anytime goalscorer props");
  assert.ok(Object.keys(v.form).length > 20, "player form for the cards");
  // other sports carry only scoreboards, no markets (small payloads)
  assert.equal(v.board.hockey.next.markets, undefined);
  const bb = call("a", "sb:join", { sport: "basketball" }).view;
  assert.deepEqual(bb.board.basketball.next.markets.find((k: any) => k.id === "ml").sels.map((s: any) => s.id), ["home", "away"]);
  assert.ok(bb.board.basketball.next.markets.some((k: any) => k.kind === "ou" && k.stat === "pts"), "player points props");
});

test("sportsbook: a single takes the stake once and locks the odds; bad slips are refused and cost nothing", () => {
  const { add, up, call, beans } = setup();
  add("a", 300); up("a");
  const v = call("a", "sb:join", { sport: "hockey" }).view;
  const leg = sel(v, "hockey", "next", "ml", "home");
  const start = beans("a");
  const bad = [
    { legs: [leg], stake: 0 }, { legs: [leg], stake: -3 }, { legs: [leg], stake: 10.5 }, { legs: [leg], stake: SB.MAX_STAKE + 1 }, { legs: [leg], stake: "10" },
    { legs: [], stake: 10 }, { legs: "x", stake: 10 }, { legs: [{ ...leg, o: "2" }], stake: 10 },
    { legs: [{ ...leg, k: "nope" }], stake: 10 }, { legs: [{ ...leg, s: "draw" }], stake: 10 }, { legs: [{ ...leg, m: "zzz" }], stake: 10 },
    { legs: [leg, leg], stake: 10, mode: "singles" },
    { legs: [leg, sel(v, "hockey", "next", "total", "over")], stake: 10, mode: "parlay" }, // two legs on one match
    { legs: Array.from({ length: SB.MAX_LEGS + 1 }, () => leg), stake: 10 },
    { legs: [leg], stake: 400 }, // more than the wallet
  ];
  for (const b of bad) assert.equal(call("a", "sb:bet", b).ok, false, JSON.stringify(b));
  assert.equal(beans("a"), start, "a refused slip costs nothing");
  const moved = call("a", "sb:bet", { legs: [{ ...leg, o: leg.o + 0.5 }], stake: 10 });
  assert.equal(moved.ok, false);
  assert.match(moved.reason, /odds moved/i);
  assert.ok(moved.view, "the refusal carries the fresh prices");
  const ok = call("a", "sb:bet", { legs: [leg], stake: 25 });
  assert.equal(ok.ok, true, ok.reason);
  assert.equal(beans("a"), start - 25);
  assert.equal(ok.tickets.length, 1);
  assert.equal(ok.tickets[0].odds, leg.o, "odds locked on the ticket");
  assert.equal(ok.tickets[0].potential, payoutFor(25, leg.o));
  assert.equal(ok.view.tickets[0].id, ok.tickets[0].id);
  // singles: one ticket per selection, the stake taken for each
  const v2 = call("a", "sb:join", { sport: "hockey" }).view;
  const two = call("a", "sb:bet", { legs: [sel(v2, "hockey", "next", "total", "over"), sel(v2, "hockey", "next", "spread", "away")], stake: 10, mode: "singles" });
  assert.equal(two.ok, true, two.reason);
  assert.equal(two.tickets.length, 2);
  assert.equal(beans("a"), start - 45);
});

test("sportsbook: a parlay multiplies its legs' locked odds and must win every leg", () => {
  const { add, up, call } = setup();
  add("a"); up("a");
  const v = call("a", "sb:join", { sport: "basketball" }).view;
  const legs = [sel(v, "basketball", "next", "ml", "home")];
  const v2 = call("a", "sb:join", { sport: "football" }).view;
  legs.push(sel(v2, "football", "next", "total", "under"));
  const r = call("a", "sb:bet", { legs, stake: 20, mode: "parlay" });
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.tickets.length, 1);
  assert.equal(r.tickets[0].odds, Math.floor(legs[0].o * legs[1].o * 100 + 1e-7) / 100);
  assert.equal(r.tickets[0].legs.length, 2);
});

test("sportsbook: markets close on time (pre-match at kick-off, live late in the game)", () => {
  const { add, up, call, run, now } = setup();
  add("a"); up("a");
  let v = call("a", "sb:join", { sport: "soccer" }).view;
  const pre = sel(v, "soccer", "next", "ml", "home");
  run(v.board.soccer.next.kickoffAt - now.t + 1000);
  v = call("a", "sb:join", { sport: "soccer" }).view;
  assert.equal(v.board.soccer.live.id, pre.m, "the next match kicked off");
  assert.equal(v.board.soccer.live.status, "live");
  // live betting is open early on (at the current price)
  const live = sel(v, "soccer", "live", "total", "over");
  if (live.o) assert.equal(call("a", "sb:bet", { legs: [live], stake: 5 }).ok, true);
  run(MATCH_MS * SB.LIVE_CLOSE + 2000);
  v = call("a", "sb:join", { sport: "soccer" }).view;
  assert.equal(v.board.soccer.live.open, false, "closed late in the game");
  assert.deepEqual(v.board.soccer.live.markets, []);
  const late = call("a", "sb:bet", { legs: [{ ...live, o: 1.01 }], stake: 5 });
  assert.equal(late.ok, false);
  assert.match(late.reason, /closed/i);
});

test("sportsbook: tickets settle exactly once when the match ends, winners paid at their locked odds", () => {
  const { add, up, call, beans, run, conns, room, repo } = setup();
  add("a", 5000); up("a");
  const v = call("a", "sb:join", { sport: "basketball" }).view;
  const next = v.board.basketball.next;
  const home = sel(v, "basketball", "next", "ml", "home"), away = sel(v, "basketball", "next", "ml", "away");
  const over = sel(v, "basketball", "next", "total", "over"), under = sel(v, "basketball", "next", "total", "under");
  const r = call("a", "sb:bet", { legs: [home, away, over, under], stake: 50, mode: "singles" });
  assert.equal(r.ok, true, r.reason);
  const afterStake = beans("a");
  // play the match out: kick-off, the whole game (and any overtime)
  let guard = 0;
  while (repo.listSbTickets().length && guard++ < 400) run(2000);
  assert.equal(repo.listSbTickets().length, 0, "everything settled");
  const m = room.arcade.sportsbook.league.find(next.id)!;
  assert.equal(m.status, "final");
  const hist = repo.listSbHistory().filter((t) => t.clientId === "a");
  assert.equal(hist.length, 4);
  const box = { score: m.sim.score, stats: m.sim.stats };
  let expected = 0;
  for (const t of hist) {
    const won = legWon(t.legs[0], box);
    assert.equal(t.status, won ? "won" : "lost");
    assert.equal(t.payout, won ? payoutFor(50, t.odds) : 0);
    expected += t.payout;
  }
  assert.equal(hist.filter((t) => t.status === "won").length, 2, "exactly one side of each two-way market wins");
  assert.equal(beans("a"), afterStake + expected, "paid once");
  // settling again changes nothing
  assert.deepEqual(room.arcade.sportsbook.settleAll(), []);
  run(5000);
  assert.equal(beans("a"), afterStake + expected);
  const settled = conns.get("a")!.log.filter((e) => e.event === "sb:settled");
  assert.equal(settled.length, 4, "the owner hears about each ticket once");
  const view = call("a", "sb:join", { sport: "basketball" }).view;
  assert.equal(view.tickets.length, 0);
  assert.equal(view.history.length, 4);
});

test("sportsbook: a restart voids the tickets that were in play and refunds each stake once", () => {
  const repo = new MemoryRepository();
  const first = setup(repo);
  first.add("a", 1000); first.up("a");
  const v = first.call("a", "sb:join", { sport: "hockey" }).view;
  const b0 = first.beans("a");
  assert.equal(first.call("a", "sb:bet", { legs: [sel(v, "hockey", "next", "ml", "away")], stake: 40 }).ok, true);
  assert.equal(first.beans("a"), b0 - 40);
  const second = setup(repo, 7); // a new server on the same data
  assert.equal(repo.listSbTickets().length, 0);
  const t = repo.listSbHistory()[0];
  assert.equal(t.status, "void");
  assert.equal(t.payout, 40);
  assert.equal(second.room.arcade.wallets.balance("a"), b0, "stake refunded");
  setup(repo, 9);
  assert.equal(second.room.arcade.wallets.balance("a"), b0, "and only once");
});

test("sportsbook: stored tickets are sanitised (a malformed file can never pay out)", () => {
  const good: SbTicketRecord = {
    id: "t1", clientId: "a", name: "a", stake: 10, odds: 2.5, placedAt: 1, status: "open", payout: 0, settledAt: 0, results: ["open"],
    legs: [{ matchId: "m", sport: "soccer", market: "ml", kind: "ml", sel: "home", odds: 2.5, label: "x", match: "A vs B" }],
  };
  const data = sanitizeData({
    sbTickets: [good, { ...good, id: "t2", stake: -5 }, { ...good, id: "t3", legs: [] }, { ...good, id: "t4", legs: [{ ...good.legs[0], kind: "bogus" }] }, { ...good, id: "t5", status: "paid" }, "junk"],
    sbHistory: [{ ...good, id: "h1", status: "won", payout: 25 }, { ...good, id: "h2" }],
  });
  assert.deepEqual(data.sbTickets.map((t) => t.id), ["t1"]);
  assert.deepEqual(data.sbHistory.map((t) => t.id), ["h1"], "an open ticket can't hide in the history");
});

test("sportsbook: the big screen's channel is shared by the floor, with a short cooldown, and Floor 2 gets the broadcast", () => {
  const { add, up, call, run, conns, now } = setup();
  add("a"); up("a"); add("b"); up("b"); add("c"); // c stays downstairs
  run(1500);
  const screens = (id: string) => conns.get(id)!.log.filter((e) => e.event === "sb:screen");
  assert.ok(screens("a").length > 0 && screens("b").length > 0, "floor 2 sees the screen");
  assert.equal(screens("c").length, 0, "floor 1 doesn't");
  const s = screens("a").at(-1)!.payload;
  assert.equal(s.channel, "basketball");
  assert.ok(s.match.home && s.match.away && typeof s.match.clock === "string");
  assert.equal(call("a", "sb:channel", { sport: "cricket" }).ok, false);
  assert.equal(call("a", "sb:channel", { sport: "hockey" }).ok, true);
  assert.equal(screens("b").at(-1)!.payload.channel, "hockey", "everyone's screen switches at once");
  assert.equal(call("b", "sb:channel", { sport: "soccer" }).ok, false, "cooldown");
  now.t += 3000;
  assert.equal(call("b", "sb:channel", { sport: "soccer" }).ok, true);
  assert.equal(call("c", "sb:join", { sport: "soccer" }).ok, false, "the sportsbook is upstairs");
});

test("sportsbook: pre-match prices hold still (a slip placed a while after you looked still goes through)", () => {
  const { add, up, call, run } = setup();
  add("a"); up("a");
  const v1 = call("a", "sb:join", { sport: "football" }).view;
  const leg = sel(v1, "football", "next", "spread", "home");
  run(8000);
  const v2 = call("a", "sb:join", { sport: "football" }).view;
  assert.deepEqual(v2.board.football.next.markets, v1.board.football.next.markets, "no re-pricing noise before kick-off");
  const r = call("a", "sb:bet", { legs: [leg], stake: 10 });
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.tickets[0].odds, leg.o);
});
