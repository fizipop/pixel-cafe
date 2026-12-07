import * as Phaser from "phaser";
import { ellipse, make, rect, type Ctx } from "./art";
import { CELL, DECOR, type DecorDef } from "@/shared/decor";
import { shellDrawers } from "./roomShell";

// Private room art, drawn in code like everything else: sprites for every Yes Frills & Beyond decor item, the room's walls
// and flooring (re-painted whenever the owner changes them), and the animated pictures on TVs and windows.
const OUT = "#0a0716";
const px = (v: number) => Math.round(v);

/** Extra sprite height (px) above an item's footprint, so tall things (lamps, plants, shelves) stand up out of their cell. */
export const DECOR_UP: Record<string, number> = { streamrig: 30, crtgc: 14, soundbar: 8, hologram: 4, espressobar: 30, pooltable: 12, laser: 24, lavalamp: 30, recordplayer: 12, bearchair: 20, lamp: 44, monstera: 28, palm: 34, bookshelf: 40, trophy: 26, hoop: 50, minifridge: 14, aquarium: 28, safe: 8, miniarcade: 0, dj: 14, sectional: 18, kingbed: 12, loftbed: 40, gamingdesk: 26, ps5: 12, xbox: 12, beanbag: 4, coffeetable: 6, desk: 14, tvstand: 10, monitor: 4, minitrophy: 2, cactus: 2, wallshelf: 0, poster: 0 };

// ---------------------------------------------------------------------------------------------- animated pictures
/** A TV picture: channel 0 is off (black glass), 1-5 are little animated scenes. `t` is seconds. */
export function drawScreen(c: Ctx, channel: number, w: number, h: number, t: number) {
  if (channel === 0) { rect(c, "#05060a", 0, 0, w, h); rect(c, "#ffffff10", 2, 2, w * 0.4, 3); return; }
  if (channel === 1) { // Nature Cam: hills, a sun, drifting clouds
    rect(c, "#7fc8f0", 0, 0, w, h); rect(c, "#f2e06a", w * 0.7, h * 0.15, 8, 8);
    ellipse(c, "#ffffff", px(((t * 6) % (w + 30)) - 15), px(h * 0.25), 12, 4);
    ellipse(c, "#4f9a52", px(w * 0.3), px(h * 1.0), px(w * 0.5), px(h * 0.45)); ellipse(c, "#3a7a44", px(w * 0.8), px(h * 1.05), px(w * 0.4), px(h * 0.4));
  } else if (channel === 2) { // Big Game: a pitch and a bouncing ball
    rect(c, "#2a8a48", 0, 0, w, h); rect(c, "#ffffff", w / 2 - 1, 0, 2, h); ellipse(c, "#ffffff55", px(w / 2), px(h / 2), 8, 8);
    const bx = px(w / 2 + Math.sin(t * 2.2) * (w * 0.4)), by = px(h / 2 + Math.abs(Math.sin(t * 3.1)) * -h * 0.3 + h * 0.2);
    ellipse(c, "#fff6e0", bx, by, 3, 3);
  } else if (channel === 3) { // Cartoon Cafe: a cup that wobbles
    rect(c, "#ffd2e6", 0, 0, w, h);
    const k = Math.sin(t * 5) * 2;
    rect(c, OUT, px(w / 2 - 9 + k), px(h / 2 - 6), 18, 16); rect(c, "#d9622b", px(w / 2 - 8 + k), px(h / 2 - 5), 16, 14);
    rect(c, "#ffffff", px(w / 2 - 4 + k), px(h / 2 - 1), 3, 3); rect(c, "#ffffff", px(w / 2 + 2 + k), px(h / 2 - 1), 3, 3);
    rect(c, "#ffffff80", px(w / 2 - 3 + k), px(h / 2 - 12 - ((t * 10) % 6)), 2, 4);
  } else if (channel === 4) { // Synthwave: a neon sun over a scrolling grid
    rect(c, "#2a0a4a", 0, 0, w, h * 0.6); rect(c, "#14052a", 0, h * 0.6, w, h * 0.4);
    ellipse(c, "#ff5fa8", px(w / 2), px(h * 0.6), px(w * 0.22), px(h * 0.3)); rect(c, "#14052a", 0, px(h * 0.6), w, px(h * 0.4));
    for (let i = 0; i < 6; i++) rect(c, "#58e1ff", 0, px(h * 0.62 + (((i + t * 1.5) % 6) / 6) ** 2 * h * 0.38), w, 1);
    for (let i = -4; i <= 4; i++) rect(c, "#58e1ff", px(w / 2 + i * w * 0.12), px(h * 0.62), 1, px(h * 0.38));
  } else { // Fireplace
    rect(c, "#1a0f0a", 0, 0, w, h); rect(c, "#5a2a1a", px(w * 0.2), px(h * 0.75), px(w * 0.6), 4);
    for (let i = 0; i < 5; i++) { const f = Math.sin(t * 7 + i * 1.7) * 3; ellipse(c, i % 2 ? "#ff8a3a" : "#ffd23a", px(w * (0.28 + i * 0.11)), px(h * 0.62 + f * 0.4), 5, px(10 + f)); }
  }
}

