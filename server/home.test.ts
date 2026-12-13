/* eslint-disable @typescript-eslint/no-explicit-any */
// Yes Frills & Beyond decor, private rooms (owner-only, invite-only), the decorator and persistence: all as the server rules them.
import test from "node:test";
import assert from "node:assert/strict";
import { Room, type Conn } from "./room.ts";
import { JsonFileRepository, MemoryRepository, sanitizeData } from "./repository.ts";
import { mulberry32 } from "../src/shared/arcade.ts";
import { STORE_DOOR_1, STORE_DOOR_5, STAIRS } from "../src/shared/floors.ts";
import {
  CELL, DECOR, DOOR, STARTER_PACK, INVITE_MS, LANDING, MAX_GUESTS, MAX_OWNED, MAX_PLACED, ROOM, cellX, cleanHome, decorSeats, emptyHome, floorCellY, itemRect, placementError, tierOf, wallCellY,
  DECOR_BY_ID, type Placed,
} from "../src/shared/decor.ts";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Msg = { event: string; payload: any };
function fake(id: string): Conn & { log: Msg[] } {
  const log: Msg[] = [];
  return { id, log, emit: (event, payload) => void log.push({ event, payload }), emitVolatile: (event, payload) => void log.push({ event, payload }) };
}
const pixels = Array.from({ length: 1024 }, (_, i) => (i % 7 === 0 ? "#ff0000" : ""));
const evs = (c: { log: Msg[] }, ev: string) => c.log.filter((m) => m.event === ev).map((m) => m.payload);

function setup(repo: any = new MemoryRepository()) {
  const now = { t: Date.UTC(2026, 10, 24, 15, 0, 0) };
  const room = new Room({ startBeans: 50, now: () => now.t, schedule: () => {}, repo, rng: mulberry32(2) });
  const conns = new Map<string, ReturnType<typeof fake>>();
  const add = (id: string, beans = 1000) => {
    const c = fake(id); conns.set(id, c);
    assert.equal(room.join(c, { clientId: `dev-${id}`, name: id.toUpperCase(), pixels, beans }).ok, true);
    return c;
  };
  const fund = (id: string, n: number) => room.arcade.wallets.credit(`dev-${id}`, n);
  const beans = (id: string) => room.arcade.wallets.balance(`dev-${id}`);
  const home = (id: string, ev: any, d?: any) => room.homeEvent(id, ev, d) as any;
  const inStore = (id: string) => { room.players.get(id)!.floor = 5; };
  const buy = (id: string, item: string, n = 1) => { inStore(id); return home(id, "home:buy", { id: item, count: n }); };
  const enterOwn = (id: string) => { room.players.get(id)!.floor = 1; assert.equal(room.roomEnter(id, {}).ok, true); };
  const tick = (ms: number) => { now.t += ms; room.tick(); };
  return { room, repo, add, fund, beans, home, buy, enterOwn, inStore, conns, now, tick };
}
type S = ReturnType<typeof setup>;
const rich = (s: S, id: string) => s.fund(id, 200_000); // enough for the whole catalogue

// ------------------------------------------------------------------------------------------------ the catalogue
test("the decor catalogue: every promised item, in four tiers, with big-ticket prices", () => {
  const names = DECOR.map((d) => d.name).join(" | ");
  for (const n of ["PS5 Console Setup", "Xbox Series Tower Setup", "65\" 4K OLED Wall TV", "Dual-Monitor RGB Gaming Desk & Chair", "Mini Arcade Cabinet", "RGB LED Strip Lights", "Neon Sign: PIXEL", "Neon Sign: GG", "Neon Sign: Palm", "Neon Sign: Lightning",
    "Floor Standing Lamp", "Wide Picture Window", "Floor-to-Ceiling Penthouse Window", "Plush Sectional Couch", "Beanbag Chair", "Coffee Table", "King Bed", "Loft Bed", "Bookshelf / Display Rack", "Checkered Area Carpet", "Persian Area Carpet", "Neon Grid Area Carpet",
    "Indoor Potted Monstera", "Indoor Potted Palm", "Saltwater Aquarium Tank", "Golden Cafe Bean Trophy Pedestal", "Indoor Mini Basketball Hoop", "DJ Turntable Booth", "Mini Fridge", "Golden Vault Safe",
    "Dual-PC Streaming Rig + Ring Light", "Wall-Mounted Ultrawide Curved Monitor", "Retro CRT TV + GameCube-Style Console", "Smart Home Soundbar & Subwoofer", "Hologram Globe Projector", "Indoor Koi Pond Floor Feature", "Gold-Plated Espresso Bar", "Neon Billiards / Pool Table", "Indoor Putting Green", "Floor-to-Ceiling Sneaker & Trophy Display Wall", "Laser Light Show Projector", "Lava Lamp", "Record Player + Vinyl Crate", "LED Cloud Ceiling Panel", "Plush Bear Lounge Chair", "Custom Pixel Art Wall Mural"]) assert.ok(names.includes(n), n);
  assert.equal(new Set(DECOR.map((d) => d.id)).size, DECOR.length);
  assert.deepEqual([...new Set(DECOR.map((d) => tierOf(d.price)))].sort(), ["Exotic", "Mid", "Premium", "Starter"]);
  assert.ok(DECOR_BY_ID.get("safe")!.price >= 8000 && DECOR_BY_ID.get("trophy")!.price >= 9000, "the flex items are big goals");
  assert.ok(DECOR_BY_ID.get("beanbag")!.price < 500);
  for (const d of DECOR) { assert.ok(Number.isInteger(d.price) && d.price > 0); assert.ok(d.w >= 1 && d.h >= 1); if (d.kind === "wall") assert.ok(d.h <= ROOM.wallRows && d.w <= ROOM.cols, d.id); }
  assert.equal(DECOR.length, 63, "46 before + 7 layer pieces + 6 windows + 4 entry-level pieces");
  assert.equal(DECOR.filter((d) => d.kind === "wall").length, 21);
  assert.equal(DECOR.filter((d) => d.kind === "rug").length, 4);
  assert.ok(DECOR.filter((d) => d.cat === "Cozy & Aesthetic").length === 10 && DECOR.filter((d) => d.price >= 5000).length >= 7, "more big-ticket goals");
});

