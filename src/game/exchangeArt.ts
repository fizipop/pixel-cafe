import * as Phaser from "phaser";
import { ellipse, make, rect, type Ctx } from "./art";
import { WALL_H, WORLD_H, WORLD_W } from "./constants";
import { DESKS, PIT, PIT_GATE, TIERS, WALL, X7, inGate } from "./exchangeLayout";

// Bean Street Exchange art, drawn in code like the rest of the cafe: a navy marble trading hall with a sunken circular pit,
// tiered platforms under the desk banks, a gold-trimmed back wall with frames for the big screens, and the trading desks.
// The screens themselves (jumbotron, wall candles, ticker, the pit's ring) are live canvases, see exchangeFloor.ts.
const OUT = "#06081a";
const GOLD = "#c9a24a";
const GOLD_D = "#8a6a2a";

function drawHall(c: Ctx) {
  // marble floor
  for (let y = WALL_H; y < WORLD_H; y += 32) for (let x = 0; x < WORLD_W; x += 32) {
    rect(c, ((x + y) / 32) % 2 ? "#1a2038" : "#151a30", x, y, 32, 32);
    rect(c, "#ffffff06", x, y, 32, 1);
    if ((x * 7 + y * 3) % 5 === 0) rect(c, "#ffffff08", x + 4, y + 9, 10, 1); // a vein in the stone
  }
  // gold inlay lines
  for (let x = 128; x < WORLD_W; x += 256) rect(c, GOLD_D + "66", x, WALL_H, 1, WORLD_H - WALL_H);
  // back wall: dark panels, pilasters, a gold chair rail
  rect(c, "#0c1022", 0, 0, WORLD_W, WALL_H);
  for (let x = 0; x < WORLD_W; x += 128) { rect(c, "#161c38", x, 0, 10, WALL_H); rect(c, "#252d52", x + 2, 0, 3, WALL_H); rect(c, GOLD_D, x, 0, 10, 3); }
  for (let x = 0; x < WORLD_W; x += 16) rect(c, "#ffffff05", x, 6, 1, WALL_H - 12);
  rect(c, GOLD, 0, WALL_H - 5, WORLD_W, 3); rect(c, "#fff0b0", 0, WALL_H - 5, WORLD_W, 1);
  rect(c, "#00000044", 0, WALL_H, WORLD_W, 8);
  // frames for the live wall screens (they are painted over these)
  for (const w of [WALL.jumbo, WALL.left, WALL.right]) {
    const x = w.x - X7, y = w.y;
    rect(c, OUT, x - 6, y - 4, w.w + 12, w.h + 8); rect(c, GOLD, x - 5, y - 3, w.w + 10, 2); rect(c, GOLD, x - 5, y + w.h + 1, w.w + 10, 2);
    rect(c, GOLD, x - 5, y - 3, 2, w.h + 6); rect(c, GOLD, x + w.w + 3, y - 3, 2, w.h + 6);
  }
  // cables hanging from the jumbotron up into the ceiling
  for (const cx of [WALL.jumbo.x - X7 + 40, WALL.jumbo.x - X7 + WALL.jumbo.w - 40]) rect(c, "#2a3050", cx, 0, 2, 6);
  // a red runner from the elevator and from the south door to the pit gate
  const rc = (x: number, y: number, w: number, h: number) => { rect(c, "#5a1a2a", x, y, w, h); rect(c, GOLD_D, x, y, w, 2); rect(c, GOLD_D, x, y + h - 2, w, 2); rect(c, GOLD_D, x, y, 2, h); rect(c, GOLD_D, x + w - 2, y, 2, h); rect(c, "#7a2a3a", x + 4, y + 4, w - 8, 2); };
  rc(WORLD_W / 2 - 44, PIT.y + PIT.screens + 20, 88, WORLD_H - 32 - (PIT.y + PIT.screens + 20));
  rc(34, 436, 150, 22);
  // tiered platforms: two steps under each bank of desks
  for (const t of TIERS) {
    const x = t.x - X7;
    rect(c, "#0a0e20", x - 6, t.y - 4, t.w + 12, t.h + 10);
    rect(c, "#252d52", x - 4, t.y - 2, t.w + 8, t.h + 6); rect(c, "#3a4570", x - 4, t.y - 2, t.w + 8, 2);
    rect(c, "#1d2442", x, t.y + 2, t.w, t.h - 2); rect(c, "#2c3560", x, t.y + 2, t.w, 2);
    rect(c, GOLD_D, x - 4, t.y + t.h + 2, t.w + 8, 2);
  }
  drawPit(c);
  // a bottom curb
  rect(c, OUT, 0, WORLD_H - 12, WORLD_W, 12); for (let x = 0; x < WORLD_W; x += 24) rect(c, GOLD_D, x, WORLD_H - 12, 12, 3);
}

