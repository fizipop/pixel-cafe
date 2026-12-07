import test from "node:test";
import assert from "node:assert/strict";
import { FirstGoals, GOALS } from "./firstGoals.ts";

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };

test("first goals: tick off once each, persist per name, finish after the last", () => {
  const store = mem();
  const g = new FirstGoals(store);
  assert.equal(g.visible, false, "nothing before join");
  g.load("Ann");
  assert.equal(g.visible, true);
  assert.equal(g.complete("say"), false);
  assert.equal(g.complete("say"), false, "ticking twice changes nothing");
  assert.deepEqual(g.state.done, ["say"]);
  const again = new FirstGoals(store); again.load("Ann");
  assert.deepEqual(again.state.done, ["say"], "remembered");
  const bob = new FirstGoals(store); bob.load("Bob");
  assert.deepEqual(bob.state.done, [], "per player");
  g.complete("board");
  assert.equal(g.complete("ride"), true, "the last goal reports completion");
  assert.equal(g.visible, false, "hidden once everything is done");
  assert.equal(GOALS.length, 3);
});

test("first goals: dismissing hides the list for good, and the state object is stable until it changes", () => {
  const store = mem();
  const g = new FirstGoals(store);
  g.load("Cy");
  const a = g.state;
  assert.equal(g.state, a);
  g.hide();
  assert.equal(g.visible, false);
  const again = new FirstGoals(store); again.load("Cy");
  assert.equal(again.visible, false);
});
