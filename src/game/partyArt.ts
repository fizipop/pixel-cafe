import * as Phaser from "phaser";
import { ellipse, make, rect, type Ctx } from "./art";
import { WALL_H, WORLD_H, WORLD_W } from "./constants";
import { FLOOR4_X } from "@/shared/floors";
import { PARTY_TABLES } from "./partyLayout";

// Floor 4 art, drawn in code like the rest of the cafe: a purple party hall with bunting along the back wall, a glowing
// dance floor, coloured rugs under each game table, a disco ball, a DJ booth and speakers.

function hash(x: number, y: number, seed = 0) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

const BUNTING = ["#ff5f7a", "#f2c36b", "#58e1ff", "#c06bff", "#7fe0a9", "#ff8a3a"];

function drawHall(c: Ctx) {
  // back wall: striped wallpaper with a dark wainscot
  for (let x = 0; x < WORLD_W; x += 16) rect(c, (x / 16) % 2 ? "#2d1650" : "#341a5c", x, 0, 16, WALL_H);
  rect(c, "#1a0c30", 0, WALL_H - 18, WORLD_W, 18);
  rect(c, "#f2c36b", 0, WALL_H - 19, WORLD_W, 2);
  for (let x = 0; x < WORLD_W; x += 48) rect(c, "#241040", x + 2, WALL_H - 16, 44, 12);
  // bunting: two sagging strings of triangular flags
  for (const [y0, sag] of [[18, 10], [34, 8]] as const) {
    for (let i = 0; i < 40; i++) {
      const t = (i + 0.5) / 40;
      const x = Math.round(t * WORLD_W), y = Math.round(y0 + 4 * sag * t * (1 - t));
      rect(c, "#0a0716", x - 1, y - 1, 3, 1);
      const col = BUNTING[(i + (y0 === 34 ? 3 : 0)) % BUNTING.length];
      for (let r = 0; r < 7; r++) rect(c, col, x - 3 + Math.floor(r / 2), y + r, 7 - r, 1);
    }
  }
  // floor: dark boards
  for (let y = WALL_H; y < WORLD_H; y += 16) {
    rect(c, (y / 16) % 2 ? "#22143a" : "#271842", 0, y, WORLD_W, 16);
    rect(c, "#1a0e2e", 0, y, WORLD_W, 1);
    for (let x = ((y / 16) % 3) * 40; x < WORLD_W; x += 120) rect(c, "#1a0e2e", x, y, 1, 16);
  }
  // a glowing dance floor between the rows of tables
  const dx = 330, dy = 324, tile = 28, cols = 12, rows = 3;
  rect(c, "#0a0716", dx - 3, dy - 3, cols * tile + 6, rows * tile + 6);
  const pal = ["#ff5f7a", "#58e1ff", "#f2c36b", "#c06bff"];
  for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
    rect(c, pal[(r * 2 + k) % pal.length], dx + k * tile + 1, dy + r * tile + 1, tile - 2, tile - 2);
    rect(c, "#ffffff44", dx + k * tile + 3, dy + r * tile + 3, tile - 6, 3);
    rect(c, "#00000033", dx + k * tile + 1, dy + r * tile + tile - 5, tile - 2, 4);
  }
  // rugs under each game table, in its colour
  for (const t of PARTY_TABLES) {
    const x = t.x - FLOOR4_X - 52, y = t.y - 40, w = t.w + 104, h = 150;
    const hex = `#${t.color.toString(16).padStart(6, "0")}`;
    rect(c, "#0a0716", x - 2, y - 2, w + 4, h + 4);
    rect(c, hex + "55", x, y, w, h);
    rect(c, hex + "99", x + 4, y + 4, w - 8, 2); rect(c, hex + "99", x + 4, y + h - 6, w - 8, 2);
    rect(c, hex + "99", x + 4, y + 4, 2, h - 8); rect(c, hex + "99", x + w - 6, y + 4, 2, h - 8);
    for (let i = 0; i < 40; i++) rect(c, hex + "66", x + 8 + Math.floor(hash(i, 1, 6) * (w - 16)), y + 8 + Math.floor(hash(i, 2, 6) * (h - 16)), 2, 1);
  }
}

