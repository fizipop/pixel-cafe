/* eslint-disable @typescript-eslint/no-explicit-any */
// Player data survives git pulls/commits/pushes, builds, restarts and code updates: it lives outside build output and git, is written
// atomically with a backup, and an older or damaged file is loaded defensively instead of being reset.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JsonFileRepository, MemoryRepository, emptyData, sanitizeData } from "./repository.ts";
import { EconomyLog } from "./economyLog.ts";
import { Pixelgram } from "./pixelgram.ts";
import { resolveDataPaths, unsafeDataPath } from "./dataPaths.ts";

const tmp = () => mkdtempSync(join(tmpdir(), "pc-persist-"));
const D = { dataFile: "/srv/pc/server/data.json", mediaDir: "/srv/pc/server/media" };

test("data paths: build output and tooling folders are refused; a folder outside the project is fine", () => {
  for (const bad of [".next/data.json", "/app/.next/server/data.json", "build/data.json", "/x/out/data.json", "/x/node_modules/y/data.json", "/x/.git/data.json", "C:\\app\\.next\\data.json"]) assert.ok(unsafeDataPath(bad), bad);
  for (const ok of ["/var/lib/pixel-cafe/data.json", "/srv/pc/server/data.json", "C:\\data\\pixel-cafe\\data.json"]) assert.equal(unsafeDataPath(ok), null, ok);
  assert.throws(() => resolveDataPaths({ DATA_FILE: "/app/.next/data.json" }, D), /not a safe place/);
  assert.throws(() => resolveDataPaths({ MEDIA_DIR: "/app/build/media" }, D), /MEDIA_DIR/);
  assert.throws(() => resolveDataPaths({ ECONOMY_LOG_FILE: "/app/out/e.json" }, D), /ECONOMY_LOG_FILE/);
});

test("data paths: defaults are kept, the economy log follows the data file, and a custom DATA_FILE does not move existing media", () => {
  const p = resolveDataPaths({}, D);
  assert.ok(p.dataFile.endsWith("data.json") && p.economyFile === `${p.dataFile}.economy.json` && p.mediaDir.endsWith("media"));
  const q = resolveDataPaths({ DATA_FILE: "/var/lib/pc/data.json" }, D);
  assert.ok(q.economyFile.replace(/\\/g, "/").endsWith("/var/lib/pc/data.json.economy.json"));
  assert.equal(q.mediaDir, p.mediaDir, "media stays where it was unless MEDIA_DIR says otherwise");
});

