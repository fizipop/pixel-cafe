/* eslint-disable @typescript-eslint/no-explicit-any */
// Pixel Mart, lobby toys, Golden Bean Rain, Happy Hour and the King of the Cafe, as the server rules them.
import test from "node:test";
import assert from "node:assert/strict";
import { Room, type Conn } from "./room.ts";
import { MemoryRepository } from "./repository.ts";
import { STAIRS } from "../src/shared/floors.ts";
import { TOPUP_BEANS, mulberry32 } from "../src/shared/arcade.ts";
import { MART, MART_CENTER, STACK_MAX, TOY_COOLDOWN_MS, EFFECTS, scratchPrize, type MartItem } from "../src/shared/mart.ts";
import { HAPPY, KING_MIN_GAIN, RAIN, rainTotal } from "../src/shared/flash.ts";

type Msg = { event: string; payload: any };
function fake(id: string): Conn & { log: Msg[] } {
  const log: Msg[] = [];
  return { id, log, emit: (event, payload) => void log.push({ event, payload }), emitVolatile: () => {} };
}
const pixels = Array.from({ length: 1024 }, (_, i) => (i % 7 === 0 ? "#ff0000" : ""));
const evs = (c: { log: Msg[] }, ev: string) => c.log.filter((m) => m.event === ev).map((m) => m.payload);

function setup(seed = 4) {
  const now = { t: Date.UTC(2026, 10, 24, 15, 0, 0) };
  const repo = new MemoryRepository();
  const room = new Room({ startBeans: 50, now: () => now.t, schedule: () => {}, repo, rng: mulberry32(seed) });
  const conns = new Map<string, ReturnType<typeof fake>>();
  const add = (id: string, beans = 1000) => {
    const c = fake(id); conns.set(id, c);
    assert.equal(room.join(c, { clientId: `dev-${id}`, name: id.toUpperCase(), pixels, beans }).ok, true);
    return c;
  };
  const at = (id: string, x: number, y: number) => { const p = room.players.get(id)!; p.state.x = x; p.state.y = y; };
  const atMart = (id: string) => { room.players.get(id)!.floor = 5; at(id, MART_CENTER.x, MART_CENTER.y); }; // Yes Frills & Beyond is Floor 5
  const call = (id: string, ev: any, d?: any) => room.martEvent(id, ev, d) as any;
  const beans = (id: string) => room.arcade.wallets.balance(`dev-${id}`);
  const fund = (id: string, n: number) => room.arcade.wallets.credit(`dev-${id}`, n);
  const tick = (ms: number, step = 250) => { for (let i = 0; i < ms / step; i++) { now.t += step; room.tick(); } };
  return { room, repo, add, at, atMart, call, beans, fund, tick, now, conns };
}

// ------------------------------------------------------------------------------------------------ the store
test("Yes Frills & Beyond: you must be in the store (Floor 5) with the beans; the price is taken exactly once", () => {
  const { room, add, at, atMart, call, beans, repo } = setup();
  add("a", 100);
  at("a", 100, 400);
  assert.match(call("a", "mart:buy", { item: "beast" }).reason, /Floor 4/, "you are on Floor 1: not in the store");
  atMart("a");
  const b0 = beans("a");
  const r = call("a", "mart:buy", { item: "beast", count: 2 });
  assert.equal(r.ok, true);
  assert.equal(r.cost, 60);
  assert.equal(beans("a"), b0 - 60);
  assert.equal(r.inv.beast, 2);
  assert.deepEqual(repo.getInventory("dev-a"), { beast: 2 }, "the backpack is saved");
  assert.equal(call("a", "mart:buy", { item: "beast", count: 9 }).ok, false, "over the stack limit");
  assert.equal(beans("a"), b0 - 60, "a refused buy costs nothing");
  assert.equal(call("a", "mart:buy", { item: "nope" }).ok, false);
  assert.equal(call("a", "mart:buy", { item: "beast", count: 0 }).ok, false);
  assert.equal(call("a", "mart:buy", { item: "beast", count: 1.5 }).ok, false);
  assert.equal(call("a", "mart:buy", { item: "beast", count: -3 }).ok, false);
  const broke = call("a", "mart:buy", { item: "bag", count: 9 });
  assert.equal(broke.ok, false);
  assert.match(broke.reason, /Not enough/);
  assert.ok(beans("a") >= 0);
  room.players.get("a")!.floor = 2;
  assert.match(call("a", "mart:buy", { item: "slushie" }).reason, /Floor 4/);
});

