/* eslint-disable @typescript-eslint/no-explicit-any */
// Dr. Sketchy's vials: where they are sold, what they cost, the 80/20 adrenaline gamble, the 2x payout window, the countdowns,
// and that nothing ever takes a balance below zero.
import test from "node:test";
import assert from "node:assert/strict";
import { Room, type Conn } from "./room.ts";
import { MemoryRepository } from "./repository.ts";
import { Vials, type VialsHost } from "./vials.ts";
import { BEANS_MAX, mulberry32 } from "../src/shared/arcade.ts";
import { STAIRS } from "../src/shared/floors.ts";
import { ADRENALINE, ALLEY, CLEARABLE, GOOFY, MOVE, VIALS, VIAL_IDS, badTripLoss, inAlley } from "../src/shared/vials.ts";
import { readFileSync } from "node:fs";

type Msg = { event: string; payload: any };
const fake = (id: string): Conn & { log: Msg[] } => { const log: Msg[] = []; return { id, log, emit: (event, payload) => void log.push({ event, payload }), emitVolatile: () => {} }; };
const pixels = Array.from({ length: 1024 }, (_, i) => (i % 7 === 0 ? "#ff0000" : ""));
const evs = (c: { log: Msg[] }, ev: string) => c.log.filter((m) => m.event === ev).map((m) => m.payload);

// ------------------------------------------------------------------------------------------------ the class on its own (a scripted dice)
function unit(rolls: number[] = [], balance = 1000, inside = true) {
  const t = { now: 1_000_000 };
  const bal = { v: balance };
  const fxLog: any[] = [], endLog: any[] = [];
  let i = 0;
  const host: VialsHost = {
    now: () => t.now, rng: () => rolls[i++ % Math.max(1, rolls.length)] ?? 0.5,
    money: { balance: () => bal.v, debit: (_id, n) => { if (!Number.isInteger(n) || n < 0 || bal.v < n) return false; bal.v -= n; return true; }, credit: (_id, n) => { bal.v += n; return bal.v; } },
    pos: () => (inside ? { x: ALLEY.x + 40, y: ALLEY.y + 40, floor: 5, flip: false } : { x: 100, y: 100, floor: 5, flip: false }),
    fx: (_id, fx) => fxLog.push(fx), ended: (_id, k) => endLog.push(k), touch: () => {},
  };
  return { v: new Vials(host), t, bal, fxLog, endLog };
}

test("the catalogue: thirteen mystery bottles with real-world-inspired parody names, every price a whole number of Cafe Beans", () => {
  assert.equal(VIAL_IDS.length, 13);
  const names = VIAL_IDS.map((id) => VIALS[id].name);
  for (const n of ["Percs", "Xans", "Molly", "Shrooms", "Snow", "Special K", "Lean", "Tabs", "Addy", "DMT", "Salvia", "Peyote", "Speedball"]) assert.ok(names.includes(n), n);
  assert.equal(new Set(names).size, 13, "all different");
  assert.equal(VIALS.adrenaline.name, "Speedball");
  assert.equal(ADRENALINE.ms, 60_000); assert.equal(ADRENALINE.multiplier, 2);
  assert.equal(ADRENALINE.winChance, 0.2); assert.equal(ADRENALINE.badTripPct, 0.1);
  for (const id of VIAL_IDS) { const v = VIALS[id]; assert.ok(Number.isInteger(v.price) && v.price > 0, id); assert.ok(v.fx.length >= 1 && v.ms >= 45_000, id); assert.ok(v.mystery.length > 0); }
  assert.ok(!CLEARABLE.includes("double"), "a payout multiplier can't be cleared");
  for (const id of VIAL_IDS) for (const k of VIALS[id].fx) assert.ok(k === "double" || CLEARABLE.includes(k), k);
  // between them the bottles cover the whole chaos menu: screen, sound, movement, body and goofy popups
  const kinds = new Set(VIAL_IDS.flatMap((id) => VIALS[id].fx));
  for (const k of ["dizzy", "kaleido", "tilt", "mirage", "pixel", "muffle", "invert", "jitter", "slowmo", "giant", "tiny", "emotes", "double"]) assert.ok(kinds.has(k as any), `${k} is used by some bottle`);
  assert.ok(MOVE.jitterSpeed > 1 && MOVE.slowSpeed < 1 && MOVE.giantScale > 1 && MOVE.tinyScale < 1);
  assert.ok(GOOFY.length >= 6);
  // the high-risk swings always cost more than they win on average, so a bottle is never a money machine
  for (const id of VIAL_IDS) { const s = VIALS[id].swing; if (!s) continue; assert.ok(s.chance * s.gainPct < (1 - s.chance) * s.lossPct, `${id} loses on average`); }
  assert.ok(VIAL_IDS.filter((id) => VIALS[id].swing).length >= 3, "several bottles swing your beans");
});

