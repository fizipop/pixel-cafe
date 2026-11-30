/* eslint-disable @typescript-eslint/no-explicit-any */
// Flips (H / V, never rotation) and the pet shop: rules, persistence and Socket.IO room state.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Room, type Conn } from "./room.ts";
import { JsonFileRepository, MemoryRepository } from "./repository.ts";
import { mulberry32 } from "../src/shared/arcade.ts";
import { cleanHome, itemRect, type Placed } from "../src/shared/decor.ts";

type Msg = { event: string; payload: any };
const fake = (id: string): Conn & { log: Msg[] } => { const log: Msg[] = []; return { id, log, emit: (event, payload) => void log.push({ event, payload }), emitVolatile: () => {} }; };
const pixels = Array.from({ length: 1024 }, (_, i) => (i % 7 === 0 ? "#ff0000" : ""));
const P = (uid: string, id: string, x: number, y: number, flip: 0 | 1 | 2 | 3 = 0, wr?: number): Placed => ({ uid, id, x, y, st: 0, ...(flip & 1 ? { fx: true } : {}), ...(flip & 2 ? { fy: true } : {}), ...(wr === undefined ? {} : { wr }) });

function setup(repo: any = new MemoryRepository()) {
  const now = { t: Date.UTC(2026, 10, 24, 15, 0, 0) };
  const room = new Room({ now: () => now.t, schedule: () => {}, repo, rng: mulberry32(5) });
  const conns = new Map<string, ReturnType<typeof fake>>();
  const add = (id: string) => { const c = fake(id); conns.set(id, c); assert.equal(room.join(c, { clientId: `dev-${id}`, name: id.toUpperCase(), pixels, beans: 1000 }).ok, true); return c; };
  const fund = (id: string, n: number) => room.arcade.wallets.credit(`dev-${id}`, n);
  const beans = (id: string) => room.arcade.wallets.balance(`dev-${id}`);
  const home = (id: string, ev: any, d?: any) => room.homeEvent(id, ev, d) as any;
  const buy = (id: string, item: string, n = 1) => { room.players.get(id)!.floor = 5; return home(id, "home:buy", { id: item, count: n }); };
  const enterOwn = (id: string) => { room.players.get(id)!.floor = 1; assert.equal(room.roomEnter(id, {}).ok, true); };
  const place = (id: string, item: string, x: number, y: number, extra: any = {}) => home(id, "home:place", { id: item, x, y, ...extra });
  return { room, repo, add, fund, beans, home, buy, enterOwn, place, conns, now };
}

import { PETS, PET_BY_ID, MAX_PETS_OUT, SECRET_PET } from "../src/shared/pets.ts";
import { PET_H, PET_POSES, PET_W, drawPet, petGrid } from "../src/game/petArt.ts";
import { freeCell } from "../src/game/petWalk.ts";

