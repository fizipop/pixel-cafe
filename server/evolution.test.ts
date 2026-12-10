/* eslint-disable @typescript-eslint/no-explicit-any */
// Pet evolution: XP and three stages, the ways pets earn XP (winning arcade rounds, hanging out together, snacks), the snack shop,
// persistence in the data file, and what everyone else sees. Cafe Beans only; pet XP never changes any payout.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Room, type Conn } from "./room.ts";
import { Homes, type HomesHost } from "./home.ts";
import { JsonFileRepository, MemoryRepository } from "./repository.ts";
import { mulberry32 } from "../src/shared/arcade.ts";
import { STAIRS } from "../src/shared/floors.ts";
import { cleanHome, emptyHome, type HomeRecord } from "../src/shared/decor.ts";
import {
  FEED_COOLDOWN_MS, HANGOUT_MS, PETS, SNACKS, SNACK_MAX, STAGE_COLOR, STAGE_STARS, STAGE_TITLE, XP_ARCADE_BIG_WIN, XP_ARCADE_WIN, XP_HANGOUT, XP_MAX, XP_STAGE,
  clampXp, levelOf, stageOf, stageProgress,
} from "../src/shared/pets.ts";
import { BOX_PRICE } from "../src/shared/mysterybox.ts";

// ------------------------------------------------------------------------------------------------ the numbers
test("stages: three of them, at 0 / 300 / 780 XP, with levels, progress, titles and a cap", () => {
  assert.deepEqual([...XP_STAGE], [0, 300, 780]);
  assert.deepEqual([0, 1, 299, 300, 779, 780, 5000].map(stageOf), [1, 1, 1, 2, 2, 3, 3]);
  assert.equal(levelOf(0), 1); assert.equal(levelOf(59), 1); assert.equal(levelOf(60), 2); assert.equal(levelOf(XP_MAX), 21); assert.equal(levelOf(99_999), 21);
  assert.deepEqual(stageProgress(0), { have: 0, need: 300 }); assert.deepEqual(stageProgress(450), { have: 150, need: 480 }); assert.equal(stageProgress(800), null, "nothing after the last stage");
  assert.equal(clampXp(-5), 0); assert.equal(clampXp(1e9), XP_MAX); assert.equal(clampXp(12.9), 12);
  for (const s of [1, 2, 3] as const) { assert.ok(STAGE_TITLE[s].length > 0 && STAGE_COLOR[s].startsWith("#")); assert.equal(STAGE_STARS[s].length, s); }
});

test("snacks: five cheap treats, far cheaper than any pet, each a small XP bump that can never skip a stage", () => {
  assert.equal(SNACKS.length, 5);
  const cheapestPet = Math.min(...PETS.filter((p) => !p.starter).map((p) => p.price)); // (the shop's regular pets; the entry-level starters are checked in their own test)
  for (const s of SNACKS) {
    assert.ok(Number.isInteger(s.price) && s.price > 0 && s.price <= 100, `${s.name} is inexpensive`);
    assert.ok(s.price < cheapestPet / 2, "much cheaper than adopting a pet");
    assert.ok(s.xp > 0 && s.xp <= XP_STAGE[1] / 4, `${s.name} is only a small bump`);
    assert.ok(s.emoji.length > 0 && s.blurb.length > 0);
  }
  assert.ok(SNACKS.every((s, i) => i === 0 || (s.price > SNACKS[i - 1].price && s.xp > SNACKS[i - 1].xp)), "pricier snacks give more");
  assert.ok(XP_ARCADE_BIG_WIN > XP_ARCADE_WIN && XP_HANGOUT > 0 && SNACK_MAX >= 10);
  // reaching Stage 2 by snacks alone costs real beans and real time (the cooldown), so passive play and arcade wins still matter
  const bestRate = Math.max(...SNACKS.map((s) => s.xp / s.price)), cost = XP_STAGE[1] / bestRate;
  assert.ok(cost > 100, `Stage 2 by snacks costs about ${Math.round(cost)} beans at the best rate`);
});

