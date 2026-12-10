/* eslint-disable @typescript-eslint/no-explicit-any */
// Logging in brings the account's character and finished tutorials into this browser before the game starts (no server needed: fetch is faked).
import assert from "node:assert/strict";
import { test } from "node:test";
import { adoptAccountCharacter, getActiveId, loadCharacters, saveCharacter } from "./characters.ts";
import { guides } from "./guides.ts";
import { restoreAccount, stopAccountSync } from "../net/account.ts";

const sprite = (c: string) => Array.from({ length: 1024 }, (_, i) => (i % 4 === 0 ? c : ""));
const RED = sprite("#cc2222"), BLUE = sprite("#2244cc"), GREEN = sprite("#22cc44");
const TOKEN = "t".repeat(43);

const fakeStorage = () => {
  const m = new Map<string, string>();
  (globalThis as any).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k) };
  return m;
};

test("adoptAccountCharacter: the account's sprite becomes the active character, without duplicating one this browser already has", () => {
  fakeStorage();
  const guest = saveCharacter({ name: "Guest guy", pixels: GREEN }).character; // what the guest in this browser had drawn
  const a = adoptAccountCharacter("Ann", BLUE)!;
  assert.deepEqual(a.pixels, BLUE);
  assert.equal(getActiveId(), a.id, "walks in as the account's character, not the guest's");
  assert.equal(loadCharacters().length, 2, "the guest's own character is still saved");
  assert.ok(loadCharacters().some((c) => c.id === guest.id));
  const again = adoptAccountCharacter("Ann", BLUE)!; // every login/reload
  assert.equal(again.id, a.id);
  assert.equal(loadCharacters().length, 2, "no duplicate each time");
  const mine = saveCharacter({ name: "Mine", pixels: RED }).character;
  assert.equal(adoptAccountCharacter("Ann", RED)!.id, mine.id, "a sprite already saved here is just made active");
  assert.equal(loadCharacters().length, 3);
  assert.equal(adoptAccountCharacter("Ann", ["#fff"]), null, "not a sprite: nothing changes");
  assert.equal(getActiveId(), mine.id);
});

test("restoreAccount: a guest logging in to an existing account gets its character and tutorial state, and its later progress is saved back", async () => {
  fakeStorage();
  const calls: { url: string; body?: any }[] = [];
  const serverGuides = ["intro", "floor2"];
  (globalThis as any).fetch = async (url: string, init: any = {}) => {
    calls.push({ url, body: init.body ? JSON.parse(init.body) : undefined });
    const body = url.endsWith("/auth/me") ? { ok: true, pixels: BLUE, guides: serverGuides } : { ok: true };
    return { json: async () => body };
  };
  // this browser was used as a guest: it has its own character and had finished the Floor 3 tour
  saveCharacter({ name: "Guest", pixels: GREEN });
  guides.request("floor3"); guides.finish();
  await restoreAccount({ token: TOKEN, username: "Ann", guest: false });
  assert.deepEqual(loadCharacters().find((c) => c.id === getActiveId())?.pixels, BLUE, "the account's pixel character is loaded, nothing to re-save");
  assert.equal(guides.seen("intro.Ann"), true, "the intro does not replay");
  assert.equal(guides.request("floor2"), false);
  assert.equal(guides.request("intro", "intro.Ann"), false);
  const upload = calls.find((c) => c.url.endsWith("/auth/guides"));
  assert.deepEqual(upload?.body, { seen: ["floor3"], reset: false }, "what the guest browser had finished is added to the account");
  // later progress goes to the account
  guides.request("floor4"); guides.finish();
  assert.deepEqual(calls.at(-1)?.body, { seen: ["floor4"], reset: false });
  guides.reset();
  assert.deepEqual(calls.at(-1)?.body, { seen: [], reset: true });
  stopAccountSync();
  const n = calls.length;
  guides.request("floor5"); guides.finish();
  assert.equal(calls.length, n, "logged out: nothing is sent");
  // an unreachable server must not break entering the game
  (globalThis as any).fetch = async () => { throw new Error("down"); };
  await restoreAccount({ token: TOKEN, username: "Ann", guest: false });
  stopAccountSync();
});
