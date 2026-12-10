import assert from "node:assert/strict";
import { test } from "node:test";
import { GUIDES, Guides, type Storage } from "./guides.ts";

const mem = (): Storage & { m: Map<string, string> } => { const m = new Map<string, string>(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }; };

test("guides: every feature has at least one step, with real text", () => {
  for (const [id, g] of Object.entries(GUIDES)) { assert.ok(g.steps.length >= 1, id); for (const s of g.steps) assert.ok(s.text.length > 10); }
  for (const id of ["intro", "myroom", "exchange", "vials", "bowling", "boxing"]) assert.ok(id in GUIDES, id);
});

test("guides: steps advance, finishing marks it seen, and it never shows twice", () => {
  const st = mem(), g = new Guides(st);
  assert.equal(g.request("bowling"), true);
  assert.equal(g.current?.step, 0);
  g.next(); g.next(); assert.equal(g.current?.step, 2);
  g.back(); assert.equal(g.current?.step, 1);
  while (g.current) g.next(); // past the last step: done
  assert.equal(g.current, null);
  assert.equal(g.request("bowling"), false, "already seen");
  assert.equal(new Guides(st).request("bowling"), false, "and remembered across visits");
});

test("guides: skipping counts as seen; another guide never interrupts the one on screen", () => {
  const g = new Guides(mem());
  assert.equal(g.request("intro"), true);
  assert.equal(g.request("vials"), false, "busy");
  g.finish(); // skip
  assert.equal(g.request("intro"), false);
  assert.equal(g.request("vials"), true, "the vial guide is still unseen");
});

test("guides: each feature is tracked on its own, the intro per player name, and reset brings them back", () => {
  const st = mem(), g = new Guides(st);
  g.request("intro", "intro.ann"); g.finish();
  assert.equal(g.request("intro", "intro.bob"), true, "a different player still gets the intro");
  g.finish();
  assert.equal(g.request("intro", "intro.ann"), false);
  g.reset(); assert.equal(g.request("intro", "intro.ann"), true);
});

test("guides: subscribers hear every change", () => {
  const g = new Guides(mem()); let n = 0; const off = g.subscribe(() => n++);
  g.request("exchange"); g.finish(); off(); g.request("vials");
  assert.equal(n, 2);
});

test("guides: Skip All ends this guide and every other one until Replay Tutorials", () => {
  const st = mem(), g = new Guides(st);
  g.request("floor2"); g.request("bowling", "bowling", { queue: true });
  g.skipAll();
  assert.equal(g.current, null);
  assert.equal(g.request("mines"), false); assert.equal(g.request("floor8"), false);
  assert.equal(new Guides(st).request("exchange"), false, "remembered");
  const before = g.resets; g.reset();
  assert.equal(g.resets, before + 1);
  assert.equal(g.request("mines"), true, "Replay Tutorials brings them back");
});

test("guides: a queued floor guide waits its turn and is dropped if it no longer applies", () => {
  const g = new Guides(mem()); let floor = 2;
  g.request("intro");
  assert.equal(g.request("floor2", "floor2", { queue: true, valid: () => floor === 2 }), false, "waits");
  assert.equal(g.request("floor8", "floor8", { queue: true, valid: () => floor === 8 }), false, "waits");
  floor = 8; // the player rode on to the ring before the intro finished
  g.finish();
  assert.equal(g.current?.id, "floor8", "the stale Floor 2 guide is skipped, Floor 8 plays");
  g.finish(); assert.equal(g.current, null);
  assert.equal(g.request("floor2"), true, "Floor 2's guide was never marked seen");
});

test("guides: every floor and every arcade machine has its own spy walkthrough", async () => {
  const { MACHINES } = await import("../game/arcadeLayout.ts");
  for (const f of [1, 2, 3, 4, 5, 7, 8]) assert.ok(`floor${f}` in GUIDES, `floor ${f}`);
  for (const id of ["intro", "elevator", "myroom", "exchange", "vials", "mines", "moon", "penguin", "fighter", "board", "sportsbook", "bowling", "boxing"]) assert.ok(id in GUIDES, id);
  const games = new Set(MACHINES.map((m) => m.game));
  for (const id of ["mines", "moon", "penguin", "fighter", "board", "sportsbook", "bowling"]) assert.ok(games.has(id as never), `${id} is a real machine`);
  const worldIds = GUIDES.floor2.steps.map((s) => /^w:machine:(.+)$/.exec(s.target ?? "")?.[1]).filter(Boolean);
  for (const id of worldIds) assert.ok(MACHINES.some((m) => m.id === id), `cabinet ${id} exists`);
});

