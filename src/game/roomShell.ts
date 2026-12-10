// The shell of a private room, in code: every chunk of floor with its walls (and the glass openings cut through them), and the
// sprites for windows, desks, tabletop pieces and wall hangings added with the layered room.
import { ellipse, rect, type Ctx } from "./art";
import { CELL, CHUNK, DECOR_BY_ID, chunkRect, exposedSides, floorStyle, wallStyle, type FloorStyle, type Plan, type WallStyle } from "@/shared/decor";

const OUT = "#0a0716";
export const SIDE = 12; // thickness of an outside wall seen from above (west, east, south)
export const BAND = 3 * CELL; // height of a north wall
/** Size of one chunk's picture, and where the chunk's own floor starts inside it. */
export const SHELL = { w: CHUNK * CELL + SIDE * 2, h: CHUNK * CELL + BAND + SIDE, offX: SIDE, offY: BAND };
export type WorldRect = { x: number; y: number; w: number; h: number };
const rnd = (n: number) => { const s = Math.sin(n * 91.7 + 17.3) * 43758.5453; return s - Math.floor(s); };

// ------------------------------------------------------------------------------------------------ walls
function paintWall(c: Ctx, st: WallStyle, x: number, y: number, w: number, h: number, gx: number) {
  rect(c, st.color, x, y, w, h);
  const A = st.accent;
  switch (st.pattern) {
    case "stripes": for (let i = 0; i < w; i += 24) rect(c, A, x + i, y, 12, h); break;
    case "brick": for (let j = 0; j < h; j += 12) for (let i = ((j / 12) % 2) * 16 - 16; i < w; i += 32) { rect(c, A, x + Math.max(0, i), y + j, Math.min(30, w - Math.max(0, i)), 10); rect(c, "#b86a52", x + Math.max(0, i), y + j, Math.min(30, w - Math.max(0, i)), 2); } break;
    case "stars": for (let i = 0; i < 40; i++) rect(c, A, x + ((i * 97 + gx) % w), y + ((i * 41) % (h - 14)), i % 5 === 0 ? 2 : 1, i % 5 === 0 ? 2 : 1); break;
    case "damask": for (let j = 8; j < h; j += 24) for (let i = ((j / 24) % 2) * 16 + 8; i < w; i += 32) { rect(c, A, x + i, y + j, 6, 6); rect(c, A, x + i + 2, y + j - 4, 2, 14); rect(c, A, x + i - 4, y + j + 2, 14, 2); } break;
    case "concrete": for (let i = 0; i < 90; i++) rect(c, i % 3 ? A : "#6e7078", x + ((i * 53) % w), y + ((i * 29) % h), 2, 1); for (let i = 0; i < w; i += 96) rect(c, "#00000030", x + i, y, 1, h); rect(c, "#00000030", x, y + 48, w, 1); break;
    case "paneling": for (let i = 0; i < w; i += 16) { rect(c, (i / 16) % 2 ? A : st.color, x + i, y, 15, h); rect(c, "#00000040", x + i + 15, y, 1, h); rect(c, "#ffffff18", x + i + 2, y, 1, h); } break;
    case "slabs": for (let i = 0; i < w; i += 72) { rect(c, "#00000026", x + i, y, 1, h); for (let k = 0; k < 4; k++) rect(c, A, x + i + 6 + k * 14 + ((i / 72) % 3) * 4, y + 8 + k * 20, 18, 1); } rect(c, "#00000020", x, y + 48, w, 1); break;
    case "hex": for (let j = 0; j < h; j += 12) for (let i = ((j / 12) % 2) * 8; i < w; i += 16) { rect(c, A + "88", x + i + 2, y + j, 6, 1); rect(c, A + "55", x + i, y + j + 2, 1, 4); rect(c, A + "55", x + i + 8, y + j + 2, 1, 4); } for (let i = 0; i < 8; i++) rect(c, "#ff2bd6", x + ((i * 61) % w), y + ((i * 31) % h), 2, 2); break;
    case "tiles": for (let j = 0; j < h; j += 16) for (let i = 0; i < w; i += 16) { rect(c, A, x + i + 15, y + j, 1, 16); rect(c, A, x + i, y + j + 15, 16, 1); rect(c, "#ffffff55", x + i + 2, y + j + 2, 5, 2); } break;
    case "shoji": for (let i = 0; i < w; i += 48) rect(c, "#6a4a2e", x + i, y, 2, h); for (let j = 0; j < h; j += 32) rect(c, "#6a4a2e", x, y + j, w, 2); for (let i = 0; i < 26; i++) rect(c, i % 2 ? A : "#f4b8c8", x + ((i * 59 + gx) % w), y + ((i * 37) % (h - 10)), 3, 2); break;
    default: rect(c, A, x, y + h - 22, w, 16); // a plain wall: a darker lower band
  }
  rect(c, "#00000030", x, y + h - 6, w, 6); rect(c, "#f4ecd8", x, y + h - 8, w, 4); // the skirting
}