// ------------------------------------------------------------------------------------------------ buying
test("buying: only in the superstore, with the beans, beans taken once, stock capped, never negative, and saved", () => {
  const s = setup();
  s.add("a"); s.fund("a", 5000);
  const b0 = s.beans("a");
  s.room.players.get("a")!.floor = 1;
  assert.match(s.home("a", "home:buy", { id: "beanbag" }).reason, /Floor 4/);
  const r = s.buy("a", "beanbag", 2);
  assert.equal(r.ok, true);
  assert.equal(r.cost, 600);
  assert.equal(s.beans("a"), b0 - 600);
  assert.equal(r.home.owned.beanbag, 2);
  assert.deepEqual(s.repo.getHome("dev-a").owned, { beanbag: 2 }, "saved");
  assert.equal(s.buy("a", "beanbag", MAX_OWNED).ok, false, "over the limit");
  assert.equal(s.buy("a", "nope").ok, false);
  for (const bad of [0, -1, 2.5, 99, "3", null]) assert.equal(s.buy("a", "lamp", bad as any).ok, false, String(bad));
  const keep = s.beans("a");
  s.add("poor"); s.room.arcade.wallets.debit("dev-poor", s.beans("poor"));
  const broke = s.buy("poor", "safe");
  assert.equal(broke.ok, false); assert.match(broke.reason, /Not enough/);
  assert.equal(s.beans("poor"), 0);
  assert.equal(s.beans("a"), keep);
});

test("the superstore doors: Floor 1's glass doors lead in, the doors inside lead out, and Floor 6 is never an elevator stop", () => {
  const s = setup();
  s.add("a");
  const p = s.room.players.get("a")!;
  p.state.x = 300; p.state.y = 300;
  assert.equal(s.room.goFloor("a", { floor: 5 }).ok, false, "too far from the doors");
  p.state.x = STORE_DOOR_1.spot.x; p.state.y = STORE_DOOR_1.spot.y;
  assert.equal(s.room.goFloor("a", { floor: 5 }).ok, true);
  assert.equal(p.floor, 5);
  assert.equal(s.room.goFloor("a", { floor: 1 }).ok, false, "not at the exit yet (you arrived a few steps in)");
  p.state.x = STORE_DOOR_5.spot.x; p.state.y = STORE_DOOR_5.spot.y;
  assert.equal(s.room.goFloor("a", { floor: 1 }).ok, true);
  p.state.x = STAIRS[1].spot.x; p.state.y = STAIRS[1].spot.y;
  assert.equal(s.room.goFloor("a", { floor: 6 as any }).ok, false, "rooms are not on the elevator");
  assert.equal(s.room.goFloor("a", { floor: 5 }).ok, true, "the elevator reaches the superstore too");
});

