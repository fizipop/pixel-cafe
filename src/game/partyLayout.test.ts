// Floor 4 (Party Games): the layout is collision-safe and reachable, every table has the seats its game needs, the NPC
// hosts are in the right places with lines and looks, and the elevator knows the floor.
import test from "node:test";
import assert from "node:assert/strict";
import { NavGrid } from "./pathing.ts";
import { WORLD_H, WORLD_W } from "./constants.ts";
import { FLOORS, FLOOR4_X, FLOOR7_X, FLOOR_NAMES, STAIRS, WORLD_TOTAL_W, clampToFloor, floorBounds, floorOfSeat, floorOfX, floorX0 } from "../shared/floors.ts";
import { DJ_BOOTH, PARTY_TABLES, loungeSeats, partySeats, partySolids, partyTable, partyWalls } from "./partyLayout.ts";
import { BOT_NAMES, PARTY_INFO, PARTY_KINDS, partySeatInfo } from "../shared/party/common.ts";
import { PARTY_CROWD } from "./crowd.ts";
import { LOOKS, renderNpcPixels } from "./npcArt.ts";
import { buildSeats } from "./layout.ts";

const nav = () => new NavGrid(WORLD_TOTAL_W, WORLD_H, [...partySolids(STAIRS[4].solid), ...partyWalls()]);

test("floor 4 is a real floor: named, in the shared world, clamped, with its own elevator", () => {
  assert.deepEqual(FLOORS, [1, 2, 3, 4, 5, 7]); // (Floor 6 is the private rooms: not on the elevator; Floor 7 is Bean Street Exchange)
  assert.match(FLOOR_NAMES[4], /Party Games/);
  assert.equal(floorX0(4), FLOOR4_X);
  assert.equal(WORLD_TOTAL_W, FLOOR7_X + WORLD_W, "Floor 7 (Bean Street Exchange) is the last room in the shared world, past the private rooms");
  assert.equal(floorOfX(FLOOR4_X + 300), 4);
  assert.equal(floorOfX(FLOOR4_X - 200), 3);
  assert.deepEqual(floorBounds(4), { x: FLOOR4_X, y: 0, w: WORLD_W, h: WORLD_H });
  assert.deepEqual(clampToFloor(4, 99999, -5), { x: FLOOR4_X + WORLD_W, y: 0 });
  assert.equal(floorOfSeat("f4-uno-1"), 4);
  assert.equal(floorOfSeat("f3-fire-1"), 3);
  assert.equal(STAIRS[4].spot.x, FLOOR4_X + 72);
});

test("five tables with the seats their games need, unique seat ids, and every seat is reachable from the elevator", () => {
  assert.deepEqual(PARTY_TABLES.map((t) => t.kind).sort(), [...PARTY_KINDS].sort());
  const seats = partySeats();
  assert.equal(new Set(seats.map((s) => s.id)).size, seats.length);
  for (const k of PARTY_KINDS) assert.equal(seats.filter((s) => partySeatInfo(s.id)?.kind === k).length, PARTY_INFO[k].seats, k);
  assert.equal(loungeSeats().length, 4, "lounge couches to wait on");
  const g = nav();
  const from = g.nearestFree(STAIRS[4].arrive.x, STAIRS[4].arrive.y)!;
  assert.ok(from);
  for (const s of seats) {
    // (a chair right against a table sits inside the path grid's padding, exactly like the Floor 1 cafe tables: what matters is that open floor is right beside it)
    const near = g.nearestFree(s.exit.x, s.exit.y, 2);
    assert.ok(near && Math.hypot(near.x - s.exit.x, near.y - s.exit.y) <= 26, `${s.id} has open floor beside its exit`);
    assert.ok(g.findPath(from, near!), `${s.id} is reachable`);
    assert.ok(s.exit.x > FLOOR4_X + 32 && s.exit.x < FLOOR4_X + WORLD_W - 32 && s.exit.y > 96 && s.exit.y < WORLD_H - 32, `${s.id} is inside the room`);
  }
  assert.ok(g.isFree(STAIRS[4].spot.x, STAIRS[4].spot.y) && g.findPath(from, STAIRS[4].spot));
  assert.ok(g.isFree(DJ_BOOTH.spot.x, DJ_BOOTH.spot.y) && g.findPath(from, DJ_BOOTH.spot));
  // all seats exist in the server's seat list too
  const all = new Set(buildSeats().map((s) => s.id));
  for (const s of seats) assert.ok(all.has(s.id));
});

test("tables are spaced so chairs and prompts never overlap", () => {
  for (let i = 0; i < PARTY_TABLES.length; i++) for (let j = i + 1; j < PARTY_TABLES.length; j++) {
    const a = PARTY_TABLES[i], b = PARTY_TABLES[j];
    const gapX = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w), gapY = Math.max(a.y, b.y) - Math.min(a.y + 90, b.y + 90);
    assert.ok(gapX >= 60 || gapY >= 20, `${a.kind} and ${b.kind} are apart`);
  }
  const seats = partySeats();
  for (let i = 0; i < seats.length; i++) for (let j = i + 1; j < seats.length; j++) {
    assert.ok(Math.hypot(seats[i].exit.x - seats[j].exit.x, seats[i].exit.y - seats[j].exit.y) >= 20, `${seats[i].id} / ${seats[j].id}`);
  }
  for (const t of PARTY_TABLES) assert.equal(partyTable(t.kind), t);
});

test("the party crew: a host per table, standing clear and reachable, with greetings, rules and a look each", () => {
  assert.ok(PARTY_CROWD.length >= 6);
  const g = nav();
  const from = g.nearestFree(STAIRS[4].arrive.x, STAIRS[4].arrive.y)!;
  const keep = [...partySeats().map((s) => ({ n: s.id, ...s.exit })), { n: "elevator", ...STAIRS[4].spot }, { n: "dj", ...DJ_BOOTH.spot }];
  const hosts = new Set<string>();
  for (const n of PARTY_CROWD) {
    assert.equal(n.floor, 4);
    assert.equal(n.behavior, "stander");
    assert.ok(g.isFree(n.home.x, n.home.y), `${n.id} is not inside furniture`);
    assert.ok(g.findPath(from, n.home), `${n.id} is reachable`);
    for (const k of keep) assert.ok(Math.hypot(k.x - n.home.x, k.y - n.home.y) >= 24, `${n.id} stands on ${k.n}`);
    assert.ok(n.greet?.length && n.lines.length >= 4 && new Set(n.lines).size === n.lines.length, `${n.id} has things to say`);
    assert.ok(LOOKS[n.id], `${n.id} has a look`);
    assert.equal(renderNpcPixels(LOOKS[n.id]).length, 1024);
    hosts.add(n.name);
  }
  // the bots that join each table carry the host NPCs' names
  for (const [kind, host] of [["spell", "Webster"], ["uno", "Ollie"], ["sketch", "Doodle"], ["trivia", "Quizzy"], ["bomb", "Fuse"]] as const) {
    assert.ok(hosts.has(host), `${host} stands on Floor 4`);
    assert.ok(BOT_NAMES[kind].includes(host), `${host} joins the ${kind} table as a bot`);
  }
  assert.equal(new Set(PARTY_CROWD.map((n) => renderNpcPixels(LOOKS[n.id]).join())).size, PARTY_CROWD.length, "distinct sprites");
  const rules = PARTY_CROWD.flatMap((n) => n.lines).join(" ");
  assert.match(rules, /Cafe Beans/);
  assert.match(rules, /free|Free/);
});
