// Companion pets that follow you everywhere: the breadcrumb trail, the follower's behaviour (it never cuts corners, faces the way it
// walks, sits when you stop, snaps along when you take the elevator) and the animation poses.
import test from "node:test";
import assert from "node:assert/strict";
import { FOLLOW_DIST, PetBrain, Trail, poseOf } from "./petTrail.ts";

const distToPath = (x: number, y: number, pts: [number, number][]) => {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
    best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
  }
  return best;
};

test("the trail: crumbs every few pixels, and 'a point d pixels back' follows the path you walked", () => {
  const t = new Trail(); t.reset(0, 0);
  for (let x = 1; x <= 100; x++) t.push(x, 0);
  assert.ok(t.pts.length < 60 && t.pts.length > 25, "a crumb about every 3px, not every pixel");
  const b40 = t.back(40);
  assert.ok(Math.abs(b40.x - 60) < 3 && b40.y === 0, `40px back along a straight walk (${b40.x.toFixed(1)})`);
  for (let y = 1; y <= 50; y++) t.push(100, y); // turn the corner
  const b = t.back(70);
  assert.ok(Math.abs(b.x - 80) < 4 && b.y < 2, `around the corner, 70px back is on the first leg (${b.x.toFixed(1)}, ${b.y.toFixed(1)})`);
  assert.deepEqual(new Trail().back(10), { x: 0, y: 0 }, "an empty trail is harmless");
  const short = new Trail(); short.reset(5, 5); assert.deepEqual(short.back(500), { x: 5, y: 5 }, "a short trail gives its oldest crumb");
});

test("a following pet stays on your trail around corners (it never cuts through furniture), keeps close, and faces the way it walks", () => {
  const route: [number, number][] = [[100, 100], [300, 100], [300, 300], [100, 300]]; // a U-turn around a block in the middle
  const me = { x: 100, y: 100 }, pet = new PetBrain(me.x, me.y);
  let now = 0, leg = 1, maxLag = 0, worstOff = 0, faceRight = 0, faceLeft = 0;
  while (leg < route.length) {
    const [tx, ty] = route[leg], d = Math.hypot(tx - me.x, ty - me.y), step = Math.min(d, 130 / 60);
    me.x += ((tx - me.x) / (d || 1)) * step; me.y += ((ty - me.y) / (d || 1)) * step;
    if (d <= step + 0.01) leg++;
    now += 1000 / 60; pet.update(me.x, me.y, now, 1 / 60);
    maxLag = Math.max(maxLag, Math.hypot(me.x - pet.x, me.y - pet.y));
    worstOff = Math.max(worstOff, distToPath(pet.x, pet.y, [[100 - FOLLOW_DIST * 0.6, 100], ...route.slice(0, leg + 1)])); // (the pet starts a little behind you)
    if (leg === 1) faceRight += pet.face === 1 ? 1 : 0; if (leg === 3) faceLeft += pet.face === -1 ? 1 : 0;
  }
  assert.ok(worstOff < 1.5, `the pet only ever walks where you walked (${worstOff.toFixed(1)}px off the path)`);
  assert.ok(maxLag < FOLLOW_DIST + 40, `and keeps up (${maxLag.toFixed(0)}px behind at most)`);
  assert.ok(faceRight > 60, "faces right while you walk right");
  assert.ok(faceLeft > 60, "faces left while you walk left");
});

test("a pet idles with a breathing animation, sits down when you stand still, and gets up when you move", () => {
  const pet = new PetBrain(200, 200);
  let now = 0;
  const run = (ms: number, moving = false) => { for (let t = 0; t < ms; t += 16) { now += 16; if (moving) pet.update(200 + (now % 400) * 0.5, 200, now, 0.016); else pet.update(200, 200, now, 0.016); } };
  run(1500);
  assert.equal(pet.mode, "idle");
  const poses = new Set<number>(); for (let t = 0; t < 1400; t += 16) { now += 16; poses.add(pet.update(200, 200, now, 0.016)); }
  assert.ok(poses.has(0) && poses.has(1), "two idle frames: breathing");
  run(4000);
  assert.equal(pet.mode, "sit", "after a few quiet seconds it sits");
  assert.ok([4, 5].includes(pet.update(200, 200, now + 16, 0.016)));
  const sitting = new PetBrain(100, 100); let n = 0;
  for (let i = 0; i < 400; i++) { n += 16; sitting.update(100, 100, n, 0.016); }
  assert.equal(sitting.mode, "sit");
  for (let i = 0; i < 20; i++) { n += 16; sitting.update(100 + i * 6, 100, n, 0.016); }
  assert.equal(sitting.mode, "walk", "it gets up when you walk away");
});

test("taking the elevator (a big jump) brings the pet along at once, and a seated person's pet settles beside them", () => {
  const pet = new PetBrain(100, 100);
  pet.update(100, 100, 16, 0.016);
  pet.update(100 + 1280, 100, 32, 0.016);
  assert.ok(Math.hypot(pet.x - 1380, pet.y - 100) < 60, "it arrives with you on the other floor, not three seconds later");
  const s = new PetBrain(500, 500); let now = 0;
  for (let i = 0; i < 300; i++) { now += 16; s.update(520, 500, now, 0.016, true); }
  assert.ok(Math.abs(s.x - 494) < 6 && Math.abs(s.y - 503) < 6, "settles beside the seat");
});

test("animation poses: 0/1 idle, 2/3 walking, 4/5 sitting, flipping over time", () => {
  assert.deepEqual([0, 650, 1300].map((t) => poseOf("idle", t)), [0, 1, 0]);
  assert.deepEqual([0, 150, 300].map((t) => poseOf("walk", t)), [2, 3, 2]);
  assert.deepEqual([0, 600, 1200].map((t) => poseOf("sit", t)), [4, 5, 4]);
});
