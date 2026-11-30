// The Poster Wall in the cafe: where it stands (right next to the rumour board, clear of everything else), the upload check the browser runs,
// and that the scene, the modal and the poster display are all wired together.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BOARD, COFFEE_TABLE, COUNTER_ZONE, JUKEBOX_SPOT, OUTFIT_STAND, POSTER_WALL, PRIVATE_TABLES, SOFAS, TABLES, privateSeats } from "./layout.ts";
import { TILE, WALL_H, WORLD_H, WORLD_W } from "./constants.ts";
import { POSTER_ACCEPT, POSTER_LIMITS, POSTER_TYPES, checkPosterFile } from "../shared/posters.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
type Box = { x: number; y: number; w: number; h: number };
const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test("the Poster Wall stands on the cafe floor right next to the rumour board, inside the room", () => {
  const W = POSTER_WALL;
  const panel: Box = { x: W.x, y: W.y, w: W.w, h: W.h };
  assert.ok(W.x > BOARD.x + BOARD.w, "to the right of the cork board");
  const gap = W.x - (BOARD.x + BOARD.w);
  assert.ok(gap < 40, `close beside it (${gap}px gap)`);
  assert.ok(Math.hypot(W.spot.x - BOARD.spot.x, W.spot.y - BOARD.spot.y) < 130, "its spot is a few steps from the rumour board's spot");
  assert.ok(W.x >= TILE && W.x + W.w <= WORLD_W - TILE && W.y >= WALL_H - 8 && W.y + W.h <= WORLD_H - TILE, "inside the room");
  assert.ok(W.solid.x >= W.x && W.solid.x + W.solid.w <= W.x + W.w && W.solid.y + W.solid.h <= W.y + W.h, "its solid base is part of the panel");
  assert.ok(W.spot.y > W.solid.y + W.solid.h, "you stand in front of it");
  // it does not sit on any other piece of furniture or any seat you would walk to
  const others: Box[] = [
    ...TABLES.map(([c, r]) => ({ x: c * TILE, y: r * TILE, w: 2 * TILE, h: 2 * TILE })),
    ...SOFAS.map((s) => ({ x: s.x, y: s.y, w: 96, h: 48 })), { x: COFFEE_TABLE.x, y: COFFEE_TABLE.y, w: 64, h: 40 },
    ...PRIVATE_TABLES.map((t) => ({ x: t.x - 12, y: t.y, w: t.w + 24, h: 80 })), { x: JUKEBOX_SPOT.x, y: JUKEBOX_SPOT.y, w: 40, h: 60 },
    { x: OUTFIT_STAND.x, y: OUTFIT_STAND.y, w: OUTFIT_STAND.w, h: OUTFIT_STAND.h }, { x: COUNTER_ZONE.x0, y: COUNTER_ZONE.y0, w: COUNTER_ZONE.x1 - COUNTER_ZONE.x0, h: COUNTER_ZONE.y1 - COUNTER_ZONE.y0 },
  ];
  for (const o of others) { assert.ok(!hit(panel, o), `the panel does not overlap ${JSON.stringify(o)}`); assert.ok(!(W.spot.x >= o.x && W.spot.x <= o.x + o.w && W.spot.y >= o.y && W.spot.y <= o.y + o.h), "and you can stand at its spot"); }
  for (const s of privateSeats()) assert.ok(Math.hypot(W.spot.x - s.exit.x, W.spot.y - s.exit.y) > 30, "its spot is clear of the private table's chairs");
  assert.ok(!hit({ x: W.solid.x, y: W.solid.y, w: W.solid.w, h: W.solid.h }, { x: BOARD.spot.x - 20, y: BOARD.spot.y - 20, w: 40, h: 40 }), "the board's own spot stays free");
});

test("the browser's pre-upload check: only pictures and short videos, not empty, not too big (the server checks it all again)", () => {
  assert.equal(checkPosterFile({ type: "image/png", size: 1000 }), null);
  assert.equal(checkPosterFile({ type: "video/mp4", size: 5 * 1024 * 1024 }), null);
  assert.equal(checkPosterFile({ type: "image/png", size: POSTER_LIMITS.imageBytes }), null, "right at the limit");
  assert.match(checkPosterFile({ type: "image/png", size: POSTER_LIMITS.imageBytes + 1 })!, /too big|limit is 3 MB/);
  assert.match(checkPosterFile({ type: "video/webm", size: POSTER_LIMITS.videoBytes + 1 })!, /limit is 12 MB/);
  assert.match(checkPosterFile({ type: "image/png", size: 0 })!, /empty/);
  for (const type of ["image/svg+xml", "text/html", "application/pdf", "application/zip", "audio/mpeg", "", "image/bmp"]) assert.match(checkPosterFile({ type, size: 100 })!, /Pictures/, type);
  assert.deepEqual(POSTER_ACCEPT.split(",").sort(), Object.keys(POSTER_TYPES).sort());
});

test("everything is wired: E at the wall opens the modal, the display pulls the newest posters, and the modal can upload, like, comment and delete", () => {
  const scene = read("./CafeScene.ts"), game = read("../components/CafeGame.tsx"), modal = read("../components/PosterWall.tsx"), display = read("./posterDisplay.ts"), client = read("../net/client.ts");
  assert.match(scene, /kind: "posters"/); assert.match(scene, /Press E to see the Poster Wall/); assert.match(scene, /onOpenPosters\(\)/); assert.match(scene, /new PosterDisplay\(this, this\.net\)/); assert.match(scene, /POSTER_WALL\.solid/);
  assert.match(game, /onOpenPosters: \(\) => setModal\("posters"\)/); assert.match(game, /<PosterWall /); assert.match(game, /"posters"/);
  assert.match(display, /posterLatest/); assert.match(display, /mediaUrl/); assert.match(display, /crossOrigin/); assert.match(display, /pin yours/);
  for (const needle of ["posterUpload", "poster:like", "poster:comment", "poster:delete", "checkPosterFile", "accept={POSTER_ACCEPT}", "maxLength={POSTER_LIMITS.caption}", "<video", "<img", "Uploading", "aria-label=\"Comments\"", "unescapeHtml"]) assert.ok(modal.includes(needle), needle);
  assert.match(modal, /posterOpen\(\)/); assert.match(modal, /posterClose\(\)/);
  assert.match(client, /posters\/upload\//); assert.match(client, /poster:ticket/); assert.match(client, /xhr\.upload\.onprogress/); assert.match(client, /socket\.on\("posters"/); assert.match(client, /socket\.on\("posters:latest"/);
  assert.doesNotMatch(modal, /dangerouslySetInnerHTML/, "captions and comments are shown as text, never as HTML");
});
