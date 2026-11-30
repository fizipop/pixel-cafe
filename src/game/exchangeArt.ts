import * as Phaser from "phaser";
import { ellipse, make, rect, type Ctx } from "./art";
import { WALL_H, WORLD_H, WORLD_W } from "./constants";
import { ALCOVE, BULL, COOLERS, GAZETTE, DESKS, DOOR, EXECS, EXEC_CHAIRS, EXEC_DESKS, PARTITION, POD_COLS, POD_ROWS, WALL, X7, execGlass, type Exec } from "./exchangeLayout";

// Bean Street Exchange art, drawn in code like the rest of the cafe: a classic Wall Street institutional trading office.
// Mahogany-panelled walls with brass trim, polished marble walkways, green carpet under the desk rows, a glass partition with
// the office door, glass-walled executive corner offices, water coolers, the brass Bull, and the long multi-monitor desk pods.
// The wall screens themselves (clock, heatmap, candle boards, LED tickers) are live canvases, see exchangeFloor.ts.
const OUT = "#120a08";
const BRASS = "#c9a24a", BRASS_D = "#8a6a2a", BRASS_L = "#f0d890";
const MAH = "#5a2618", MAH_L = "#74321f", MAH_D = "#3c180f";
const MARBLE_A = "#d8d1c2", MARBLE_B = "#c9c1b0";
const CARPET = "#23382e", CARPET_L = "#2b4638";

const gx = (x: number) => x - X7; // world -> this texture

function marble(c: Ctx, x0: number, y0: number, w: number, h: number) {
  for (let y = y0; y < y0 + h; y += 32) for (let x = x0; x < x0 + w; x += 32) {
    rect(c, ((x + y) / 32) % 2 ? MARBLE_A : MARBLE_B, x, y, Math.min(32, x0 + w - x), Math.min(32, y0 + h - y));
    rect(c, "#ffffff40", x, y, Math.min(32, x0 + w - x), 1);
    rect(c, "#00000012", x, y, 1, Math.min(32, y0 + h - y));
    if ((x * 7 + y * 3) % 5 === 0) rect(c, "#8a8272" + "55", x + 4, y + 11, 12, 1); // a vein in the stone
    if ((x * 3 + y * 11) % 7 === 0) rect(c, "#8a827255", x + 14, y + 20, 9, 1);
  }
}

function carpet(c: Ctx, x: number, y: number, w: number, h: number) {
  rect(c, CARPET, x, y, w, h);
  for (let yy = y + 2; yy < y + h - 2; yy += 4) for (let xx = x + 2 + ((yy / 4) % 2) * 4; xx < x + w - 2; xx += 8) rect(c, CARPET_L, xx, yy, 2, 2);
  rect(c, BRASS_D, x, y, w, 2); rect(c, BRASS_D, x, y + h - 2, w, 2); rect(c, BRASS_D, x, y, 2, h); rect(c, BRASS_D, x + w - 2, y, 2, h);
  rect(c, "#5a1a24", x + 4, y + 4, w - 8, 2); rect(c, "#5a1a24", x + 4, y + h - 6, w - 8, 2);
}

function drawChair(c: Ctx, cx: number, cy: number) {
  ellipse(c, "#00000040", cx, cy + 10, 11, 4);
  rect(c, "#1c1c24", cx - 8, cy - 2, 16, 12); rect(c, "#2c2c38", cx - 7, cy - 1, 14, 10); // seat
  rect(c, "#14141a", cx - 9, cy - 8, 18, 7); rect(c, "#34343f", cx - 8, cy - 7, 16, 4); // backrest
  rect(c, "#14141a", cx - 11, cy + 1, 3, 6); rect(c, "#14141a", cx + 8, cy + 1, 3, 6); // arms
  rect(c, "#8a8a98", cx - 1, cy + 9, 2, 3); // gas lift
}