test("the shop never shows what a bottle does: only the name, the price and a shrug", () => {
  const ui = readFileSync(new URL("../src/components/vials/VialShop.tsx", import.meta.url), "utf8");
  const start = ui.indexOf("VIAL_IDS.map((id)");
  assert.ok(start > 0, "found the cards");
  const cards = ui.slice(start, ui.indexOf("</ul>", start)); // the bottle cards (the result line after drinking may report what happened to your beans)
  assert.ok(cards.length > 100);
  for (const leak of [".fx", ".ms", ".swing", "blurb", "ADRENALINE", "Odds", "chance", "second", "%", "FX_LABEL", "CLEARABLE", "visual", "timer", "countdown"]) assert.ok(!cards.includes(leak), `a bottle card never touches ${leak}`);
  assert.match(cards, /v\.name/); assert.match(cards, /v\.price/); assert.match(cards, /v\.mystery/);
  for (const id of VIAL_IDS) assert.match(VIALS[id].mystery, /\?\?\?|refunds|scribbled|glitter|winks|squares|warning|cactus|Nobody will say/i, `${id}'s text stays vague`);
  for (const id of VIAL_IDS) assert.doesNotMatch(VIALS[id].mystery, /second|\d+%|wobble|speed|invert|bean|slow|giant|tiny|screen|sound|payout/i, `${id}'s text gives nothing away`);
});

test("swings: the server rolls them, a win is capped, a loss is never more than you hold, and a balance never goes below zero", () => {
  const win = unit([0.01], 10_000); // 0.01 < every chance: the lucky roll
  const w = win.v.buy("c", "addy") as any;
  assert.equal(w.ok, true); assert.deepEqual(w.swing, { won: true, delta: Math.min(2_000, Math.floor((10_000 - VIALS.addy.price) * 0.1)) });
  assert.equal(win.bal.v, 10_000 - VIALS.addy.price + w.swing.delta);
  const rich = unit([0.01], 1_000_000);
  assert.equal((rich.v.buy("c", "addy") as any).swing.delta, 2_000, "a win is capped however rich you are");
  const lose = unit([0.99], 10_000);
  const l = lose.v.buy("c", "addy") as any;
  assert.deepEqual(l.swing, { won: false, delta: -Math.floor((10_000 - VIALS.addy.price) * 0.12) });
  const broke = unit([0.99], VIALS.addy.price);
  const b = broke.v.buy("c", "addy") as any;
  assert.equal(b.ok, true); assert.equal(broke.bal.v, 0, "paying left nothing, and nothing more is taken"); assert.equal(b.swing.delta, -0);
  const cap = unit([0.01], BEANS_MAX - 5);
  cap.v.buy("c", "dmt"); assert.ok(cap.bal.v <= BEANS_MAX, "never past the wallet ceiling");
  for (const id of ["percs", "xans", "molly", "dizzy", "mirage", "lean", "pixel", "salvia", "peyote"] as const) assert.equal((unit().v.buy("c", id) as any).swing, undefined, `${id} doesn't touch your beans`);
});

test("every bottle starts all of its effects together, on one shared clock", () => {
  for (const id of VIAL_IDS.filter((x) => x !== "adrenaline")) {
    const u = unit([0.5], 5_000);
    const r = u.v.buy("c", id) as any;
    assert.equal(r.ok, true, id);
    assert.deepEqual(r.fx.map((f: any) => f.k).sort(), [...VIALS[id].fx].sort(), `${id} starts exactly its effects`);
    assert.ok(r.fx.every((f: any) => f.ms === VIALS[id].ms));
  }
});

