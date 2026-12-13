/* eslint-disable @typescript-eslint/no-explicit-any */
// The server side of multi-entry play: Plinko multi-drop and the Big Prize Wheel are settled in one call.
import test from "node:test";
import assert from "node:assert/strict";
import { Room, type Conn } from "./room.ts";
import { MemoryRepository } from "./repository.ts";
import { STAIRS } from "../src/shared/floors.ts";
import { mulberry32 } from "../src/shared/arcade.ts";
import { plinkoMult, plinkoRun } from "../src/shared/casino.ts";
import { WHEEL_WEDGES } from "../src/shared/wheel.ts";

function fake(id: string): Conn {
  return { id, emit: () => {}, emitVolatile: () => {} };
}
const pixels = Array.from({ length: 1024 }, (_, i) => (i % 7 === 0 ? "#ff0000" : ""));

function setup(seed = 5, beans = 5000) {
  const room = new Room({ startBeans: 50, now: () => Date.UTC(2026, 10, 24, 15), schedule: () => {}, repo: new MemoryRepository(), rng: mulberry32(seed) });
  assert.equal(room.join(fake("a"), { clientId: "dev-a", name: "Ann", pixels, beans }).ok, true);
  const p = room.players.get("a")!;
  p.state.x = STAIRS[1].spot.x; p.state.y = STAIRS[1].spot.y;
  assert.equal(room.goFloor("a", { floor: 2 }).ok, true);
  const call = (ev: any, d?: any) => room.arcadeEvent("a", ev, d) as any;
  const beans$ = () => room.arcade.wallets.balance("dev-a");
  return { room, call, beans: beans$ };
}

test("plinko multi-drop: stake taken once, every ball replays from its seed, payouts add up and are credited once", () => {
  const { call, beans } = setup();
  const start = beans();
  for (const count of [1, 5, 10, 25]) {
    const before = beans();
    const r = call("plinko:batch", { bet: 10, gate: 1, count });
    assert.equal(r.ok, true);
    assert.equal(r.balls.length, count);
    let sum = 0;
    for (const b of r.balls) {
      const run = plinkoRun(b.seed, 1);
      assert.deepEqual(run.path, b.path);
      assert.equal(run.slot, b.slot);
      assert.equal(b.mult, plinkoMult(1, b.slot));
      assert.equal(b.win, Math.floor(10 * b.mult));
      sum += b.win;
    }
    assert.equal(r.totalWin, sum);
    assert.equal(beans(), before - 10 * count + sum, `${count} balls settle exactly once`);
    assert.equal(r.beans, beans());
  }
  assert.notEqual(beans(), start);
});

test("plinko multi-drop refuses odd batch sizes and a batch the wallet cannot cover (nothing is taken)", () => {
  const { call, beans } = setup(1, 100);
  const before = beans();
  assert.equal(call("plinko:batch", { bet: 10, gate: 1, count: 7 }).ok, false);
  assert.equal(call("plinko:batch", { bet: 10, gate: 1, count: 1000 }).ok, false);
  assert.equal(call("plinko:batch", { bet: 10, gate: 5, count: 5 }).ok, false);
  assert.equal(call("plinko:batch", { bet: 0, gate: 1, count: 5 }).ok, false);
  const broke = call("plinko:batch", { bet: 50, gate: 1, count: 25 });
  assert.equal(broke.ok, false);
  assert.match(broke.reason, /Not enough/);
  assert.equal(beans(), before);
});

test("wheel: multi-spin settles every spin once, and the results are real wedges", () => {
  const { call, beans } = setup(11);
  for (const count of [1, 5, 10]) {
    const before = beans();
    const r = call("wheel:spin", { bet: 10, count });
    assert.equal(r.ok, true);
    assert.equal(r.spins.length, count);
    let sum = 0;
    for (const s of r.spins) {
      assert.equal(s.wedge, s.steps.at(-1));
      assert.equal(s.mult, WHEEL_WEDGES[s.wedge].mult);
      assert.ok(!WHEEL_WEDGES[s.wedge].respin);
      assert.equal(s.win, Math.floor(10 * s.mult));
      sum += s.win;
    }
    assert.equal(r.totalWin, sum);
    assert.equal(beans(), before - 10 * count + sum);
  }
});

test("wheel: bad bets, bad spin counts and an empty wallet are refused without touching the balance", () => {
  const { call, beans } = setup(2, 60);
  const before = beans();
  assert.equal(call("wheel:spin", { bet: 10, count: 3 }).ok, false);
  assert.equal(call("wheel:spin", { bet: 9999, count: 1 }).ok, false);
  assert.equal(call("wheel:spin", { bet: 10.5, count: 1 }).ok, false);
  assert.equal(call("wheel:spin", { bet: 50, count: 10 }).ok, false);
  assert.equal(beans(), before);
});

test("wheel and plinko batches only work on the arcade floor", () => {
  const { room } = setup();
  const p = room.players.get("a")!;
  p.floor = 1;
  assert.equal((room.arcadeEvent("a", "wheel:spin", { bet: 10, count: 1 }) as any).ok, false);
  assert.equal((room.arcadeEvent("a", "plinko:batch", { bet: 10, gate: 1, count: 5 }) as any).ok, false);
});