function drawWall(c: Ctx) {
  // mahogany back wall: raised panels, a gold chair rail and crown moulding
  rect(c, MAH_D, 0, 0, WORLD_W, WALL_H);
  for (let x = 0; x < WORLD_W; x += 48) {
    rect(c, MAH, x + 2, 6, 44, WALL_H - 18); rect(c, MAH_L, x + 4, 8, 40, 1); rect(c, MAH_L, x + 4, 8, 1, WALL_H - 22);
    rect(c, "#2a0e08", x + 5, WALL_H - 16, 40, 2); rect(c, MAH_D, x + 4, 14, 40, 1);
    for (let k = 0; k < 6; k++) rect(c, "#ffffff05", x + 7 + k * 6, 10, 1, WALL_H - 26); // wood grain
  }
  rect(c, BRASS_D, 0, 0, WORLD_W, 4); rect(c, BRASS, 0, 0, WORLD_W, 2);
  rect(c, BRASS_D, 0, WALL_H - 10, WORLD_W, 3); rect(c, BRASS_L, 0, WALL_H - 10, WORLD_W, 1);
  rect(c, MAH_D, 0, WALL_H - 7, WORLD_W, 7);
  rect(c, "#00000055", 0, WALL_H, WORLD_W, 6);
  // brass frames for the live wall boards (they are painted over these)
  for (const w of [WALL.heat, WALL.candleL, WALL.clock, WALL.board, WALL.candleR]) {
    const x = gx(w.x), y = w.y;
    rect(c, OUT, x - 5, y - 4, w.w + 10, w.h + 8); rect(c, BRASS_D, x - 4, y - 3, w.w + 8, 2); rect(c, BRASS, x - 4, y - 3, w.w + 8, 1);
    rect(c, BRASS_D, x - 4, y + w.h + 1, w.w + 8, 2); rect(c, BRASS_D, x - 4, y - 3, 2, w.h + 6); rect(c, BRASS_D, x + w.w + 2, y - 3, 2, w.h + 6);
  }
  // the LED ribbons sit in a black brass-capped trough
  const t = WALL.ticker; rect(c, OUT, gx(t.x) - 2, t.y - 2, t.w + 4, t.h + 4); rect(c, BRASS_D, gx(t.x) - 2, t.y + t.h + 1, t.w + 4, 2);
  // a small brass plaque for the lobby wall
  rect(c, OUT, 14, 14, 164, 52); rect(c, BRASS_D, 16, 16, 160, 48); rect(c, "#2a1208", 19, 19, 154, 42); rect(c, BRASS, 22, 22, 148, 1); rect(c, BRASS, 22, 57, 148, 1);
}

function drawOfficeFloor(c: Ctx) {
  const ox = PARTITION.x - X7 + PARTITION.w;
  marble(c, ox, WALL_H, WORLD_W - ox, WORLD_H - WALL_H);
  // green carpet under every row of pods, with a brass border
  for (const y of POD_ROWS) carpet(c, POD_COLS[0] - 18, y - 24, POD_COLS[2] + 136 - POD_COLS[0] + 36, 118);
  // a carpet runner from the door along the central aisle
  rect(c, "#4a1620", ox + 2, DOOR.y0 + 8, 612, DOOR.y1 - DOOR.y0 - 16); rect(c, BRASS_D, ox + 2, DOOR.y0 + 8, 612, 2); rect(c, BRASS_D, ox + 2, DOOR.y1 - 10, 612, 2);
  for (let x = ox + 10; x < ox + 600; x += 24) rect(c, "#6a2230", x, DOOR.y0 + 14, 12, DOOR.y1 - DOOR.y0 - 28);
}

function drawLobby(c: Ctx) {
  const w = PARTITION.x - X7;
  // darker, warmer marble in the hallway, with a long runner from the elevator to the door
  for (let y = WALL_H; y < WORLD_H; y += 32) for (let x = 0; x < w; x += 32) {
    rect(c, ((x + y) / 32) % 2 ? "#cdbfa6" : "#bfb095", x, y, Math.min(32, w - x), 32);
    rect(c, "#ffffff30", x, y, 32, 1);
  }
  rect(c, "#4a1620", 20, DOOR.y0 + 8, w - 20, DOOR.y1 - DOOR.y0 - 16); rect(c, BRASS_D, 20, DOOR.y0 + 8, w - 20, 2); rect(c, BRASS_D, 20, DOOR.y1 - 10, w - 20, 2);
  // a round brass-ringed marble inlay round the bull
  ellipse(c, BRASS_D, gx(BULL.x) + 36, BULL.y + 56, 58, 40); ellipse(c, "#e8dfcc", gx(BULL.x) + 36, BULL.y + 56, 55, 37);
  // skirting along the left wall
  rect(c, MAH_D, 0, WALL_H, 4, WORLD_H - WALL_H);
}