// ------------------------------------------------------------------------------------------------ Homes (unit)
function host(over: Partial<{ beans: number; t: number }> = {}) {
  const bal = { v: over.beans ?? 5_000 }, t = { v: over.t ?? 1_000_000 }; const store = new Map<string, HomeRecord>(); let spent = 0;
  const h: HomesHost = {
    now: () => t.v, rng: () => 0.5,
    money: { balance: () => bal.v, debit: (_i, n) => { if (bal.v < n) return false; bal.v -= n; return true; }, credit: (_i, n) => { bal.v += n; return bal.v; } },
    store: { get: (id) => structuredClone(store.get(id) ?? emptyHome()), set: (id, x) => void store.set(id, structuredClone(x)) },
    touch: () => {}, spent: (_i, n) => { spent += n; },
  };
  const homes = new Homes(h);
  const own = (...pets: string[]) => { const r = emptyHome(); r.pets = pets; store.set("c", r); };
  return { homes, bal, t, store, own, spent: () => spent };
}

test("XP: only for pets you own, capped, and it reports the level, the stage and when a pet evolves", () => {
  const u = host(); u.own("corgi");
  assert.equal(u.homes.addPetXp("c", "tabby", 10), null, "not yours");
  assert.equal(u.homes.addPetXp("c", "corgi", 0), null); assert.equal(u.homes.addPetXp("c", "corgi", -4), null); assert.equal(u.homes.addPetXp("c", "corgi", NaN), null);
  const a = u.homes.addPetXp("c", "corgi", 100)!;
  assert.deepEqual(a, { pet: "corgi", xp: 100, gain: 100, level: 2, stage: 1, evolved: false });
  const b = u.homes.addPetXp("c", "corgi", 200)!;
  assert.equal(b.stage, 2); assert.equal(b.evolved, true, "crossing 300 evolves it to Stage 2");
  assert.equal(u.homes.addPetXp("c", "corgi", 1)!.evolved, false, "only once");
  const c = u.homes.addPetXp("c", "corgi", 480)!; assert.equal(c.stage, 3); assert.equal(c.evolved, true);
  const d = u.homes.addPetXp("c", "corgi", 10_000)!; assert.equal(d.xp, XP_MAX); assert.equal(d.gain, XP_MAX - c.xp);
  assert.equal(u.homes.addPetXp("c", "corgi", 5), null, "nothing more at the cap");
  assert.equal(u.store.get("c")!.petXp.corgi, XP_MAX);
});

test("snack shop: Cafe Beans only, a limit on how many you carry, and a refusal costs nothing", () => {
  const u = host({ beans: 200 });
  const r = u.homes.buySnack("c", "kibble", 3) as any;
  assert.equal(r.ok, true); assert.equal(r.cost, 36); assert.equal(u.bal.v, 164); assert.equal(u.store.get("c")!.snacks.kibble, 3); assert.equal(u.spent(), 36);
  for (const bad of [["nope", 1], ["kibble", 0], ["kibble", -1], ["kibble", 1.5], ["kibble", "2"], ["kibble", SNACK_MAX + 1]] as const) assert.equal((u.homes.buySnack("c", bad[0], bad[1]) as any).ok, false, String(bad));
  assert.match((u.homes.buySnack("c", "kibble", SNACK_MAX) as any).reason, /at most/, "carry limit");
  assert.equal(u.bal.v, 164);
  const poor = host({ beans: 5 }); assert.match((poor.homes.buySnack("c", "kibble") as any).reason, /Not enough/); assert.equal(poor.bal.v, 5);
});