test("vials are only sold inside the back room, for beans you have, and a refusal costs nothing", () => {
  const out = unit([], 1000, false);
  const r = out.v.buy("c", "dizzy");
  assert.equal(r.ok, false); assert.match((r as any).reason, /back room/);
  assert.equal(out.bal.v, 1000);
  const inn = unit();
  assert.equal(inn.v.buy("c", "nope").ok, false);
  assert.equal(inn.v.buy("c", 5).ok, false);
  assert.equal(inn.v.buy("c", { id: "dizzy" }).ok, false);
  const poor = unit([], VIALS.dizzy.price - 1);
  const p = poor.v.buy("c", "dizzy");
  assert.equal(p.ok, false); assert.match((p as any).reason, /Not enough/);
  assert.equal(poor.bal.v, VIALS.dizzy.price - 1, "never charged without the beans");
  assert.deepEqual(poor.v.list("c"), []);
  assert.ok(inAlley(ALLEY.x + 5, ALLEY.y + 5) && !inAlley(ALLEY.x - 5, ALLEY.y + 5) && !inAlley(ALLEY.x + 5, ALLEY.y + ALLEY.h + 5));
});

test("the visual vials: price taken once, a 45 second timer, they restart when re-drunk, expire with a 'wore off' signal, and can be cleared", () => {
  for (const id of ["dizzy", "mirage", "pixel"] as const) {
    const u = unit();
    const r = u.v.buy("c", id) as any;
    assert.equal(r.ok, true);
    assert.equal(u.bal.v, 1000 - VIALS[id].price, `${id}: charged once`);
    assert.deepEqual(r.fx, VIALS[id].fx.map((k) => ({ k, ms: 45_000 })));
    assert.equal(r.beans, u.bal.v, "the real balance is what the server reports (a mirage only fakes the screen)");
    u.t.now += 30_000;
    assert.equal(u.v.list("c")[0].ms, 15_000);
    u.v.buy("c", id);
    assert.equal(u.v.list("c")[0].ms, 45_000, "drinking again restarts the clock (no stacking)");
    assert.equal(u.v.list("c").length, VIALS[id].fx.length);
    u.t.now += 44_000; u.v.tick(); assert.equal(u.endLog.length, 0, "not yet");
    u.t.now += 1_500; u.v.tick();
    assert.deepEqual(u.endLog, VIALS[id].fx, "wore off, and the client is told");
    assert.deepEqual(u.v.list("c"), []);
    assert.deepEqual(u.fxLog.at(-1), [], "the HUD badge goes away");
    u.v.tick(); assert.equal(u.endLog.length, VIALS[id].fx.length, "told only once");
  }
  const u = unit();
  u.v.buy("c", "dizzy"); u.v.buy("c", "pixel");
  assert.deepEqual(u.v.clear("c").sort(), ["dizzy", "kaleido", "pixel"]);
  assert.deepEqual(u.v.list("c"), []);
  assert.deepEqual(u.endLog.sort(), ["dizzy", "kaleido", "pixel"]);
  assert.deepEqual(u.v.clear("c"), [], "nothing left to clear");
});

test("Adrenaline: an 80% bad trip takes 10% of what you have left, and never more than you have", () => {
  assert.equal(badTripLoss(1000), 100); assert.equal(badTripLoss(999), 99); assert.equal(badTripLoss(9), 0); assert.equal(badTripLoss(0), 0);
  assert.equal(badTripLoss(BEANS_MAX), BEANS_MAX / 10);
  const u = unit([0.5], 1000); // 0.5 >= 0.2: a bad trip
  const r = u.v.buy("c", "adrenaline") as any;
  assert.equal(r.ok, true); assert.equal(r.outcome, "bad");
  assert.equal(u.bal.v, 1000 - VIALS.adrenaline.price - r.lost, "cost, then 10% of the remaining balance");
  assert.equal(r.lost, Math.floor((1000 - VIALS.adrenaline.price) * 0.1));
  assert.equal(r.beans, u.bal.v);
  assert.deepEqual(u.v.list("c"), [], "a bad trip gives no multiplier");
  assert.equal(u.v.multiplier("c"), 1);
  // right at the price: nothing left to lose, never negative
  const edge = unit([0.9], VIALS.adrenaline.price);
  const e = edge.v.buy("c", "adrenaline") as any;
  assert.equal(e.outcome, "bad"); assert.equal(e.lost, 0); assert.equal(edge.bal.v, 0);
  assert.equal(unit([0.9], VIALS.adrenaline.price - 1).v.buy("c", "adrenaline").ok, false);
});