/** A window view over a skyline. mode 0 = live (follows the clock), 1 = day, 2 = night, 3 = rain. `t` is seconds. */
export function drawView(c: Ctx, mode: number, w: number, h: number, t: number, clock = 0.5) {
  const phase = mode === 1 ? 0.5 : mode === 2 ? 0.0 : mode === 3 ? 0.45 : clock; // 0 = midnight, 0.5 = noon
  const day = Math.max(0, Math.min(1, Math.sin(phase * Math.PI * 2 - Math.PI / 2) * 0.5 + 0.5));
  const mix = (a: number, b: number) => Math.round(a + (b - a) * day);
  const sky = mode === 3 ? `rgb(${mix(20, 90)},${mix(24, 100)},${mix(44, 120)})` : `rgb(${mix(8, 120)},${mix(10, 190)},${mix(36, 240)})`;
  rect(c, sky, 0, 0, w, h);
  if (day < 0.5 && mode !== 3) for (let i = 0; i < 24; i++) rect(c, "#fff6e0", (i * 53) % w, (i * 29) % Math.round(h * 0.55), 1, 1); // stars
  if (mode !== 3) ellipse(c, day > 0.5 ? "#fff3a0" : "#f4ead0", px(w * (0.15 + 0.7 * ((phase + 0.25) % 1))), px(h * (0.45 - 0.3 * Math.sin(((phase + 0.25) % 1) * Math.PI))), 6, 6);
  // three layers of buildings, lit windows at night
  for (let layer = 0; layer < 3; layer++) {
    const base = h - layer * 2, col = layer === 0 ? "#1a1a2e" : layer === 1 ? "#252540" : "#303056";
    let x = -((layer * 13) % 20);
    for (let i = 0; x < w; i++) {
      const bw = 14 + ((i * 7 + layer * 5) % 14), bh = h * (0.28 + (((i * 37 + layer * 11) % 40) / 100) - layer * 0.07);
      rect(c, col, x, px(base - bh), bw, px(bh));
      for (let wy = base - bh + 4; wy < base - 3; wy += 6) for (let wx = x + 3; wx < x + bw - 3; wx += 5) {
        if (((wx * 7 + wy * 13 + layer) % 5) < (day < 0.5 ? 3 : 1)) rect(c, day < 0.5 ? "#ffd36b" : "#8aa0c0", wx, px(wy), 2, 2);
      }
      x += bw + 2;
    }
  }
  if (mode === 3) { // rain: streaks falling
    for (let i = 0; i < 40; i++) rect(c, "#9fc8ff90", (i * 37) % w, px(((i * 53 + t * 140) % (h + 10)) - 4), 1, 6);
  }
}

