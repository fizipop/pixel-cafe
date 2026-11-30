import * as Phaser from "phaser";
import { ellipse, make, rect, type Ctx } from "./art";
import { WORLD_W } from "./constants";
import { FLOOR2_X } from "@/shared/floors";
import { BOWL } from "./arcadeLayout";
import { LANES } from "@/shared/bowling";

// The Bowling Alley, drawn in code like the rest of the cafe: a polished neon floor, six wooden lanes with arrows and foul lines,
// gutters, pin decks and pits, plus pins, balls, benches, ball returns and scoreboard stands.
const OUT = "#0a0716";
const WOOD = ["#e6b46a", "#dcab60", "#d2a158", "#e0b066"];

/** The whole alley floor (everything below the arcade): approach boards, the six lanes and the glowing trim. */
function drawAlley(c: Ctx) {
  const H = BOWL.h, oy = BOWL.y0;
  // a dark polished floor with a faint neon grid
  for (let y = 0; y < H; y += 32) for (let x = 0; x < WORLD_W; x += 32) {
    rect(c, (x / 32 + y / 32) % 2 ? "#120d26" : "#16102e", x, y, 32, 32);
    rect(c, "#2a1f55", x, y, 32, 1); rect(c, "#2a1f55", x, y, 1, 32);
  }
  rect(c, "#0d0a1c", 0, 0, 32, H); rect(c, "#0d0a1c", WORLD_W - 32, 0, 32, H);
  rect(c, "#256e8c", 28, 0, 4, H); rect(c, "#58e1ff", 29, 0, 2, H); rect(c, "#7a2d57", WORLD_W - 32, 0, 4, H); rect(c, "#ff5fa8", WORLD_W - 31, 0, 2, H);
  rect(c, "#0d0a1c", 0, H - 32, WORLD_W, 32); rect(c, "#256e8c", 32, H - 36, WORLD_W - 64, 4); rect(c, "#58e1ff", 32, H - 35, WORLD_W - 64, 2);
  // a glowing strip where the arcade carpet ends and the alley begins
  rect(c, "#7a2d57", 32, 0, WORLD_W - 64, 3); rect(c, "#ff5fa8", 32, 1, WORLD_W - 64, 1);
  for (let i = 0; i < LANES; i++) lane(c, BOWL.laneCx(i) - FLOOR2_X, i, oy);
}

function lane(c: Ctx, cx: number, i: number, oy: number) {
  const L = cx - BOWL.half - 8, W = BOWL.half * 2 + 16; // the whole lane including both gutters
  const y0 = 1142 - oy, yFoul = BOWL.foulY - oy, yPit = BOWL.pitY - oy, yEnd = 1536 - oy;
  // the approach: wooden boards you stand on, with a row of aiming dots
  rect(c, OUT, L - 4, y0 - 1, W + 8, yFoul - y0 + 2);
  for (let x = 0; x < W + 6; x += 6) rect(c, WOOD[(x / 6 + i) % 4], L - 3 + x, y0, 6, yFoul - y0);
  for (let y = y0; y < yFoul; y += 14) rect(c, "#00000018", L - 3, y, W + 6, 1);
  for (let k = 0; k < 7; k++) rect(c, "#7a4a22", cx - 24 + k * 8, yFoul - 14, 2, 2);
  // the lane itself, running away from you: gutters either side, then planks, arrows and the pin deck
  rect(c, OUT, L - 2, yFoul, W + 4, yEnd - yFoul);
  rect(c, "#2a2a3a", L, yFoul, 8, yPit - yFoul); rect(c, "#2a2a3a", L + W - 8, yFoul, 8, yPit - yFoul); // gutters
  rect(c, "#14141e", L + 2, yFoul, 2, yPit - yFoul); rect(c, "#14141e", L + W - 4, yFoul, 2, yPit - yFoul);
  for (let x = 0; x < BOWL.half * 2; x += 4) rect(c, WOOD[(x / 4 + i) % 4], L + 8 + x, yFoul, 4, yPit - yFoul);
  for (let y = yFoul + 6; y < yPit; y += 12) rect(c, "#ffffff10", L + 8, y, BOWL.half * 2, 1);
  rect(c, "#ffffff22", L + 8, yFoul, 2, yPit - yFoul); rect(c, "#00000028", L + W - 10, yFoul, 2, yPit - yFoul); // gloss
  rect(c, "#d9304a", L + 8, yFoul, BOWL.half * 2, 3); // the foul line
  for (let k = 0; k < 7; k++) { const ax = cx - 24 + k * 8, ay = yFoul + 52 + Math.abs(k - 3) * 5; rect(c, "#7a4a22", ax - 1, ay, 3, 1); rect(c, "#7a4a22", ax, ay + 1, 1, 3); } // the arrows
  for (const dx of [-30, -15, 0, 15, 30]) rect(c, "#7a4a22", cx + dx, yFoul + 120, 2, 2); // distance dots
  rect(c, "#00000030", L + 8, BOWL.headY - oy - 18, BOWL.half * 2, 54); // the pin deck is a touch darker
  for (const [dx, dy] of [[0, 0], [-0.29, 0.5], [0.29, 0.5], [-0.58, 1], [0, 1], [0.58, 1], [-0.87, 1.5], [-0.29, 1.5], [0.29, 1.5], [0.87, 1.5]]) rect(c, "#7a4a22", Math.round(cx + dx * BOWL.half) - 1, Math.round(BOWL.headY - oy + dy * BOWL.half) + 5, 3, 1); // pin spots
  // the pit and the pinsetter
  rect(c, "#05050a", L, yPit, W, yEnd - yPit - 12); rect(c, "#2a2a3a", L - 2, yPit - 1, W + 4, 3);
  rect(c, "#3a3a52", L - 4, yEnd - 14, W + 8, 14); rect(c, "#6a6a88", L - 4, yEnd - 14, W + 8, 2);
  rect(c, i % 2 ? "#ff5fa8" : "#58e1ff", L + 6, yEnd - 8, W - 12, 3); // a neon underglow strip
  // the lane number on the approach
  rect(c, "#00000030", cx - 9, y0 + 8, 18, 14); rect(c, i % 2 ? "#ff5fa8" : "#58e1ff", cx - 7 + 3, y0 + 10, 2, 10); rect(c, i % 2 ? "#ff5fa8" : "#58e1ff", cx - 4 + 3, y0 + 10, 5, 2); rect(c, i % 2 ? "#ff5fa8" : "#58e1ff", cx - 4 + 3, y0 + 18, 5, 2);
}