// ------------------------------------------------------------------------------------------------ floors
function paintFloorCell(c: Ctx, st: FloorStyle, x: number, y: number, gx: number, gy: number) {
  const S = CELL;
  switch (st.pattern) {
    case "tile": rect(c, (gx + gy) % 2 ? st.b : st.a, x, y, S, S); break;
    case "diner": for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) rect(c, (gx * 2 + i + gy * 2 + j) % 2 ? st.b : st.a, x + i * 16, y + j * 16, 16, 16); break;
    case "boards": rect(c, gy % 2 ? st.a : st.b, x, y, S, S); rect(c, "#00000030", x, y, S, 1); rect(c, "#00000020", x + (gy % 2 ? 10 : 22), y, 1, S); break;
    case "herringbone": rect(c, st.a, x, y, S, S); for (let k = 0; k < 4; k++) { const horiz = (gx + gy) % 2 === 0; rect(c, k % 2 ? st.a : st.b, horiz ? x : x + k * 8, horiz ? y + k * 8 : y, horiz ? S : 8, horiz ? 8 : S); rect(c, "#00000030", horiz ? x : x + k * 8, horiz ? y + k * 8 : y, horiz ? S : 1, horiz ? 1 : S); } rect(c, "#00000040", x, y, S, 1); rect(c, "#00000040", x, y, 1, S); break;
    case "carpet": rect(c, st.a, x, y, S, S); for (let i = 0; i < 10; i++) rect(c, st.b, x + ((i * 11 + gy * 5) % 30), y + ((i * 7 + gx * 3) % 30), 2, 1); break;
    case "arcade": rect(c, st.a, x, y, S, S); rect(c, "#2a1a5a", x, y, S, 1); rect(c, "#2a1a5a", x, y, 1, S); for (let i = 0; i < 3; i++) { const r = rnd(gx * 31 + gy * 17 + i); rect(c, [st.b, "#00e5ff", "#ffd23a"][i], x + 3 + Math.floor(r * 24), y + 3 + Math.floor(rnd(gx + gy * 7 + i * 3) * 24), 3, 3); } break;
    case "tatami": rect(c, st.a, x, y, S, S); for (let i = 0; i < S; i += 3) rect(c, "#b8b06a", x + ((gx + gy) % 2 ? 0 : i), y + ((gx + gy) % 2 ? i : 0), (gx + gy) % 2 ? S : 1, (gx + gy) % 2 ? 1 : S); rect(c, st.b, x, y, S, 1); rect(c, st.b, x, y, 1, S); rect(c, "#6a8a4a", x, y + S - 2, S, 2); break;
    case "terracotta": rect(c, (gx * 3 + gy * 5) % 4 === 0 ? "#b85c32" : st.a, x, y, S, S); rect(c, st.b, x, y + S - 1, S, 1); rect(c, st.b, x + S - 1, y, 1, S); rect(c, "#ffffff14", x + 2, y + 2, 10, 2); for (let i = 0; i < 3; i++) rect(c, st.b, x + ((i * 13 + gx * 7) % 28), y + ((i * 9 + gy * 5) % 28), 2, 1); break;
    default: rect(c, st.a, x, y, S, S); rect(c, st.b, x + ((gx * 3) % 20), y + 4, 1, 22); rect(c, st.b, x + 4, y + ((gy * 5) % 20), 18, 1); rect(c, "#ffffff10", x, y, S, 2); rect(c, "#00000040", x, y, 1, S);
  }
}

/**
 * Paint one chunk of a private room into its picture: the floor, and the outside walls on every side that has no neighbour (a side
 * with a neighbour is an open archway). `holes` are world rectangles of window glass: they are cut clean through the north wall.
 */