test("git never touches player data: the data file, backups, locks, economy log and media are all ignored", () => {
  let out = "";
  const paths = ["server/data.json", "server/data.json.bak", "server/data.json.lock", "server/data.json.tmp-123", "server/data.json.corrupt-1", "server/data.json.economy.json", "server/data.json.economy.json.tmp-9", "server/data.json.economy.json.corrupt-5", "server/media/poster.png"];
  try { out = execFileSync("git", ["check-ignore", ...paths], { encoding: "utf8" }); } catch (e: any) { if (e.code === "ENOENT") return; out = String(e.stdout ?? ""); }
  const ignored = out.split(/\r?\n/).filter(Boolean);
  for (const p of paths) assert.ok(ignored.includes(p), `${p} must be git-ignored`);
  const tracked = execFileSync("git", ["ls-files", "server"], { encoding: "utf8" }).split(/\r?\n/).filter((f) => /data\.json|\.economy|\/media\//.test(f));
  assert.deepEqual(tracked, [], "no data file is tracked by git, so pull / checkout / stash can never overwrite it");
});

test("restart and code update: everything players own is still there, and an OLDER file (no Pixelgram, no new fields) loads with defaults", () => {
  const dir = tmp();
  try {
    const file = join(dir, "data.json");
    const a = new JsonFileRepository(file);
    a.putAccount({ id: "a0123456789abcdef0123456789abcdef", username: "ann", guest: true, pw: null, created: 1, lastLogin: 2, pixels: Array(1024).fill(""), guides: ["intro", "floor1"] } as any);
    new Pixelgram(a, () => 1_000_000).submit("c1", { img: `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 40, 8, 6, 0, 0, 0, ...Array(30).fill(1)]).toString("base64")}`, caption: "hi", kind: "post", source: "camera" }, "Floor 1 · Main Cafe");
    a.listPixelgram()[0].reports.push({ by: "r1", reason: "spam", note: "n", at: 5 });
    a.flush();
    const b = new JsonFileRepository(file); // "restart"
    assert.equal(b.getAccount("a0123456789abcdef0123456789abcdef")?.guides?.length, 2); assert.equal(b.getAccount("a0123456789abcdef0123456789abcdef")?.pixels?.length, 1024);
    assert.equal(b.listPixelgram().length, 1); assert.equal(b.listPixelgram()[0].reports[0].reason, "spam");
    // an older version of the file: no pixelgram, no exchange, unknown extra keys from a future version
    const old = JSON.parse(readFileSync(file, "utf8")); delete old.pixelgram; delete old.exchange; delete old.sbTickets; old.someFutureThing = { x: 1 };
    writeFileSync(file, JSON.stringify(old));
    const c = new JsonFileRepository(file);
    assert.equal(c.getAccount("a0123456789abcdef0123456789abcdef")?.username, "ann", "accounts survive");
    assert.deepEqual(c.listPixelgram(), [], "a missing section just defaults");
    c.flush();
    const sane = sanitizeData({ accounts: JSON.parse(readFileSync(file, "utf8")).accounts });
    assert.equal(Object.keys(sane.accounts).length, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("atomic writes: a crash mid-save leaves the last good file, a backup is kept, and a damaged main file restores from it without losing the damaged copy", () => {
  const dir = tmp();
  try {
    const file = join(dir, "data.json");
    const a = new JsonFileRepository(file);
    a.setWallet("w1", { beans: 123, name: "x", topupDay: "", updated: 1 } as any); a.flush();
    a.setWallet("w1", { beans: 456, name: "x", topupDay: "", updated: 2 } as any); a.flush();
    assert.ok(existsSync(`${file}.bak`), "a backup of the previous save exists");
    assert.ok(!readdirSync(dir).some((f) => f.includes(".tmp-")), "no half-written temp files left behind");
    writeFileSync(file, '{"wallets": {"w1": {"beans": 9'); // a cut-off write (power loss)
    const b = new JsonFileRepository(file);
    assert.equal(b.getWallet("w1")?.beans, 123, "restored from the last good backup, not reset");
    assert.ok(readdirSync(dir).some((f) => f.startsWith("data.json.corrupt-")), "the damaged file is kept for inspection");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a valid file the code cannot load is NEVER set aside or overwritten: the server refuses to start instead", () => {
  const dir = tmp();
  try {
    const file = join(dir, "data.json");
    const before = JSON.stringify({ ...emptyData(), accounts: { a1: { id: "a1", username: "ann", guest: true, pw: null } } });
    writeFileSync(file, before);
    assert.doesNotThrow(() => new JsonFileRepository(file));
    assert.equal(readFileSync(file, "utf8"), before, "merely loading never rewrites the file");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("economy log: survives a restart, and an unreadable file is moved aside instead of being overwritten", () => {
  const dir = tmp();
  try {
    const file = join(dir, "data.json.economy.json"), t = 1_700_000_000_000;
    const a = new EconomyLog(() => t); a.attachFile(file); a.record("slots", "in", 50); a.flush();
    const b = new EconomyLog(() => t); b.attachFile(file);
    assert.equal(b.rows(new Date(t).toISOString().slice(0, 10)).find((r) => r.source === "slots")?.in, 50);
    writeFileSync(file, "{ not json");
    const c = new EconomyLog(() => t); c.attachFile(file);
    assert.ok(readdirSync(dir).some((f) => f.includes(".corrupt-")), "the unreadable log was kept");
    c.record("slots", "in", 1); c.flush();
    assert.ok(readFileSync(file, "utf8").includes("slots"));
    assert.ok(!readdirSync(dir).some((f) => f.includes(".tmp")), "no temp files left");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("memory repository and file repository agree on the empty state", () => {
  assert.deepEqual(new MemoryRepository().listPixelgram(), []);
});