// ---------------------------------------------------------------------------------------------- item sprites
const drawers: Record<string, (c: Ctx, W: number, H: number) => void> = {
  ps5(c, W, H) { // a white tower with a blue glow strip, and a controller
    ellipse(c, "#00000055", W / 2, H - 4, 28, 4);
    rect(c, OUT, 18, 0, 28, H - 6); rect(c, "#f4f6ff", 19, 1, 26, H - 8); rect(c, "#c8d0ec", 19, 1, 4, H - 8); rect(c, "#2a2a3a", 30, 1, 3, H - 8);
    rect(c, "#58b8ff", 26, 4, 2, H - 14); rect(c, "#58b8ff", 36, 4, 2, H - 14);
    rect(c, OUT, 6, H - 14, 22, 8); rect(c, "#e8ecff", 7, H - 13, 20, 6); rect(c, "#58b8ff", 14, H - 11, 3, 2);
  },
  xbox(c, W, H) { // a matte black tower with a green glow
    ellipse(c, "#00000055", W / 2, H - 4, 28, 4);
    rect(c, OUT, 18, 0, 28, H - 6); rect(c, "#1a1c20", 19, 1, 26, H - 8); rect(c, "#2a2c32", 19, 1, 3, H - 8);
    rect(c, "#5aff3a", 26, 3, 12, 2); rect(c, "#5aff3a", 30, 6, 4, 6);
    rect(c, OUT, 6, H - 14, 22, 8); rect(c, "#303238", 7, H - 13, 20, 6); rect(c, "#5aff3a", 14, H - 11, 3, 2);
  },
  gamingdesk(c, W, H) {
    ellipse(c, "#00000055", W / 2, H - 4, 44, 4);
    rect(c, OUT, 4, 22, W - 8, 8); rect(c, "#2a2a3a", 5, 23, W - 10, 6); rect(c, "#5a5a74", 5, 23, W - 10, 1); // desk top
    rect(c, OUT, 8, 30, 4, H - 36); rect(c, OUT, W - 12, 30, 4, H - 36);
    for (const x of [12, 52]) { rect(c, OUT, x, 2, 30, 20); rect(c, "#0a1a2a", x + 1, 3, 28, 17); rect(c, "#ff2bd6", x + 3, 5, 10, 2); rect(c, "#00e5ff", x + 14, 8, 12, 2); rect(c, "#7cff3a", x + 4, 12, 16, 2); rect(c, "#ffd23a", x + 3, 16, 9, 2); rect(c, "#3a3a4a", x + 12, 22, 6, 3); }
    rect(c, "#ff2bd6", 20, 25, 22, 2); rect(c, "#00e5ff", 44, 25, 22, 2); // RGB keyboard strips
    rect(c, OUT, 34, 38, 28, 24); rect(c, "#d9304a", 35, 39, 26, 12); rect(c, "#1a1a24", 35, 51, 26, 10); rect(c, "#ffffff55", 37, 40, 3, 10); // racing chair
  },
  miniarcade(c, W, H) { // a small cabinet: marquee, a glowing screen, a joystick and buttons
    ellipse(c, "#00000055", W / 2, H - 3, 13, 3);
    rect(c, OUT, 3, 0, 26, H - 2); rect(c, "#3a2a6a", 4, 1, 24, H - 4); rect(c, "#5a46a0", 4, 1, 3, H - 4);
    rect(c, "#ff5fa8", 6, 3, 20, 5); rect(c, "#fff6e0", 9, 4, 14, 2);
    rect(c, OUT, 6, 10, 20, 20); rect(c, "#0a1a2a", 7, 11, 18, 18); rect(c, "#58e1ff", 9, 14, 4, 2); rect(c, "#ffd23a", 15, 19, 6, 2); rect(c, "#ff5fa8", 10, 24, 8, 2);
    rect(c, OUT, 5, 33, 22, 10); rect(c, "#2a1a4a", 6, 34, 20, 8); rect(c, "#d9304a", 9, 35, 3, 3); rect(c, OUT, 9, 38, 3, 3); rect(c, "#7fe0a9", 17, 36, 3, 3); rect(c, "#f2c36b", 22, 36, 3, 3);
    rect(c, OUT, 6, 46, 20, H - 50); rect(c, "#2a1a4a", 7, 47, 18, H - 52);
  },
  lamp(c, W, H) {
    ellipse(c, "#00000055", W / 2, H - 4, 10, 3);
    rect(c, OUT, 14, 14, 4, H - 18); rect(c, "#8a7a6a", 15, 14, 2, H - 18); rect(c, OUT, 8, H - 6, 16, 4); rect(c, "#5a4a3a", 9, H - 5, 14, 2);
    rect(c, OUT, 6, 2, 20, 14); rect(c, "#f2e6c0", 7, 3, 18, 12); rect(c, "#fff8e0", 9, 4, 6, 6);
  },
  sectional(c, W, H) {
    ellipse(c, "#00000055", W / 2, H - 4, 60, 4);
    rect(c, OUT, 2, 4, W - 4, H - 8); rect(c, "#5a4a8a", 3, 5, W - 6, H - 10); rect(c, "#7a68b0", 3, 5, W - 6, 10); // back
    rect(c, OUT, 2, 22, 22, H - 28); rect(c, "#6a58a0", 3, 23, 20, H - 30); // arm
    for (let i = 0; i < 3; i++) { rect(c, OUT, 26 + i * 34, 24, 32, H - 32); rect(c, "#8a78c8", 27 + i * 34, 25, 30, H - 34); rect(c, "#a090e0", 27 + i * 34, 25, 30, 4); }
    rect(c, OUT, W - 24, 22, 22, H - 28); rect(c, "#6a58a0", W - 23, 23, 20, H - 30);
  },
  beanbag(c, W, H) {
    ellipse(c, "#00000055", W / 2, H - 3, 13, 3);
    ellipse(c, OUT, 16, H - 12, 14, 12); ellipse(c, "#e8714a", 16, H - 12, 13, 11); ellipse(c, "#f08a60", 12, H - 15, 6, 5); rect(c, OUT, 14, H - 22, 5, 3);
  },
  coffeetable(c, W, H) {
    ellipse(c, "#00000055", W / 2, H - 3, 28, 3);
    rect(c, OUT, 2, 2, W - 4, 14); rect(c, "#8a6a4a", 3, 3, W - 6, 12); rect(c, "#a8845c", 3, 3, W - 6, 3);
    rect(c, OUT, 5, 16, 4, H - 18); rect(c, OUT, W - 9, 16, 4, H - 18);
    rect(c, "#d9304a", 12, 4, 10, 3); rect(c, "#fff6e0", 36, 4, 8, 3); // a magazine and a coaster
  },
  kingbed(c, W, H) {
    ellipse(c, "#00000055", W / 2, H - 4, 46, 4);
    rect(c, OUT, 2, 0, W - 4, 20); rect(c, "#6a4a2e", 3, 1, W - 6, 18); // headboard
    rect(c, OUT, 2, 16, W - 4, H - 18); rect(c, "#f4ecd8", 3, 17, W - 6, H - 20); rect(c, "#4a7ac8", 3, 38, W - 6, H - 42);
    rect(c, "#ffffff", 8, 20, 24, 12); rect(c, "#ffffff", 40, 20, 24, 12); rect(c, "#d0d8e8", 8, 28, 24, 4); rect(c, "#d0d8e8", 40, 28, 24, 4);
    rect(c, "#3a5a98", 3, 52, W - 6, 4);
  },
  loftbed(c, W, H) {
    ellipse(c, "#00000055", W / 2, H - 4, 28, 4);
    for (const x of [4, W - 8]) { rect(c, OUT, x, 2, 5, H - 6); rect(c, "#8a8aa0", x + 1, 2, 3, H - 6); }
    rect(c, OUT, 2, 4, W - 4, 22); rect(c, "#f4ecd8", 3, 5, W - 6, 20); rect(c, "#3a8a6a", 3, 14, W - 6, 11); rect(c, "#ffffff", 8, 6, 20, 8);
    rect(c, OUT, 24, 52, 18, 16); rect(c, "#5a5a74", 25, 53, 16, 14); rect(c, "#2a2a3a", 8, 40, 48, 6); // a desk and chair underneath
  },
  bookshelf(c, W, H) {
    ellipse(c, "#00000055", W / 2, H - 3, 28, 3);
    rect(c, OUT, 0, 0, W, H - 2); rect(c, "#6a4a2e", 1, 1, W - 2, H - 4);
    for (let r = 0; r < 3; r++) { const y = 3 + r * 22; rect(c, "#3a2a1a", 2, y + 18, W - 4, 3);
      for (let k = 0; k < 8; k++) rect(c, ["#d9304a", "#2f6fa8", "#f2c36b", "#2f9e5b", "#c06bff", "#ff8a3a"][(k + r) % 6], 3 + k * 7, y + 4 + (k % 3), 5, 14 - (k % 3)); }
  },
  monstera(c, W, H) {
    ellipse(c, "#00000055", W / 2, H - 3, 12, 3);
    rect(c, OUT, 9, H - 14, 14, 12); rect(c, "#b0653a", 10, H - 13, 12, 10); rect(c, "#d98a5a", 10, H - 13, 12, 2);
    for (const [x, y, r] of [[16, 16, 10], [8, 22, 8], [24, 22, 8], [16, 6, 7]] as const) { ellipse(c, OUT, x, y, r + 1, r); ellipse(c, "#2f9e5b", x, y, r, r - 1); rect(c, "#1f6e3e", x - 1, y - r, 1, r * 2); }
  },
  palm(c, W, H) {
    ellipse(c, "#00000055", W / 2, H - 3, 12, 3);
    rect(c, OUT, 9, H - 14, 14, 12); rect(c, "#8a5a36", 10, H - 13, 12, 10);
    rect(c, OUT, 15, 12, 3, H - 26); rect(c, "#8a6a3a", 15, 12, 2, H - 26);
    for (const [dx, dy] of [[-10, 6], [10, 6], [-8, 14], [8, 14], [0, 2]] as const) { rect(c, OUT, 15 + dx - 2, 8 + dy, 14, 4); rect(c, "#3aae5a", 15 + dx - 1, 9 + dy, 12, 2); }
  },
  aquarium(c, W, H) { // the tank frame and water; fish swim in front of it (separate sprites)
    ellipse(c, "#00000055", W / 2, H - 2, 44, 3);
    rect(c, OUT, 0, 0, W, H - 4); rect(c, "#3a4a5a", 1, 1, W - 2, 6); rect(c, "#2a6ac8", 3, 8, W - 6, H - 16); rect(c, "#58a8f0", 3, 8, W - 6, 6);
    rect(c, "#e8d0a0", 3, H - 12, W - 6, 6); rect(c, "#2f9e5b", 10, H - 22, 3, 12); rect(c, "#2f9e5b", 14, H - 26, 3, 16); rect(c, "#ff5fa8", 70, H - 18, 8, 6); rect(c, "#5a3a22", 4, H - 6, W - 8, 2);
    rect(c, "#ffffff40", 5, 9, 4, H - 20);
  },
  trophy(c, W, H) {
    ellipse(c, "#00000055", W / 2, H - 3, 12, 3);
    rect(c, OUT, 6, H - 14, 20, 12); rect(c, "#e8e0d0", 7, H - 13, 18, 10); rect(c, "#c8c0b0", 7, H - 13, 18, 2);
    rect(c, OUT, 12, H - 18, 8, 4); rect(c, "#f2c36b", 13, H - 18, 6, 3);
    ellipse(c, OUT, 16, 12, 9, 12); ellipse(c, "#f2c36b", 16, 12, 8, 11); ellipse(c, "#ffe9a0", 13, 9, 3, 5); rect(c, "#b07a10", 16, 3, 1, 18);
    rect(c, "#ffffff", 8, 4, 2, 2);
  },
  hoop(c, W, H) {
    ellipse(c, "#00000055", W / 2, H - 4, 22, 4);
    rect(c, OUT, 29, 10, 6, H - 16); rect(c, "#8a8aa0", 30, 10, 4, H - 16); rect(c, OUT, 16, H - 8, 32, 6); rect(c, "#3a3a4a", 17, H - 7, 30, 4);
    rect(c, OUT, 10, 0, 44, 26); rect(c, "#f4f6ff", 11, 1, 42, 24); rect(c, "#d9304a", 24, 8, 16, 14); rect(c, "#f4f6ff", 26, 10, 12, 10); // backboard
    rect(c, "#ff8a3a", 24, 24, 16, 3); for (let i = 0; i < 4; i++) rect(c, "#ffffffa0", 25 + i * 4, 27, 1, 8); // rim and net
    ellipse(c, OUT, 52, H - 12, 6, 6); ellipse(c, "#ff8a3a", 52, H - 12, 5, 5); rect(c, OUT, 47, H - 13, 10, 1);
  },
  dj(c, W, H) {
    ellipse(c, "#00000055", W / 2, H - 3, 44, 3);
    rect(c, OUT, 0, 10, W, H - 12); rect(c, "#3a1a5a", 1, 11, W - 2, H - 14); rect(c, "#ff5fa8", 1, 11, W - 2, 2); rect(c, "#58e1ff", 1, H - 5, W - 2, 2);
    for (const x of [6, 58]) { ellipse(c, OUT, x + 14, 22, 14, 9); ellipse(c, "#1a1a28", x + 14, 22, 13, 8); ellipse(c, "#58e1ff", x + 14, 22, 4, 3); rect(c, "#ffffff", x + 20, 18, 1, 5); }
    rect(c, OUT, 38, 14, 20, 16); rect(c, "#2a2a3a", 39, 15, 18, 14); for (let i = 0; i < 4; i++) rect(c, ["#ff5f7a", "#f2c36b", "#7fe0a9", "#58e1ff"][i], 41 + i * 4, 17 + (i % 2) * 5, 2, 7);
    rect(c, OUT, 30, 0, 36, 10); rect(c, "#14052a", 31, 1, 34, 8); rect(c, "#ff5fa8", 34, 4, 6, 2); rect(c, "#58e1ff", 46, 4, 6, 2);
  },
  minifridge(c, W, H) {
    ellipse(c, "#00000055", W / 2, H - 3, 13, 3);
    rect(c, OUT, 3, 0, 26, H - 2); rect(c, "#c8d4dc", 4, 1, 24, H - 4); rect(c, "#e8f0f4", 4, 1, 3, H - 4); rect(c, "#8a98a4", 4, 12, 24, 1);
    rect(c, OUT, 24, 4, 2, 6); rect(c, OUT, 24, 16, 2, 10); rect(c, "#58e1ff", 10, 5, 8, 2); rect(c, "#d9304a", 8, 17, 4, 4); rect(c, "#2f9e5b", 14, 17, 4, 4);
  },
  safe(c, W, H) {
    ellipse(c, "#00000055", W / 2, H - 3, 14, 3);
    rect(c, OUT, 2, 2, 28, H - 4); rect(c, "#e8b83a", 3, 3, 26, H - 6); rect(c, "#ffe08a", 3, 3, 26, 3); rect(c, "#b88a1a", 5, 8, 22, H - 14);
    ellipse(c, OUT, 16, 16, 7, 7); ellipse(c, "#ffe08a", 16, 16, 6, 6); rect(c, OUT, 15, 11, 2, 8); rect(c, OUT, 12, 15, 8, 2); rect(c, OUT, 24, 12, 2, 8);
  },
};

