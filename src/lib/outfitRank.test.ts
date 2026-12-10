import test from "node:test";
import assert from "node:assert/strict";
import { topRanked, upvotes } from "./outfitRank.ts";

const e = (id: string, votes: number) => ({ id, votes });

test("outfit rank: best first, zero votes never place", () => {
  const r = topRanked([e("a", 0), e("b", 2), e("c", 5), e("d", 1)]);
  assert.deepEqual(r.map((x) => [x.id, x.rank]), [["c", 1], ["b", 2], ["d", 3]]);
});

test("outfit rank: ties share a rank and the next rank skips (1, 1, 3), matching the shared crown", () => {
  const r = topRanked([e("a", 4), e("b", 4), e("c", 2), e("d", 1)]);
  assert.deepEqual(r.map((x) => [x.id, x.rank]), [["a", 1], ["b", 1], ["c", 3]]);
});

test("outfit rank: more than three tied for first all show; nobody voted means an empty podium", () => {
  assert.equal(topRanked([e("a", 3), e("b", 3), e("c", 3), e("d", 3)]).length, 4);
  assert.deepEqual(topRanked([e("a", 0)]), []);
  assert.equal(upvotes(1), "1 upvote"); assert.equal(upvotes(2), "2 upvotes");
});