/** The sunken circular pit: a metal ring, a stepped bowl and a gold compass inlay. */
function drawPit(c: Ctx) {
  const cx = PIT.x - X7, cy = PIT.y;
  ellipse(c, "#00000066", cx + 2, cy + 10, PIT.outer + 6, PIT.outer - 4); // shadow
  ellipse(c, OUT, cx, cy, PIT.outer + 2, PIT.outer + 2);
  ellipse(c, "#1c2342", cx, cy, PIT.outer, PIT.outer);
  ellipse(c, GOLD, cx, cy, PIT.outer - 2, PIT.outer - 2);
  ellipse(c, "#10162c", cx, cy, PIT.outer - 4, PIT.outer - 4); // the ring of screens sits here (live canvas on top)
  ellipse(c, GOLD_D, cx, cy, PIT.floor + 12, PIT.floor + 12);
  ellipse(c, "#0b1024", cx, cy, PIT.floor + 10, PIT.floor + 10);
  // steps down into the bowl, shaded darker towards the middle, with a shadow along the top edge
  const steps = ["#161d3a", "#121833", "#0e132a", "#0a0e22"];
  steps.forEach((col, i) => { const r = PIT.floor - i * 14; ellipse(c, col, cx, cy + 1 + i, r, r - 1); });
  ellipse(c, "#06081a", cx, cy + 6, 70, 66);
  // the gold compass star inlay
  for (let k = 0; k < 8; k++) {
    const th = (k / 8) * Math.PI * 2;
    for (let r = 14; r < (k % 2 ? 56 : 84); r += 1) rect(c, k % 2 ? GOLD_D : GOLD, Math.round(cx + Math.cos(th) * r), Math.round(cy + 6 + Math.sin(th) * r * 0.95), 2, 2);
  }
  ellipse(c, GOLD, cx, cy + 6, 11, 10); ellipse(c, "#0a0e22", cx, cy + 6, 8, 7);
  // the gate (south): lay a carpet apron and a gold threshold, and clear the ring edge
  for (let a = 0; a < 360; a += 1) {
    const th = (a * Math.PI) / 180;
    if (!inGate(th)) continue;
    for (let r = PIT.screens - 20; r <= PIT.outer; r += 1) rect(c, r > PIT.outer - 3 ? GOLD : "#5a1a2a", Math.round(cx + Math.cos(th) * r), Math.round(cy + Math.sin(th) * r), 2, 2);
  }
  void PIT_GATE;
}

/** A trading desk: three monitors over a keyboard, with a stool in front. */
function drawDesk(c: Ctx) {
  const W = 72, H = 44;
  ellipse(c, "#00000066", W / 2, H - 3, 34, 3);
  rect(c, OUT, 0, 12, W, 30); rect(c, "#3a2a22", 1, 13, W - 2, 28); rect(c, "#5a3f30", 1, 13, W - 2, 4); rect(c, "#2a1c16", 1, 36, W - 2, 5);
  for (let m = 0; m < 3; m++) {
    const x = 4 + m * 22;
    rect(c, OUT, x, 0, 20, 15); rect(c, "#0e1a2c", x + 1, 1, 18, 11);
    // little green and red bars on every screen
    for (let b = 0; b < 6; b++) { const h = 2 + ((b * 5 + m * 3) % 7), up = (b + m) % 3 !== 0; rect(c, up ? "#38d070" : "#e04a4a", x + 2 + b * 3, 11 - h, 2, h); }
    rect(c, "#58e1ff", x + 1, 1, 18, 1);
    rect(c, "#2a3050", x + 8, 15, 4, 3);
  }
  rect(c, OUT, 10, 22, 30, 8); rect(c, "#2a3050", 11, 23, 28, 6);
  for (let k = 0; k < 9; k++) rect(c, "#7a86b8", 12 + k * 3, 24, 2, 2);
  rect(c, OUT, 46, 24, 12, 8); rect(c, "#cfd6da", 47, 25, 10, 6); // a coffee-and-notes corner
  rect(c, "#8a5a2a", 58, 20, 8, 8); rect(c, "#f2e6d0", 59, 21, 6, 2);
}

export function buildExchangeTextures(scene: Phaser.Scene) {
  make(scene, "ex_bg", WORLD_W, WORLD_H, drawHall);
  make(scene, "ex_desk", 72, 44, drawDesk);
  void DESKS;
}