const RUGS: Record<string, (c: Ctx, W: number, H: number) => void> = {
  rug_checker(c, W, H) { rect(c, OUT, 0, 0, W, H); for (let y = 0; y < H - 4; y += 16) for (let x = 0; x < W - 4; x += 16) rect(c, ((x + y) / 16) % 2 ? "#f4ecd8" : "#c8402a", 2 + x, 2 + y, 16, 16); },
  rug_persian(c, W, H) {
    rect(c, OUT, 0, 0, W, H); rect(c, "#8a1a2a", 2, 2, W - 4, H - 4); rect(c, "#d9b85a", 6, 6, W - 12, H - 12); rect(c, "#8a1a2a", 8, 8, W - 16, H - 16);
    ellipse(c, "#1f3a6a", W / 2, H / 2, W / 3, H / 3); ellipse(c, "#d9b85a", W / 2, H / 2, W / 5, H / 5); ellipse(c, "#8a1a2a", W / 2, H / 2, W / 10, H / 10);
    for (let x = 14; x < W - 14; x += 14) { rect(c, "#d9b85a", x, 10, 6, 3); rect(c, "#d9b85a", x, H - 13, 6, 3); }
  },
  rug_grid(c, W, H) { rect(c, OUT, 0, 0, W, H); rect(c, "#14052a", 2, 2, W - 4, H - 4); for (let x = 2; x < W - 2; x += 16) rect(c, "#58e1ff", x, 2, 1, H - 4); for (let y = 2; y < H - 2; y += 16) rect(c, "#ff5fa8", 2, y, W - 4, 1); rect(c, "#c06bff", 2, 2, W - 4, 2); rect(c, "#c06bff", 2, H - 4, W - 4, 2); },
};