export function paintChunk(c: Ctx, plan: Plan, cx: number, cy: number, wallId: string, floorId: string, holes: WorldRect[]) {
  const wall = wallStyle(wallId)!, fl = floorStyle(floorId)!;
  const ex = exposedSides(plan, cx, cy);
  c.clearRect(0, 0, SHELL.w, SHELL.h);
  const S = CHUNK * CELL;
  for (let j = 0; j < CHUNK; j++) for (let i = 0; i < CHUNK; i++) paintFloorCell(c, fl, SHELL.offX + i * CELL, SHELL.offY + j * CELL, cx * CHUNK + i, cy * CHUNK + j);
  const dark = (col: string) => col + "";
  if (ex.north) {
    rect(c, OUT, SHELL.offX - (ex.west ? SIDE : 0), 0, S + (ex.west ? SIDE : 0) + (ex.east ? SIDE : 0), BAND + 2);
    paintWall(c, wall, SHELL.offX, 2, S, BAND - 2, cx * S);
  }
  if (ex.west) { rect(c, OUT, 0, ex.north ? 0 : SHELL.offY, SIDE, S + (ex.north ? BAND : 0) + (ex.south ? SIDE : 0)); rect(c, dark(wall.accent), 2, ex.north ? 2 : SHELL.offY, SIDE - 4, S + (ex.north ? BAND - 2 : 0)); }
  if (ex.east) { rect(c, OUT, SHELL.offX + S, ex.north ? 0 : SHELL.offY, SIDE, S + (ex.north ? BAND : 0) + (ex.south ? SIDE : 0)); rect(c, dark(wall.accent), SHELL.offX + S + 2, ex.north ? 2 : SHELL.offY, SIDE - 4, S + (ex.north ? BAND - 2 : 0)); }
  if (ex.south) { rect(c, OUT, SHELL.offX - (ex.west ? SIDE : 0), SHELL.offY + S, S + (ex.west ? SIDE : 0) + (ex.east ? SIDE : 0), SIDE); rect(c, dark(wall.accent), SHELL.offX, SHELL.offY + S + 2, S, SIDE - 4); }
  // the floor's edge: a soft shadow where a wall meets it
  if (ex.north) rect(c, "#00000030", SHELL.offX, SHELL.offY, S, 6);
  if (ex.west) rect(c, "#00000020", SHELL.offX, SHELL.offY, 6, S);
  if (ex.east) rect(c, "#00000020", SHELL.offX + S - 6, SHELL.offY, 6, S);
  // window glass: cut away the wall so whatever is outside shows through
  if (ex.north) {
    const r = chunkRect(cx, cy), ox = r.x - SHELL.offX, oy = r.y - SHELL.offY;
    c.save(); c.globalCompositeOperation = "destination-out";
    for (const h of holes) {
      const x0 = Math.max(h.x - ox, SHELL.offX), x1 = Math.min(h.x + h.w - ox, SHELL.offX + S), y0 = Math.max(h.y - oy, 2), y1 = Math.min(h.y + h.h - oy, BAND);
      if (x1 > x0 && y1 > y0) { c.fillStyle = "#000"; c.fillRect(x0, y0, x1 - x0, y1 - y0); }
    }
    c.restore();
  }
}

// ------------------------------------------------------------------------------------------------ windows
const aperture = (id: string, W: number, H: number) => { const w = DECOR_BY_ID.get(id)!.win!; return { x: w.l, y: w.t, w: W - w.l - w.r, h: H - w.t - w.b }; };
/** A solid frame with a clear opening, and a faint glass tint. */
function frame(c: Ctx, id: string, W: number, H: number, col: string, edge: string, shade = "#00000030") {
  const a = aperture(id, W, H);
  rect(c, OUT, 0, 0, W, H); rect(c, col, 1, 1, W - 2, H - 2);
  rect(c, "#ffffff40", 1, 1, W - 2, 1); rect(c, shade, 1, H - 3, W - 2, 2); rect(c, edge, a.x - 2, a.y - 2, a.w + 4, a.h + 4);
  c.clearRect(a.x, a.y, a.w, a.h);
  return a;
}
function glass(c: Ctx, a: { x: number; y: number; w: number; h: number }) {
  rect(c, "#bfe4ff14", a.x, a.y, a.w, a.h);
  c.fillStyle = "#ffffff1c"; for (let i = 0; i < 3; i++) { c.beginPath(); const x = a.x + 8 + i * 22; c.moveTo(x, a.y); c.lineTo(x + 6, a.y); c.lineTo(x - 10 + 6, a.y + Math.min(a.h, 40)); c.lineTo(x - 10, a.y + Math.min(a.h, 40)); c.fill(); }
}
const mull = (c: Ctx, a: { x: number; y: number; w: number; h: number }, cols: number, rows: number, col: string, t = 3) => {
  for (let i = 1; i < cols; i++) rect(c, col, Math.round(a.x + (a.w * i) / cols - t / 2), a.y, t, a.h);
  for (let j = 1; j < rows; j++) rect(c, col, a.x, Math.round(a.y + (a.h * j) / rows - t / 2), a.w, t);
};
type Drawer = (c: Ctx, W: number, H: number) => void;

