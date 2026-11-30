/* eslint-disable @typescript-eslint/no-explicit-any */
// The Secret Pet (unlocked by owning every pet in the shop), companions that follow you around (and show to everyone), and the weighted
// Mystery Box: tier weights, server-side rolls, duplicate refunds and persistence. Cafe Beans only: nothing here touches real money.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Room, type Conn } from "./room.ts";
import { Homes, type HomesHost } from "./home.ts";
import { JsonFileRepository, MemoryRepository } from "./repository.ts";
import { mulberry32 } from "../src/shared/arcade.ts";
import { MAX_OWNED, cleanHome, emptyHome, type HomeRecord } from "../src/shared/decor.ts";
import { PETS, SECRET_PET, completionist } from "../src/shared/pets.ts";
import { BOX_COLOR, BOX_PRICE, BOX_TIERS, BOX_TOTAL, BOX_WEIGHTS, DEV_RARE_BEANS, boxChance, duplicateRefund, itemsOfTier, petsOfTier, rollPrize, rollTier, PET_CHANCE, type BoxTier } from "../src/shared/mysterybox.ts";

type Msg = { event: string; payload: any };
const fake = (id: string): Conn & { log: Msg[] } => { const log: Msg[] = []; return { id, log, emit: (event, payload) => void log.push({ event, payload }), emitVolatile: () => {} }; };
const pixels = Array.from({ length: 1024 }, (_, i) => (i % 7 === 0 ? "#ff0000" : ""));
function setup(repo: any = new MemoryRepository()) {
  const room = new Room({ now: () => Date.UTC(2026, 10, 24, 15, 0, 0), schedule: () => {}, repo, rng: mulberry32(5) });
  const add = (id: string) => { const c = fake(id); assert.equal(room.join(c, { clientId: `dev-${id}`, name: id.toUpperCase(), pixels, beans: 1000 }).ok, true); return c; };
  const fund = (id: string, n: number) => room.arcade.wallets.credit(`dev-${id}`, n);
  const beans = (id: string) => room.arcade.wallets.balance(`dev-${id}`);
  const home = (id: string, ev: any, d?: any) => room.homeEvent(id, ev, d) as any;
  const store = (id: string) => { room.players.get(id)!.floor = 5; };
  return { room, repo, add, fund, beans, home, store };
}
const types = (c: { log: Msg[] }, ev: string) => c.log.filter((m) => m.event === ev).map((m) => m.payload);