// ---- the second wave of decor: streaming gear, luxury flex pieces and cozy things
Object.assign(drawers, {
  streamrig(c: Ctx, W: number, H: number) { // two towers with RGB fans, two monitors, a desk and a ring light on a stand
    ellipse(c, "#00000055", W / 2, H - 4, 44, 4);
    rect(c, OUT, 4, 36, W - 8, 8); rect(c, "#2a2a3a", 5, 37, W - 10, 6); rect(c, "#5a5a74", 5, 37, W - 10, 1);
    for (const x of [6, W - 22]) { rect(c, OUT, x, 22, 16, 40); rect(c, "#1a1c22", x + 1, 23, 14, 38); ellipse(c, "#ff2bd6", x + 8, 32, 5, 5); ellipse(c, "#00e5ff", x + 8, 46, 5, 5); }
    for (const x of [26, 52]) { rect(c, OUT, x, 14, 24, 18); rect(c, "#0a1a2a", x + 1, 15, 22, 15); rect(c, "#9a5cff", x + 3, 18, 8, 2); rect(c, "#58e1ff", x + 3, 22, 14, 2); rect(c, "#ffd23a", x + 3, 26, 10, 2); }
    rect(c, OUT, W - 6, 0, 3, 40); ellipse(c, OUT, W - 5, 10, 11, 11); ellipse(c, "#fff6e0", W - 5, 10, 9, 9); ellipse(c, OUT, W - 5, 10, 5, 5); // the ring light
    rect(c, OUT, 38, 48, 24, 14); rect(c, "#d9304a", 39, 49, 22, 6); rect(c, "#1a1a24", 39, 55, 22, 6);
  },
  crtgc(c: Ctx, W: number, H: number) { // a chunky CRT on a stand with a small purple console and a pad
    ellipse(c, "#00000055", W / 2, H - 4, 26, 4);
    rect(c, OUT, 6, 4, 50, 38); rect(c, "#8a8aa0", 7, 5, 48, 36); rect(c, "#2a2a34", 11, 9, 40, 26); rect(c, "#05060a", 13, 11, 36, 22); rect(c, "#ffffff22", 14, 12, 12, 3);
    rect(c, OUT, 4, 42, 54, 12); rect(c, "#6a4a2e", 5, 43, 52, 10);
    rect(c, OUT, 8, 54, 22, 12); rect(c, "#7a4fd0", 9, 55, 20, 10); rect(c, "#d9d9ff", 12, 58, 6, 2); rect(c, OUT, 36, 58, 22, 8); rect(c, "#d9304a", 37, 59, 6, 6); rect(c, "#2f9e5b", 49, 60, 5, 5);
  },
  soundbar(c: Ctx, W: number, H: number) { // upright: a long bar lying on the shelf, with the little subwoofer standing beside it
    ellipse(c, "#00000055", W / 2, H - 2, 44, 2);
    rect(c, OUT, 2, H - 26, 22, 24); rect(c, "#1a1c22", 3, H - 25, 20, 22); rect(c, "#2a2e38", 3, H - 25, 20, 3); // the subwoofer cabinet
    ellipse(c, OUT, 13, H - 11, 7, 7); ellipse(c, "#3a3e4a", 13, H - 11, 6, 6); ellipse(c, "#14161c", 13, H - 11, 3, 3);
    rect(c, OUT, 27, H - 16, W - 29, 14); rect(c, "#14161c", 28, H - 15, W - 31, 12); rect(c, "#2a2e38", 28, H - 15, W - 31, 2); // the bar
    for (let k = 0; k < 6; k++) rect(c, "#3a3e4a", 31 + k * 5, H - 11, 3, 6); // its speaker grille (the equaliser lights up over it)
  },
  hologram(c: Ctx, W: number, H: number) {
    ellipse(c, "#00000055", W / 2, H - 3, 12, 3);
    rect(c, OUT, 6, H - 10, 20, 8); rect(c, "#2a2a3a", 7, H - 9, 18, 6); rect(c, "#58e1ff", 12, H - 8, 8, 2);
  },
  koipond(c: Ctx, W: number, H: number) { // a stone-rimmed pond: water, lily pads and a few koi
    ellipse(c, "#00000055", W / 2, H - 4, 58, 4);
    rect(c, OUT, 0, 0, W, H - 2); rect(c, "#8a8a96", 1, 1, W - 2, H - 4); rect(c, "#b0b0bc", 1, 1, W - 2, 3);
    rect(c, OUT, 8, 8, W - 16, H - 18); rect(c, "#1f6ac8", 9, 9, W - 18, H - 20); rect(c, "#3a8ae0", 9, 9, W - 18, 8);
    for (const [x, y] of [[26, 36], [90, 24], [70, 62]] as const) { ellipse(c, "#2f9e5b", x, y, 8, 5); rect(c, "#1f1f3a", x, y, 9, 1); }
    rect(c, "#ff8ac8", 90, 20, 3, 3); rect(c, "#ffffff40", 14, 12, 6, 14);
  },
  espressobar(c: Ctx, W: number, H: number) { // a gold counter with a big machine, gauges and little cups
    ellipse(c, "#00000055", W / 2, H - 3, 44, 3);
    rect(c, OUT, 2, 24, W - 4, H - 24); rect(c, "#e8b83a", 3, 25, W - 6, H - 27); rect(c, "#ffe08a", 3, 25, W - 6, 4); rect(c, "#b88a1a", 3, H - 9, W - 6, 6);
    rect(c, OUT, 16, 2, 44, 24); rect(c, "#f2c14a", 17, 3, 42, 22); rect(c, "#ffe9a0", 17, 3, 42, 3); ellipse(c, OUT, 30, 14, 5, 5); ellipse(c, "#fff6e0", 30, 14, 4, 4); ellipse(c, OUT, 46, 14, 5, 5); ellipse(c, "#7fe0a9", 46, 14, 4, 4);
    rect(c, OUT, 24, 24, 4, 8); rect(c, OUT, 40, 24, 4, 8); rect(c, "#fff6e0", 66, 20, 8, 6); rect(c, "#fff6e0", 78, 20, 8, 6);
  },
  pooltable(c: Ctx, W: number, H: number) { // dark rails with neon trim, green felt, balls and a cue
    ellipse(c, "#00000055", W / 2, H - 4, 60, 4);
    rect(c, OUT, 0, 6, W, H - 14); rect(c, "#2a1a3a", 1, 7, W - 2, H - 16); rect(c, "#ff2bd6", 1, 7, W - 2, 2); rect(c, "#00e5ff", 1, H - 11, W - 2, 2);
    rect(c, OUT, 8, 14, W - 16, H - 30); rect(c, "#1f8a4a", 9, 15, W - 18, H - 32); rect(c, "#2fae62", 9, 15, W - 18, 6);
    for (const [x, y] of [[10, 16], [W - 18, 16], [10, H - 24], [W - 18, H - 24]] as const) { ellipse(c, OUT, x + 4, y + 4, 5, 5); }
    for (const [x, y, col] of [[80, 34, "#ffd23a"], [88, 30, "#d9304a"], [88, 38, "#2f6fa8"], [96, 26, "#fff6e0"], [96, 42, "#8a1a2a"], [34, 34, "#ffffff"]] as const) ellipse(c, col, x, y, 3, 3);
    rect(c, OUT, 6, H - 8, 6, 8); rect(c, OUT, W - 12, H - 8, 6, 8);
    rect(c, "#d9b85a", 20, H - 34, 36, 2);
  },
  sneakerwall(c: Ctx, W: number, H: number) { // dark shelves, glowing edges, rows of sneakers and trophies
    rect(c, OUT, 0, 0, W, H); rect(c, "#1a1422", 2, 2, W - 4, H - 4);
    for (let r = 0; r < 3; r++) {
      const y = 6 + r * 30;
      rect(c, "#ffd23a", 4, y + 22, W - 8, 2); rect(c, "#ffd23a33", 4, y + 24, W - 8, 4);
      for (let k = 0; k < 4; k++) {
        const x = 8 + k * 30;
        if ((r + k) % 3 === 2) { ellipse(c, "#f2c36b", x + 10, y + 10, 6, 8); rect(c, "#f2c36b", x + 8, y + 16, 4, 6); rect(c, "#8a5a10", x + 4, y + 20, 12, 3); }
        else { const col = ["#d9304a", "#58a6e0", "#7fe0a9", "#f4f6ff", "#ff8a3a"][(r * 2 + k) % 5]; rect(c, OUT, x, y + 10, 22, 11); rect(c, col, x + 1, y + 11, 20, 8); rect(c, "#fff6e0", x + 1, y + 17, 20, 3); rect(c, OUT, x + 14, y + 8, 7, 4); rect(c, "#ffffff", x + 4, y + 12, 5, 2); }
      }
    }
  },
  laser(c: Ctx, W: number, H: number) {
    ellipse(c, "#00000055", W / 2, H - 3, 12, 3);
    rect(c, OUT, 8, H - 12, 16, 10); rect(c, "#2a2a3a", 9, H - 11, 14, 8); rect(c, OUT, 12, H - 20, 8, 10); rect(c, "#3a3a4e", 13, H - 19, 6, 8); rect(c, "#7cff3a", 14, H - 24, 4, 4); rect(c, "#ff2bd6", 15, H - 22, 2, 2);
  },
  lavalamp(c: Ctx, W: number, H: number) {
    ellipse(c, "#00000055", W / 2, H - 3, 9, 3);
    rect(c, OUT, 10, H - 10, 12, 8); rect(c, "#6a4a8a", 11, H - 9, 10, 6); rect(c, OUT, 11, 6, 10, H - 14); rect(c, "#2a1a4a", 12, 7, 8, H - 16);
    rect(c, "#6a4a8a", 13, 2, 6, 5); rect(c, OUT, 13, 0, 6, 3);
  },
  recordplayer(c: Ctx, W: number, H: number) { // a turntable on a little cabinet, with a crate of records beside it
    ellipse(c, "#00000055", W / 2, H - 3, 28, 3);
    rect(c, OUT, 2, 14, 40, 22); rect(c, "#6a4a2e", 3, 15, 38, 20); rect(c, "#8a6a3e", 3, 15, 38, 3); rect(c, OUT, 6, 8, 32, 10); rect(c, "#2a2a3a", 7, 9, 30, 8);
    rect(c, OUT, 44, 18, 18, 18); rect(c, "#8a5a36", 45, 19, 16, 16); for (let i = 0; i < 4; i++) rect(c, ["#d9304a", "#2f6fa8", "#f2c36b", "#2f9e5b"][i], 46 + i * 4, 12, 3, 12);
  },
  bearchair(c: Ctx, W: number, H: number) { // a big plush brown bear to sink into
    ellipse(c, "#00000055", W / 2, H - 4, 26, 4);
    ellipse(c, OUT, 16, 10, 7, 7); ellipse(c, "#8a5a36", 16, 10, 6, 6); ellipse(c, OUT, W - 16, 10, 7, 7); ellipse(c, "#8a5a36", W - 16, 10, 6, 6); // ears
    ellipse(c, OUT, W / 2, 24, 22, 20); ellipse(c, "#a8703c", W / 2, 24, 21, 19); ellipse(c, "#e0b88a", W / 2, 32, 9, 7);
    rect(c, OUT, W / 2 - 12, 22, 4, 4); rect(c, OUT, W / 2 + 8, 22, 4, 4); rect(c, OUT, W / 2 - 3, 30, 6, 4);
    ellipse(c, OUT, W / 2, H - 20, 24, 14); ellipse(c, "#a8703c", W / 2, H - 20, 23, 13); rect(c, "#8a5a36", 8, H - 14, 8, 12); rect(c, "#8a5a36", W - 16, H - 14, 8, 12);
  },
});
RUGS.puttinggreen = (c, W, H) => {
  rect(c, OUT, 0, 0, W, H); rect(c, "#2f9e3a", 2, 2, W - 4, H - 4);
  for (let y = 2; y < H - 2; y += 8) rect(c, y % 16 === 2 ? "#3aae46" : "#2f9e3a", 2, y, W - 4, 8);
  ellipse(c, OUT, W - 30, H / 2, 5, 3); rect(c, "#d8d8d8", W - 31, H / 2 - 22, 2, 22); rect(c, "#d9304a", W - 29, H / 2 - 22, 10, 6);
  rect(c, "#fff6e0", 18, H / 2, 3, 3);
};