test("snacks: using one consumes it, starts its effect for everyone to see, and the effect ends on time", () => {
  const { room, add, atMart, call, tick, conns } = setup();
  add("a"); add("b"); atMart("a");
  assert.equal(call("a", "mart:use", { item: "beast" }).ok, false, "you can't use what you don't have");
  call("a", "mart:buy", { item: "beast", count: 2 });
  const u = call("a", "mart:use", { item: "beast" });
  assert.equal(u.ok, true);
  assert.equal(u.inv.beast, 1);
  assert.deepEqual(u.fx.map((f: any) => f.k), ["beast"]);
  assert.equal(u.fx[0].ms, EFFECTS.beast.ms);
  const seen = evs(conns.get("b")!, "player:fx").at(-1);
  assert.equal(seen.id, "a");
  assert.equal(seen.fx[0].k, "beast");
  assert.equal(room.players.get("a")!.state.fx![0].k, "beast", "newcomers are told too");
  // a second can refreshes the timer instead of stacking
  tick(30_000);
  call("a", "mart:use", { item: "beast" });
  assert.equal(room.mart.active("dev-a").length, 1);
  assert.ok(room.mart.active("dev-a")[0].ms > 59_000);
  call("a", "mart:buy", { item: "popstar" }); call("a", "mart:use", { item: "popstar" });
  assert.deepEqual(room.mart.active("dev-a").map((f) => f.k).sort(), ["beast", "popstar"]);
  tick(EFFECTS.beast.ms + 1000);
  assert.deepEqual(room.mart.active("dev-a"), []);
  assert.deepEqual(evs(conns.get("b")!, "player:fx").at(-1).fx, [], "everybody saw it end");
});

test("every snack in the catalogue has an effect with a trail, nothing is a wearable, and prices are real", () => {
  const foods: MartItem[] = ["beast", "popstar", "biscuit", "takis", "slushie", "honeybun", "cookieshake"];
  for (const k of foods) { assert.ok(EFFECTS[k as keyof typeof EFFECTS].trail); assert.ok(MART[k].price > 0 && Number.isInteger(MART[k].price)); }
  assert.equal(EFFECTS.beast.speed, 1.4); assert.equal(EFFECTS.popstar.speed, 1.3);
  assert.equal(EFFECTS.beast.ms, 60_000); assert.equal(EFFECTS.biscuit.popup, "SO GOOD");
  assert.equal(EFFECTS.takis.emote, "steam");
  assert.match(MART.beast.name, /Beast Mode/); assert.match(MART.biscuit.name, /Slopeyes/); assert.match(MART.slushie.name, /Brainfreeze/);
  assert.equal(JSON.stringify(MART).toLowerCase().includes("wear"), false);
});

test("lobby toys: one at a time, shown to the floor, and each is used up", () => {
  const { room, add, atMart, call, tick, conns } = setup();
  add("a"); add("b"); atMart("a"); atMart("b");
  for (const item of ["confetti", "airhorn", "snowball"]) call("a", "mart:buy", { item });
  assert.equal(call("a", "mart:use", { item: "confetti" }).ok, true);
  const toy = evs(conns.get("b")!, "toy").at(-1);
  assert.equal(toy.kind, "confetti"); assert.equal(toy.id, "a");
  assert.equal(call("a", "mart:use", { item: "airhorn" }).ok, false, "cooldown");
  assert.equal(room.mart.inventory("dev-a").airhorn, 1, "a refused toy is not used up");
  tick(TOY_COOLDOWN_MS + 100);
  assert.equal(call("a", "mart:use", { item: "snowball" }).ok, true);
  assert.equal(evs(conns.get("b")!, "toy").length, 2);
  // people on other floors do not see it
  room.players.get("b")!.floor = 2;
  tick(TOY_COOLDOWN_MS + 100);
  call("a", "mart:use", { item: "airhorn" });
  assert.equal(evs(conns.get("b")!, "toy").length, 2);
});