function drawPartition(c: Ctx) {
  const x = PARTITION.x - X7, w = PARTITION.w;
  for (const [y0, y1] of [[PARTITION.top, DOOR.y0], [DOOR.y1, PARTITION.bottom]] as const) {
    rect(c, "#0a1418", x, y0, w, y1 - y0); rect(c, "#7fc8d855", x + 2, y0, w - 4, y1 - y0);
    for (let y = y0 + 6; y < y1 - 10; y += 48) { rect(c, "#ffffff55", x + 3, y, 1, 22); rect(c, "#ffffff22", x + 6, y + 8, 1, 14); } // glass glints
    for (let y = y0; y < y1; y += 96) rect(c, BRASS_D, x, y, w, 3); // brass mullions
    rect(c, BRASS, x, y0, 2, y1 - y0); rect(c, BRASS_D, x + w - 2, y0, 2, y1 - y0);
  }
  // the door gap: brass jambs, a threshold and a lintel-plate
  rect(c, BRASS, x - 2, DOOR.y0 - 6, w + 4, 6); rect(c, BRASS, x - 2, DOOR.y1, w + 4, 6);
  rect(c, BRASS_D, x - 2, DOOR.y0 - 2, w + 4, 2); rect(c, BRASS_D, x - 2, DOOR.y1 + 4, w + 4, 2);
}

function drawAlcove(c: Ctx) {
  const x = ALCOVE.x - X7, y = ALCOVE.y, w = ALCOVE.w, h = ALCOVE.h;
  // a recess of damp brick and a dim bulb: nobody planned this nook
  rect(c, "#050304", x - 2, y - 2, w + 4, h + 4);
  rect(c, "#201714", x, y, w, h);
  for (let r = 0; r < h; r += 8) for (let cc = ((r / 8) % 2) * 8; cc < w; cc += 16) { rect(c, "#2d211b", x + cc, y + r, 14, 6); rect(c, "#15100d", x + cc, y + r + 6, 14, 1); }
  rect(c, "#0a0706", x, y + h - 24, w, 24); // a worn, dark floor
  rect(c, "#1b1612", x + 6, y + h - 20, w - 12, 2);
  rect(c, "#3a2c20", x + w / 2 - 1, y, 2, 14); rect(c, "#fff2b0", x + w / 2 - 3, y + 14, 6, 6); // the bare bulb
  // pipes and a scrawled sign
  rect(c, "#3a3a44", x, y + 8, w, 3); rect(c, "#555566", x, y + 8, w, 1);
  rect(c, "#f2e6d0", x + 98, y + 28, 36, 14); rect(c, "#2a2018", x + 100, y + 30, 32, 10);
  rect(c, "#f2e6d0", x + 103, y + 33, 26, 1); rect(c, "#f2e6d0", x + 103, y + 36, 18, 1);
  // two bins
  for (const bx of [x + 4, x + w - 30]) { rect(c, "#050304", bx, y + 14, 26, 24); rect(c, "#4a5a5a", bx + 1, y + 15, 24, 22); rect(c, "#6a7a7a", bx + 1, y + 15, 24, 3); rect(c, "#2a3636", bx + 1, y + 32, 24, 4); }
}

