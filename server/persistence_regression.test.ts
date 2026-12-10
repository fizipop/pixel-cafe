/* eslint-disable @typescript-eslint/no-explicit-any */
// End-to-end regression for fresh vs returning accounts: a new guest plays, claims an account, the server "restarts" (everything is re-read
// from disk), the player logs back in, and the wallet, the daily top-up rule and the earn/spend log all carry over exactly once.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Accounts } from "./accounts.ts";
import { JsonFileRepository } from "./repository.ts";
import { Room, type Conn } from "./room.ts";
import { mulberry32, START_BEANS, TOPUP_BEANS } from "../src/shared/arcade.ts";
import { STAIRS } from "../src/shared/floors.ts";

const DAY = 86_400_000;
const pixels = Array.from({ length: 1024 }, (_, i) => (i % 7 === 0 ? "#ff0000" : ""));
const conn = (id: string): Conn => ({ id, emit: () => {}, emitVolatile: () => {} } as Conn);

function boot(dir: string, now: { t: number }) {
  const repo = new JsonFileRepository(join(dir, "data.json"));
  const room = new Room({ now: () => now.t, schedule: () => {}, repo, rng: mulberry32(3) } as any);
  const accounts = new Accounts(room.repo, { now: () => now.t });
  const economy = room.arcade.wallets.economy;
  economy.attachFile(join(dir, "data.json.economy.json"));
  const join_ = (sock: string, who: { accountId: string }, name = "Ann") => room.join(conn(sock), { name, pixels } as any, { accountId: who.accountId, admin: false }) as any;
  const day = () => economy.rows(new Date(now.t).toISOString().slice(0, 10));
  const row = (source: string) => day().find((r) => r.source === source);
  const stop = () => { economy.flush(); room.repo.flush(); };
  return { room, accounts, economy, join: join_, row, stop };
}

test("fresh then returning: wallet, daily top-up and the earn/spend log survive a server restart exactly once", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pixelcafe-regress-")), now = { t: Date.UTC(2026, 10, 24, 15, 0, 0) };
  try {
    // ---- a brand-new guest
    let s = boot(dir, now);
    const g = s.accounts.guest("10.0.0.1") as any;
    assert.equal(g.ok, true);
    const who = s.accounts.verify(g.token)!;
    const first = s.join("s1", who);
    assert.equal(first.ok, true);
    assert.equal(first.init.beans, START_BEANS, "a fresh wallet starts at the starting balance");
    assert.equal(first.init.topup, undefined, "no top-up on day one (you are not broke)");
    assert.equal(s.row("start")?.in, START_BEANS);
    const p = s.room.players.get("s1")!; p.state.x = STAIRS[1].spot.x; p.state.y = STAIRS[1].spot.y;
    assert.equal((s.room.goFloor("s1", { floor: 2 }) as any).ok, true);
    const spin: any = s.room.arcadeEvent("s1", "slots:spin" as any, { bet: 10 });
    assert.equal(spin.ok, true);
    const afterSpin = s.room.arcade.wallets.balance(who.accountId);
    assert.equal(s.row("slots")?.out, 10);

    // ---- claims a real account: same id, so nothing is lost
    const reg: any = await s.accounts.register("10.0.0.1", "ann_regress", "correct horse battery 9", { guestToken: g.token });
    assert.equal(reg.ok, true);
    assert.equal(s.accounts.verify(reg.token)!.accountId, who.accountId, "claiming a guest keeps the same account id");
    s.room.leave("s1");
    s.stop();

    // ---- the server restarts and the player logs in again
    now.t += 60 * 60_000;
    s = boot(dir, now);
    const login: any = await s.accounts.login("10.0.0.2", "ann_regress", "correct horse battery 9");
    assert.equal(login.ok, true);
    const back = s.accounts.verify(login.token)!;
    assert.equal(back.accountId, who.accountId);
    const again = s.join("s2", back, "ann_regress");
    assert.equal(again.init.beans, afterSpin, "the wallet carried over");
    assert.equal(again.init.topup, undefined);
    assert.equal(s.row("start")?.in, START_BEANS, "the starting balance is logged once, not again for a returning player");
    assert.equal(s.row("slots")?.out, 10, "the day's log continued from disk");
    const p2 = s.room.players.get("s2")!; p2.state.x = STAIRS[1].spot.x; p2.state.y = STAIRS[1].spot.y;
    assert.equal((s.room.goFloor("s2", { floor: 2 }) as any).ok, true);
    assert.equal((s.room.arcadeEvent("s2", "slots:spin" as any, { bet: 10 }) as any).ok, true);
    assert.equal(s.row("slots")?.out, 20, "new activity adds to the restored totals");

    // ---- a broke returning player gets the daily top-up once per day
    s.room.arcade.wallets.set(who.accountId, 2);
    s.room.leave("s2");
    const t1 = s.join("s3", back, "ann_regress");
    assert.equal(t1.init.topup?.amount ?? t1.init.topup, TOPUP_BEANS);
    assert.equal(s.room.arcade.wallets.balance(who.accountId), 2 + TOPUP_BEANS);
    s.room.arcade.wallets.set(who.accountId, 1);
    s.room.leave("s3");
    assert.equal(s.join("s4", back, "ann_regress").init.topup, undefined, "only one top-up per day");
    s.room.leave("s4");
    now.t += DAY;
    assert.ok(s.join("s5", back, "ann_regress").init.topup, "and again the next day");
    assert.equal(s.row("topup")?.in, TOPUP_BEANS, "the new day's log has its own top-up");
    s.stop();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