test("Adrenaline: the lucky 20% doubles winning payouts for 60 seconds, then it ends", () => {
  const u = unit([0.05], 1000); // 0.05 < 0.2: it hits
  const r = u.v.buy("c", "adrenaline") as any;
  assert.equal(r.outcome, "double");
  assert.equal(u.bal.v, 1000 - VIALS.adrenaline.price, "a lucky serum costs only its price");
  assert.deepEqual(r.fx, [{ k: "double", ms: 60_000 }]);
  assert.equal(u.v.multiplier("c"), 2);
  assert.equal(u.v.boost("c", 50, 10), 100, "a win pays double");
  assert.equal(u.v.boost("c", 10, 10), 10, "a push (your stake back) is not a win");
  assert.equal(u.v.boost("c", 5, 10), 5);
  assert.equal(u.v.boost("c", 0, 10), 0);
  assert.equal(u.v.boost("c", BEANS_MAX, 1), BEANS_MAX, "capped: it can never overflow");
  assert.equal(u.v.boost("other", 50, 10), 50, "only for the player who drank it");
  u.t.now += 59_000; assert.equal(u.v.multiplier("c"), 2);
  assert.deepEqual(u.v.clear("c"), [], "a payout multiplier can't be cleared early");
  u.t.now += 1_500; u.v.tick();
  assert.equal(u.v.multiplier("c"), 1);
  assert.deepEqual(u.endLog, ["double"]);
  assert.equal(u.v.boost("c", 50, 10), 50);
});

test("the gamble really is about 80/20 with a fair dice", () => {
  const rng = mulberry32(99);
  let wins = 0;
  const N = 20_000;
  for (let i = 0; i < N; i++) { const u = unit([rng()], 1000); if ((u.v.buy("c", "adrenaline") as any).outcome === "double") wins++; }
  assert.ok(Math.abs(wins / N - 0.2) < 0.02, `win rate ${wins / N}`);
});

// ------------------------------------------------------------------------------------------------ in the real room
function setup(seed = 11) {
  const now = { t: Date.UTC(2026, 10, 24, 15, 0, 0) };
  const room = new Room({ startBeans: 50, now: () => now.t, schedule: () => {}, repo: new MemoryRepository(), rng: mulberry32(seed) });
  const conns = new Map<string, ReturnType<typeof fake>>();
  const add = (id: string) => { const c = fake(id); conns.set(id, c); room.join(c, { clientId: `dev-${id}`, name: id.toUpperCase(), pixels, beans: 500 }); return c; };
  const inBack = (id: string) => { const p = room.players.get(id)!; p.floor = 5; p.state.x = ALLEY.x + 40; p.state.y = ALLEY.y + 40; };
  const call = (id: string, ev: any, d?: any) => room.martEvent(id, ev, d) as any;
  const beans = (id: string) => room.arcade.wallets.balance(`dev-${id}`);
  const tick = (ms: number) => { now.t += ms; room.tick(); };
  return { room, add, inBack, call, beans, tick, conns, now };
}

test("over the wire: buying needs the back room, shows only to you, counts down, and ends with a signal", () => {
  const s = setup();
  const a = s.add("a"), b = s.add("b");
  assert.match(s.call("a", "vial:buy", { id: "dizzy" }).reason, /back room/);
  s.inBack("a");
  const r = s.call("a", "vial:buy", { id: "dizzy" });
  assert.equal(r.ok, true);
  assert.equal(s.beans("a"), 500 - VIALS.dizzy.price);
  assert.deepEqual(evs(a, "vial:fx").at(-1), { fx: [{ k: "dizzy", ms: 45_000 }] });
  assert.equal(evs(b, "vial:fx").length, 0, "other players never see your vials");
  assert.ok(evs(a, "wallet").length > 0, "your HUD balance updated");
  s.tick(46_000);
  assert.deepEqual(evs(a, "vial:end"), [{ k: "dizzy" }]);
  assert.deepEqual(evs(a, "vial:fx").at(-1), { fx: [] });
  // a join snapshot carries the running effects (a refreshed tab keeps its badge)
  s.call("a", "vial:buy", { id: "pixel" });
  const back = fake("a2");
  const j = s.room.join(back, { clientId: "dev-a", name: "A", pixels, beans: 1 }) as any;
  assert.deepEqual(j.init.live.vials.map((f: any) => f.k), ["pixel", "kaleido"]);
  const cl = s.call("a", "vial:clear");
  assert.equal(cl.ok, false, "running effects can't be cleared early");
  assert.deepEqual(evs(a, "vial:fx").at(-1), { fx: [{ k: "pixel", ms: 45_000 }, { k: "kaleido", ms: 45_000 }] }, "and they keep running");
});