function drawExec(c: Ctx, e: Exec, k: number) {
  const x = gx(e.x), y = e.y, w = e.w, h = e.h;
  // warm wooden parquet
  for (let yy = y; yy < y + h; yy += 8) for (let xx = x; xx < x + w; xx += 16) { rect(c, ((xx + yy) / 8) % 2 ? "#8a5a34" : "#7a4a2a", xx, yy, 16, 8); rect(c, "#00000018", xx, yy, 16, 1); }
  rect(c, "#2a1a30", x + 28, y + 20, w - 44, h - 44); rect(c, "#3a2444", x + 32, y + 24, w - 52, h - 52); // a rug
  for (let s = 0; s < 3; s++) rect(c, BRASS_D, x + 36, y + 30 + s * 8, w - 60, 1);
  // desk (green leather top), lamp, nameplate and the leather chair
  const d = EXEC_DESKS[k], dx = gx(d.x), dy = d.y;
  ellipse(c, "#00000044", dx + d.w / 2, dy + d.h + 2, d.w / 2 + 2, 4);
  rect(c, OUT, dx - 2, dy - 2, d.w + 4, d.h + 4); rect(c, "#4a1e12", dx, dy, d.w, d.h); rect(c, "#2f5a3a", dx + 4, dy + 3, d.w - 8, d.h - 10); rect(c, "#3f7a50", dx + 4, dy + 3, d.w - 8, 2);
  rect(c, BRASS, dx + d.w - 18, dy + 5, 8, 6); rect(c, "#0e3a2a", dx + d.w - 17, dy + 3, 6, 4); rect(c, BRASS_L, dx + 10, dy + d.h - 8, 22, 4); // lamp and nameplate
  rect(c, "#f2e6d0", dx + 38, dy + 6, 14, 10); rect(c, "#d9304a", dx + 40, dy + 8, 10, 1);
  const ch = EXEC_CHAIRS[k]; ellipse(c, "#00000040", gx(ch.x), ch.y + 12, 13, 4);
  rect(c, "#1a0e0a", gx(ch.x) - 11, ch.y - 10, 22, 22); rect(c, "#5a1e1a", gx(ch.x) - 9, ch.y - 8, 18, 18); rect(c, "#7a2e28", gx(ch.x) - 9, ch.y - 8, 18, 3);
  // a framed print on the office wall, a shelf of ledgers, a floor lamp
  if (k === 0) { rect(c, BRASS_D, x + 14, y + 6, 36, 22); rect(c, "#14243a", x + 16, y + 8, 32, 18); rect(c, "#38d070", x + 20, y + 20, 4, 4); rect(c, "#38d070", x + 28, y + 16, 4, 8); rect(c, "#38d070", x + 36, y + 11, 4, 13); }
  else { rect(c, MAH_D, x + 14, y + h - 40, 120, 30); for (let b = 0; b < 12; b++) rect(c, ["#5a1a24", "#1f3a5a", "#2f5a3a", "#8a6a2a"][b % 4], x + 16 + b * 9, y + h - 38, 7, 26); rect(c, MAH_L, x + 14, y + h - 42, 120, 2); }
  // the glass walls (drawn last: translucent with a brass frame)
  for (const g of execGlass(e)) {
    const gxx = gx(g.x);
    rect(c, "#0a1418", gxx, g.y, g.w, g.h); rect(c, "#7fc8d866", gxx + 1, g.y + 1, g.w - 2, g.h - 2); rect(c, BRASS, gxx, g.y, g.w, 1); rect(c, BRASS_D, gxx, g.y + g.h - 1, g.w, 1);
    if (g.w > g.h) for (let s = 6; s < g.w - 10; s += 36) rect(c, "#ffffff66", gxx + s, g.y + 2, 10, 1);
    else for (let s = 6; s < g.h - 10; s += 36) rect(c, "#ffffff66", gxx + 2, g.y + s, 1, 10);
  }
  rect(c, BRASS, gx(e.x) - 1, e.doorY0 - 2, 10, 3); rect(c, BRASS, gx(e.x) - 1, e.doorY1 - 1, 10, 3); // door jambs
  rect(c, "#f2e6d0", gx(e.x) + 12, e.id === "ne" ? e.y + e.h - 22 : e.y + 6, 44, 11); rect(c, "#3a1a10", gx(e.x) + 14, e.id === "ne" ? e.y + e.h - 20 : e.y + 8, 40, 7);
}

function drawCooler(c: Ctx, p: { x: number; y: number }) {
  const x = gx(p.x), y = p.y;
  ellipse(c, "#00000044", x, y + 1, 11, 3);
  rect(c, "#14181c", x - 9, y - 22, 18, 22); rect(c, "#d8dde0", x - 8, y - 21, 16, 20); rect(c, "#9aa4aa", x - 8, y - 6, 16, 5);
  rect(c, "#14181c", x - 6, y - 38, 12, 16); rect(c, "#7fc8f0aa", x - 5, y - 37, 10, 14); rect(c, "#ffffff80", x - 4, y - 36, 2, 8); // the blue jug
  rect(c, "#3a6aa8", x - 3, y - 12, 2, 3); rect(c, "#d9304a", x + 1, y - 12, 2, 3); // taps
}

