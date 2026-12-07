import assert from "node:assert/strict";
import { test } from "node:test";
import { TRACKS, floorTrack, itemTrack, trackStep } from "./floorMusic.ts";

test("floors without music of their own get a loop; floors 1-3 keep theirs", () => {
  for (const f of [4, 5, 6, 7, 8]) assert.ok(floorTrack(f), `floor ${f}`);
  for (const f of [1, 2, 3]) assert.equal(floorTrack(f), null);
});
test("a music item that is on wins over the room's ambient loop; off means none", () => {
  assert.equal(itemTrack([{ id: "dj", st: 0 }, { id: "lamp", st: 1 }]), null);
  assert.equal(itemTrack([{ id: "recordplayer", st: 1 }]), "record");
  assert.equal(itemTrack([{ id: "soundbar", st: 1 }, { id: "dj", st: 1 }]), "dj");
});
test("every track plays something in every bar", () => {
  for (const [id, t] of Object.entries(TRACKS)) {
    for (let bar = 0; bar < t.chords.length; bar++) {
      let notes = 0;
      for (let i = 0; i < 16; i++) { const s = trackStep(t, bar * 16 + i); if (s.arp !== null || s.bass !== null || s.kick || s.padStart) notes++; }
      assert.ok(notes > 0, `${id} bar ${bar}`);
    }
  }
});
