/* eslint-disable @typescript-eslint/no-explicit-any */
// What an account keeps across logins and browsers: the character it last played as and the tutorials it finished.
// (Bug: logging in from guest mode looked like a fresh start: the pixel character was gone and the tutorials replayed.)
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { io as connect } from "socket.io-client";
import { createCafeServer } from "./app.ts";
import { Accounts, saveAccountPixels } from "./accounts.ts";
import { JsonFileRepository, MemoryRepository, cleanGuideKeys, sanitizeData, GUIDES_MAX } from "./repository.ts";

const sprite = (c: string) => Array.from({ length: 1024 }, (_, i) => (i % 3 === 0 ? c : ""));
const RED = sprite("#cc2222"), BLUE = sprite("#2244cc");
const PW = "correct horse battery";

test("account state: guide keys are validated, capped and de-duplicated", () => {
  assert.deepEqual(cleanGuideKeys(["intro", "floor2", "intro", "bad key", "x".repeat(41), 7, "<script>", "floor-3_a"]), ["intro", "floor2", "floor-3_a"]);
  assert.deepEqual(cleanGuideKeys("intro"), []);
  assert.equal(cleanGuideKeys(Array.from({ length: 500 }, (_, i) => `k${i}`)).length, GUIDES_MAX);
});

test("account state: saved on the account, survives a restart, bad data in the file is dropped", async () => {
  const repo = new MemoryRepository();
  const acc = new Accounts(repo);
  const g: any = acc.guest("1.1.1.1");
  const who = acc.verify(g.token)!;
  assert.deepEqual(acc.saved(g.token), {}, "a new account has nothing saved");
  saveAccountPixels(repo, who.accountId, RED);
  assert.deepEqual(acc.saveGuides(g.token, ["intro", "floor2", "nope nope"]), ["intro", "floor2"]);
  assert.deepEqual(acc.saveGuides(g.token, ["floor2", "floor3"]), ["intro", "floor2", "floor3"], "a union, no duplicates");
  assert.equal(acc.saveGuides("x".repeat(43), ["intro"]), null, "no session, no save");
  saveAccountPixels(repo, "someone-else-0001", RED); // not an account: ignored
  saveAccountPixels(repo, who.accountId, RED.slice(1)); // not a sprite: ignored
  assert.deepEqual(acc.saved(g.token)!.pixels, RED);
  assert.deepEqual(acc.saveGuides(g.token, [], true), [], "Replay Tutorials forgets them");
  acc.saveGuides(g.token, ["intro"]);
  // through the data file
  const raw = JSON.parse(JSON.stringify({ ...repo["data"] }));
  raw.accounts[who.accountId].pixels = ["#fff"]; // damaged
  raw.accounts[who.accountId].guides = ["intro", "bad key", 3];
  const clean = sanitizeData(raw);
  assert.equal(clean.accounts[who.accountId].pixels, undefined);
  assert.deepEqual(clean.accounts[who.accountId].guides, ["intro"]);
});

async function boot(file: string) {
  const srv = createCafeServer({ requireAuth: true, room: { repo: new JsonFileRepository(file) } });
  await new Promise<void>((r) => srv.http.listen(0, r));
  const url = `http://localhost:${(srv.http.address() as AddressInfo).port}`;
  const post = async (path: string, body: unknown, token?: string): Promise<any> =>
    (await fetch(url + path, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) })).json();
  const me = async (token: string): Promise<any> => (await fetch(url + "/auth/me", { headers: { authorization: `Bearer ${token}` } })).json();
  const enter = async (token: string, name: string, pixels: string[]) => {
    const s = connect(url, { transports: ["websocket"], forceNew: true });
    const j: any = await s.timeout(8000).emitWithAck("join", { token, name, pixels });
    return { s, j };
  };
  return { srv, url, post, me, enter };
}

test("logging in from guest mode: the account's character and finished tutorials come back, in a new browser and after a server restart", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pixelcafe-acct-")), file = join(dir, "data.json");
  let s = await boot(file);
  try {
    // an account that played as RED and finished two tutorials
    const reg = await s.post("/auth/register", { username: "ann_t", password: PW });
    assert.equal(reg.ok, true);
    assert.deepEqual((await s.me(reg.token)).pixels, undefined, "nothing saved until they play");
    const first = await s.enter(reg.token, "ann_t", RED);
    assert.equal(first.j.ok, true);
    assert.equal((await s.post("/auth/guides", { seen: ["intro", "floor2"] }, reg.token)).ok, true);
    first.s.emit("profile", { pixels: BLUE }); // switching characters in the cafe is remembered too
    await new Promise((r) => setTimeout(r, 400));
    first.s.close();
    assert.deepEqual((await s.me(reg.token)).pixels, BLUE);

    // a different browser: a brand-new guest, then logs in to the existing account
    const guest = await s.post("/auth/guest", {});
    assert.equal(guest.guest, true);
    assert.deepEqual(await s.me(guest.token), { ok: true, username: guest.username, alias: guest.alias, guest: true }, "the guest has nothing of Ann's");
    const login = await s.post("/auth/login", { username: "ann_t", password: PW });
    const saved = await s.me(login.token);
    assert.deepEqual(saved.pixels, BLUE, "the account's character is handed to the new browser");
    assert.deepEqual(saved.guides, ["intro", "floor2"], "and so are the tutorials it finished");

    // they are not handed to anyone else
    assert.equal((await s.me(guest.token)).pixels, undefined);

    // the server restarts: it is all still there
    s.srv.room.repo.flush();
    s.srv.close();
    s = await boot(file);
    const again = await s.post("/auth/login", { username: "ann_t", password: PW });
    const after = await s.me(again.token);
    assert.deepEqual(after.pixels, BLUE);
    assert.deepEqual(after.guides, ["intro", "floor2"]);

    // Replay Tutorials clears it for the account; bad input and strangers can't write
    assert.equal((await s.post("/auth/guides", { seen: ["x"] })).ok, false, "no session");
    assert.deepEqual((await s.post("/auth/guides", { seen: ["<b>", "floor4"], reset: true }, again.token)).guides, ["floor4"]);
    assert.deepEqual((await s.me(again.token)).guides, ["floor4"]);
  } finally { s.srv.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("the studio's train button: the drawn character is kept with the account before the cafe opens, and bad input is refused", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pixelcafe-acct-")), file = join(dir, "data.json");
  const s = await boot(file);
  try {
    const reg = await s.post("/auth/register", { username: "studio_t", password: PW });
    assert.equal((await s.post("/auth/character", { pixels: RED }, reg.token)).ok, true);
    assert.deepEqual((await s.me(reg.token)).pixels, RED, "saved without having to join the cafe first");
    assert.equal((await s.post("/auth/character", { pixels: BLUE })).ok, false, "no session");
    assert.equal((await s.post("/auth/character", { pixels: ["<script>"] }, reg.token)).ok, false, "not a sprite");
    assert.equal((await s.post("/auth/character", { pixels: RED.slice(0, 10) }, reg.token)).ok, false, "wrong size");
    assert.deepEqual((await s.me(reg.token)).pixels, RED, "a refused save changes nothing");
  } finally { s.srv.close(); rmSync(dir, { recursive: true, force: true }); }
});
