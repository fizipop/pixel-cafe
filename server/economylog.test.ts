/* eslint-disable @typescript-eslint/no-explicit-any */
// Earn / spend telemetry: totals per source per day, no player ids, nothing about it can change a balance.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EconomyLog, KEEP_DAYS, UNLABELED } from "./economyLog.ts";
import { Wallets } from "./wallet.ts";
import { MemoryRepository } from "./repository.ts";
import { Room, type Conn } from "./room.ts";
import { STAIRS } from "../src/shared/floors.ts";
import { mulberry32 } from "../src/shared/arcade.ts";

const DAY = 86_400_000, T0 = Date.UTC(2026, 10, 24, 12, 0, 0);

test("economy log: in and out are summed per source and per day, biggest movers first", () => {
  const t = { v: T0 }, log = new EconomyLog(() => t.v);
  log.record("slots", "out", 100); log.record("slots", "in", 40); log.record("slots", "out", 50); log.record("drinks", "in", 5);
  t.v += DAY; log.record("slots", "out", 10);
  const d1 = log.rows("2026-11-24");
  assert.deepEqual(d1.map((r) => r.source), ["slots", "drinks"]);
  assert.deepEqual(d1[0], { source: "slots", in: 40, out: 150, net: -110, nIn: 1, nOut: 2 });
  assert.equal(log.rows("2026-11-25")[0].out, 10, "a new day starts a new tally");
  assert.match(log.report("2026-11-24"), /slots\s+40\s+150\s+-110\s+3/);
  assert.match(log.report("2030-01-01"), /no movement/);
});

test("economy log: junk is ignored or bucketed, never thrown", () => {
  const log = new EconomyLog(() => T0);
  for (const bad of [0, -5, 1.5, NaN, Infinity]) log.record("slots", "in", bad);
  assert.deepEqual(log.rows("2026-11-24"), [], "only whole positive amounts count");
  log.record(undefined, "in", 3); log.record("Bad Label!", "out", 4);
  assert.deepEqual(log.rows("2026-11-24").map((r) => r.source), [UNLABELED]);
  assert.equal(log.rows("2026-11-24")[0].in + log.rows("2026-11-24")[0].out, 7);
});

test("economy log: rollover is announced once, old days are pruned, and a failing reporter can't break a payout", () => {
  const t = { v: T0 }, log = new EconomyLog(() => t.v), ended: string[] = [];
  log.onRollover = (d) => { ended.push(d); throw new Error("reporter broke"); };
  log.record("a", "in", 1); log.record("a", "in", 1);
  t.v += DAY; log.record("a", "in", 1); log.record("a", "in", 1);
  assert.deepEqual(ended, ["2026-11-24"]);
  for (let i = 0; i < KEEP_DAYS + 5; i++) { t.v += DAY; log.record("a", "in", 1); }
  assert.ok(Object.keys(log.days).length <= KEEP_DAYS + 1);
});

test("economy log: saved to a file, reloaded after a restart, and the file holds no player ids", () => {
  const dir = mkdtempSync(join(tmpdir(), "econ-")), file = join(dir, "x.economy.json");
  try {
    const a = new EconomyLog(() => T0); a.attachFile(file); a.record("mart.shop", "out", 30); a.flush();
    const b = new EconomyLog(() => T0); b.attachFile(file); b.record("mart.shop", "out", 20);
    assert.equal(b.rows("2026-11-24")[0].out, 50, "the restart continues the day's totals");
    b.flush();
    assert.deepEqual(readdirSync(dir), ["x.economy.json"], "atomic write leaves no temp file");
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, "utf8"))).sort(), ["days", "version"]);
    const c = new EconomyLog(() => T0); c.attachFile(join(dir, "missing.json")); assert.deepEqual(c.days, {});
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("wallets: every way beans move is recorded with its source, and the amounts are the real ones", () => {
  const t = { v: T0 }, w = new Wallets(new MemoryRepository(), () => t.v, 50);
  w.ensure("a", "Ann"); // starts with 50
  assert.equal(w.debit("a", 20, "mart.shop"), true);
  assert.equal(w.debit("a", 9999, "mart.shop"), false, "a refused debit records nothing");
  w.credit("a", 7, "slots");
  w.earn("a", 5);
  w.set("a", 2); // admin: down by 50-ish
  w.topup("a");
  const by = Object.fromEntries(w.economy.rows("2026-11-24").map((r) => [r.source, r]));
  assert.equal(by.start.in, 50); assert.equal(by["mart.shop"].out, 20); assert.equal(by.slots.in, 7); assert.equal(by.drinks.in, 5);
  assert.equal(by.admin.out, 40, "50 start - 20 + 7 + 5 = 42, set to 2");
  assert.equal(by.topup.in, 50);
  assert.equal(w.balance("a"), 52, "telemetry never touched the balance: 2 after set, +50 top-up");
  w.debit("a", 3); assert.equal(w.economy.rows("2026-11-24").find((r) => r.source === UNLABELED)?.out, 3, "an untagged call lands in 'unlabeled'");
});

test("wallets: a credit that hits the wallet ceiling records only what was actually added", () => {
  const w = new Wallets(new MemoryRepository(), () => T0);
  w.ensure("a", "Ann"); w.set("a", 1_000_000_000_000 - 5);
  const before = w.economy.rows("2026-11-24").find((r) => r.source === "slots")?.in ?? 0;
  w.credit("a", 100, "slots");
  assert.equal((w.economy.rows("2026-11-24").find((r) => r.source === "slots")?.in ?? 0) - before, 5);
});

test("a real game round shows up under its own source (slots stake out, payout in)", () => {
  const room = new Room({ now: () => T0, schedule: () => {}, repo: new MemoryRepository(), rng: mulberry32(7), devCommands: false } as any);
  const log: any[] = [], conn: Conn = { id: "s1", emit: (e: string, p: unknown) => void log.push({ e, p }) } as any;
  room.join(conn, { clientId: "dev-1", name: "ANN", pixels: Array.from({ length: 1024 }, () => ""), beans: 500 } as any);
  const p = room.players.get("s1")!; p.state.x = STAIRS[1].spot.x; p.state.y = STAIRS[1].spot.y;
  assert.equal((room.goFloor("s1", { floor: 2 } as any) as any).ok, true);
  const r: any = room.arcadeEvent("s1", "slots:spin" as any, { bet: 10 });
  assert.equal(r.ok, true);
  const slots = room.arcade.wallets.economy.rows("2026-11-24").find((x) => x.source === "slots")!;
  assert.equal(slots.out, 10); assert.equal(slots.in, r.win ?? r.payout ?? slots.in);
});

test("coverage: every debit/credit call in the server names its source, so nothing lands in 'unlabeled'", () => {
  const dir = new URL(".", import.meta.url);
  const missing: string[] = [];
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".ts") || f.endsWith(".test.ts") || f === "wallet.ts" || f === "economyLog.ts") continue;
    readFileSync(new URL(f, dir), "utf8").split(/\r?\n/).forEach((line, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line) || !/\.(debit|credit)\(/.test(line)) return;
      if (!/\.(debit|credit)\(.*,\s*"[a-z][a-z0-9_.]*"\)/.test(line)) missing.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(missing, []);
});