test("scratch-off: scratched at the register, rolled by the server, prize paid exactly once from the squares themselves", () => {
  const { room, add, atMart, call, beans, fund } = setup(9);
  add("a");
  fund("a", 6000);
  atMart("a");
  let wins = 0;
  for (let i = 0; i < 120; i++) {
    call("a", "mart:buy", { item: "scratch" });
    const before = beans("a");
    const r = call("a", "mart:use", { item: "scratch" });
    assert.equal(r.ok, true);
    assert.equal(r.card.cells.length, 6);
    assert.equal(r.card.prize, scratchPrize(r.card.cells), "the prize is what the squares show");
    assert.equal(beans("a"), before + r.card.prize);
    assert.equal(r.beans, beans("a"));
    if (r.card.prize) wins++;
  }
  assert.ok(wins > 5 && wins < 60, `a plausible number of winners (${wins})`);
  call("a", "mart:buy", { item: "scratch" });
  room.players.get("a")!.floor = 1;
  assert.match(call("a", "mart:use", { item: "scratch" }).reason, /register/);
  atMart("a");
  assert.equal(call("a", "mart:use", { item: "scratch" }).ok, true);
  assert.equal(call("a", "mart:use", { item: "scratch" }).ok, false, "no ticket left: no second scratch");
});

test("mystery bodega bag: snacks, toys or beans (never anything wearable); a full backpack refunds the overflow", () => {
  const { room, add, atMart, call, beans, fund } = setup(21);
  add("a");
  fund("a", 20_000);
  atMart("a");
  const kinds = new Set<string>();
  for (let i = 0; i < 80; i++) {
    call("a", "mart:buy", { item: "bag" });
    const before = beans("a");
    const inv0 = { ...room.mart.inventory("dev-a") };
    const r = call("a", "mart:use", { item: "bag" });
    assert.equal(r.ok, true);
    kinds.add(r.loot.kind);
    assert.ok(["snacks", "toys", "beans"].includes(r.loot.kind));
    assert.equal(beans("a"), before + r.loot.beans + r.refund);
    for (const [k, n] of Object.entries(r.inv)) assert.ok((n as number) <= STACK_MAX, k);
    void inv0;
  }
  assert.deepEqual([...kinds].sort(), ["beans", "snacks", "toys"]);
});

test("the wallet can never go negative or duplicate, whatever a hostile client does", () => {
  const { room, add, atMart, call, beans, now } = setup(33);
  add("a", 300);
  atMart("a");
  const start = beans("a");
  let spent = 0, won = 0;
  const rng = mulberry32(5);
  const items = ["beast", "popstar", "biscuit", "takis", "slushie", "honeybun", "cookieshake", "scratch", "confetti", "airhorn", "snowball", "bag", "bogus", 7, null];
  for (let i = 0; i < 600; i++) {
    now.t += 700;
    const item = items[Math.floor(rng() * items.length)];
    const before = beans("a");
    const act = rng();
    const r = act < 0.5 ? call("a", "mart:buy", { item, count: 1 + Math.floor(rng() * 12) }) : call("a", "mart:use", { item });
    assert.ok(beans("a") >= 0, "never negative");
    // (the wallet's once-a-day starter top-up is the only other way beans can appear, and only when you are nearly broke)
    const topup = (n: number) => { assert.ok(n === 0 || n === TOPUP_BEANS, `unexpected change ${n}`); return n; };
    if (act < 0.5 && r.ok) { spent += r.cost; won += topup(beans("a") - (before - r.cost)); }
    if (act >= 0.5 && !r.ok) won += topup(beans("a") - before);
    if (act >= 0.5 && r.ok) won += beans("a") - before;
    for (const n of Object.values(room.mart.inventory("dev-a"))) assert.ok(Number.isInteger(n) && n >= 0 && n <= STACK_MAX);
  }
  assert.equal(beans("a"), start - spent + won, "every bean is accounted for");
});

