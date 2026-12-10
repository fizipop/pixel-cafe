import test from "node:test";
import assert from "node:assert/strict";
import { MILESTONES, goalCandidates, ladder, type Owned } from "./goalLadder.ts";
import { DECOR, MAX_WINGS, STARTER_PACK } from "../shared/decor.ts";
import { PETS } from "../shared/pets.ts";

const none: Owned = { owned: {}, pets: [], styles: [], wings: 0 };

test("goal ladder: a brand-new player (50 beans) is pointed at the cheapest thing in reach", () => {
  const l = ladder(50, none);
  assert.equal(l.affordable, null, "nothing costs 50 or less yet");
  assert.equal(l.next?.id, "mug");
  assert.equal(l.next?.price, 60);
  assert.equal(l.missing, 10);
  assert.ok(Math.abs(l.progress - 50 / 60) < 1e-9);
  assert.equal(l.reached, 0);
  assert.deepEqual(l.nextMilestone, MILESTONES[0]);
});

test("goal ladder: shows both what you can buy now and what to save for", () => {
  const l = ladder(99, none);
  assert.equal(l.affordable?.id, "plushbean", "the priciest thing within 99 beans");
  assert.equal(l.next?.id, "beagle", "and the Beagle Pup (100) is what to save for");
  assert.equal(l.reached, 0);
  const l2 = ladder(100, none);
  assert.equal(l2.affordable?.id, "beagle");
  assert.equal(l2.next?.id, "footstool", "the cheapest thing above 100");
  assert.equal(l2.reached, 1);
});

test("goal ladder: things you own drop off, the free starter pack is never a goal, consumables are not goals", () => {
  const ids = (o: Owned) => goalCandidates(o).map((g) => g.id);
  for (const id of STARTER_PACK) assert.ok(!ids(none).includes(id), `${id} is free`);
  assert.ok(ids(none).includes("mug"));
  assert.ok(!ids({ ...none, owned: { mug: 1 } }).includes("mug"));
  assert.ok(!ids({ ...none, pets: ["beagle"] }).includes("beagle"));
  assert.ok(ids(none).includes("wing") && !ids(none).includes("home.box"));
});

test("goal ladder: wings climb the existing price table and stop at the maximum; the secret pet is never a goal", () => {
  const wing = (n: number) => goalCandidates({ ...none, wings: n }).find((g) => g.id === "wing");
  assert.equal(wing(0)?.price, 3000); assert.equal(wing(1)?.price, 4200);
  assert.equal(wing(MAX_WINGS), undefined);
  assert.ok(!goalCandidates(none).some((g) => g.id === "astral"));
});

test("goal ladder: when everything is affordable there is no next goal, and bad balances are safe", () => {
  const everything: Owned = { owned: {}, pets: [], styles: [], wings: 0 };
  const top = ladder(1_000_000, everything);
  assert.equal(top.next, null); assert.equal(top.progress, 1); assert.equal(top.missing, 0); assert.equal(top.nextMilestone, null);
  assert.ok(top.affordable);
  for (const bad of [NaN, -5, Infinity * -1]) assert.equal(ladder(bad, none).next?.id, "mug");
  const owned: Owned = { owned: Object.fromEntries(DECOR.map((d) => [d.id, 1])), pets: PETS.map((p) => p.id), styles: [], wings: MAX_WINGS };
  const l = ladder(10, owned);
  assert.ok(l.next && l.next.kind === "style", "only paid walls/floors/scenery are left");
});
