import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyPixels } from "./editor.ts";
import { saveAndBoard, type LaunchDeps } from "./studioLaunch.ts";

const drawn = () => { const p = emptyPixels(); p[100] = "#cc2222"; return p; };
const harness = (over: Partial<LaunchDeps> = {}) => {
  const log: string[] = [];
  const deps: LaunchDeps = {
    save: (c) => { log.push("save"); return { ok: true, character: { id: c.id ?? "c1", name: c.name, pixels: c.pixels, updatedAt: 1 } }; },
    setActive: (id) => void log.push(`active:${id}`),
    pushToAccount: async () => { log.push("account"); return true; },
    armArrival: () => void log.push("arm"),
    ...over,
  };
  return { log, deps };
};

test("studio launch: saves locally, makes it active, keeps it with the account, then arms the arrival (in that order)", async () => {
  const { log, deps } = harness();
  const r = await saveAndBoard({ name: "Mo", pixels: drawn() }, deps);
  assert.ok(r.ok && r.account);
  assert.deepEqual(log, ["save", "active:c1", "account", "arm"]);
});

test("studio launch: an empty canvas goes nowhere", async () => {
  const { log, deps } = harness();
  assert.deepEqual(await saveAndBoard({ name: "x", pixels: emptyPixels() }, deps), { ok: false, reason: "blank" });
  assert.deepEqual(log, []);
});

test("studio launch: if the browser can't store the character nobody is sent to the cafe", async () => {
  const { log, deps } = harness({ save: (c) => ({ ok: false, character: { id: "c1", name: c.name, pixels: c.pixels, updatedAt: 1 } }) });
  assert.deepEqual(await saveAndBoard({ name: "x", pixels: drawn() }, deps), { ok: false, reason: "storage" });
  assert.deepEqual(log, []);
});

test("studio launch: logged out, or an unreachable/failing account, still boards the train", async () => {
  const out = harness({ pushToAccount: undefined });
  const a = await saveAndBoard({ name: "x", pixels: drawn() }, out.deps);
  assert.ok(a.ok && !a.account); assert.ok(out.log.includes("arm"));
  const down = harness({ pushToAccount: async () => { throw new Error("offline"); } });
  const b = await saveAndBoard({ name: "x", pixels: drawn() }, down.deps);
  assert.ok(b.ok && !b.account); assert.ok(down.log.includes("arm"));
});

test("studio launch: editing an existing character keeps its id", async () => {
  const { deps } = harness();
  const r = await saveAndBoard({ id: "keep-me", name: "x", pixels: drawn() }, deps);
  assert.ok(r.ok && r.character.id === "keep-me");
});