function drawDisco(c: Ctx) {
  const cx = 14, cy = 15;
  rect(c, "#8a8a9a", cx - 1, 0, 2, 6);
  ellipse(c, "#0a0716", cx, cy, 11, 11);
  ellipse(c, "#b8c4d8", cx, cy, 10, 10);
  for (let y = -9; y <= 9; y += 3) for (let x = -9; x <= 9; x += 3) {
    if (x * x + y * y > 90) continue;
    const s = hash(x + 20, y + 20, 3);
    rect(c, s > 0.66 ? "#ffffff" : s > 0.33 ? "#8fa4c4" : "#5a6f94", cx + x - 1, cy + y - 1, 2, 2);
  }
  rect(c, "#ffffffaa", cx - 6, cy - 7, 3, 3);
}

function drawSpeaker(c: Ctx) {
  rect(c, "#0a0716", 0, 0, 20, 34);
  rect(c, "#2a2a3a", 1, 1, 18, 32);
  rect(c, "#3a3a50", 1, 1, 18, 2);
  ellipse(c, "#0a0716", 10, 12, 6, 6); ellipse(c, "#4a4a62", 10, 12, 5, 5); ellipse(c, "#1a1a28", 10, 12, 2, 2);
  ellipse(c, "#0a0716", 10, 25, 4, 4); ellipse(c, "#4a4a62", 10, 25, 3, 3);
}

function drawDjBooth(c: Ctx) {
  rect(c, "#0a0716", 0, 14, 96, 38);
  rect(c, "#3a1a5a", 1, 16, 94, 34);
  rect(c, "#ff5fa8", 1, 16, 94, 2);
  rect(c, "#58e1ff", 1, 48, 94, 2);
  for (const x of [14, 62]) { ellipse(c, "#0a0716", x + 10, 30, 11, 6); ellipse(c, "#1a1a28", x + 10, 30, 10, 5); ellipse(c, "#58e1ff", x + 10, 30, 3, 2); } // turntables
  rect(c, "#0a0716", 40, 22, 16, 18); rect(c, "#2a2a3a", 41, 23, 14, 16);
  for (let i = 0; i < 4; i++) rect(c, ["#ff5f7a", "#f2c36b", "#7fe0a9", "#58e1ff"][i], 43 + i * 3, 25 + (i % 2) * 4, 2, 8);
  rect(c, "#fff6e0", 30, 4, 36, 10); rect(c, "#0a0716", 31, 5, 34, 8);
  rect(c, "#ff5fa8", 34, 8, 6, 2); rect(c, "#58e1ff", 44, 8, 6, 2); rect(c, "#f2c36b", 54, 8, 6, 2);
}

function drawBalloons(c: Ctx) {
  const cols = ["#ff5f7a", "#58e1ff", "#f2c36b"];
  cols.forEach((col, i) => {
    const bx = 8 + i * 10, by = 8 + (i % 2) * 5;
    ellipse(c, "#0a0716", bx, by, 6, 8); ellipse(c, col, bx, by, 5, 7); rect(c, "#ffffff88", bx - 3, by - 4, 2, 3);
    rect(c, "#0a0716", bx, by + 8, 1, 14);
  });
}

export function buildPartyTextures(scene: Phaser.Scene) {
  make(scene, "party_bg", WORLD_W, WORLD_H, drawHall);
  make(scene, "disco_ball", 28, 30, drawDisco);
  make(scene, "party_speaker", 20, 34, drawSpeaker);
  make(scene, "party_dj", 96, 52, drawDjBooth);
  make(scene, "party_balloons", 36, 32, drawBalloons);
}