// ------------------------------------------------------------------------------------------------ the secret pet
test("secret pet: it is never for sale, and arrives by itself (with a signal) the moment you own every shop pet", () => {
  const s = setup(); const a = s.add("a"); s.fund("a", 200_000); s.store("a");
  assert.match(s.home("a", "home:buyPet", { id: SECRET_PET.id }).reason, /don't sell/, "not sold");
  assert.equal(PETS.some((p) => p.id === SECRET_PET.id), false);
  assert.equal(SECRET_PET.price, 0); assert.equal(SECRET_PET.rarity, "Secret"); assert.equal(SECRET_PET.name, "Grandmaster Bean Wyvern");
  for (const [i, p] of PETS.entries()) {
    const r = s.home("a", "home:buyPet", { id: p.id });
    assert.equal(r.ok, true, p.id);
    if (i < PETS.length - 1) { assert.ok(!r.home.pets.includes(SECRET_PET.id), "not yet"); assert.ok(!r.unlocked); }
    else { assert.equal(r.unlocked, true, "the last one unlocks it"); assert.ok(r.home.pets.includes(SECRET_PET.id)); }
  }
  assert.ok(completionist(s.room.homes.home("dev-a").pets));
  const owned = s.room.homes.home("dev-a").pets;
  assert.equal(owned.filter((p) => p === SECRET_PET.id).length, 1, "only once");
  // the unlock is silent for everyone else, and another player is unaffected
  const b = s.add("b"); s.store("b");
  s.home("b", "home:buyPet", { id: "tabby" });
  assert.ok(!s.room.homes.home("dev-b").pets.includes(SECRET_PET.id));
  void a; void b;
});

test("secret pet: the unlock is saved to the data file and survives a restart", () => {
  const dir = mkdtempSync(join(tmpdir(), "secret-"));
  try {
    const file = join(dir, "data.json");
    const s = setup(new JsonFileRepository(file)); s.add("a"); s.fund("a", 200_000); s.store("a");
    for (const p of PETS) s.home("a", "home:buyPet", { id: p.id });
    s.home("a", "home:companion", { id: SECRET_PET.id });
    s.room.repo.flush();
    const raw = JSON.parse(readFileSync(file, "utf8")).homes["dev-a"];
    assert.ok(raw.pets.includes(SECRET_PET.id)); assert.equal(raw.companion, SECRET_PET.id);
    const s2 = setup(new JsonFileRepository(file));
    const h = s2.repo.getHome("dev-a");
    assert.ok(h.pets.includes(SECRET_PET.id)); assert.equal(h.companion, SECRET_PET.id);
    // an old save that already owns all eleven gets it too, once
    const old = cleanHome({ pets: PETS.map((p) => p.id) });
    assert.ok(old.pets.includes(SECRET_PET.id));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ------------------------------------------------------------------------------------------------ companions
test("companion: any owned pet can walk with you anywhere, everyone nearby sees it, and it is saved", () => {
  const dir = mkdtempSync(join(tmpdir(), "comp-"));
  try {
    const file = join(dir, "data.json");
    const s = setup(new JsonFileRepository(file)); const a = s.add("a"), b = s.add("b"); s.fund("a", 50_000); s.store("a");
    assert.match(s.home("a", "home:companion", { id: "corgi" }).reason, /don't own/, "only a pet you own");
    s.home("a", "home:buyPet", { id: "corgi" });
    s.room.players.get("a")!.floor = 1; // (anywhere: not only in the store or your room)
    const r = s.home("a", "home:companion", { id: "corgi" });
    assert.equal(r.ok, true); assert.equal(r.home.companion, "corgi");
    assert.equal(s.room.players.get("a")!.state.pet, "corgi", "part of your public player state");
    assert.deepEqual(types(b, "player:pet").at(-1), { id: "a", pet: "corgi", stage: 1 }, "another player on the floor is told (and how far it has evolved)");
    assert.ok(types(a, "player:pet").length >= 1);
    const late = fake("c"); const j = s.room.join(late, { clientId: "dev-c", name: "C", pixels, beans: 1 }) as any;
    assert.ok(j.ok);
        assert.equal(s.home("a", "home:companion", { id: "ghost" }).ok, false);
    s.room.repo.flush();
    assert.equal(JSON.parse(readFileSync(file, "utf8")).homes["dev-a"].companion, "corgi");
    // a new connection of the same player starts with the pet already walking beside them
    const again = setup(new JsonFileRepository(file)); const a2 = fake("a2");
    again.room.join(a2, { clientId: "dev-a", name: "A", pixels, beans: 1 });
    assert.equal(again.room.players.get("a2")!.state.pet, "corgi");
    s.home("a", "home:companion", { id: null });
    assert.equal(s.room.players.get("a")!.state.pet, null, "send it home");
    assert.deepEqual(types(b, "player:pet").at(-1), { id: "a", pet: null, stage: 1 });
    // a save naming a pet you don't own can't give you one
    assert.equal(cleanHome({ pets: ["tabby"], companion: "dragon" }).companion, null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ------------------------------------------------------------------------------------------------ the mystery box
test("mystery box: the tier weights are Basic 70 / Rare 25 / Exotic 4 / Mythic 0.9 / Dev Rare 0.000001 (percent), with clean tier names", () => {
  assert.deepEqual(BOX_TIERS, ["Basic", "Rare", "Exotic", "Mythic", "Dev Rare"]);
  assert.deepEqual(BOX_WEIGHTS, { Basic: 70, Rare: 25, Exotic: 4, Mythic: 0.9, "Dev Rare": 0.000001 });
  assert.ok(Math.abs(BOX_TOTAL - 99.900001) < 1e-9);
  assert.ok(Math.abs(BOX_TIERS.reduce((s, t) => s + boxChance(t), 0) - 1) < 1e-12, "the chances add up to 1");
  assert.ok(Math.abs(boxChance("Basic") - 0.7007) < 0.0002 && Math.abs(boxChance("Rare") - 0.2503) < 0.0002);
  assert.ok(boxChance("Dev Rare") < 1.1e-8 && boxChance("Dev Rare") > 0.9e-8, "a one in a hundred million jackpot");
  for (const t of BOX_TIERS) assert.match(BOX_COLOR[t], /^#[0-9a-f]{6}$/);
  assert.ok(BOX_PRICE > 0 && Number.isInteger(BOX_PRICE));
});

test("mystery box: rollTier follows the weights exactly at every boundary, and a million rolls land close to the proportions", () => {
  const edge = (k: number) => BOX_TIERS.slice(0, k).reduce((s, t) => s + BOX_WEIGHTS[t], 0) / BOX_TOTAL;
  const below = (u: number) => u - 1e-12;
  assert.equal(rollTier(0), "Basic"); assert.equal(rollTier(below(edge(1))), "Basic"); assert.equal(rollTier(edge(1)), "Rare");
  assert.equal(rollTier(below(edge(2))), "Rare"); assert.equal(rollTier(edge(2)), "Exotic");
  assert.equal(rollTier(below(edge(3))), "Exotic"); assert.equal(rollTier(edge(3)), "Mythic");
  assert.equal(rollTier(below(edge(4))), "Mythic"); assert.equal(rollTier(edge(4) + 1e-12), "Dev Rare"); assert.equal(rollTier(0.99999999999), "Dev Rare");
  const rng = mulberry32(2026), N = 1_000_000, n: Record<string, number> = {};
  for (let i = 0; i < N; i++) { const t = rollTier(rng()); n[t] = (n[t] ?? 0) + 1; }
  const near = (t: BoxTier, tol: number) => assert.ok(Math.abs((n[t] ?? 0) / N - boxChance(t)) < tol, `${t}: ${(((n[t] ?? 0) / N) * 100).toFixed(3)}% (want ${(boxChance(t) * 100).toFixed(3)}%)`);
  near("Basic", 0.002); near("Rare", 0.002); near("Exotic", 0.0006); near("Mythic", 0.0003);
  assert.ok((n["Dev Rare"] ?? 0) <= 2, "Dev Rare practically never happens");
});

test("mystery box economy: it costs far more than any basic item and, on average, pays back well under its price (a gamble, never a money machine)", () => {
  const basic = itemsOfTier("Basic"), priciestBasic = Math.max(...basic.map((d) => d.price)), avgBasic = basic.reduce((s, d) => s + d.price, 0) / basic.length;
  assert.ok(BOX_PRICE >= priciestBasic * 1.5, `the box (${BOX_PRICE}) costs at least 1.5x the priciest basic item (${priciestBasic})`);
  assert.ok(BOX_PRICE >= avgBasic * 2.5, `and at least 2.5x a typical basic item (${Math.round(avgBasic)})`);
  let ev = 0;
  for (const t of ["Basic", "Rare", "Exotic", "Mythic"] as const) {
    const items = itemsOfTier(t), pets = petsOfTier(t);
    const avgI = items.reduce((s, d) => s + d.price, 0) / items.length, avgP = pets.reduce((s, p) => s + p.price, 0) / pets.length;
    ev += boxChance(t) * ((1 - PET_CHANCE[t]) * avgI + PET_CHANCE[t] * avgP);
  }
  assert.ok(ev < BOX_PRICE * 0.85 && ev > BOX_PRICE * 0.45, `average prize value ${Math.round(ev)} is between 45% and 85% of the ${BOX_PRICE} price`);
  assert.ok(BOX_PRICE < Math.min(...itemsOfTier("Mythic").map((d) => d.price)), "but a Mythic prize is still worth far more than the box");
});

test("mystery box: every tier has items and pets to give; Dev Rare is the Secret Pet", () => {
  for (const t of ["Basic", "Rare", "Exotic", "Mythic"] as const) {
    assert.ok(itemsOfTier(t).length > 0 && petsOfTier(t).length > 0, `${t} has both items and pets`);
    const item = rollPrize(t, 0.99, 0), pet = rollPrize(t, 0, 0);
    assert.equal(item.kind, "item"); assert.equal(pet.kind, "pet"); assert.equal(pet.tier, t);
    for (const x of [0, 0.3, 0.99]) { const p = rollPrize(t, 0.99, x); assert.ok(itemsOfTier(t).some((d) => d.id === p.id)); }
  }
  assert.deepEqual(rollPrize("Dev Rare", 0.5, 0.5), { tier: "Dev Rare", kind: "pet", id: SECRET_PET.id, name: SECRET_PET.name, value: 0 });
  assert.ok(petsOfTier("Mythic").every((p) => p.rarity === "Exotic") && petsOfTier("Basic").every((p) => p.rarity === "Normal"));
  assert.equal(duplicateRefund(300), 120); assert.equal(duplicateRefund(10), 25, "never less than a small bonus");
});

function boxHost(rolls: number[], beans = 10_000) {
  const bal = { v: beans }; const queue = [...rolls]; const store = new Map<string, HomeRecord>(); let spent = 0;
  const host: HomesHost = {
    now: () => 0, rng: () => (queue.length ? (queue.shift() as number) : 0.5),
    money: { balance: () => bal.v, debit: (_i, n) => { if (bal.v < n) return false; bal.v -= n; return true; }, credit: (_i, n) => { bal.v += n; return bal.v; } },
    store: { get: (id) => structuredClone(store.get(id) ?? emptyHome()), set: (id, h) => void store.set(id, structuredClone(h)) },
    touch: () => {}, spent: (_i, n) => { spent += n; },
  };
  return { homes: new Homes(host), bal, store, spent: () => spent };
}

test("mystery box: the server rolls and pays: an item goes to your inventory, a pet to your collection, a duplicate becomes Cafe Beans", () => {
  const t = boxHost([0.1, 0.9, 0.0, /* pet: */ 0.1, 0.05, 0.0, /* the same pet again: */ 0.1, 0.05, 0.0]);
  const item = t.homes.openBox("c") as any;
  assert.equal(item.ok, true); assert.equal(item.prize.kind, "item"); assert.equal(item.prize.tier, "Basic");
  assert.equal(t.bal.v, 10_000 - BOX_PRICE, "paid once, in Cafe Beans");
  assert.equal(t.store.get("c")!.owned[item.prize.id], 1);
  const pet = t.homes.openBox("c") as any;
  assert.equal(pet.prize.kind, "pet"); assert.equal(pet.prize.id, "tabby"); assert.ok(t.store.get("c")!.pets.includes("tabby")); assert.equal(pet.duplicate, false);
  const dup = t.homes.openBox("c") as any;
  assert.equal(dup.duplicate, true); assert.equal(dup.refund, duplicateRefund(300));
  assert.equal(t.bal.v, 10_000 - 3 * BOX_PRICE + duplicateRefund(300), "the duplicate paid back a bonus");
  assert.equal(t.store.get("c")!.pets.filter((p) => p === "tabby").length, 1, "no second copy");
  assert.equal(t.spent(), 3 * BOX_PRICE);
  // an item you already own the maximum of is also refunded instead of stacking past the cap
  const t2 = boxHost([0.1, 0.9, 0.0]);
  const first = itemsOfTier("Basic")[0];
  const h = emptyHome(); h.owned[first.id] = MAX_OWNED; t2.store.set("c", h);
  const capped = t2.homes.openBox("c") as any;
  assert.equal(capped.duplicate, true); assert.equal(t2.store.get("c")!.owned[first.id], MAX_OWNED); assert.equal(capped.refund, duplicateRefund(first.price));
  // not enough beans: nothing happens
  const poor = boxHost([0.1], BOX_PRICE - 1);
  assert.equal((poor.homes.openBox("c") as any).ok, false); assert.equal(poor.bal.v, BOX_PRICE - 1); assert.equal(poor.store.size, 0);
});

test("mystery box: a Dev Rare pull is the Secret Pet; a second one is a big Cafe Bean jackpot instead; the last missing pet unlocks the secret", () => {
  const t = boxHost([0.99999999999, 0.5, 0.5, 0.99999999999, 0.5, 0.5]);
  const a = t.homes.openBox("c") as any;
  assert.equal(a.prize.tier, "Dev Rare"); assert.equal(a.prize.id, SECRET_PET.id); assert.ok(t.store.get("c")!.pets.includes(SECRET_PET.id));
  const b = t.homes.openBox("c") as any;
  assert.equal(b.duplicate, true); assert.equal(b.refund, DEV_RARE_BEANS); assert.equal(t.bal.v, 10_000 - 2 * BOX_PRICE + DEV_RARE_BEANS);
  // own ten of eleven; the box delivers the missing Corgi (a Rare-tier pet): the secret pet follows
  const t2 = boxHost([0.75, 0.05, 0.0]);
  const h = emptyHome(); h.pets = PETS.filter((p) => p.id !== "corgi").map((p) => p.id); t2.store.set("c", h);
  const c = t2.homes.openBox("c") as any;
  assert.equal(c.prize.id, "corgi"); assert.equal(c.unlocked, true); assert.ok(t2.store.get("c")!.pets.includes(SECRET_PET.id));
});

test("mystery box: over the wire it is sold only at Yes Frills & Beyond, rolled by the server, and answers with the prize and your new inventory", () => {
  const s = setup(); s.add("a"); s.fund("a", 20_000);
  assert.match(s.home("a", "home:box").reason, /Floor 5/);
  s.store("a");
  const before = s.beans("a");
  const r = s.home("a", "home:box");
  assert.equal(r.ok, true); assert.ok(BOX_TIERS.includes(r.prize.tier)); assert.equal(s.beans("a"), before - BOX_PRICE + r.refund);
  assert.ok(r.home.pets !== undefined && r.home.owned !== undefined, "the answer carries the updated home");
  const src = readFileSync(new URL("../src/shared/mysterybox.ts", import.meta.url), "utf8") + readFileSync(new URL("../src/components/home/MysteryBox.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /cashOut|\bUSD\b|credit card|paypal|\bpayment\b/i, "Cafe Beans only");
  assert.match(readFileSync(new URL("../src/components/home/MysteryBox.tsx", import.meta.url), "utf8"), /box-shake/, "a shaking, bursting reveal");
});