// ------------------------------------------------------------------------------------------------ placement
test("placement rules: walls vs floor, no overlaps, carpets under furniture, a clear doorway, no turning wall items", () => {
  const sectional = DECOR_BY_ID.get("sectional")!, tv = DECOR_BY_ID.get("tv65")!, rug = DECOR_BY_ID.get("rug_persian")!, bed = DECOR_BY_ID.get("kingbed")!, led = DECOR_BY_ID.get("ledstrip")!;
  const p: Placed[] = [{ uid: "a", id: "sectional", x: 6, y: 6, st: 0 }, { uid: "b", id: "tv65", x: 8, y: 0, st: 0, wr: 0 }, { uid: "c", id: "rug_persian", x: 5, y: 5, st: 0 }];
  const wr = (n: number) => ({ wr: n });
  assert.equal(placementError(p, sectional, 6, 6, 0, "a"), null, "an item doesn't collide with itself");
  assert.match(placementError(p, sectional, 8, 7, 0)!, /already there/);
  assert.equal(placementError(p, sectional, 0, 0, 0), null, "wall and floor are different layers");
  assert.equal(placementError(p, rug, 0, 0, 0), null);
  assert.match(placementError(p, rug, 7, 6, 0)!, /Carpets can't overlap/);
  assert.notEqual(placementError(p, bed, 6, 5, 0), null, "furniture can't go on furniture, even over a carpet");
  assert.equal(placementError(p, DECOR_BY_ID.get("coffeetable")!, 1, 8, 0), null);
  assert.match(placementError(p, DECOR_BY_ID.get("beanbag")!, 1, 4, 0)!, /doorway/);
  assert.equal(placementError(p, DECOR_BY_ID.get("rug_checker")!, 0, 3, 0), null, "a carpet may lie across the doorway");
  assert.match(placementError(p, tv, 9, 0, 0, undefined, wr(0))!, /already hanging/);
  assert.match(placementError(p, tv, 9, 0, 0, undefined, wr(1))!, /already hanging/, "overlapping rows of the same wall clash");
  assert.equal(placementError(p, tv, 12, 0, 0, undefined, wr(0)), null, "side by side is fine");
  assert.equal(placementError(p, tv, 14, 0, 0, undefined, wr(1)), null);
  assert.match(placementError(p, tv, 14, 0, 0, undefined, wr(2))!, /fit on the wall/, "a 2-tall TV can't hang from the bottom row");
  assert.match(placementError(p, tv, 14, 0, 2)!, /flipped upside down/);
  assert.equal(placementError(p, tv, 14, 0, 1), null, "a wall item may be mirrored left-right");
  assert.equal(placementError(p, led, 0, 0, 0, undefined, wr(2)), null);
  assert.match(placementError(p, sectional, 17, 6, 0)!, /fit in the room/);
  assert.match(placementError(p, sectional, 6, 10, 0)!, /fit in the room/);
  assert.match(placementError(p, sectional, -1, 6, 0)!, /fit in the room/);
  for (const fl of [0, 1, 2, 3] as const) assert.match(placementError(p, sectional, 17, 6, fl)!, /fit in the room/, "mirroring never changes how many cells it covers");
  assert.match(placementError(p, sectional, 1.5, 6, 0)!, /Bad position/);
  assert.match(placementError(p, sectional, 6, 6, 7 as any)!, /Bad position/);
});

test("decorating: you can only place what you own, never more than you own, and only in your own room", () => {
  const s = setup();
  s.add("a"); rich(s, "a");
  s.buy("a", "sectional", 1); s.buy("a", "lamp", 2);
  assert.match(s.home("a", "home:place", { id: "sectional", x: 6, y: 6 }).reason, /own room/, "not in your room yet");
  s.enterOwn("a");
  assert.equal(s.home("a", "home:place", { id: "sectional", x: 6, y: 6 }).ok, true);
  assert.match(s.home("a", "home:place", { id: "sectional", x: 6, y: 9 }).reason, /inventory/, "you own one, and it is already placed");
  assert.match(s.home("a", "home:place", { id: "kingbed", x: 6, y: 9 }).reason, /inventory/, "you can't place what you never bought");
  assert.match(s.home("a", "home:place", { id: "ghost", x: 0, y: 0 }).reason, /No such item/);
  assert.equal(s.home("a", "home:place", { id: "lamp", x: 12, y: 8 }).ok, true);
  assert.equal(s.home("a", "home:place", { id: "lamp", x: 13, y: 8 }).ok, true);
  assert.equal(s.home("a", "home:place", { id: "lamp", x: 14, y: 8 }).ok, false, "only two lamps were bought");
  assert.equal(s.home("a", "home:place", { id: "lamp", x: "1" as any, y: 1 }).ok, false);
  const uid = s.room.homes.home("dev-a").placed.find((p) => p.id === "sectional")!.uid;
  assert.equal(s.home("a", "home:stow", { uid }).ok, true, "stowing puts it back in the inventory");
  assert.equal(s.room.homes.home("dev-a").placed.length, 2);
  const again = s.home("a", "home:place", { id: "sectional", x: 6, y: 6 });
  assert.equal(again.ok, true);
  assert.notEqual(again.item.uid, uid, "ids are never reused");
  assert.equal(s.home("a", "home:stow", { uid: "nope" }).ok, false);
  assert.deepEqual(s.room.homes.home("dev-a").owned, { sectional: 1, lamp: 2 }, "nothing is ever duplicated");
});

test("moving and turning: validated like placing, never onto someone, never out of bounds", () => {
  const s = setup();
  s.add("a"); rich(s, "a");
  s.buy("a", "sectional"); s.buy("a", "beanbag", 2);
  s.enterOwn("a");
  const sec = s.home("a", "home:place", { id: "sectional", x: 6, y: 5 }).item;
  const bag = s.home("a", "home:place", { id: "beanbag", x: 12, y: 2 }).item;
  assert.match(s.home("a", "home:move", { uid: bag.uid, x: 7, y: 6 }).reason, /already there/);
  assert.equal(s.home("a", "home:move", { uid: bag.uid, x: 3, y: 8 }).ok, true);
  assert.equal(s.home("a", "home:move", { uid: sec.uid, x: 6, y: 5, fx: true }).ok, true, "flipping in place");
  assert.equal(s.room.homes.home("dev-a").placed.find((p) => p.uid === sec.uid)!.fx, true);
  assert.match(s.home("a", "home:move", { uid: sec.uid, x: 18, y: 8, fx: true }).reason, /fit/);
  assert.match(s.home("a", "home:move", { uid: sec.uid, x: 0, y: 3, fx: true }).reason, /doorway|fit/);
  assert.equal(s.home("a", "home:move", { uid: "zzz", x: 1, y: 1 }).ok, false);
  const p = s.room.players.get("a")!;
  const r = itemRect({ uid: "t", id: "beanbag", x: 15, y: 8, st: 0 });
  p.state.x = r.x + 16; p.state.y = r.y + 16;
  assert.match(s.home("a", "home:move", { uid: bag.uid, x: 15, y: 8 }).reason, /standing/);
  assert.match(s.home("a", "home:place", { id: "beanbag", x: 15, y: 8 }).reason, /standing/);
});

test("owning is capped at six of anything, however often you buy", () => {
  const s = setup();
  s.add("a"); rich(s, "a");
  for (let i = 0; i < 7; i++) s.buy("a", "monstera", MAX_OWNED);
  assert.equal(s.room.homes.home("dev-a").owned.monstera, MAX_OWNED);
  assert.equal(MAX_PLACED, 40);
});

// ------------------------------------------------------------------------------------------------ wall paint and flooring
test("paint and flooring: free ones are always yours, paid ones must be bought first, only the owner in their own room changes them", () => {
  const s = setup();
  s.add("a"); rich(s, "a");
  assert.match(s.home("a", "home:style", { wall: "sage" }).reason, /own room/);
  s.enterOwn("a");
  assert.equal(s.home("a", "home:style", { wall: "sage", floor: "hardwood" }).ok, true);
  assert.equal(s.room.homes.home("dev-a").wall, "sage");
  assert.match(s.home("a", "home:style", { wall: "stars" }).reason, /Buy that wall/);
  assert.match(s.home("a", "home:style", { floor: "marble" }).reason, /Buy that flooring/);
  assert.equal(s.home("a", "home:style", { wall: "nope" }).ok, false);
  const b0 = s.beans("a");
  s.inStore("a");
  assert.equal(s.home("a", "home:buyStyle", { kind: "wall", id: "stars" }).ok, true);
  assert.equal(s.beans("a"), b0 - 500);
  assert.match(s.home("a", "home:buyStyle", { kind: "wall", id: "stars" }).reason, /already/, "no double charge");
  assert.match(s.home("a", "home:buyStyle", { kind: "wall", id: "cream" }).reason, /already/, "free styles are not sold");
  assert.equal(s.home("a", "home:buyStyle", { kind: "floor", id: "marble" }).ok, true);
  s.enterOwn("a");
  assert.equal(s.home("a", "home:style", { wall: "stars", floor: "marble" }).ok, true);
  const rec = s.repo.getHome("dev-a");
  assert.equal(rec.wall, "stars"); assert.equal(rec.floor, "marble"); assert.deepEqual([...rec.styles].sort(), ["marble", "stars"]);
});

// ------------------------------------------------------------------------------------------------ access control
test("private rooms: yours is yours alone; nobody can walk into yours or open the door uninvited", () => {
  const s = setup();
  s.add("a"); s.add("b"); s.add("c");
  s.enterOwn("a");
  const a = s.room.players.get("a")!;
  assert.equal(a.floor, 6); assert.equal(a.room, "dev-a");
  assert.equal(a.state.x, DOOR.arrive.x);
  const r = s.room.roomEnter("b", { owner: "a" });
  assert.equal(r.ok, false); assert.match((r as any).reason, /invite-only/);
  assert.equal(s.room.players.get("b")!.floor, 1, "b did not move");
  assert.equal(s.room.roomEnter("b", { owner: "nobody" }).ok, false);
  assert.equal(s.room.roomEnter("b", { owner: "b" }).ok, true, "your own room is always yours");
  assert.equal(s.room.roomEnter("c", { owner: "b" }).ok, false, "and b's room is not open to c");
  assert.equal(s.room.roomEnter("c", { owner: "dev-a" }).ok, false, "device ids are not room addresses");
  for (const c of s.conns.values()) assert.equal(JSON.stringify(c.log).includes("dev-a"), false, "a device id never reaches any client");
});

test("inviting: only the owner, only online friends, they get a prompt, can walk in, and the invite expires", () => {
  const s = setup();
  s.add("a"); s.add("b"); s.add("c");
  assert.equal(s.room.roomInvite("a", { to: "b" }).ok, false, "go into your own room first");
  s.enterOwn("a");
  assert.equal(s.room.roomInvite("a", { to: "a" }).ok, false);
  assert.equal(s.room.roomInvite("a", { to: "ghost" }).ok, false);
  assert.equal(s.room.roomInvite("b", { to: "c" }).ok, false, "b isn't in their own room");
  assert.equal(s.room.roomInvite("a", { to: "b" }).ok, true);
  assert.deepEqual(evs(s.conns.get("b")!, "room:invited")[0], { from: "a", name: "A", ms: INVITE_MS });
  assert.equal(evs(s.conns.get("c")!, "room:invited").length, 0, "only b was invited");
  assert.equal(s.room.roomEnter("c", { owner: "a" }).ok, false, "c was not invited");
  assert.equal(s.room.roomEnter("b", { owner: "a" }).ok, true);
  const b = s.room.players.get("b")!;
  assert.equal(b.floor, 6); assert.equal(b.room, "dev-a");
  const view = evs(s.conns.get("b")!, "room:state").at(-1);
  assert.equal(view.owner, "a"); assert.equal(view.mine, false);
  assert.deepEqual(view.guests, [{ id: "b", name: "B" }]);
  assert.deepEqual(view.invited, [], "guests don't see the invite list");
  assert.deepEqual(evs(s.conns.get("a")!, "room:state").at(-1).guests, [{ id: "b", name: "B" }]);
  s.room.roomLeave("b");
  assert.equal(b.floor, 1, "leaving puts you back where you were");
  s.tick(INVITE_MS + 1000);
  assert.match((s.room.roomEnter("b", { owner: "a" }) as any).reason, /invite-only/, "the invite lapsed");
});

test("kicking and closing: the owner always stays in control", () => {
  const s = setup();
  s.add("a"); s.add("b"); s.add("c");
  s.enterOwn("a");
  s.room.roomInvite("a", { to: "b" }); s.room.roomInvite("a", { to: "c" });
  s.room.roomEnter("b", { owner: "a" }); s.room.roomEnter("c", { owner: "a" });
  assert.equal(s.room.roomKick("b", { id: "c" }).ok, false, "guests can't kick");
  assert.equal(s.room.roomClose("b").ok, false);
  assert.equal(s.room.roomKick("a", { id: "b" }).ok, true);
  assert.equal(s.room.players.get("b")!.floor, 1);
  assert.equal(evs(s.conns.get("b")!, "room:ended").at(-1).reason, "The owner asked you to leave.");
  assert.match((s.room.roomEnter("b", { owner: "a" }) as any).reason, /invite-only/, "a kicked guest can't walk back in");
  assert.equal(s.room.players.get("c")!.floor, 6, "c is still there");
  assert.equal(s.room.roomClose("a").ok, true);
  assert.equal(s.room.players.get("c")!.floor, 1);
  assert.equal(evs(s.conns.get("c")!, "room:ended").at(-1).reason, "The owner closed the room.");
  assert.match((s.room.roomEnter("c", { owner: "a" }) as any).reason, /invite-only/, "closing cancelled every invite");
  assert.equal(s.room.players.get("a")!.floor, 6, "the owner stays");
  assert.equal(s.room.roomKick("a", { id: "ghost" }).ok, false);
});

test("when the owner leaves (or disconnects) the guests go too: a room is only open while its owner is home", () => {
  const s = setup();
  s.add("a"); s.add("b");
  s.enterOwn("a");
  s.room.roomInvite("a", { to: "b" }); s.room.roomEnter("b", { owner: "a" });
  assert.equal(s.room.roomLeave("a").ok, true);
  assert.equal(s.room.players.get("a")!.floor, 1);
  assert.equal(s.room.players.get("b")!.floor, 1);
  assert.match(evs(s.conns.get("b")!, "room:ended").at(-1).reason, /owner left/);
  s.enterOwn("a");
  s.room.roomInvite("a", { to: "b" }); s.room.roomEnter("b", { owner: "a" });
  s.room.leave("a");
  assert.equal(s.room.players.get("b")!.floor, 1);
  assert.equal(s.room.roomEnter("b", { owner: "a" }).ok, false);
});

test("capacity: a room holds the owner and ten guests", () => {
  const s = setup();
  s.add("a");
  const names = Array.from({ length: MAX_GUESTS + 1 }, (_, i) => `g${i + 1}`);
  for (const n of names) s.add(n);
  s.enterOwn("a");
  for (const n of names) s.room.roomInvite("a", { to: n });
  for (const n of names.slice(0, MAX_GUESTS)) assert.equal(s.room.roomEnter(n, { owner: "a" }).ok, true, n);
  assert.match((s.room.roomEnter(names[MAX_GUESTS], { owner: "a" }) as any).reason, /full/);
});

test("privacy: what happens in a room stays in it (chat, movement, emotes and seats)", () => {
  const s = setup();
  s.add("a"); s.add("b"); s.add("out"); s.add("x");
  s.enterOwn("a");
  s.room.roomInvite("a", { to: "b" }); s.room.roomEnter("b", { owner: "a" });
  s.enterOwn("x"); // another room on the same floor 6
  const log = (id: string) => s.conns.get(id)!;
  const marks = { out: log("out").log.length, x: log("x").log.length, b: log("b").log.length };
  s.room.chat("a", { text: "secret plan" });
  s.room.move("a", { x: DOOR.arrive.x + 40, y: DOOR.arrive.y, flip: false, moving: true });
  s.room.emote("a", { n: 1 });
  s.tick(100);
  const heard = (id: keyof typeof marks) => log(id).log.slice(marks[id]).map((m) => m.event);
  for (const e of ["chat", "moves", "emote"]) assert.ok(heard("b").includes(e), `b hears ${e}`);
  for (const id of ["out", "x"] as const) for (const e of ["chat", "moves", "emote"]) assert.equal(heard(id).includes(e), false, `${id} must not get ${e}`);
  assert.equal(evs(log("x"), "room:state").at(-1).owner, "x", "x only ever saw their own room");
});

// ------------------------------------------------------------------------------------------------ using things
function furnished() {
  const s = setup(); s.add("a"); s.add("b"); rich(s, "a");
  for (const id of ["sectional", "tv65", "ledstrip", "hoop", "minifridge", "safe", "aquarium", "miniarcade", "dj", "lamp", "beanbag"]) assert.equal(s.buy("a", id, 1).ok, true, id);
  s.enterOwn("a");
  const put = (id: string, x: number, y: number, wr = 0) => { const r = s.home("a", "home:place", { id, x, y, wr }); assert.equal(r.ok, true, `${id}: ${r.reason}`); return r.item.uid as string; };
  const u = { sectional: put("sectional", 6, 6), tv: put("tv65", 8, 0), led: put("ledstrip", 0, 0, 2), hoop: put("hoop", 15, 4), fridge: put("minifridge", 12, 8), safe: put("safe", 17, 8), fish: put("aquarium", 14, 8), arcade: put("miniarcade", 3, 7), dj: put("dj", 0, 8), lamp: put("lamp", 17, 4), bag: put("beanbag", 11, 5) };
  return { s, u };
}

test("interactive objects: the TV and lights cycle for the owner and invited guests, and everyone in the room sees it", () => {
  const { s, u } = furnished();
  s.room.roomInvite("a", { to: "b" }); s.room.roomEnter("b", { owner: "a" });
  const seen = (id: string) => evs(s.conns.get(id)!, "room:item");
  for (let i = 1; i <= 6; i++) { const r = s.home(i % 2 ? "a" : "b", "home:use", { uid: u.tv }); assert.equal(r.ok, true); assert.equal(r.st, i % 6, "channel off, then 1-5, then back to off"); }
  assert.deepEqual(seen("a").map((m) => m.st), [1, 2, 3, 4, 5, 0]);
  assert.deepEqual(seen("b").map((m) => m.st), [1, 2, 3, 4, 5, 0], "the guest sees every change too");
  for (let i = 1; i <= 9; i++) assert.equal(s.home("a", "home:use", { uid: u.led }).st, i % 9, "9 LED colours, rainbow last");
  assert.equal(s.home("a", "home:use", { uid: u.lamp }).st, 1);
  assert.equal(s.room.homes.home("dev-a").placed.find((p) => p.uid === u.lamp)!.st, 1, "the lamp state is saved");
  s.add("out");
  assert.equal(s.home("out", "home:use", { uid: u.tv }).ok, false, "nobody outside the room can use it");
  assert.equal(s.home("a", "home:use", { uid: "nope" }).ok, false);
});

test("hoop, fridge, vault, arcade and fish: server-rolled fun, with no beans involved", () => {
  const { s, u } = furnished();
  const b0 = s.beans("a");
  const shots: boolean[] = [];
  for (let i = 0; i < 40; i++) { s.tick(1500); const r = s.home("a", "home:use", { uid: u.hoop }); assert.equal(r.ok, true); shots.push(r.make); assert.ok(r.streak >= 0); }
  assert.ok(shots.includes(true) && shots.includes(false));
  assert.match(s.home("a", "home:use", { uid: u.hoop }).reason, /ball/, "a moment between shots");
  const drink = s.home("a", "home:use", { uid: u.fridge });
  assert.equal(drink.ok, true); assert.ok(["espresso", "matcha", "macchiato", "cocoa"].includes(drink.drink));
  assert.equal(s.room.players.get("a")!.state.drink, drink.drink, "you are holding it");
  assert.match(s.home("a", "home:use", { uid: u.fridge }).reason, /restock/);
  s.tick(9000);
  assert.equal(s.home("a", "home:use", { uid: u.fridge }).ok, true, "free refills");
  const v = s.home("a", "home:use", { uid: u.safe });
  assert.equal(v.act, "safe"); assert.equal(v.items, 11); assert.ok(v.value >= 8500);
  assert.equal(s.home("a", "home:use", { uid: u.arcade }).act, "play");
  assert.equal(s.home("a", "home:use", { uid: u.fish }).act, "feed");
  assert.equal(s.home("a", "home:use", { uid: u.dj }).st, 1);
  assert.equal(s.beans("a"), b0, "using things never costs or pays beans");
  assert.ok(evs(s.conns.get("a")!, "room:fx").some((e) => e.act === "shoot"));
});

test("sitting: couches and beanbags are real seats for the owner and guests; moving furniture stands people up; other rooms' seats are off limits", () => {
  const { s, u } = furnished();
  s.add("c");
  s.room.roomInvite("a", { to: "b" }); s.room.roomEnter("b", { owner: "a" });
  const seats = decorSeats("a", s.room.homes.home("dev-a").placed);
  const couch = seats.filter((q) => q.uid === u.sectional);
  assert.equal(couch.length, 3);
  const goto = (id: string, q: { exit: { x: number; y: number } }) => { const p = s.room.players.get(id)!; p.state.x = q.exit.x; p.state.y = q.exit.y; };
  goto("a", couch[0]);
  assert.equal(s.room.sit("a", { seatId: couch[0].id }).ok, true);
  goto("b", couch[0]);
  assert.equal(s.room.sit("b", { seatId: couch[0].id }).ok, false, "someone is in that seat");
  goto("b", couch[1]);
  assert.equal(s.room.sit("b", { seatId: couch[1].id }).ok, true);
  assert.deepEqual(Object.keys(evs(s.conns.get("b")!, "seats").at(-1)).sort(), [couch[0].id, couch[1].id].sort());
  assert.equal(s.home("a", "home:move", { uid: u.sectional, x: 6, y: 5 }).ok, true);
  assert.equal(s.room.players.get("a")!.seat, null, "moving the couch stands them up");
  assert.equal(s.room.players.get("b")!.seat, null);
  assert.equal(s.room.sit("c", { seatId: couch[2].id }).ok, false, "an outsider can't sit in a room they aren't in");
  assert.equal(s.room.sit("a", { seatId: "f6|nobody|u0|1" }).ok, false);
  const bag = seats.find((q) => q.uid === u.bag)!;
  goto("a", bag);
  assert.equal(s.room.sit("a", { seatId: bag.id }).ok, true);
  assert.equal(s.room.roomLeave("a").ok, true);
  assert.equal(s.room.players.get("a")!.seat, null, "leaving the room stands you up");
});

// ------------------------------------------------------------------------------------------------ persistence
test("persistence: the layout, the paint and what you own survive a server restart (server/data.json)", () => {
  const dir = mkdtempSync(join(tmpdir(), "pixelcafe-"));
  try {
    const file = join(dir, "data.json");
    const s1 = setup(new JsonFileRepository(file));
    s1.add("a"); rich(s1, "a");
    s1.buy("a", "sectional"); s1.buy("a", "tv65"); s1.buy("a", "beanbag", 3);
    s1.inStore("a"); s1.home("a", "home:buyStyle", { kind: "wall", id: "brick" });
    s1.enterOwn("a");
    s1.home("a", "home:place", { id: "sectional", x: 6, y: 5, fx: true });
    const tv = s1.home("a", "home:place", { id: "tv65", x: 8, y: 0 }).item.uid;
    s1.home("a", "home:use", { uid: tv });
    s1.home("a", "home:style", { wall: "brick", floor: "hardwood" });
    s1.room.repo.flush();
    assert.ok(JSON.parse(readFileSync(file, "utf8")).homes["dev-a"], "written to the data file");
    const s2 = setup(new JsonFileRepository(file));
    const h = s2.repo.getHome("dev-a");
    assert.equal(h.owned.sectional, 1); assert.equal(h.owned.beanbag, 3);
    assert.equal(h.placed.length, 2);
    assert.equal(h.placed.find((p: Placed) => p.id === "tv65")!.st, 1, "the TV is still on channel 1");
    assert.equal(h.placed.find((p: Placed) => p.id === "sectional")!.fx, true);
    assert.equal(h.wall, "brick");
    s2.add("a");
    s2.enterOwn("a");
    assert.equal(evs(s2.conns.get("a")!, "room:state").at(-1).placed.length, 2, "your room is as you left it");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a tampered or corrupt data file can never hand out furniture, bad positions or unowned styles", () => {
  const cleaned = cleanHome({
    owned: { sectional: 1, tv65: 99, ghost: 4, lamp: -2, beanbag: "3" },
    placed: [
      { uid: "u0", id: "sectional", x: 6, y: 6, st: 0 },
      { uid: "u1", id: "sectional", x: 6, y: 9, st: 0 }, // a second one, but only one owned
      { uid: "u2", id: "tv65", x: 19, y: 0, st: 0 }, // off the wall
      { uid: "u3", id: "tv65", x: 8, y: 0, st: 77 }, // a state that does not exist
      { uid: "u0", id: "tv65", x: 1, y: 0, st: 0 }, // a repeated uid
      { uid: "u4", id: "ghost", x: 1, y: 1, st: 0 },
      { uid: "../x", id: "tv65", x: 1, y: 1, st: 0 },
    ],
    wall: "stars", floor: "marble", styles: ["brick", "cream", "bogus"],
  });
  assert.equal(cleaned.owned.tv65, MAX_OWNED);
  assert.equal("ghost" in cleaned.owned, false);
  assert.deepEqual(cleaned.placed.map((p) => `${p.uid}:${p.id}`), ["u0:sectional", "u3:tv65"]);
  assert.equal(cleaned.placed[1].st, 0);
  assert.equal(cleaned.wall, "cream", "stars was never bought");
  assert.equal(cleaned.floor, "hardwood");
  assert.deepEqual(cleaned.styles, ["brick"]);
  assert.deepEqual(cleanHome(null), emptyHome());
  assert.deepEqual(cleanHome("garbage"), emptyHome());
  const data = sanitizeData({ homes: { x: { owned: { beanbag: 1 }, placed: [] }, y: 5, z: null } });
  assert.deepEqual(Object.keys(data.homes), ["x"]);
});

test("geometry: wall items live on rows 0-2, floor items on the floor grid, and seats sit on the furniture", () => {
  const tv: Placed = { uid: "t", id: "tv65", x: 4, y: 0, st: 0, wr: 1 };
  const r = itemRect(tv);
  assert.equal(r.x, cellX(4)); assert.equal(r.y, wallCellY(0, 1)); assert.equal(r.w, 4 * CELL); assert.equal(r.h, 2 * CELL);
  const couch: Placed = { uid: "s", id: "sectional", x: 2, y: 3, st: 0 };
  const cr = itemRect(couch);
  assert.equal(cr.y, floorCellY(3));
  const seats = decorSeats("sock1", [couch]);
  assert.equal(seats.length, 3);
  for (const q of seats) { assert.ok(q.x > cr.x && q.x < cr.x + cr.w); assert.match(q.id, /^f6\|sock1\|s\|[123]$/); assert.ok(q.exit.y > cr.y + cr.h - 1); }
  assert.ok(LANDING.x === 0 && DOOR.arrive.x > DOOR.spot.x);
});

// ------------------------------------------------------------------------------------------------ the free starter pack
test("starter pack: a brand-new room opens with a few free items, once, and never for someone who already owns decor", () => {
  const s = setup();
  s.add("a"); s.add("b"); rich(s, "b");
  s.enterOwn("a");
  const first = s.home("a", "home:state");
  assert.equal(first.ok, true);
  for (const id of STARTER_PACK) assert.equal(first.home.owned[id], 1, `starter ${id}`);
  const ids = first.home.placed.map((p: { id: string }) => p.id).sort();
  assert.deepEqual(ids, [...STARTER_PACK].sort(), "and it is already set out in the room, not left in a drawer");
  s.home("a", "home:stow", { uid: first.home.placed[0].uid });
  assert.equal(s.home("a", "home:state").home.placed.length, STARTER_PACK.length - 1, "stowing one never hands out a second pack");
  // someone who bought something first is not given the pack
  s.buy("b", "sectional", 1); s.enterOwn("b");
  assert.deepEqual(s.home("b", "home:state").home.owned, { sectional: 1 });
  // and not when asking from outside your own room
  s.add("c"); s.room.players.get("c")!.floor = 1;
  assert.deepEqual(s.home("c", "home:state").home.owned, {});
});

// ------------------------------------------------------------------------------------------------ entry-level items
test("entry-level pieces: 50-150 beans, buyable early through the normal store rules, and kept out of the Mystery Box pools", async () => {
  const { itemsOfTier, petsOfTier } = await import("../src/shared/mysterybox.ts");
  const { PETS } = await import("../src/shared/pets.ts");
  const starters = DECOR.filter((d) => d.starter);
  assert.deepEqual(starters.map((d) => d.id).sort(), ["footstool", "mug", "pennant", "plushbean"]);
  for (const d of starters) assert.ok(d.price >= 50 && d.price <= 150, `${d.id} costs ${d.price}`);
  for (const t of ["Basic", "Rare", "Exotic", "Mythic"] as const) {
    assert.ok(itemsOfTier(t).every((d) => !d.starter) && petsOfTier(t).every((p) => !p.starter), `${t} box pool is unchanged by the starters`);
  }
  assert.ok(PETS.filter((p) => p.starter).every((p) => p.price >= 50 && p.price <= 150));
  const s = setup();
  s.add("a", 0); // a brand-new wallet: 50 beans
  assert.equal(s.beans("a"), 50);
  assert.equal(s.buy("a", "mug").ok, false, "60 beans is not affordable yet");
  assert.equal(s.beans("a"), 50, "a refused purchase takes nothing");
  s.fund("a", 100); // a few drinks and a rain later
  assert.equal(s.buy("a", "mug").ok, true);
  assert.equal(s.beans("a"), 90);
  assert.equal(s.buy("a", "pennant").ok, true);
  assert.equal(s.beans("a"), 15);
  assert.equal(s.home("a", "home:buyPet", { id: "beagle" }).ok, false, "still saving for the beagle");
  s.fund("a", 200);
  s.inStore("a");
  assert.equal(s.home("a", "home:buyPet", { id: "beagle" }).ok, true);
  assert.equal(s.beans("a"), 215 - 100);
});