function drawPin(c: Ctx) {
  ellipse(c, "#00000040", 6, 20, 5, 2);
  rect(c, OUT, 3, 10, 6, 11); rect(c, OUT, 4, 3, 4, 9); rect(c, OUT, 3, 0, 6, 5); // the silhouette: neck, body and head
  rect(c, "#f6f6fa", 4, 11, 4, 9); rect(c, "#ffffff", 5, 12, 1, 6); rect(c, "#d0d0dc", 7, 12, 1, 7);
  rect(c, "#f6f6fa", 5, 4, 2, 7); rect(c, "#f6f6fa", 4, 1, 4, 4); rect(c, "#d0d0dc", 7, 2, 1, 3);
  rect(c, "#d9304a", 4, 5, 4, 1); rect(c, "#d9304a", 4, 7, 4, 1); // the red neck stripes
}
function drawBall(c: Ctx) {
  ellipse(c, OUT, 7, 7, 7, 7); ellipse(c, "#2f6fd9", 7, 7, 6, 6); ellipse(c, "#58a6ff", 5, 5, 3, 3); rect(c, "#ffffff", 4, 3, 2, 2);
  rect(c, "#0a1a3a", 7, 8, 1, 1); rect(c, "#0a1a3a", 9, 7, 1, 1); rect(c, "#0a1a3a", 8, 10, 1, 1); // the finger holes
}
function drawStand(c: Ctx) { // a scoreboard on a pedestal (the live scores are drawn over the screen by the scene)
  rect(c, OUT, 2, 0, 40, 34); rect(c, "#2a2a44", 3, 1, 38, 32); rect(c, "#44446a", 3, 1, 38, 2);
  rect(c, "#05060a", 5, 4, 34, 26); rect(c, "#ffffff10", 6, 5, 12, 2);
  rect(c, OUT, 16, 33, 12, 14); rect(c, "#3a3a58", 17, 33, 10, 14); rect(c, OUT, 6, 46, 32, 8); rect(c, "#44446a", 7, 47, 30, 6); rect(c, "#58e1ff", 7, 52, 30, 1);
}
function drawReturn(c: Ctx) { // the ball return: a hood over a rack, with two balls waiting
  rect(c, OUT, 0, 8, 40, 26); rect(c, "#5a5a7a", 1, 9, 38, 24); rect(c, "#8a8aaa", 1, 9, 38, 3); rect(c, "#3a3a52", 1, 28, 38, 5);
  rect(c, OUT, 2, 1, 36, 12); rect(c, "#d9304a", 3, 2, 34, 9); rect(c, "#ff6a7a", 3, 2, 34, 2); rect(c, "#9a1a30", 3, 9, 34, 2);
  for (const [x, col] of [[10, "#2f6fd9"], [24, "#7fe08a"]] as const) { ellipse(c, OUT, x + 4, 20, 6, 6); ellipse(c, col, x + 4, 20, 5, 5); rect(c, "#ffffff", x + 2, 18, 2, 2); }
}
function drawBench(c: Ctx) {
  rect(c, OUT, 0, 0, 96, 30); rect(c, "#3a1a50", 1, 1, 94, 14); rect(c, "#7a3a9a", 1, 1, 94, 3); rect(c, "#5a2a78", 1, 14, 94, 14);
  for (const x of [32, 64]) rect(c, "#2a1038", x, 2, 1, 26);
  rect(c, OUT, 4, 26, 6, 4); rect(c, OUT, 86, 26, 6, 4); rect(c, "#ff5fa8", 1, 27, 94, 1);
}

export function buildBowlingTextures(scene: Phaser.Scene) {
  make(scene, "bowl_bg", WORLD_W, BOWL.h, drawAlley);
  make(scene, "bowl_pin", 12, 22, drawPin);
  make(scene, "bowl_ball", 14, 14, drawBall);
  make(scene, "bowl_stand", 44, 54, drawStand);
  make(scene, "bowl_return", 40, 34, drawReturn);
  make(scene, "bowl_bench", 96, 30, drawBench);
}