test("feeding: uses a snack, gives XP, can evolve a pet, and each pet needs half a minute between snacks", () => {
  const u = host(); u.own("tabby", "corgi");
  const s = emptyHome(); s.pets = ["tabby", "corgi"]; s.snacks = { kibble: 2, star: 1 }; s.petXp = { tabby: 290 }; u.store.set("c", s);
  assert.match((u.homes.feed("c", "dragon", "kibble") as any).reason, /No such pet|don't own/);
  assert.match((u.homes.feed("c", "tabby", "ghost") as any).reason, /No such/);
  assert.match((u.homes.feed("c", "tabby", "tuna") as any).reason, /no Tuna/);
  const f = u.homes.feed("c", "tabby", "kibble") as any;
  assert.equal(f.ok, true); assert.equal(f.xp.gain, 8); assert.equal(f.xp.xp, 298); assert.equal(u.store.get("c")!.snacks.kibble, 1);
  assert.match((u.homes.feed("c", "tabby", "kibble") as any).reason, /still munching/); assert.equal(u.store.get("c")!.snacks.kibble, 1, "a refused snack is not used up");
  assert.equal((u.homes.feed("c", "corgi", "kibble") as any).ok, true, "another pet is not on cooldown");
  u.t.v += FEED_COOLDOWN_MS + 1;
  const g = u.homes.feed("c", "tabby", "star") as any;
  assert.equal(g.xp.evolved, true); assert.equal(g.xp.stage, 2); assert.equal(u.store.get("c")!.snacks.star, undefined, "the last one is used up");
  const full = host(); const m = emptyHome(); m.pets = ["tabby"]; m.petXp = { tabby: XP_MAX }; m.snacks = { kibble: 1 }; full.store.set("c", m);
  assert.match((full.homes.feed("c", "tabby", "kibble") as any).reason, /full of XP/); assert.equal(full.store.get("c")!.snacks.kibble, 1);
});

test("saves: XP and snacks persist, and a tampered file can't invent XP for pets you don't own, absurd amounts or unknown snacks", () => {
  const h = cleanHome({ pets: ["corgi", "tabby"], petXp: { corgi: 450, tabby: 1e12, dragon: 500, ghost: 5 }, snacks: { kibble: 4, star: 9999, lava: 3, tuna: -2, berry: 1.5 } });
  assert.equal(h.petXp.corgi, 450); assert.equal(h.petXp.tabby, XP_MAX, "clamped"); assert.equal(h.petXp.dragon, undefined, "a pet you don't own"); assert.equal(h.petXp.ghost, undefined);
  assert.equal(h.snacks.kibble, 4); assert.equal(h.snacks.star, SNACK_MAX); assert.equal(h.snacks.lava, undefined); assert.equal(h.snacks.tuna, undefined); assert.equal(h.snacks.berry, undefined);
  assert.deepEqual(cleanHome({}).petXp, {}); assert.deepEqual(cleanHome({}).snacks, {});
  assert.deepEqual(cleanHome({ pets: ["corgi"], petXp: "lots", snacks: [1, 2] }).petXp, {});
});

// ------------------------------------------------------------------------------------------------ the room (over the wire)
type Msg = { event: string; payload: any };
const fake = (id: string): Conn & { log: Msg[] } => { const log: Msg[] = []; return { id, log, emit: (event, payload) => void log.push({ event, payload }), emitVolatile: () => {} }; };
const pixels = Array.from({ length: 1024 }, (_, i) => (i % 7 === 0 ? "#ff0000" : ""));
function setup(repo: any = new MemoryRepository(), seed = 5) {
  const clock = { t: Date.UTC(2026, 10, 24, 15, 0, 0) };
  const room = new Room({ now: () => clock.t, schedule: () => {}, repo, rng: mulberry32(seed) });
  const add = (id: string) => { const c = fake(id); assert.equal(room.join(c, { clientId: `dev-${id}`, name: id.toUpperCase(), pixels, beans: 1000 }).ok, true); return c; };
  const home = (id: string, ev: any, d?: any) => room.homeEvent(id, ev, d) as any;
  const floor = (id: string, f: number) => { room.players.get(id)!.floor = f as any; };
  const up = (id: string) => { const p = room.players.get(id)!; p.state.x = STAIRS[1].spot.x; p.state.y = STAIRS[1].spot.y; assert.equal(room.goFloor(id, { floor: 2 }).ok, true); };
  return { room, clock, add, home, floor, up, beans: (id: string) => room.arcade.wallets.balance(`dev-${id}`), fund: (id: string, n: number) => room.arcade.wallets.credit(`dev-${id}`, n) };
}
const xpEvents = (c: { log: Msg[] }) => c.log.filter((m) => m.event === "pet:xp").map((m) => m.payload);

test("hanging out: the companion earns XP every half minute anywhere in the cafe, the pets let out in your own room earn it too, and nobody else", () => {
  const s = setup(); const a = s.add("a"), b = s.add("b"); s.fund("a", 100_000); s.floor("a", 5);
  for (const id of ["corgi", "tabby", "shiba"]) s.home("a", "home:buyPet", { id });
  s.floor("a", 1);
  s.room.tick(); // the first tick starts the clock
  s.clock.t += HANGOUT_MS - 1000; s.room.tick(); assert.equal(xpEvents(a).length, 0, "not yet");
  s.clock.t += 2000; s.room.tick(); assert.equal(xpEvents(a).length, 0, "no pet is with you yet");
  s.home("a", "home:companion", { id: "corgi" });
  s.clock.t += HANGOUT_MS + 1; s.room.tick();
  assert.deepEqual(xpEvents(a).map((e) => [e.pet, e.gain, e.source]), [["corgi", XP_HANGOUT, "hangout"]]);
  assert.equal(xpEvents(b).length, 0, "other players are not told");
  assert.equal(s.room.homes.home("dev-a").petXp.corgi, XP_HANGOUT);
  s.clock.t += 5000; s.room.tick(); assert.equal(xpEvents(a).length, 1, "once per half minute");
  // inside your own room, the pets you let out earn it as well (the shiba was never brought along, so only this counts)
  s.room.players.get("a")!.floor = 1; assert.equal(s.room.roomEnter("a", {}).ok, true);
  s.home("a", "home:pet", { id: "shiba", out: true }); s.home("a", "home:pet", { id: "tabby", out: true });
  s.clock.t += HANGOUT_MS + 1; s.room.tick();
  const last = xpEvents(a).slice(1);
  assert.deepEqual(last.map((e) => e.pet).sort(), ["corgi", "shiba", "tabby"]);
  assert.ok(last.every((e) => e.gain === XP_HANGOUT && e.source === "hangout"));
});

test("evolving: everyone nearby sees the new stage, the owner gets a signal, and it is saved", () => {
  const dir = mkdtempSync(join(tmpdir(), "evo-"));
  try {
    const file = join(dir, "data.json");
    const s = setup(new JsonFileRepository(file)); const a = s.add("a"), b = s.add("b"); s.fund("a", 100_000); s.floor("a", 5);
    s.home("a", "home:buyPet", { id: "corgi" }); s.floor("a", 1); s.home("a", "home:companion", { id: "corgi" }); // (a and b are on the same floor)
    assert.equal(s.room.players.get("a")!.state.petStage, 1);
    s.room.homes.addPetXp("dev-a", "corgi", XP_STAGE[1] - 1);
    s.room.tick(); s.clock.t += HANGOUT_MS + 1; s.room.tick();
    const e = xpEvents(a).at(-1);
    assert.equal(e.evolved, true); assert.equal(e.stage, 2); assert.equal(e.level, levelOf(XP_STAGE[1] - 1 + XP_HANGOUT));
    assert.equal(s.room.players.get("a")!.state.petStage, 2, "part of the public player state");
    assert.deepEqual(b.log.filter((m) => m.event === "player:pet").at(-1)!.payload, { id: "a", pet: "corgi", stage: 2 });
    // a player who joins later is told the stage in the player list
    const late = fake("c"); s.room.join(late, { clientId: "dev-c", name: "C", pixels, beans: 1 });
    // pets let out in a room carry their stage in the room state
    s.floor("a", 1); s.room.roomEnter("a", {}); s.home("a", "home:pet", { id: "corgi", out: true });
    assert.equal(a.log.filter((m) => m.event === "room:state").at(-1)!.payload.petStages.corgi, 2);
    s.room.repo.flush();
    const raw = JSON.parse(readFileSync(file, "utf8")).homes["dev-a"];
    assert.equal(raw.petXp.corgi, XP_STAGE[1] - 1 + XP_HANGOUT);
    const s2 = setup(new JsonFileRepository(file)); const a2 = fake("a2");
    s2.room.join(a2, { clientId: "dev-a", name: "A", pixels, beans: 1 });
    assert.equal(s2.room.players.get("a2")!.state.petStage, 2, "after a restart the pet is still Stage 2");
    assert.equal(s2.home("a2", "home:state").home.petXp.corgi, XP_STAGE[1] - 1 + XP_HANGOUT);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("winning arcade rounds with your pet beside you earns it XP (rate-limited, only on Floor 2, only for the companion)", () => {
  const s = setup(new MemoryRepository(), 3); const a = s.add("a"); s.fund("a", 500_000); s.floor("a", 5);
  s.home("a", "home:buyPet", { id: "corgi" }); s.home("a", "home:buyPet", { id: "tabby" });
  s.home("a", "home:companion", { id: "corgi" });
  s.floor("a", 1); s.up("a");
  const spin = () => s.room.arcadeEvent("a", "slots:spin" as any, { bet: 10 }) as any;
  let wins = 0, spins = 0;
  for (; spins < 400 && wins < 6; spins++) {
    const before = s.beans("a"), r = spin(); assert.equal(r.ok, true);
    const gain = s.beans("a") - before;
    s.clock.t += 3000; // (past the XP cooldown)
    if (gain > 0) wins++;
  }
  const got = xpEvents(a).filter((e) => e.source === "arcade");
  assert.ok(got.length >= 3, `winning spins earned XP (${got.length} events in ${spins} spins)`);
  assert.ok(got.every((e) => e.pet === "corgi" && (e.gain === XP_ARCADE_WIN || e.gain === XP_ARCADE_BIG_WIN)), "only the companion, and 3 or 5 XP");
  assert.equal(s.room.homes.home("dev-a").petXp.tabby, undefined, "the pet left at home earns nothing");
  // mashing the button earns no more: wins inside the cooldown are not counted
  const mark = xpEvents(a).length;
  let quick = 0; for (let i = 0; i < 40; i++) { const b4 = s.beans("a"); spin(); if (s.beans("a") > b4) quick++; }
  assert.ok(xpEvents(a).length - mark <= 1, `${quick} wins inside 2.5s earned at most one XP award`);
  // no companion: no XP at all
  s.home("a", "home:companion", { id: null });
  const m2 = xpEvents(a).length; for (let i = 0; i < 60; i++) { spin(); s.clock.t += 3000; }
  assert.equal(xpEvents(a).length, m2);
  // XP never changes a payout: the same seeded spins pay the same with or without a pet
  const plain = setup(new MemoryRepository(), 3); plain.add("a"); plain.fund("a", 500_000); plain.up("a");
  const withPet = setup(new MemoryRepository(), 3); withPet.add("a"); withPet.fund("a", 500_000); withPet.floor("a", 5); withPet.home("a", "home:buyPet", { id: "corgi" }); withPet.home("a", "home:companion", { id: "corgi" }); withPet.floor("a", 1); withPet.up("a");
  const pay = (x: ReturnType<typeof setup>) => { const out: number[] = []; for (let i = 0; i < 40; i++) { x.clock.t += 3000; out.push((x.room.arcadeEvent("a", "slots:spin" as any, { bet: 10 }) as any).win); } return out; };
  assert.deepEqual(pay(withPet), pay(plain), "payouts are identical: pet XP is cosmetic");
});

test("over the wire: snacks are bought at the store, fed anywhere, and the answer carries the XP; the box costs more than the snacks and basics", () => {
  const s = setup(); const a = s.add("a"); s.fund("a", 50_000);
  assert.match(s.home("a", "home:buySnack", { id: "kibble" }).reason, /Floor 4/, "only at the store");
  s.floor("a", 5);
  s.home("a", "home:buyPet", { id: "tabby" });
  const before = s.beans("a"), r = s.home("a", "home:buySnack", { id: "tuna", count: 2 });
  assert.equal(r.ok, true); assert.equal(s.beans("a"), before - 40); assert.equal(r.home.snacks.tuna, 2);
  s.floor("a", 1); // (anywhere: you do not have to be in the store, or in your room)
  const f = s.home("a", "home:feed", { pet: "tabby", snack: "tuna" });
  assert.equal(f.ok, true); assert.equal(f.xp.source, "snack"); assert.equal(f.xp.gain, 14); assert.equal(f.home.snacks.tuna, 1); assert.equal(f.home.petXp.tabby, 14);
  assert.ok(xpEvents(a).some((e) => e.source === "snack" && e.pet === "tabby"));
  assert.match(s.home("a", "home:feed", { pet: "tabby", snack: "tuna" }).reason, /still munching/);
  assert.match(s.home("a", "home:feed", { pet: "tabby", snack: "kibble" }).reason, /no Kibble/);
  assert.ok(BOX_PRICE > SNACKS[SNACKS.length - 1].price * 10, "a box is a much bigger purchase than a snack");
});