Object.assign(drawers, shellDrawers);

/** Transparent rows under each tabletop sprite's solid base (its drop shadow and padding): the scene draws the sprite this much lower so it sits flush on the surface. */
export const DECOR_FOOT: Record<string, number> = {};

export function buildDecorTextures(scene: Phaser.Scene) {
  for (const d of DECOR) {
    const up = DECOR_UP[d.id] ?? 0;
    const W = d.w * CELL, H = d.h * CELL + up;
    const rug = RUGS[d.id];
    if (rug) make(scene, `decor_${d.id}`, W, d.h * CELL, (c) => rug(c, W, d.h * CELL));
    else if (drawers[d.id]) { make(scene, `decor_${d.id}`, W, H, (c) => drawers[d.id](c, W, H)); if (d.kind === "top") DECOR_FOOT[d.id] = footGap(scene, `decor_${d.id}`, W, H); }
  }
  // the bits that animate are separate textures, filled in by the scene each frame
  for (const [key, w, h] of [["room_view_a", 120, 56], ["room_view_b", 184, 88]] as const) make(scene, key, w, h, (c) => rect(c, "#000", 0, 0, w, h));
  make(scene, "room_fish", 10, 6, (c) => { rect(c, "#ff8a3a", 1, 1, 6, 4); rect(c, "#ff8a3a", 7, 0, 3, 6); rect(c, "#ffffff", 2, 2, 1, 1); });
  make(scene, "room_ball", 8, 8, (c) => { ellipse(c, OUT, 4, 4, 4, 4); ellipse(c, "#ff8a3a", 4, 4, 3, 3); rect(c, OUT, 0, 4, 8, 1); });
  make(scene, "room_door", 24, 70, (c) => { rect(c, OUT, 0, 0, 24, 70); rect(c, "#6a4a2e", 2, 2, 20, 66); rect(c, "#8a6a3e", 4, 4, 16, 28); rect(c, "#8a6a3e", 4, 36, 16, 28); rect(c, "#f2c36b", 17, 34, 3, 3); });
}

export type { DecorDef };

/** How many pixel rows at the bottom of a sprite are (nearly) transparent: the soft shadow counts as air, only solid pixels are the base. */
function footGap(scene: Phaser.Scene, key: string, W: number, H: number): number {
  try {
    const img = scene.textures.get(key).getSourceImage() as HTMLCanvasElement;
    const data = img.getContext("2d")?.getImageData(0, 0, W, H).data;
    if (!data) return 3;
    for (let y = H - 1; y >= 0; y--) for (let x = 0; x < W; x++) if (data[(y * W + x) * 4 + 3] > 160) return H - 1 - y;
  } catch { /* no pixel access: use the usual shadow height */ }
  return 3;
}
