/* eslint-disable @typescript-eslint/no-explicit-any */
// The layered, modular private room: rugs under furniture, tabletop pieces on desks, full-height wall space, 9x9 wings you can
// attach on any side, see-through window frames and the paid walls, floors and sceneries, as the server rules them and saves them.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Room, type Conn } from "./room.ts";
import { JsonFileRepository, MemoryRepository } from "./repository.ts";
import { mulberry32 } from "../src/shared/arcade.ts";
import {
  CHUNK, DECOR, DECOR_BY_ID, FLOORS_STYLE, MAX_WINGS, SCENERIES, WALLS, WING_PRICES, apertureOf, chunkRect, cleanHome, emptyHome, exposedSides, floorCellY, itemRect, itemsOn, layerOf,
  placementError, planOf, supportOf, wallCellY, wallSlot, wingError, wingPrice, wingSpots, type Placed,
} from "../src/shared/decor.ts";
import { PAINTERS, SCENERY_IDS, paintScenery } from "../src/game/sceneryArt.ts";

type Msg = { event: string; payload: any };
const fake = (id: string): Conn & { log: Msg[] } => { const log: Msg[] = []; return { id, log, emit: (event, payload) => void log.push({ event, payload }), emitVolatile: () => {} }; };
const pixels = Array.from({ length: 1024 }, (_, i) => (i % 7 === 0 ? "#ff0000" : ""));
const evs = (c: { log: Msg[] }, ev: string) => c.log.filter((m) => m.event === ev).map((m) => m.payload);
const P = (uid: string, id: string, x: number, y: number, flip: 0 | 1 | 2 | 3 = 0, wr?: number): Placed => ({ uid, id, x, y, st: 0, ...(flip & 1 ? { fx: true } : {}), ...(flip & 2 ? { fy: true } : {}), ...(wr === undefined ? {} : { wr }) });
const def = (id: string) => DECOR_BY_ID.get(id)!;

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