function drawHall(c: Ctx) {
  drawWall(c);
  drawLobby(c);
  drawOfficeFloor(c);
  drawPartition(c);
  drawAlcove(c);
  // chairs behind every desk: the left one is a trader's, the right one is yours
  for (const d of DESKS) { drawChair(c, gx(d.seat.x), d.seat.y + 4); drawChair(c, gx(d.x) + 102, d.seat.y + 4); }
  EXECS.forEach((e, k) => drawExec(c, e, k));
  for (const p of COOLERS) drawCooler(c, p);
  // the bottom skirting: mahogany with a brass rail
  rect(c, MAH_D, 0, WORLD_H - 32, WORLD_W, 32); rect(c, MAH, 0, WORLD_H - 30, WORLD_W, 26); rect(c, BRASS_D, 0, WORLD_H - 32, WORLD_W, 2); rect(c, BRASS, 0, WORLD_H - 32, WORLD_W, 1);
  for (let x = 0; x < WORLD_W; x += 48) rect(c, MAH_D, x + 46, WORLD_H - 30, 2, 26);
}

/** A trading desk pod: a long mahogany desk with four Bloomberg-style monitors, banker's lamps, a ringing-red phone and stacks of reports. */
function drawDesk(c: Ctx) {
  const W = 136, H = 48;
  ellipse(c, "#00000055", W / 2, H - 2, 66, 3);
  // the desk: dark mahogany with a lighter top edge and a modesty panel
  rect(c, OUT, 0, 20, W, 27); rect(c, "#4a1e12", 1, 21, W - 2, 25); rect(c, "#7a3a24", 1, 21, W - 2, 3); rect(c, "#2c0f08", 1, 40, W - 2, 6);
  for (let k = 0; k < 8; k++) rect(c, "#ffffff08", 6 + k * 16, 26, 1, 12); // wood grain
  // four monitors in two pairs: black bezels, little candle charts and tickers
  for (let m = 0; m < 4; m++) {
    const x = 6 + m * 31 + (m > 1 ? 6 : 0);
    rect(c, OUT, x, 0, 28, 20); rect(c, "#0a1420", x + 1, 1, 26, 15);
    for (let b = 0; b < 8; b++) { const h = 2 + ((b * 5 + m * 3) % 9), up = (b + m) % 3 !== 0, y1 = 14 - h - ((b * 3 + m) % 3); rect(c, up ? "#38d070" : "#e04a4a", x + 3 + b * 3, y1, 2, h); rect(c, up ? "#38d070" : "#e04a4a", x + 4 + b * 3, y1 - 1, 0, 1); }
    rect(c, "#58e1ff", x + 1, 1, 26, 1); rect(c, "#2a3050", x + 12, 17, 4, 4); rect(c, "#3a4060", x + 8, 20, 12, 1);
  }
  // keyboards and mice
  for (const kx of [16, 84]) { rect(c, OUT, kx, 28, 26, 8); rect(c, "#2a3050", kx + 1, 29, 24, 6); for (let k = 0; k < 8; k++) rect(c, "#7a86b8", kx + 3 + k * 3, 30, 2, 2); rect(c, "#cfd6da", kx + 28, 30, 3, 4); }
  // a banker's lamp at each end: green glass shade, brass base
  for (const lx of [2, W - 14]) { rect(c, BRASS_D, lx + 4, 30, 6, 4); rect(c, "#0e5a3a", lx, 24, 14, 6); rect(c, "#2aa070", lx + 1, 24, 12, 2); rect(c, "#fff2b050", lx + 1, 30, 12, 3); }
  // a desk phone with a red ringer light, and stacks of analyst reports
  rect(c, OUT, 52, 25, 14, 11); rect(c, "#6a6a74", 53, 26, 12, 9); rect(c, "#2a2a30", 55, 28, 8, 4); rect(c, "#ff3a3a", 62, 26, 2, 2);
  rect(c, OUT, 68, 26, 10, 9); rect(c, "#f2e6d0", 69, 27, 8, 6); rect(c, "#d9304a", 69, 27, 8, 1); rect(c, "#cfc3a8", 69, 31, 8, 1);
  rect(c, OUT, 108, 27, 12, 9); rect(c, "#f2e6d0", 109, 28, 10, 6); rect(c, "#58a6e0", 109, 28, 10, 1); rect(c, "#f2c200", 112, 33, 4, 1);
  // a coffee mug and a pen cup
  rect(c, "#f2f2f2", 44, 33, 5, 5); rect(c, "#8a5a2a", 45, 34, 3, 2); rect(c, BRASS, 96, 33, 5, 5);
}