// ------------------------------------------------------------------------------------------------ golden bean rain
test("golden bean rain: manual trigger, a countdown, then beans on Floor 1 for 20 seconds", () => {
  const { room, add, call, tick, conns } = setup();
  add("a"); add("b");
  assert.equal(call("a", "flash:trigger", { kind: "rain" }).ok, true);
  assert.equal(evs(conns.get("b")!, "flash:rain")[0].phase, "countdown");
  assert.equal(evs(conns.get("b")!, "flash:rain")[0].ms, RAIN.countdownMs);
  assert.equal(call("b", "flash:trigger", { kind: "rain" }).ok, false, "cooldown / already raining");
  tick(RAIN.countdownMs + 500);
  const go = evs(conns.get("b")!, "flash:rain").find((e) => e.phase === "go");
  assert.ok(go);
  assert.equal(go.beans.length, RAIN.beans);
  assert.equal(go.beans.reduce((s: number, b: any) => s + b.v, 0), rainTotal());
  assert.equal(new Set(go.beans.map((b: any) => b.id)).size, RAIN.beans);
  assert.ok(go.beans.every((b: any) => b.x > 32 && b.x < 992 && b.y > 96 && b.y < 736), "all on the main floor");
  tick(RAIN.durationMs + 500);
  assert.equal(evs(conns.get("b")!, "flash:rain").at(-1).phase, "end");
  assert.equal(room.flash.snapshot().rain, null);
});

test("golden beans: you must be next to one on Floor 1, each is paid once, and the NPCs take some", () => {
  const { room, add, at, call, tick, conns, beans } = setup(2);
  add("a"); add("b");
  call("a", "flash:trigger", { kind: "rain" });
  assert.match(call("a", "bean:grab", { id: 0 }).reason, /No beans/, "not during the countdown");
  tick(RAIN.countdownMs + 300);
  const beansList = evs(conns.get("a")!, "flash:rain").find((e) => e.phase === "go").beans as { id: number; x: number; y: number; v: number }[];
  const b = beansList[0];
  at("a", b.x + 400, b.y); at("b", b.x + 5, b.y);
  assert.match(call("a", "bean:grab", { id: b.id }).reason, /Too far/);
  const before = beans("b");
  const r = call("b", "bean:grab", { id: b.id });
  assert.equal(r.ok, true);
  assert.equal(r.v, b.v);
  assert.equal(beans("b"), before + b.v);
  at("a", b.x, b.y);
  assert.match(call("a", "bean:grab", { id: b.id }).reason, /somebody got it|Too slow/, "taken beans can't be taken twice");
  assert.equal(beans("b"), before + b.v, "still paid once");
  assert.equal(evs(conns.get("a")!, "beans:taken")[0].id, b.id);
  assert.equal(call("a", "bean:grab", { id: 9999 }).ok, false);
  assert.equal(call("a", "bean:grab", { id: "x" }).ok, false);
  room.players.get("a")!.floor = 2;
  const other = beansList[1];
  at("a", other.x, other.y);
  assert.match(call("a", "bean:grab", { id: other.id }).reason, /Floor 1/);
  room.players.get("a")!.floor = 1;
  tick(RAIN.durationMs);
  const npcTakes = evs(conns.get("a")!, "beans:taken").filter((t) => String(t.by).startsWith("npc:"));
  assert.ok(npcTakes.length >= 1 && npcTakes.length <= RAIN.npcTakes, `NPCs scrambled for ${npcTakes.length}`);
  assert.ok(npcTakes.every((t) => t.v === 0), "NPCs earn nothing");
  assert.equal(call("a", "bean:grab", { id: other.id }).ok, false, "after the rain, nothing to grab");
});

test("the rain also comes by itself every 10-12 minutes", () => {
  const { add, tick, conns, now } = setup(6);
  add("a");
  const t0 = now.t;
  tick(9 * 60_000, 1000);
  assert.equal(evs(conns.get("a")!, "flash:rain").length, 0, "not before 10 minutes");
  tick(3.2 * 60_000, 1000);
  const first = evs(conns.get("a")!, "flash:rain").find((e) => e.phase === "countdown");
  assert.ok(first, "within 12 minutes");
  assert.ok(now.t - t0 <= 12.3 * 60_000);
});