test("guides: locate finds world objects through the game, and nothing for unknown targets", () => {
  const g = new Guides(mem());
  g.setWorld((n) => (n === "tv" ? { left: 10, top: 20, right: 110, bottom: 60 } : null));
  assert.deepEqual(g.locate("w:tv", null), { left: 10, top: 20, right: 110, bottom: 60 });
  assert.equal(g.locate("w:nothing", null), null);
  assert.equal(g.locate(null, null), null);
  assert.equal(g.locate("settings", null), null, "no document, no element");
});

test("guides: Skip ends only the tip on screen, later floors and games still get theirs", () => {
  const st = mem(), g = new Guides(st);
  g.request("intro");
  g.finish(); // what the Skip button does
  assert.equal(g.current, null);
  assert.equal(g.request("intro"), false, "the skipped tip does not come back");
  assert.equal(g.request("floor2"), true, "but a new floor's tip still plays");
  g.finish();
  assert.equal(g.request("mines"), true, "and so does a game's");
  assert.equal(new Guides(st).request("floor8"), true, "even after a reload");
});

test("guides: replay reopens a tip on demand without touching seen state, either way", () => {
  const st = mem(), g = new Guides(st);
  assert.equal(g.replay("floor2"), true, "an unseen tip can be previewed");
  assert.equal(g.current?.replay, true);
  while (g.current) g.next();
  assert.equal(g.request("floor2"), true, "previewing did not mark it seen, so the first-visit tip still plays");
  g.finish();
  const before = [...st.m.entries()].sort().join("|");
  assert.equal(g.replay("floor2"), true, "a seen tip can be reopened");
  g.finish();
  assert.equal([...st.m.entries()].sort().join("|"), before, "storage is byte-for-byte the same after a replay");
  g.skipAll();
  assert.equal(g.replay("mines"), true, "even after Skip All");
  g.finish();
  assert.equal(g.request("mines"), false, "Skip All is still in force");
});

test("guides: adopting what the account finished marks it seen without reporting it back or opening anything", () => {
  const st = mem(), g = new Guides(st), sent: string[] = [];
  g.setSync({ mark: (k) => void sent.push(k), reset: () => void sent.push("RESET") });
  g.adopt(["intro", "floor2", "bowling"], "Ann");
  assert.equal(g.seen("intro.Ann"), true, "the account's intro covers whatever name it is playing under");
  assert.equal(g.seen("floor2"), true);
  assert.equal(g.request("bowling"), false);
  assert.equal(g.request("intro", "intro.Ann"), false, "no replay of the intro on login");
  assert.equal(g.current, null);
  assert.deepEqual(sent, [], "adopting never writes back");
  assert.equal(new Guides(st).seen("floor2"), true, "and it is kept on this device too");
  assert.equal(g.request("floor3"), true, "anything the account has not finished still plays");
});

test("guides: finishing reports once to the account; Tips replays never do; Replay Tutorials and Skip All are reported", () => {
  const g = new Guides(mem()), sent: string[] = [];
  g.setSync({ mark: (k) => void sent.push(k), reset: () => void sent.push("RESET") });
  g.request("intro", "intro.Ann"); g.finish();
  g.request("floor1"); g.finish();
  assert.deepEqual(sent, ["intro", "floor1"], "the name is dropped from the intro key");
  g.replay("floor1"); g.finish();
  assert.deepEqual(sent, ["intro", "floor1"], "a replay changes nothing");
  g.skipAll();
  g.reset();
  assert.deepEqual(sent, ["intro", "floor1", "__all", "RESET"]);
  g.setSync(null);
  g.request("floor2"); g.finish(); // no account: just this browser, no error
  assert.equal(g.seen("floor2"), true);
});

test("guides: exportSeen hands this browser's finished tutorials to an account (names folded into one intro; Skip All as itself)", () => {
  const g = new Guides(mem());
  g.request("intro", "intro.guest_ab12"); g.finish(); g.request("floor2"); g.finish();
  assert.deepEqual(g.exportSeen().sort(), ["floor2", "intro"]);
  g.skipAll();
  assert.deepEqual(g.exportSeen(), ["__all"]);
  assert.deepEqual(new Guides(mem()).exportSeen(), []);
});