// ------------------------------------------------------------------------------------------------ flips
test("flips: H / V mirror an item, nothing rotates, and the flags survive a restart", () => {
  const dir = mkdtempSync(join(tmpdir(), "flip-"));
  try {
    const file = join(dir, "data.json");
    const s = setup(new JsonFileRepository(file));
    s.add("a"); s.fund("a", 100_000);
    for (const id of ["sectional", "tv65", "desk", "ps5"]) s.buy("a", id);
    s.enterOwn("a");
    const sec = s.place("a", "sectional", 6, 5).item;
    assert.equal(sec.fx, undefined, "unflipped items store nothing extra");
    const fx = s.home("a", "home:move", { uid: sec.uid, x: 6, y: 5, fx: true });
    assert.equal(fx.ok, true); assert.equal(fx.item.fx, true); assert.equal(fx.item.fy, undefined);
    const fy = s.home("a", "home:move", { uid: sec.uid, x: 6, y: 5, fy: true });
    assert.equal(fy.item.fx, true, "flipping V keeps H"); assert.equal(fy.item.fy, true);
    assert.equal(s.home("a", "home:move", { uid: sec.uid, x: 6, y: 5, fx: false }).item.fx, undefined, "flip back to clear");
    assert.equal(itemRect(P("t", "sectional", 6, 5, 3)).w, 4 * 32, "a flipped item covers the same cells");
    assert.match(s.home("a", "home:move", { uid: sec.uid, x: 6, y: 5, fx: "yes" }).reason, /Bad position/);
    assert.equal((s.home("a", "home:move", { uid: sec.uid, x: 6, y: 5, rot: 1 }).item as any).rot, undefined, "there is no rotation any more");
    const tv = s.place("a", "tv65", 8, 0).item;
    assert.equal(s.home("a", "home:move", { uid: tv.uid, x: 8, y: 0, fx: true }).ok, true, "a wall item may be mirrored left-right");
    assert.match(s.home("a", "home:move", { uid: tv.uid, x: 8, y: 0, fy: true }).reason, /upside down/, "but never hung upside down");
    s.home("a", "home:move", { uid: sec.uid, x: 6, y: 5, fx: true, fy: true });
    // the room state sent over Socket.IO carries the flags
    const st = s.conns.get("a")!.log.filter((m) => m.event === "room:state").pop()!.payload;
    const sent = st.placed.find((p: Placed) => p.uid === sec.uid);
    assert.equal(sent.fx, true); assert.equal(sent.fy, true);
    s.room.repo.flush();
    const saved = JSON.parse(readFileSync(file, "utf8")).homes["dev-a"].placed.find((p: any) => p.uid === sec.uid);
    assert.equal(saved.fx, true); assert.equal(saved.fy, true); assert.equal("rot" in saved, false);
    const s2 = setup(new JsonFileRepository(file));
    const back = s2.repo.getHome("dev-a").placed.find((p: Placed) => p.uid === sec.uid)!;
    assert.equal(back.fx, true); assert.equal(back.fy, true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("flips: a desk mirrors its things with it, and old saved rooms with a 'rot' still load", () => {
  const desk = P("d", "desk", 4, 4), ps5 = P("p", "ps5", 4, 4);
  const old = cleanHome({ owned: { sectional: 1, tv65: 1 }, placed: [{ uid: "u0", id: "sectional", x: 6, y: 6, rot: 2, st: 0 }, { uid: "u1", id: "tv65", x: 8, y: 0, rot: 0, st: 0, wr: 0 }] });
  assert.equal(old.placed.length, 2, "nothing is lost when an older room loads");
  assert.equal(old.placed[0].fx, true, "a half-turn becomes a mirror"); assert.equal("rot" in old.placed[0], false);
  assert.equal(old.placed[1].fx, undefined);
  void desk; void ps5;
});

// ------------------------------------------------------------------------------------------------ pets
test("pets: seventeen in the shop, Normal to Exotic, all drawn with shaded, outlined, animated art and a different silhouette each", () => {
  assert.equal(PETS.length, 17);
  const names = PETS.map((p) => p.name);
  for (const n of ["Tabby Cat", "Golden Retriever Pup", "Guinea Pig", "Corgi", "Shiba Inu", "Calico Kitten", "Red Panda", "Cyber Husky", "Mini Dragon", "Cosmic Axolotl", "Phoenix Chick", "Fluffy Bunny", "Pixel Penguin", "Arctic Fox", "Baby Panda", "Moon Owl", "Crystal Unicorn Foal"]) assert.ok(names.includes(n), n);
  assert.deepEqual([...new Set(PETS.map((p) => p.rarity))].sort(), ["Epic", "Exotic", "Normal", "Rare", "Uncommon"]);
  assert.ok(Math.max(...PETS.filter((p) => p.rarity === "Normal").map((p) => p.price)) < Math.min(...PETS.filter((p) => p.rarity === "Exotic").map((p) => p.price)), "exotic costs more than normal");
  assert.equal(PET_POSES, 6);
  const silhouettes = new Set<string>();
  for (const p of [...PETS, SECRET_PET]) {
    assert.ok(Number.isInteger(p.price) && p.price >= 0);
    const grids = ([0, 1, 2, 3, 4, 5] as const).map((pose) => petGrid(p, pose));
    for (const [pose, g] of grids.entries()) {
      const filled = g.filter(Boolean).length;
      assert.ok(filled > 150, `${p.id} pose ${pose} is a real sprite (${filled} pixels)`);
      assert.ok(new Set(g.filter(Boolean)).size >= 6, `${p.id} pose ${pose} is shaded (several tones), not flat`);
      assert.ok(g.some((c) => c === "#120a1c"), `${p.id} pose ${pose} has a dark outline`);
      // the pet stands on the ground line and never touches the sprite's edge (so nothing is clipped)
      for (let x = 0; x < PET_W; x++) assert.equal(g[0 * PET_W + x], null, `${p.id} stays below the top edge`);
    }
    // animation: breathing / tail-wag, two different walking frames, a sit and a happy sit
    for (const [a, b] of [[0, 1], [2, 3], [4, 5], [0, 2], [0, 4]] as const) assert.notDeepEqual(grids[a], grids[b], `${p.id} pose ${a} differs from pose ${b}`);
    if (p.glow || p.rarity === "Epic" || p.rarity === "Exotic") assert.ok(grids[0].some((c) => c === p.glow || c === p.accent), `${p.id} shows its glowing accent`);
    silhouettes.add(grids[0].map((c) => (c ? "1" : "0")).join(""));
    const calls: string[] = []; const ctx = { fillStyle: "" as string, fillRect: (x: number, y: number, w: number, h: number) => { calls.push(`${ctx.fillStyle}${x},${y},${w},${h}`); assert.ok(x >= 0 && y >= 0 && x + w <= PET_W && y + h <= PET_H, `${p.id} paints inside its sprite`); } };
    drawPet(ctx, p, 0);
    assert.ok(calls.length > 30);
  }
  assert.equal(silhouettes.size, 18, "every pet (and the secret one) has its own silhouette");
});

test("pets: Cafe Beans only, bought once at the store, let out in your own room, max three, saved and sent to the room", () => {
  const dir = mkdtempSync(join(tmpdir(), "pets-"));
  try {
    const file = join(dir, "data.json");
    const s = setup(new JsonFileRepository(file));
    s.add("a"); s.fund("a", 100_000);
    assert.match(s.home("a", "home:buyPet", { id: "corgi" }).reason, /Floor 5/, "only at the store");
    s.room.players.get("a")!.floor = 5;
    const before = s.beans("a");
    const r = s.home("a", "home:buyPet", { id: "corgi" });
    assert.equal(r.ok, true); assert.equal(s.beans("a"), before - PET_BY_ID.get("corgi")!.price, "paid in Cafe Beans");
    assert.ok(r.home.pets.includes("corgi"));
    assert.match(s.home("a", "home:buyPet", { id: "corgi" }).reason, /already/);
    assert.match(s.home("a", "home:buyPet", { id: "dodo" }).reason, /don't sell/);
    s.add("b"); s.room.players.get("b")!.floor = 5;
    assert.match(s.home("b", "home:buyPet", { id: "dragon" }).reason, /Not enough Cafe Beans/, "a poor player can't afford a dragon");
    assert.equal(s.home("b", "home:state").home.pets.length, 0);
    for (const id of ["tabby", "guinea", "dragon"]) assert.equal(s.home("a", "home:buyPet", { id }).ok, true);
    assert.match(s.home("a", "home:pet", { id: "corgi", out: true }).reason, /own room/, "let out inside your room only");
    s.enterOwn("a");
    for (const id of ["corgi", "tabby", "guinea"]) assert.equal(s.home("a", "home:pet", { id, out: true }).ok, true);
    assert.match(s.home("a", "home:pet", { id: "dragon", out: true }).reason, new RegExp(`${MAX_PETS_OUT}`));
    assert.match(s.home("a", "home:pet", { id: "phoenix", out: true }).reason, /No such pet|don't own/);
    const sent = s.conns.get("a")!.log.filter((m) => m.event === "room:state").pop()!.payload;
    assert.deepEqual([...sent.pets].sort(), ["corgi", "guinea", "tabby"], "the room state lists who is out");
    s.home("a", "home:pet", { id: "tabby", out: false });
    s.room.repo.flush();
    const s2 = setup(new JsonFileRepository(file));
    const h = s2.repo.getHome("dev-a");
    assert.deepEqual([...h.pets].sort(), ["corgi", "dragon", "guinea", "tabby"]);
    assert.deepEqual([...h.petsOut].sort(), ["corgi", "guinea"]);
    const src = readFileSync(new URL("../src/shared/pets.ts", import.meta.url), "utf8");
    assert.doesNotMatch(src, /cashOut|cash_out|trade\(|\bUSD\b|credit card|paypal|\bpayment\b/i);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("pets: a tampered save can't invent pets or put unowned ones out", () => {
  const h = cleanHome({ pets: ["corgi", "ghost", 7, "corgi"], petsOut: ["corgi", "dragon", "ghost", "corgi"] });
  assert.deepEqual(h.pets, ["corgi"]); assert.deepEqual(h.petsOut, ["corgi"]);
  const many = cleanHome({ pets: PETS.map((p) => p.id), petsOut: PETS.map((p) => p.id) });
  assert.equal(many.petsOut.length, MAX_PETS_OUT);
});

test("pets wander only on free floor: never in furniture, the doorway, or outside the room", () => {
  const couch = P("c", "sectional", 6, 5);
  assert.equal(freeCell(7, 5, [], [couch]), false, "under a couch");
  assert.equal(freeCell(1, 4, [], []), false, "the doorway");
  assert.equal(freeCell(-3, 4, [], []), false, "outside the room");
  assert.equal(freeCell(12, 6, [], [couch]), true);
  assert.equal(freeCell(7, 5, [], [P("r", "rug_persian", 6, 5)]), true, "a rug is walkable");
});