test("Billionaire Mirage never touches the real balance", () => {
  const s = setup();
  s.add("a"); s.inBack("a");
  const before = s.beans("a");
  s.call("a", "vial:buy", { id: "mirage" });
  assert.equal(s.beans("a"), before - VIALS.mirage.price, "only the price came out: no fake beans were ever added");
  s.tick(10_000);
  assert.equal(s.beans("a"), before - VIALS.mirage.price);
  s.tick(40_000);
  assert.equal(s.beans("a"), before - VIALS.mirage.price, "and nothing changes when it wears off");
});

test("with the 2x serum active, every kind of mini-game win pays double; losses and pushes don't", () => {
  // The same seed gives the same dice, so a plain room and a doubled room see exactly the same spin: compare the two.
  const play = (seed: number, ev: string, d: any, double: boolean) => {
    const s = setup(seed); s.add("a");
    const q = s.room.players.get("a")!; q.state.x = STAIRS[1].spot.x; q.state.y = STAIRS[1].spot.y; assert.equal(s.room.goFloor("a", { floor: 2 }).ok, true);
    s.room.arcade.wallets.set("dev-a", 100_000);
    if (double) (s.room.vials as any).set("dev-a", "double", 60_000);
    return s.room.arcadeEvent("a", ev as any, d) as any;
  };
  const seen = { slots: 0, wheel: 0, plinko: 0, huff: 0, lost: 0 };
  for (let seed = 1; seed <= 400 && (seen.slots < 3 || seen.wheel < 3 || seen.plinko < 3 || seen.huff < 2 || seen.lost < 3); seed++) {
    const a1 = play(seed, "slots:spin", { bet: 10 }, false), a2 = play(seed, "slots:spin", { bet: 10 }, true);
    assert.deepEqual(a1.reels, a2.reels, "same dice");
    if (a1.win > 10) { assert.equal(a2.win, a1.win * 2, "slots pay double"); seen.slots++; } else { assert.equal(a2.win, a1.win, "a loss or a push is untouched"); seen.lost++; }
    const w1 = play(seed, "wheel:spin", { bet: 10, count: 5 }, false), w2 = play(seed, "wheel:spin", { bet: 10, count: 5 }, true);
    w1.spins.forEach((sp: any, i: number) => { if (sp.win > 10) { assert.equal(w2.spins[i].win, sp.win * 2, "wheel pays double"); seen.wheel++; } else assert.equal(w2.spins[i].win, sp.win); });
    assert.equal(w2.beans, 100_000 - 50 + w2.totalWin, "the balance matches the doubled total");
    const p1 = play(seed, "plinko:batch", { bet: 10, gate: 1, count: 10 }, false), p2 = play(seed, "plinko:batch", { bet: 10, gate: 1, count: 10 }, true);
    if (p1.totalWin > 100) { assert.equal(p2.totalWin, p1.totalWin * 2, "plinko pays double"); seen.plinko++; } else assert.equal(p2.totalWin, p1.totalWin);
    const h1 = play(seed, "huff:spin", { machine: "huff", bet: 10 }, false), h2 = play(seed, "huff:spin", { machine: "huff", bet: 10 }, true);
    if (h1.total > 10) { assert.equal(h2.total, h1.total * 2, "huff pays double"); seen.huff++; } else assert.equal(h2.total, h1.total);
  }
  assert.ok(seen.slots >= 3 && seen.wheel >= 3 && seen.plinko >= 3 && seen.huff >= 2 && seen.lost >= 3, JSON.stringify(seen));
});

test("the multiplier never makes a balance negative or overflow, even at the wallet ceiling", () => {
  const s = setup();
  s.add("a");
  const p = s.room.players.get("a")!; p.state.x = STAIRS[1].spot.x; p.state.y = STAIRS[1].spot.y; s.room.goFloor("a", { floor: 2 });
  (s.room.vials as any).set("dev-a", "double", 600_000);
  for (let i = 0; i < 30; i++) {
    s.room.arcade.wallets.set("dev-a", BEANS_MAX);
    const r = s.room.arcadeEvent("a", "wheel:spin" as any, { bet: BEANS_MAX / 10, count: 10 }) as any;
    assert.equal(r.ok, true);
    const b = s.beans("a");
    assert.ok(Number.isSafeInteger(b) && b >= 0 && b <= BEANS_MAX, `balance ${b}`);
  }
});

test("leaving the cafe clears your vials", () => {
  const s = setup();
  s.add("a"); s.inBack("a");
  s.call("a", "vial:buy", { id: "mirage" });
  assert.equal(s.room.vials.list("dev-a").length, VIALS.mirage.fx.length);
  s.room.leave("a");
  assert.equal(s.room.vials.list("dev-a").length, 0);
});