// ------------------------------------------------------------------------------------------------ happy hour
test("happy hour: a 3-minute spotlight; it doubles your profit at that place and nowhere else", () => {
  const { room, add, call, tick, conns, beans } = setup(3);
  add("a", 5000);
  assert.equal(call("a", "flash:trigger", { kind: "happy", venue: "plinko" }).ok, true);
  const msg = evs(conns.get("a")!, "flash:happy")[0];
  assert.deepEqual(msg, { venue: "plinko", ms: HAPPY.durationMs });
  assert.equal(room.flash.bonus("plinko", 100), 100);
  assert.equal(room.flash.bonus("plinko", -50), 0, "no bonus on a loss");
  assert.equal(room.flash.bonus("party", 100), 0, "only the spotlight place");
  assert.equal(room.flash.bonus("plinko", 100_000), HAPPY.maxBonus, "capped");
  // really play plinko: every win tops up by its profit
  room.players.get("a")!.state.x = STAIRS[1].spot.x; room.players.get("a")!.state.y = STAIRS[1].spot.y;
  room.goFloor("a", { floor: 2 });
  let bonuses = 0;
  for (let i = 0; i < 60; i++) {
    const before = beans("a");
    const r = room.arcadeEvent("a", "plinko:batch", { bet: 10, gate: 1, count: 5 }) as any;
    const profit = r.totalWin - 50;
    const extra = profit > 0 ? Math.min(HAPPY.maxBonus, profit) : 0;
    assert.equal(r.bonus ?? 0, extra);
    assert.equal(beans("a"), before - 50 + r.totalWin + extra);
    bonuses += extra;
  }
  assert.ok(bonuses > 0);
  tick(HAPPY.durationMs + 1000);
  assert.equal(evs(conns.get("a")!, "flash:happy").at(-1), null, "it ends");
  assert.equal(room.flash.bonus("plinko", 100), 0);
});

// ------------------------------------------------------------------------------------------------ the crown
test("king of the cafe: whoever is furthest ahead wears it; overtaking moves it live; ties do not flip it; shopping is not a loss", () => {
  const { room, add, atMart, call, conns, beans } = setup(8);
  add("a", 500); add("b", 500);
  const kings = () => evs(conns.get("b")!, "flash:king");
  assert.equal(kings().length, 0, "nobody leads yet");
  const win = (id: string, n: number) => { room.arcade.wallets.credit(`dev-${id}`, n); room.arcade.pushWallet(`dev-${id}`); };
  win("a", KING_MIN_GAIN - 1);
  assert.equal(kings().length, 0, "a small gain is not enough");
  win("a", 1);
  assert.equal(kings().length, 1);
  assert.deepEqual({ sock: kings()[0].sock, name: kings()[0].name, prev: kings()[0].prev }, { sock: "a", name: "A", prev: null });
  win("b", KING_MIN_GAIN);
  assert.equal(kings().length, 1, "a tie does not take the crown");
  win("b", 10);
  assert.equal(kings().length, 2);
  assert.deepEqual({ sock: kings()[1].sock, prev: kings()[1].prev }, { sock: "b", prev: "A" }, "the new king, and who lost it");
  assert.equal(evs(conns.get("a")!, "flash:king").length, 2, "everyone is told");
  // spending at the Pixel Mart never costs you the crown
  atMart("b");
  const gainB = room.flash.gain("dev-b");
  call("b", "mart:buy", { item: "bag", count: 3 });
  assert.equal(room.flash.gain("dev-b"), gainB, "shopping is neutral");
  assert.equal(room.flash.king()!.sock, "b");
  // the king leaves: it passes on
  room.leave("b");
  assert.equal(evs(conns.get("a")!, "flash:king").at(-1).sock, "a");
  assert.ok(beans("a") >= 0);
});

test("a joining player gets a snapshot: backpack, effects, crown, happy hour and any rain in progress", () => {
  const { room, add, call, tick, atMart } = setup(12);
  add("a"); atMart("a");
  call("a", "mart:buy", { item: "slushie" });
  call("a", "flash:trigger", { kind: "happy", venue: "party" });
  tick(25_000, 500);
  call("a", "flash:trigger", { kind: "rain" });
  tick(RAIN.countdownMs + 500);
  const c = fake("late");
  const j = room.join(c, { clientId: "dev-late", name: "Late", pixels, beans: 10 }) as any;
  assert.equal(j.init.live.inv.slushie, undefined, "your backpack is yours");
  assert.equal(j.init.live.happy.venue, "party");
  assert.equal(j.init.live.rain.phase, "go");
  assert.equal(j.init.live.rain.beans.length, RAIN.beans);
  const back = fake("a2");
  const j2 = room.join(back, { clientId: "dev-a", name: "A", pixels, beans: 10 }) as any;
  assert.equal(j2.init.live.inv.slushie, 1, "your pack follows you to a new tab");
});