export const shellDrawers: Record<string, Drawer> = {
  skyline(c, W, H) { const a = frame(c, "skyline", W, H, "#f4f0e6", "#b8b0a0"); mull(c, a, 3, 1, "#f4f0e6", 4); rect(c, "#b8b0a0", a.x, a.y + a.h - 1, a.w, 1); glass(c, a); rect(c, "#d8d0c0", 0, H - 4, W, 4); },
  penthouse(c, W, H) { const a = frame(c, "penthouse", W, H, "#cfd4dc", "#8a909c"); mull(c, a, 3, 1, "#cfd4dc", 5); glass(c, a); rect(c, "#8a909c", 0, H - 4, W, 4); },
  win_classic(c, W, H) { const a = frame(c, "win_classic", W, H, "#f8f6ee", "#c0b8a8"); mull(c, a, 2, 2, "#f8f6ee", 4); rect(c, "#c0b8a8", a.x, a.y + a.h - 1, a.w, 1); glass(c, a); rect(c, "#e0d8c8", -2 + 0, H - 5, W, 5); rect(c, "#f8f6ee", 2, H - 7, W - 4, 3); },
  win_industrial(c, W, H) { const a = frame(c, "win_industrial", W, H, "#1c1c24", "#0a0a10"); mull(c, a, 3, 5, "#1c1c24", 3); for (let i = 0; i < 4; i++) rect(c, "#3a3a48", a.x + 1, a.y + 1 + i * 16, 2, 2); glass(c, a); rect(c, "#3a3a48", 3, 3, W - 6, 1); rect(c, "#0a0a10", 0, H - 4, W, 4); },
  win_gold(c, W, H) {
    const a = frame(c, "win_gold", W, H, "#d9b34a", "#8a6a1a");
    const rx = a.w / 2, ry = Math.min(a.h * 0.45, rx); // the curved top: fill the corners outside the arch
    c.fillStyle = "#b8902a";
    for (let y = 0; y < ry; y++) { const half = rx * Math.sqrt(1 - ((ry - y) * (ry - y)) / (ry * ry)); c.fillRect(a.x, a.y + y, rx - half, 1); c.fillRect(a.x + rx + half, a.y + y, rx - half, 1); }
    c.strokeStyle = "#ffe08a"; c.lineWidth = 2; c.beginPath(); c.ellipse(a.x + rx, a.y + ry, rx, ry, 0, Math.PI, Math.PI * 2); c.stroke();
    mull(c, a, 2, 2, "#d9b34a", 3); rect(c, "#ffe08a", W / 2 - 4, 2, 8, 8); rect(c, OUT, W / 2 - 1, 5, 2, 2); // a keystone
    for (let i = 0; i < 5; i++) { rect(c, "#ffe08a", 3 + i * 0, 8 + i * 14, 3, 3); rect(c, "#ffe08a", W - 6, 8 + i * 14, 3, 3); }
    glass(c, a); rect(c, "#8a6a1a", 0, H - 5, W, 5); rect(c, "#ffe08a", 2, H - 4, W - 4, 1);
  },
  win_glass(c, W, H) { const a = frame(c, "win_glass", W, H, "#dfe6ee", "#9aa6b6"); mull(c, a, 2, 1, "#c8d2de", 2); glass(c, a); c.fillStyle = "#ffffff26"; c.fillRect(a.x + 10, a.y, 6, a.h); c.fillRect(a.x + 22, a.y, 2, a.h); },
  win_neon(c, W, H) {
    const a = frame(c, "win_neon", W, H, "#14102a", "#0a0716");
    c.strokeStyle = "#00e5ff"; c.lineWidth = 2; c.strokeRect(a.x - 3, a.y - 3, a.w + 6, a.h + 6); c.strokeStyle = "#ff2bd6"; c.lineWidth = 2; c.strokeRect(a.x - 1, a.y - 1, a.w + 2, a.h + 2);
    mull(c, a, 2, 1, "#ff2bd6", 2); glass(c, a);
  },
  win_screen(c, W, H) { // an OPAQUE giant monitor: thick bezel and a solid dark panel; the live screen is drawn over it by the room
    const v = DECOR_BY_ID.get("win_screen")!.screen!;
    rect(c, OUT, 0, 0, W, H); rect(c, "#2a2a38", 1, 1, W - 2, H - 2); rect(c, "#4a4a5e", 1, 1, W - 2, 2); rect(c, "#14141e", 1, H - 3, W - 2, 2);
    rect(c, "#0a0a14", v.l - 2, v.t - 2, W - v.l - v.r + 4, H - v.t - v.b + 4);
    rect(c, "#05060a", v.l, v.t, W - v.l - v.r, H - v.t - v.b);
    rect(c, "#ffffff22", v.l + 3, v.t + 2, 22, 2); rect(c, "#ffffff10", v.l + 3, v.t + 4, 12, 1);
    rect(c, "#58e1ff", W - 14, H - 3, 3, 1); rect(c, "#8a8aa0", W / 2 - 8, H - 3, 16, 1);
  },
};