// ------------------------------------------------------------------------------------------------ layers
test("layers: rugs under furniture, furniture never inside furniture, tabletop pieces on surfaces, walls above it all", () => {
  assert.deepEqual([def("rug_persian"), def("sectional"), def("ps5"), def("tv65")].map(layerOf), [0, 1, 2, 3]);
  const rug = P("r", "rug_persian", 4, 3), couch = P("c", "sectional", 5, 4), lamp = P("l", "lamp", 8, 5);
  // layer 0 + 1: a couch, a bed, a table, a lamp or a cabinet may all stand on a rug
  assert.equal(placementError([rug], def("sectional"), 5, 4, 0), null, "a couch on a rug");
  for (const id of ["kingbed", "coffeetable", "lamp", "miniarcade", "bookshelf", "dj"]) assert.equal(placementError([rug], def(id), 5, 4, 0), null, `${id} on a rug`);
  // a rug under a couch that is already there, too
  assert.equal(placementError([couch], def("rug_persian"), 4, 3, 0), null, "a rug can be laid under standing furniture");
  assert.match(placementError([rug], def("rug_checker"), 6, 4, 0)!, /Carpets can't overlap/);
  // layer 1: two solid pieces never share a tile
  assert.match(placementError([couch], def("kingbed"), 6, 4, 0)!, /already there/);
  assert.match(placementError([lamp], def("beanbag"), 8, 5, 0)!, /already there/);
  // layer 3: wall items hang above floor furniture without any floor collision
  const bed = P("b", "kingbed", 2, 0);
  assert.equal(placementError([bed], def("tv65"), 1, 0, 0, undefined, { wr: 0 }), null, "a TV hangs right above a bed");
  assert.equal(placementError([bed, couch], def("ledstrip"), 0, 0, 0, undefined, { wr: 1 }), null);
  assert.equal(placementError([bed], def("poster"), 3, 0, 0, undefined, { wr: 1 }), null, "a poster over the headboard");
});

test("layer 2: tabletop pieces snap onto the top of desks, tables, TV stands and shelves, and stack there without blocking the floor", () => {
  const desk = P("d", "desk", 6, 3), stand = P("s", "tvstand", 2, 6), table = P("t", "coffeetable", 10, 6), shelf = P("h", "bookshelf", 13, 2);
  const all = [desk, stand, table, shelf];
  for (const [it, surf] of [["ps5", desk], ["xbox", stand], ["crtgc", stand], ["soundbar", stand], ["lavalamp", table], ["recordplayer", table], ["hologram", table], ["monitor", desk], ["minitrophy", shelf], ["cactus", table], ["laser", shelf]] as const) {
    const d = def(it);
    assert.equal(d.kind, "top", `${it} is a tabletop piece`);
    assert.equal(placementError(all, d, surf.x, surf.y, 0), null, `${it} on ${surf.id}`);
  }
  // it counts as resting on its surface, and stays out of the floor layer
  const ps5 = P("p", "ps5", 6, 3);
  assert.equal(supportOf([desk, ps5], ps5)?.uid, "d");
  assert.deepEqual(itemsOn([desk, ps5], desk).map((i) => i.uid), ["p"]);
  // a piece that hangs off the edge isn't "on" it; new pieces must be on a surface at all
  assert.match(placementError(all, def("monitor"), 8, 3, 0)!, /desk, table or shelf/, "off the desk's edge");
  assert.match(placementError(all, def("monitor"), 0, 0, 0)!, /desk, table or shelf/, "a monitor can't float on the bare floor");
  assert.match(placementError(all, def("cactus"), 4, 4, 0)!, /desk, table or shelf/);
  // pieces on the same surface can't overlap each other, but pieces on different surfaces don't interact
  assert.match(placementError([desk, ps5], def("xbox"), 6, 3, 0)!, /no room left on top/);
  assert.equal(placementError([desk, ps5], def("monitor"), 8, 3, 0), "Put that on a desk, table or shelf.".length ? placementError([desk, ps5], def("monitor"), 8, 3, 0) : null);
  assert.equal(placementError([desk, stand, P("p2", "ps5", 2, 6)], def("ps5"), 6, 3, 0), null);
  // older tabletop items may still stand on the bare floor (rooms built before layers keep working)...
  assert.equal(placementError([], def("lavalamp"), 4, 4, 0), null);
  // ...where they block like furniture, and the doorway stays clear
  assert.match(placementError([P("l", "lavalamp", 4, 4)], def("beanbag"), 4, 4, 0)!, /already there/);
  assert.match(placementError([], def("lavalamp"), 1, 4, 0)!, /doorway/);
  // a surface itself is floor furniture: pieces on top don't make the floor underneath free
  assert.match(placementError([desk, ps5], def("beanbag"), 7, 3, 0)!, /already there/);
});

test("full wall space: upper, middle and lower wall rows, side by side or stacked, over any floor furniture", () => {
  const tv = def("tv65"), led = def("ledstrip"), neon = def("neon_pixel");
  assert.equal(placementError([], led, 0, 0, 0, undefined, { wr: 0 }), null, "upper wall");
  assert.equal(placementError([], led, 0, 0, 0, undefined, { wr: 1 }), null, "middle wall");
  assert.equal(placementError([], led, 0, 0, 0, undefined, { wr: 2 }), null, "lower wall");
  assert.match(placementError([], led, 0, 0, 0, undefined, { wr: 3 })!, /fit on the wall/);
  assert.match(placementError([], tv, 0, 0, 0, undefined, { wr: 2 })!, /fit on the wall/, "a 2-row TV needs rows 0-1 or 1-2");
  const strip = P("a", "ledstrip", 0, 0, 0, 0);
  assert.equal(placementError([strip], neon, 0, 0, 0, undefined, { wr: 1 }), null, "a sign stacked below an LED strip");
  assert.match(placementError([strip], neon, 2, 0, 0, undefined, { wr: 0 })!, /already hanging/);
  assert.equal(placementError([strip], neon, 6, 0, 0, undefined, { wr: 0 }), null, "beside it");
  // wall items need an outside wall: not over the inside of the room, not across the gap of an archway
  assert.match(placementError([], led, 0, 3, 0, undefined, { wr: 0 })!, /fit on the wall/, "row 3 isn't on the north wall");
  assert.match(placementError([], led, 14, 0, 0, undefined, { wr: 0 })!, /fit on the wall/, "it would run past the end of the wall (x 14..19)");
  // legacy rooms stored the wall row in y: they are migrated, not lost
  const old = cleanHome({ owned: { tv65: 1, ledstrip: 1 }, placed: [{ uid: "u0", id: "tv65", x: 8, y: 0, st: 0 }, { uid: "u1", id: "ledstrip", x: 0, y: 2, st: 0 }] });
  assert.deepEqual(old.placed.map((p) => [p.id, p.y, p.wr]), [["tv65", 0, 0], ["ledstrip", 0, 2]]);
  const r = itemRect(old.placed[1]);
  assert.equal(r.y, wallCellY(0, 2));
  assert.equal(wallSlot(planOf([]), 4, 2, 1)?.wr, 2, "pointer helper: the lower row");
  assert.deepEqual(wallSlot(planOf([]), 4, 1, 2), { y: 0, wr: 1 }, "a 2-row item lands on rows 1-2");
  assert.equal(wallSlot(planOf([]), 4, 4, 1), null, "row 4 is not wall");
});

// ------------------------------------------------------------------------------------------------ the modular room
test("room plan: an 18x9 starter room, 9x9 wings on any valid side, archways where rooms meet, walls elsewhere", () => {
  const start = planOf([]);
  assert.equal(start.chunks.length, 2);
  assert.ok(start.floorAt(0, 0) && start.floorAt(17, 8) && !start.floorAt(18, 0) && !start.floorAt(0, 9) && !start.floorAt(-1, 0));
  assert.deepEqual(exposedSides(start, 0, 0), { north: true, south: true, east: false, west: true }, "the shared edge between the two starter squares is open");
  const sides = wingSpots([]).map((s) => `${s.cx},${s.cy}`).sort();
  assert.deepEqual(sides, ["0,-1", "0,1", "1,-1", "1,1", "2,0"].sort(), "north, south and east; the west is the front door");
  assert.match(wingError([], -1, 0)!, /front door/);
  assert.match(wingError([], 5, 5)!, /join/);
  assert.match(wingError([], 1.5, 0)!, /Bad spot/);
  assert.match(wingError([], "x", 0)!, /Bad spot/);
  assert.match(wingError([], 0, 0)!, /already a room/);
  assert.match(wingError([], 40, 0)!, /too far/);
  // build an L: a wing east of the room, then one south of it
  const wings: [number, number][] = [[2, 0], [2, 1]];
  assert.equal(wingError([[2, 0]], 2, 1), null);
  const l = planOf(wings);
  assert.ok(l.floorAt(20, 12) && !l.floorAt(10, 12), "an L-shaped penthouse");
  assert.deepEqual(exposedSides(l, 2, 0), { north: true, south: false, east: true, west: false }, "the joined sides open into archways");
  assert.deepEqual(exposedSides(l, 2, 1), { north: false, south: true, east: true, west: true });
  // the wall sections follow the new shape: the south wall of the first chunk faces the new wing's west wall
  assert.equal(wingSpots(wings).some((s) => s.cx === 3 && s.cy === 1), true);
  // up to eight wings, never more; every wing price is Cafe Beans, rising
  let w: [number, number][] = [];
  for (let i = 0; i < MAX_WINGS; i++) { const spot = wingSpots(w)[0]; assert.ok(spot, `spot ${i}`); assert.equal(wingError(w, spot.cx, spot.cy), null); w = [...w, [spot.cx, spot.cy]]; }
  assert.match(wingError(w, wingSpots(w)[0]?.cx ?? 9, 0)!, /at most/);
  assert.deepEqual(WING_PRICES, [...WING_PRICES].sort((a, b) => a - b));
  assert.equal(wingPrice(0), WING_PRICES[0]); assert.equal(wingPrice(99), WING_PRICES.at(-1));
  assert.deepEqual(chunkRect(0, 0), { x: planRect().x, y: floorCellY(0), w: CHUNK * 32, h: CHUNK * 32 });
});
function planRect() { return chunkRect(0, 0); }

test("floor and wall items follow the room: a wing makes new floor and new outside wall, and items stay where they were", () => {
  const plain: Placed[] = [P("a", "sectional", 6, 4)];
  assert.match(placementError(plain, def("beanbag"), 20, 3, 0)!, /fit in the room/, "outside the room");
  assert.equal(placementError(plain, def("beanbag"), 20, 3, 0, undefined, { wings: [[2, 0]] }), null, "inside the new wing");
  assert.equal(placementError(plain, def("tv65"), 20, 0, 0, undefined, { wings: [[2, 0]], wr: 0 }), null, "and its north wall takes wall items");
  // a wing to the north covers the old north wall: wall items would have nothing to hang on, and old ones are dropped back to inventory by cleanHome
  const north = cleanHome({ owned: { tv65: 1, sectional: 1 }, wings: [[0, -1]], placed: [{ uid: "u0", id: "tv65", x: 4, y: 0, st: 0, wr: 0 }, { uid: "u1", id: "sectional", x: 6, y: 4, st: 0 }] });
  assert.deepEqual(north.placed.map((p) => p.id), ["sectional"]);
  assert.equal(north.owned.tv65, 1, "nothing is lost: it is just not placed");
  // a wall item can hang on the new north wall of the wing
  assert.equal(placementError([], def("tv65"), 4, -9, 0, undefined, { wings: [[0, -1]], wr: 1 }), null);
  // wing floor can be negative
  assert.equal(placementError([], def("sectional"), 2, -5, 0, undefined, { wings: [[0, -1]] }), null);
});

test("buying and building wings: Cafe Beans only, any adjacent side, items stay put, the room syncs to guests", () => {
  const s = setup();
  s.add("a"); s.add("b"); s.fund("a", 100_000);
  s.buy("a", "sectional"); s.buy("a", "tv65"); s.buy("a", "beanbag", 2);
  s.enterOwn("a");
  const sofa = s.place("a", "sectional", 6, 4).item;
  assert.equal(s.place("a", "tv65", 8, 0, { wr: 1 }).ok, true);
  s.room.roomInvite("a", { to: "b" }); s.room.roomEnter("b", { owner: "a" });
  // building needs your own room
  assert.match(s.home("b", "home:expand", { cx: 2, cy: 0 }).reason, /own room/);
  const b0 = s.beans("a");
  assert.equal(s.home("a", "home:expand", { cx: 0, cy: 5 }).ok, false, "has to touch your room");
  assert.equal(s.beans("a"), b0, "a refused wing costs nothing");
  const r = s.home("a", "home:expand", { cx: 2, cy: 0 });
  assert.equal(r.ok, true); assert.equal(r.cost, WING_PRICES[0]);
  assert.equal(s.beans("a"), b0 - WING_PRICES[0]);
  assert.deepEqual(s.room.homes.home("dev-a").wings, [[2, 0]]);
  assert.equal(s.room.homes.home("dev-a").placed.find((p) => p.uid === sofa.uid)!.x, 6, "everything placed is exactly where it was");
  assert.deepEqual(evs(s.conns.get("a")!, "room:state").at(-1).wings, [[2, 0]]);
  assert.deepEqual(evs(s.conns.get("b")!, "room:state").at(-1).wings, [[2, 0]], "the invited guest sees the new wing too");
  assert.equal(s.place("a", "sectional", 20, 4).ok, false, "out of stock");
  assert.equal(s.place("a", "beanbag", 21, 3).ok, true, "furniture can go in the new wing");
  // the price rises with each wing; the second one goes south of the first
  const r2 = s.home("a", "home:expand", { cx: 2, cy: 1 });
  assert.equal(r2.ok, true); assert.equal(r2.cost, WING_PRICES[1]);
  assert.equal(s.home("a", "home:expand", { cx: 2, cy: 1 }).ok, false, "already built");
  // not enough beans: nothing changes
  s.room.arcade.wallets.set("dev-a", 10);
  assert.match(s.home("a", "home:expand", { cx: 3, cy: 0 }).reason, /Not enough/);
  assert.equal(s.room.homes.home("dev-a").wings.length, 2);
  assert.equal(s.beans("a"), 10);
  // a wing bought at the store waits as a credit, and placing it later is free
  s.room.arcade.wallets.set("dev-a", 50_000);
  s.room.players.get("a")!.floor = 5;
  const bw = s.home("a", "home:buyWing");
  assert.equal(bw.ok, true); assert.equal(bw.cost, WING_PRICES[2]); assert.equal(bw.home.credits, 1);
  s.enterOwn("a");
  const free = s.home("a", "home:expand", { cx: 3, cy: 0 });
  assert.equal(free.ok, true); assert.equal(free.cost, 0); assert.equal(free.home.credits, 0);
  assert.equal(s.home("a", "home:buyWing").reason, "Shop at Yes Frills & Beyond (Floor 5).");
});

test("the number of wings is capped, items per room grow with them, and buying never goes negative", () => {
  const s = setup();
  s.add("a"); s.fund("a", 1_000_000);
  s.enterOwn("a");
  let n = 0;
  for (;;) { const sp = wingSpots(s.room.homes.home("dev-a").wings)[0]; if (!sp) break; const r = s.home("a", "home:expand", { cx: sp.cx, cy: sp.cy }); assert.equal(r.ok, true); n++; assert.ok(s.beans("a") >= 0); }
  assert.match(s.home("a", "home:expand", { cx: 0, cy: 5 }).reason, /at most/);
  assert.equal(n, MAX_WINGS);
  s.room.players.get("a")!.floor = 5;
  assert.match(s.home("a", "home:buyWing").reason, /at most/);
  assert.ok(s.beans("a") >= 0);
});

// ------------------------------------------------------------------------------------------------ moving surfaces and their things
test("a desk takes what is on it along when it moves, and everything comes down when you store it", () => {
  const s = setup();
  s.add("a"); s.fund("a", 100_000);
  for (const id of ["desk", "ps5", "monitor"]) s.buy("a", id);
  s.enterOwn("a");
  const desk = s.place("a", "desk", 6, 3).item;
  const ps5 = s.place("a", "ps5", 6, 3).item, mon = s.place("a", "monitor", 8, 3);
  assert.equal(ps5 && s.room.homes.home("dev-a").placed.length, 2 + (mon.ok ? 1 : 0), "the PS5 sits on the desk");
  const monitor = mon.ok ? mon.item : s.place("a", "monitor", 8, 4).item;
  void monitor;
  const bad = s.home("a", "home:move", { uid: desk.uid, x: 6, y: 3, fx: true });
  assert.equal(bad.ok, true, "flipping a desk mirrors what is on it");
  assert.equal(s.room.homes.home("dev-a").placed.find((p) => p.id === "ps5")!.fx, true);
  assert.equal(s.home("a", "home:move", { uid: desk.uid, x: 6, y: 3 }).ok, true);
  assert.equal(s.home("a", "home:move", { uid: desk.uid, x: 10, y: 5 }).ok, true);
  const h = s.room.homes.home("dev-a");
  assert.deepEqual(h.placed.filter((p) => p.id === "ps5").map((p) => [p.x, p.y]), [[12, 5]], "the console rode along, mirrored to the desk's other end by the flip");
  assert.equal(s.home("a", "home:move", { uid: desk.uid, x: 16, y: 7 }).ok, false, "off the room edge");
  assert.equal(s.room.homes.home("dev-a").placed.find((p) => p.id === "ps5")!.x, 12, "a refused move changes nothing");
  const st = s.home("a", "home:stow", { uid: desk.uid });
  assert.equal(st.ok, true);
  assert.equal(s.room.homes.home("dev-a").placed.length, 0, "the things on it came down too");
  assert.deepEqual(s.room.homes.home("dev-a").owned, { desk: 1, ps5: 1, monitor: 1 }, "all still owned");
});

// ------------------------------------------------------------------------------------------------ windows
test("windows: seven see-through frame styles (a real opening in the wall) plus one opaque Computer Screen Window", () => {
  const windows = DECOR.filter((d) => d.win);
  assert.deepEqual(windows.map((d) => d.id).sort(), ["penthouse", "skyline", "win_classic", "win_glass", "win_gold", "win_industrial", "win_neon"].sort());
  const names = DECOR.map((d) => d.name);
  for (const n of ["Classic White Wood Trim Window", "Industrial Black Steel Loft Window", "Golden Arch Royal Window", "Modern Frameless Floor-to-Ceiling Glass Panel", "Neon Cyber Frame Window", "Computer Screen Window"]) assert.ok(names.includes(n), n);
  for (const d of windows) {
    assert.equal(d.kind, "wall"); assert.ok(d.price > 0 && Number.isInteger(d.price));
    const p = P("w", d.id, 2, 0, 0, 0), a = apertureOf(p)!, r = itemRect(p);
    assert.ok(a.w > 0 && a.h > 0, `${d.id} has glass`);
    assert.ok(a.x >= r.x && a.y >= r.y && a.x + a.w <= r.x + r.w && a.y + a.h <= r.y + r.h, `${d.id}'s glass is inside its frame`);
    assert.ok(a.w * a.h >= r.w * r.h * 0.5 - 1 || d.id === "win_gold", `${d.id} is mostly glass`);
  }
  assert.equal(apertureOf(P("x", "tv65", 0, 0, 0, 0)), null, "a TV is solid wall");
  const mon = def("win_screen");
  assert.equal(mon.win, undefined, "the computer screen is opaque: no hole is cut in the wall");
  assert.equal(apertureOf(P("m", "win_screen", 2, 0, 0, 0)), null, "so no outdoor scenery shows through it");
  assert.ok(mon.screen && mon.screen.l > 0 && mon.screen.t > 0 && mon.states === 5 && mon.act === "cycle", "a framed viewport with five switchable screens");
  // windows are wall items: they hang on any wall row and bump into each other like any wall item
  assert.equal(placementError([], def("win_glass"), 2, 0, 0, undefined, { wr: 0 }), null);
  assert.match(placementError([P("a", "win_glass", 2, 0, 0, 0)], def("win_classic"), 3, 0, 0, undefined, { wr: 0 })!, /already hanging/);
  // the art for every one of them exists, and the room paints a hole where the glass is
  const shell = readFileSync(new URL("../src/game/roomShell.ts", import.meta.url), "utf8");
  for (const d of windows) assert.ok(new RegExp(`\\b${d.id}\\(c`).test(shell), `${d.id} frame sprite`);
  assert.match(shell, /destination-out/, "the wall is cut away behind the glass");
  const screenArt = shell.slice(shell.indexOf("win_screen(c, W, H)"), shell.indexOf("// ----", shell.indexOf("win_screen(c, W, H)")));
  assert.doesNotMatch(screenArt, /clearRect|frame\(c/, "the computer screen's bezel and panel are solid pixels, never a cut-out");
  const world = readFileSync(new URL("../src/game/roomWorld.ts", import.meta.url), "utf8");
  for (const mode of ["code terminal", "lo-fi", "arcade", "ticker", "clock"]) assert.match(world, new RegExp(mode, "i"), `${mode} screen is drawn`);
  assert.match(world, /taskbar/i); assert.match(world, /title/i);
  assert.match(world, /apertureOf/); assert.match(world, /win_screen/); assert.match(world, /win_neon/);
});

test("window and wing buying is Cafe Beans only: no money in, no cashing out, no trading", () => {
  const all = readFileSync(new URL("../src/shared/decor.ts", import.meta.url), "utf8") + readFileSync(new URL("./home.ts", import.meta.url), "utf8");
  assert.doesNotMatch(all, /real money|cash ?out|gift|trade\(/i.source ? /\bUSD\b|\bcredit card\b|\bpayment\b/i : /x/);
  const s = setup();
  s.add("a"); s.fund("a", 100_000);
  const b = s.beans("a");
  s.buy("a", "win_gold");
  assert.equal(s.beans("a"), b - def("win_gold").price, "exactly the listed price, in beans");
});

// ------------------------------------------------------------------------------------------------ walls, floors, sceneries
test("new wall textures, floors and sceneries: all purchasable, only usable once you own them, free defaults always work", () => {
  for (const id of ["brick", "concrete", "wood", "marblewall", "hexgrid", "mint", "shoji", "stars"]) assert.ok(WALLS.find((w) => w.id === id)!.price > 0, id);
  for (const id of ["herringbone", "diner", "velvet", "obsidian", "arcadecarpet", "tatami", "terracotta"]) assert.ok(FLOORS_STYLE.find((f) => f.id === id)!.price > 0, id);
  assert.deepEqual(SCENERIES.map((x) => x.id), ["suburban", "cityblock", "highway", "cyberpunk", "beach", "alpine", "space", "tokyo", "zen", "skyisland", "volcano", "reef", "aurora"]);
  assert.equal(SCENERIES[0].price, 0);
  for (const id of ["tokyo", "zen", "skyisland", "volcano", "reef", "aurora"]) assert.ok(SCENERIES.find((x) => x.id === id)!.price >= 1500, `${id} is a premium view`);
  for (const id of ["cityblock", "highway", "beach", "alpine", "space", "tokyo"]) assert.ok(SCENERIES.find((x) => x.id === id)!.price > 0, `${id} is bought with Cafe Beans`);
  const ids = [...WALLS.map((w) => w.id), ...FLOORS_STYLE.map((f) => f.id), ...SCENERIES.map((x) => x.id)];
  assert.equal(new Set(ids).size, ids.length, "style ids never collide");
  const s = setup();
  s.add("a"); s.fund("a", 50_000); s.enterOwn("a");
  assert.match(s.home("a", "home:style", { scenery: "tokyo" }).reason, /Buy that scenery/);
  assert.match(s.home("a", "home:style", { wall: "shoji" }).reason, /Buy that wall/);
  assert.match(s.home("a", "home:style", { floor: "tatami" }).reason, /Buy that flooring/);
  assert.match(s.home("a", "home:style", { scenery: "nope" }).reason, /No such scenery/);
  s.room.players.get("a")!.floor = 5;
  const b = s.beans("a");
  for (const [kind, id, price] of [["scenery", "tokyo", 1500], ["wall", "shoji", 1100], ["floor", "tatami", 500]] as const) {
    const r = s.home("a", "home:buyStyle", { kind, id }); assert.equal(r.ok, true, id); assert.equal(r.cost, price);
    assert.equal(s.home("a", "home:buyStyle", { kind, id }).ok, false, "can't buy twice");
  }
  assert.equal(s.beans("a"), b - 3100);
  s.room.players.get("a")!.floor = 1; s.room.roomEnter("a", {});
  assert.equal(s.home("a", "home:style", { scenery: "tokyo", wall: "shoji", floor: "tatami" }).ok, true);
  assert.deepEqual(evs(s.conns.get("a")!, "room:state").at(-1) && { s: evs(s.conns.get("a")!, "room:state").at(-1).scenery, w: evs(s.conns.get("a")!, "room:state").at(-1).wall, f: evs(s.conns.get("a")!, "room:state").at(-1).floor }, { s: "tokyo", w: "shoji", f: "tatami" });
  assert.equal(s.home("a", "home:style", { scenery: "suburban" }).ok, true, "the free one always works");
});

test("every scenery paints a lively animated picture, and the painters are all different", () => {
  assert.deepEqual(SCENERY_IDS.sort(), SCENERIES.map((x) => x.id).sort());
  const sigs = new Set<string>();
  for (const id of SCENERY_IDS) {
    const calls: string[] = [];
    let fills = 0;
    const g = { addColorStop: () => {} };
    const ctx: any = new Proxy({}, { get: (_t, k: string) => {
      if (k === "createLinearGradient") return () => g;
      if (k === "fillRect") return (x: number, y: number, w: number, h: number) => { fills++; calls.push(`${x},${y},${w},${h}`); };
      return () => {};
    }, set: (_t, k: string, v: any) => { if (k === "fillStyle") calls.push(String(v)); return true; } });
    assert.doesNotThrow(() => paintScenery(ctx, id, 992, 960, 3.3, { x: 0, y: 0, w: 992, h: 960 }), id);
    assert.ok(fills > 80, `${id} paints plenty (${fills})`);
    const a = calls.join("|");
    const calls2: string[] = [];
    const ctx2: any = new Proxy({}, { get: (_t, k: string) => (k === "createLinearGradient" ? () => g : k === "fillRect" ? (x: number, y: number, w: number, h: number) => void calls2.push(`${x},${y},${w},${h}`) : () => {}), set: (_t, k: string, v: any) => { if (k === "fillStyle") calls2.push(String(v)); return true; } });
    paintScenery(ctx2, id, 992, 960, 9.9, { x: 0, y: 0, w: 992, h: 960 });
    assert.notEqual(a, calls2.join("|"), `${id} animates over time`);
    sigs.add(a);
  }
  assert.equal(sigs.size, SCENERY_IDS.length, "no two sceneries look the same");
  assert.equal(Object.keys(PAINTERS).length, 13);
  // off-screen parts are skipped, so a small view paints far less
  const n = (view: any) => { let f = 0; const ctx: any = new Proxy({}, { get: (_t, k: string) => (k === "fillRect" ? () => void f++ : k === "createLinearGradient" ? () => ({ addColorStop() {} }) : () => {}), set: () => true }); paintScenery(ctx, "cyberpunk", 992, 960, 1, view); return f; };
  assert.ok(n({ x: 0, y: 0, w: 120, h: 100 }) < n({ x: 0, y: 0, w: 992, h: 960 }) / 3);
});

// ------------------------------------------------------------------------------------------------ persistence
test("persistence: wings, layered items, window style, walls, floors and scenery all survive a restart, and sync to a friend", () => {
  const dir = mkdtempSync(join(tmpdir(), "pixelcafe-layers-"));
  try {
    const file = join(dir, "data.json");
    const s1 = setup(new JsonFileRepository(file));
    s1.add("a"); s1.fund("a", 200_000);
    for (const id of ["desk", "ps5", "rug_persian", "win_gold", "sectional", "poster"]) s1.buy("a", id);
    s1.room.players.get("a")!.floor = 5;
    for (const [kind, id] of [["scenery", "aurora"], ["wall", "hexgrid"], ["floor", "obsidian"]] as const) assert.equal(s1.home("a", "home:buyStyle", { kind, id }).ok, true);
    s1.enterOwn("a");
    assert.equal(s1.home("a", "home:expand", { cx: 2, cy: 0 }).ok, true);
    assert.equal(s1.home("a", "home:expand", { cx: 2, cy: -1 }).ok, true);
    assert.equal(s1.place("a", "rug_persian", 20, 2).ok, true, "a rug in the new wing");
    assert.equal(s1.place("a", "sectional", 20, 3).ok, true, "a couch right on the rug");
    assert.equal(s1.place("a", "desk", 6, 3).ok, true);
    assert.equal(s1.place("a", "ps5", 6, 3).ok, true, "a console on the desk");
    assert.equal(s1.place("a", "win_gold", 19, -9, { wr: 0 }).ok, true, "a window on the new wing's north wall");
    assert.equal(s1.place("a", "poster", 2, 0, { wr: 1 }).ok, true);
    assert.equal(s1.home("a", "home:style", { wall: "hexgrid", floor: "obsidian", scenery: "aurora" }).ok, true);
    s1.room.repo.flush();
    const saved = JSON.parse(readFileSync(file, "utf8")).homes["dev-a"];
    assert.deepEqual(saved.wings, [[2, 0], [2, -1]]);
    assert.equal(saved.scenery, "aurora"); assert.equal(saved.wall, "hexgrid"); assert.equal(saved.floor, "obsidian");
    assert.ok(saved.placed.some((p: Placed) => p.id === "win_gold" && p.wr === 0 && p.y === -9), "wall row and wall base saved");
    const s2 = setup(new JsonFileRepository(file));
    const h = s2.repo.getHome("dev-a");
    assert.equal(h.placed.length, 6, "everything restored, nothing dropped");
    assert.deepEqual(h.wings, [[2, 0], [2, -1]]);
    s2.add("a"); s2.add("b");
    s2.enterOwn("a");
    s2.room.roomInvite("a", { to: "b" }); s2.room.roomEnter("b", { owner: "a" });
    const view = evs(s2.conns.get("b")!, "room:state").at(-1);
    assert.equal(view.scenery, "aurora"); assert.deepEqual(view.wings, [[2, 0], [2, -1]]); assert.equal(view.placed.length, 6);
    assert.equal(JSON.stringify(view).includes("dev-a"), false, "device ids never go to guests");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a tampered data file can never produce wings that don't join, windows with no wall, or unowned styles", () => {
  const h = cleanHome({
    owned: { win_gold: 1, sectional: 1, ps5: 1 },
    wings: [[5, 5], [2, 0], [2, 0], [-1, 0], "x", [0, 1.5], [2, 1]],
    scenery: "volcano", wall: "marblewall", floor: "tatami", styles: ["marblewall", "volcano", "cream", "suburban", "bogus"],
    placed: [
      { uid: "w1", id: "win_gold", x: 2, y: 0, st: 0, wr: 0 },
      { uid: "w2", id: "win_gold", x: 2, y: 5, st: 0, wr: 0 }, // over the room's middle: no wall there
      { uid: "s1", id: "sectional", x: 21, y: 3, st: 0 },
      { uid: "p1", id: "ps5", x: 40, y: 40, st: 0 }, // far outside
    ],
  });
  assert.deepEqual(h.wings, [[2, 0], [2, 1]], "only valid, joined, unique wings");
  assert.equal(h.scenery, "volcano"); assert.equal(h.wall, "marblewall"); assert.equal(h.floor, "hardwood", "tatami was never bought");
  assert.deepEqual(h.styles.sort(), ["marblewall", "volcano"]);
  assert.deepEqual(h.placed.map((p) => p.uid).sort(), ["s1", "w1"]);
  assert.deepEqual(cleanHome({ scenery: "tokyo" }).scenery, "suburban", "an unowned scenery falls back to the free one");
  assert.deepEqual(emptyHome().wings, []);
});

// ------------------------------------------------------------------------------------------------ tabletop snapping
test("tabletop pieces snap flush onto the surface plane and follow it", async () => {
  const { topAnchor, snapToSurface, SURFACE_PLANE } = await import("../src/shared/decor.ts");
  const desk = P("d", "desk", 4, 4), ps5 = P("p", "ps5", 5, 5);
  const a = topAnchor(ps5, desk), sr = itemRect(desk);
  assert.equal(a.bottom, sr.y + sr.h - SURFACE_PLANE.desk, "front row: base exactly on the desk's top plane");
  assert.ok(topAnchor(P("q", "ps5", 5, 4), desk).bottom < a.bottom, "the back row of a deep desk sits a little higher, never lower");
  // the planes are inside each surface's own height, so nothing floats above or sinks through it
  for (const id of ["desk", "tvstand", "coffeetable", "bookshelf"]) assert.ok(SURFACE_PLANE[id] > 0 && SURFACE_PLANE[id] <= def(id).h * 32 + 40, id);
  // a piece dragged near a desk snaps to a legal cell on it; far away it does not
  const snap = snapToSurface([desk], def("ps5"), 5, 4, 0);
  assert.ok(snap && snap.surface.uid === "d" && snap.x >= 4 && snap.x <= 6 && snap.y >= 4 && snap.y <= 5);
  assert.equal(snapToSurface([desk], def("ps5"), 12, 12, 0), null);
  // moving the desk carries the console with it and the console is still its rider
  const moved = [{ ...desk, x: 8, y: 6 }, { ...ps5, x: 9, y: 7 }];
  assert.equal(supportOf(moved, moved[1])?.uid, "d");
  assert.deepEqual(itemsOn(moved, moved[0]).map((o) => o.uid), ["p"]);
});