/** The Wall Street Bull: a brass bull on a marble plinth, lit from above. */
function drawBull(c: Ctx) {
  const W = BULL.w, H = BULL.h;
  ellipse(c, "#00000055", W / 2, H - 5, 34, 5);
  // plinth
  rect(c, OUT, 4, 36, W - 8, H - 42); rect(c, "#cfc8b8", 5, 37, W - 10, H - 44); rect(c, "#ece6d6", 5, 37, W - 10, 3); rect(c, "#8a8272", 5, H - 10, W - 10, 3);
  rect(c, BRASS, W / 2 - 14, H - 24, 28, 8); rect(c, BRASS_D, W / 2 - 14, H - 24, 28, 1); rect(c, "#2a1a08", W / 2 - 11, H - 21, 22, 2); // the plaque
  // the bull itself: body, shoulder hump, head with horns, legs and a tail
  const body = "#c79a2e", hi = "#f5dc7a", lo = "#8a6414";
  rect(c, OUT, 14, 8, 44, 32); ellipse(c, body, 38, 24, 21, 12); ellipse(c, lo, 40, 30, 19, 6); ellipse(c, hi, 36, 19, 15, 5);
  rect(c, OUT, 4, 14, 20, 20); ellipse(c, body, 14, 24, 9, 9); ellipse(c, hi, 12, 21, 5, 3); // head
  rect(c, "#f6efd8", 2, 10, 4, 3); rect(c, "#f6efd8", 22, 10, 4, 3); rect(c, "#f6efd8", 1, 8, 3, 3); rect(c, "#f6efd8", 25, 8, 3, 3); // horns
  rect(c, "#14080a", 9, 22, 2, 2); rect(c, "#14080a", 17, 22, 2, 2); rect(c, "#14080a", 11, 30, 6, 2); // eyes and nostrils
  for (const lx of [22, 30, 46, 52]) { rect(c, OUT, lx, 32, 6, 10); rect(c, body, lx + 1, 32, 4, 9); rect(c, hi, lx + 1, 32, 1, 8); }
  rect(c, body, 58, 18, 8, 3); rect(c, lo, 64, 19, 2, 8); // a tail
  rect(c, "#ffffff90", 30, 17, 3, 2); rect(c, "#ffffff90", 12, 20, 2, 2); // glints
}

/** The newsstand: a brass rack of folded broadsheets under a little awning. */
function drawNewsstand(c: Ctx) {
  const W = GAZETTE.w, H = GAZETTE.h;
  ellipse(c, "#00000055", W / 2, H - 3, 20, 3);
  rect(c, OUT, 2, 8, W - 4, H - 10); rect(c, MAH, 3, 9, W - 6, H - 12); rect(c, MAH_L, 3, 9, W - 6, 2); rect(c, MAH_D, 3, H - 8, W - 6, 4);
  for (let k = 0; k < 3; k++) { // three slots of folded papers
    const x = 6 + k * 12;
    rect(c, OUT, x, 14, 10, 26); rect(c, "#efe6cf", x + 1, 15, 8, 24); rect(c, "#1b1710", x + 2, 17, 6, 2); rect(c, "#8a8272", x + 2, 21, 6, 1); rect(c, "#8a8272", x + 2, 24, 6, 1); rect(c, "#8a8272", x + 2, 27, 4, 1);
    rect(c, k === 1 ? "#a8261f" : "#3a3226", x + 2, 31, 6, 5);
  }
  rect(c, BRASS_D, 1, 6, W - 2, 3); rect(c, BRASS, 1, 6, W - 2, 1); // the awning
  for (let k = 0; k < W; k += 6) rect(c, k % 12 ? "#efe6cf" : "#a8261f", k, 0, 6, 6);
}

export function buildExchangeTextures(scene: Phaser.Scene) {
  make(scene, "ex_bg", WORLD_W, WORLD_H, drawHall);
  make(scene, "ex_desk", 136, 48, drawDesk);
  make(scene, "ex_bull", BULL.w, BULL.h, drawBull);
  make(scene, "ex_news", GAZETTE.w, GAZETTE.h, drawNewsstand);
}