// ------------------------------------------------------------------------------------------------ desks, tabletop pieces and hangings
Object.assign(shellDrawers, {
  desk(c: Ctx, W: number, H: number) {
    ellipse(c, "#00000055", W / 2, H - 4, W / 2 - 4, 4);
    rect(c, OUT, 4, H - 40, W - 8, 8); rect(c, "#b8844a", 5, H - 39, W - 10, 6); rect(c, "#d9a468", 5, H - 39, W - 10, 2);
    rect(c, OUT, 6, H - 32, 6, 28); rect(c, "#8a5a2e", 7, H - 31, 4, 26); rect(c, OUT, W - 12, H - 32, 6, 28); rect(c, "#8a5a2e", W - 11, H - 31, 4, 26);
    rect(c, OUT, W / 2 - 16, H - 30, 32, 14); rect(c, "#9a6a38", W / 2 - 15, H - 29, 30, 12); rect(c, "#f2c36b", W / 2 - 2, H - 24, 4, 2);
  },
  tvstand(c: Ctx, W: number, H: number) {
    ellipse(c, "#00000055", W / 2, H - 4, W / 2 - 4, 4);
    rect(c, OUT, 4, H - 38, W - 8, 34); rect(c, "#3a3a4a", 5, H - 37, W - 10, 32); rect(c, "#5a5a70", 5, H - 37, W - 10, 3);
    for (let i = 0; i < 3; i++) { const x = 9 + i * ((W - 18) / 3); rect(c, OUT, x, H - 30, (W - 18) / 3 - 4, 20); rect(c, "#2a2a38", x + 1, H - 29, (W - 18) / 3 - 6, 18); rect(c, "#58e1ff", x + (W - 18) / 6 - 3, H - 22, 4, 2); }
  },
  monitor(c: Ctx, W: number, H: number) {
    ellipse(c, "#00000044", W / 2, H - 3, 16, 3);
    rect(c, OUT, W / 2 - 6, H - 8, 12, 6); rect(c, "#3a3a4a", W / 2 - 5, H - 7, 10, 4);
    rect(c, OUT, 4, 2, W - 8, H - 12); rect(c, "#1a2a5a", 5, 3, W - 10, H - 14); rect(c, "#3a6ad0", 5, 3, W - 10, 3);
    for (let i = 0; i < 4; i++) rect(c, "#9fc8ff", 8, 9 + i * 4, 10 + (i % 2) * 8, 2); rect(c, "#58e1ff", W - 14, H - 14, 6, 3);
  },
  mug(c: Ctx, W: number, H: number) {
    ellipse(c, "#00000044", W / 2, H - 3, 9, 3);
    rect(c, OUT, 9, H - 16, 13, 13); rect(c, "#f4ecd8", 10, H - 15, 11, 11); rect(c, "#d9304a", 10, H - 11, 11, 3); rect(c, "#6a3a1e", 11, H - 15, 9, 3); // cup, red band, coffee
    rect(c, OUT, 21, H - 14, 5, 8); rect(c, "#f4ecd8", 22, H - 13, 3, 6); rect(c, "#f4ecd8", 22, H - 12, 1, 4); // handle
    rect(c, "#ffffffaa", 12, H - 22, 2, 5); rect(c, "#ffffffaa", 17, H - 24, 2, 6); // steam
  },
  pennant(c: Ctx, W: number) {
    rect(c, OUT, 3, 4, W - 6, 3); rect(c, "#b8844a", 4, 5, W - 8, 1); // the rod
    for (let i = 0; i < 14; i++) { rect(c, OUT, 6 + i * 4, 7, 4, Math.max(3, 18 - i)); rect(c, i % 2 ? "#f2c36b" : "#d9304a", 7 + i * 4, 7, 3, Math.max(1, 17 - i)); }
    rect(c, "#fff6e0", 12, 11, 5, 3); rect(c, "#fff6e0", 12, 15, 3, 2); // a stitched C
  },
  plushbean(c: Ctx, W: number, H: number) {
    ellipse(c, "#00000044", W / 2, H - 3, 9, 3);
    ellipse(c, OUT, 16, H - 13, 9, 11); ellipse(c, "#8a5a36", 16, H - 13, 8, 10); ellipse(c, "#a8744a", 13, H - 16, 3, 4); rect(c, OUT, 15, H - 22, 2, 18); rect(c, "#5a3a22", 15, H - 21, 1, 16); // the bean and its crease
    rect(c, OUT, 12, H - 14, 2, 2); rect(c, OUT, 19, H - 14, 2, 2); rect(c, "#ffb0c0", 11, H - 11, 2, 1); rect(c, "#ffb0c0", 20, H - 11, 2, 1); rect(c, OUT, 14, H - 10, 5, 1); // face
  },
  footstool(c: Ctx, W: number, H: number) {
    ellipse(c, "#00000055", W / 2, H - 4, 12, 3);
    rect(c, OUT, 8, H - 12, 3, 9); rect(c, OUT, W - 11, H - 12, 3, 9); rect(c, "#6a4a2e", 9, H - 11, 1, 7); rect(c, "#6a4a2e", W - 10, H - 11, 1, 7); // legs
    ellipse(c, OUT, 16, H - 14, 13, 8); ellipse(c, "#3a8a6a", 16, H - 14, 12, 7); ellipse(c, "#58b890", 16, H - 16, 9, 4); rect(c, "#f2c36b", 15, H - 17, 3, 2); // cushion and button
  },
  minitrophy(c: Ctx, W: number, H: number) {
    ellipse(c, "#00000044", W / 2, H - 3, 10, 3);
    rect(c, OUT, 9, H - 8, 14, 6); rect(c, "#6a4a2e", 10, H - 7, 12, 4);
    ellipse(c, OUT, 16, H - 16, 7, 8); ellipse(c, "#ffd36b", 16, H - 16, 6, 7); rect(c, "#fff3a8", 13, H - 21, 2, 6); rect(c, "#c8902a", 17, H - 14, 2, 8);
  },
  cactus(c: Ctx, W: number, H: number) {
    ellipse(c, "#00000044", W / 2, H - 3, 9, 3);
    rect(c, OUT, 10, H - 10, 12, 8); rect(c, "#c8683a", 11, H - 9, 10, 6);
    rect(c, OUT, 13, H - 26, 7, 17); rect(c, "#3aae5a", 14, H - 25, 5, 15); rect(c, OUT, 7, H - 20, 7, 3); rect(c, "#3aae5a", 8, H - 19, 5, 3); rect(c, "#d9304a", 15, H - 28, 3, 3);
  },
  poster(c: Ctx, W: number, H: number) {
    rect(c, OUT, 2, 2, W - 4, H - 4); rect(c, "#f4ecd8", 4, 4, W - 8, H - 8);
    rect(c, "#2a1a5a", 8, 8, W - 16, H - 16); rect(c, "#ff5fa8", 12, 12, W - 24, 10); rect(c, "#58e1ff", 12, 26, 14, 14); rect(c, "#ffd23a", W - 22, 30, 10, 10);
    rect(c, "#ffffff", 14, H - 18, W - 28, 2); rect(c, "#ffffff", 14, H - 13, W - 40, 2);
  },
  wallshelf(c: Ctx, W: number, H: number) {
    rect(c, OUT, 0, H - 10, W, 8); rect(c, "#8a5a2e", 1, H - 9, W - 2, 6); rect(c, "#b8844a", 1, H - 9, W - 2, 2);
    for (let i = 0; i < 4; i++) { rect(c, OUT, 8 + i * 8, H - 22, 7, 12); rect(c, ["#d9304a", "#2f6fa8", "#f2c36b", "#2f9e5b"][i], 9 + i * 8, H - 21, 5, 10); }
    rect(c, OUT, W - 24, H - 20, 12, 10); rect(c, "#c8683a", W - 23, H - 19, 10, 8); rect(c, "#3aae5a", W - 22, H - 28, 8, 9);
  },
} as Record<string, Drawer>);
