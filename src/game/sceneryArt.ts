// The outdoor scenery around a private room, drawn in code like the rest of the art. One painter per scenery: it fills a
// canvas that stands for the whole outside of the room (sky above, ground below, a horizon about 46% of the way down),
// and the scene lays that canvas behind the room, so a window is a real opening in the wall that shows exactly this.
// Everything animates from `t` (seconds). Cafe Beans have nothing to do with it: it's just a view.
import type { Ctx } from "./art";

/** How big the scenery canvas is, in "scenery pixels" (the scene draws each one 4 world pixels wide). */
export const SCENERY_SCALE = 4;
export type Painter = (c: Ctx, W: number, H: number, t: number, v: View) => void;
/** The part of the canvas that is on screen right now (everything else may be skipped). */
export type View = { x: number; y: number; w: number; h: number };

const rnd = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const HORIZON = 0.46;

/** Small drawing kit that skips everything off screen. */
function kit(c: Ctx, W: number, H: number, v: View) {
  const on = (x: number, y: number, w: number, h: number) => x < v.x + v.w && x + w > v.x && y < v.y + v.h && y + h > v.y;
  const r = (col: string, x: number, y: number, w: number, h: number) => { if (on(x, y, w, h)) { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))); } };
  const disc = (col: string, x: number, y: number, rad: number) => { if (!on(x - rad, y - rad, rad * 2, rad * 2)) return; c.fillStyle = col; c.beginPath(); c.arc(Math.round(x), Math.round(y), rad, 0, Math.PI * 2); c.fill(); };
  const grad = (stops: [number, string][], y0: number, y1: number) => { const g = c.createLinearGradient(0, y0, 0, y1); for (const [o, col] of stops) g.addColorStop(o, col); c.fillStyle = g; c.fillRect(v.x, Math.max(y0, v.y), v.w, Math.min(y1, v.y + v.h) - Math.max(y0, v.y)); };
  const cloud = (x: number, y: number, s: number, col = "#ffffff") => { r(col, x, y, 22 * s, 6 * s); r(col, x + 4 * s, y - 4 * s, 14 * s, 5 * s); r(col, x + 12 * s, y - 6 * s, 9 * s, 4 * s); };
  const hy = Math.round(H * HORIZON);
  return { r, disc, grad, cloud, on, hy, W, H };
}
type Kit = ReturnType<typeof kit>;
const drift = (t: number, speed: number, W: number, seed: number) => ((rnd(seed) * W + t * speed) % (W + 80)) - 40;
const wrap = (n: number, m: number) => ((n % m) + m) % m;

// ---------------------------------------------------------------------------------------------------- the thirteen sceneries
// ---- shared by the two bird's-eye cities: a street grid (blocks of 132x116 between 28px roads)
const PITCH = { x: 160, y: 144, road: 28 };

/** A bird's-eye city block by day: roads with lane markings and crosswalks, sidewalks and street trees, rooftops with HVAC units
 *  and long shadows, parking decks full of cars, tennis courts with a rally going, courtyard gardens with fountains, and traffic. */
const cityblock: Painter = (c, W, H, t, v) => {
  const k = kit(c, W, H, v), { r, disc } = k;
  const { x: PX, y: PY, road: RW } = PITCH, BW = PX - RW, BH = PY - RW, SW = 3;
  r("#86a468", 0, 0, W, H);
  for (let i = 0; i * PX < W; i++) r("#3b3d46", i * PX, 0, RW, H);
  for (let j = 0; j * PY < H; j++) r("#3b3d46", 0, j * PY, W, RW);
  // lane markings: a dashed yellow centre line, solid white edge lines
  for (let i = 0; i * PX < W; i++) { const cx = i * PX + RW / 2; for (let y = 0; y < H; y += 14) r("#f2d36b", cx - 1, y, 2, 7); r("#d8d8e0", i * PX + 2, 0, 1, H); r("#d8d8e0", i * PX + RW - 3, 0, 1, H); }
  for (let j = 0; j * PY < H; j++) { const cy = j * PY + RW / 2; for (let x = 0; x < W; x += 14) r("#f2d36b", x, cy - 1, 7, 2); r("#d8d8e0", 0, j * PY + 2, W, 1); r("#d8d8e0", 0, j * PY + RW - 3, W, 1); }
  // crosswalks on all four sides of every junction
  for (let i = 0; i * PX < W; i++) for (let j = 0; j * PY < H; j++) {
    const x0 = i * PX, y0 = j * PY;
    if (!k.on(x0 - 10, y0 - 10, RW + 20, RW + 20)) continue;
    for (let s = 0; s < 5; s++) { r("#ecebf2", x0 + 3 + s * 5, y0 - 8, 3, 6); r("#ecebf2", x0 + 3 + s * 5, y0 + RW + 2, 3, 6); r("#ecebf2", x0 - 8, y0 + 3 + s * 5, 6, 3); r("#ecebf2", x0 + RW + 2, y0 + 3 + s * 5, 6, 3); }
  }
  for (let i = 0; i * PX < W; i++) for (let j = 0; j * PY < H; j++) {
    const bx = i * PX + RW, by = j * PY + RW;
    if (!k.on(bx - 10, by - 10, BW + 24, BH + 24)) continue;
    const n = rnd(i * 13 + j * 7 + 1), s2 = i * 31 + j * 17;
    r("#c4c0b4", bx - SW, by - SW, BW + SW * 2, BH + SW * 2); // the sidewalk
    if (n < 0.3) { // an office roof with HVAC units
      const roof = ["#8a8f9a", "#a39a8a", "#7a8aa0", "#9a8f8a"][s2 % 4];
      r("#00000030", bx + BW + SW, by + 6, 7, BH); r("#00000030", bx + 6, by + BH + SW, BW, 7);
      r(roof, bx, by, BW, BH); r("#ffffff22", bx, by, BW, 2); r("#00000030", bx, by + BH - 2, BW, 2);
      r("#6a6e78", bx + 6, by + 6, BW - 12, 1); r("#6a6e78", bx + 6, by + BH - 7, BW - 12, 1);
      for (let u = 0; u < 7; u++) { const ux = bx + 10 + rnd(s2 + u) * (BW - 36), uy = by + 10 + rnd(s2 + u + 9) * (BH - 30); r("#d0d4dc", ux, uy, 12, 9); r("#5a5e6a", ux, uy + 8, 12, 1); disc("#3a3e48", ux + 6, uy + 4, 3); r(Math.floor(t * 8 + u) % 2 ? "#8a8e9a" : "#a0a4b0", ux + 5, uy + 3, 2, 2); }
      r("#9aa0ac", bx + BW - 26, by + BH - 22, 18, 14); r("#6a6e7a", bx + BW - 22, by + BH - 18, 10, 6);
      r(Math.sin(t * 3 + s2) > 0 ? "#ff3a3a" : "#7a2020", bx + 4, by + 4, 3, 3);
    } else if (n < 0.5) { // a rooftop parking deck, mostly full
      r("#5e5e68", bx, by, BW, BH); r("#00000028", bx + BW + SW, by + 5, 6, BH);
      for (let col = 0; col < 10; col++) for (let row = 0; row < 2; row++) {
        const sx = bx + 8 + col * 12.5, sy = by + 8 + row * 66; r("#e8e8ee", sx, sy, 1, 18); r("#e8e8ee", sx + 12, sy, 1, 18);
        if (rnd(s2 + col * 5 + row * 3) > 0.28) { const cc = ["#d9304a", "#2f6fa8", "#f2c36b", "#e8e8ee", "#2a2a34", "#3aa86a"][Math.floor(rnd(s2 + col + row * 9) * 6)]; r(cc, sx + 2, sy + 2, 8, 14); r("#9fd0ee", sx + 3, sy + 4, 6, 3); r("#00000040", sx + 3, sy + 12, 6, 2); }
      }
      r("#4a4a54", bx + 8, by + 44, BW - 16, 20); for (let x = 0; x < BW - 20; x += 12) r("#f2d36b", bx + 10 + x, by + 53, 6, 2);
      const mx = bx + 8 + wrap(t * 14 + s2 * 9, BW - 30); r("#f2c36b", mx, by + 49, 14, 8); r("#9fd0ee", mx + 9, by + 50, 3, 6); // a car cruising the deck
    } else if (n < 0.7) { // two tennis courts
      r("#2f5aa8", bx, by, BW, BH);
      for (let q = 0; q < 2; q++) {
        const cx = bx + 8 + q * 64, cy = by + 12, cw = 52, ch = BH - 24;
        r("#3a8a5a", cx, cy, cw, ch); r("#e8f0e8", cx, cy, cw, 1); r("#e8f0e8", cx, cy + ch - 1, cw, 1); r("#e8f0e8", cx, cy, 1, ch); r("#e8f0e8", cx + cw - 1, cy, 1, ch);
        r("#e8f0e8", cx + 8, cy, 1, ch); r("#e8f0e8", cx + cw - 9, cy, 1, ch); r("#e8f0e8", cx + 8, cy + ch / 2, cw - 16, 1);
        r("#d8d8e0", cx, cy + ch / 2 - 1, cw, 2); r("#00000030", cx, cy + ch / 2 + 1, cw, 1); // the net and its shadow
        const bt = (t * 1.1 + q * 0.5) % 2, bxp = cx + 6 + (bt < 1 ? bt : 2 - bt) * (cw - 12), byp = cy + 8 + Math.abs(Math.sin(t * 2.2 + q)) * (ch - 20);
        r("#e8f23a", bxp, byp, 2, 2); r("#f2f2f2", cx + 10 + Math.sin(t * 1.4 + q) * 12, cy + 6, 3, 4); r("#ff7ac8", cx + 14 + Math.sin(t * 1.3 + q) * 12, cy + ch - 10, 3, 4); // the players
      }
      r("#1e3a18", bx - SW, by - SW, BW + SW * 2, 2);
    } else if (n < 0.88) { // a courtyard garden with paths and a fountain
      r("#5aa05a", bx, by, BW, BH); r("#4a9050", bx + 3, by + 3, BW - 6, BH - 6);
      r("#d8cfb0", bx + BW / 2 - 4, by, 8, BH); r("#d8cfb0", bx, by + BH / 2 - 4, BW, 8);
      disc("#c8c0a0", bx + BW / 2, by + BH / 2, 17); disc("#58a8e0", bx + BW / 2, by + BH / 2, 13); disc("#9fd8ff", bx + BW / 2, by + BH / 2, 5 + Math.abs(Math.sin(t * 2 + s2)) * 3); disc("#ffffff", bx + BW / 2, by + BH / 2, 2);
      for (let f = 0; f < 26; f++) r(["#ff7ac8", "#ffd23a", "#ffffff", "#ff5a3a"][f % 4], bx + 6 + rnd(s2 + f) * (BW - 12), by + 6 + rnd(s2 + f + 40) * (BH - 12), 2, 2);
      for (let q = 0; q < 8; q++) { const tx = bx + 10 + rnd(s2 + q + 60) * (BW - 24), ty = by + 10 + rnd(s2 + q + 70) * (BH - 24); disc("#00000030", tx + 3, ty + 4, 6); disc("#2f7a3a", tx, ty, 6); disc("#4a9a4a", tx - 1, ty - 1, 4); }
      r("#6a4a2e", bx + 10, by + BH / 2 - 8, 10, 3); r("#6a4a2e", bx + BW - 20, by + BH / 2 + 5, 10, 3); // benches
    } else { // a tall tower with a setback roof and helipad
      r("#00000038", bx + BW + SW, by + 10, 12, BH); r("#00000038", bx + 10, by + BH + SW, BW, 12);
      r("#7a8494", bx, by, BW, BH); r("#9aa4b4", bx + 8, by + 8, BW - 16, BH - 16); r("#b8c2d0", bx + 22, by + 20, BW - 44, BH - 40);
      disc("#c8d0dc", bx + BW / 2, by + BH / 2, 22); disc("#3a4250", bx + BW / 2, by + BH / 2, 19); r("#f2f2f2", bx + BW / 2 - 7, by + BH / 2 - 8, 3, 16); r("#f2f2f2", bx + BW / 2 + 4, by + BH / 2 - 8, 3, 16); r("#f2f2f2", bx + BW / 2 - 7, by + BH / 2 - 1, 14, 3);
      r(Math.sin(t * 4) > 0 ? "#ff3a3a" : "#702020", bx + 10, by + 10, 3, 3); r(Math.sin(t * 4) > 0 ? "#ff3a3a" : "#702020", bx + BW - 13, by + BH - 13, 3, 3);
    }
    for (let q = 0; q * 16 < BW; q++) { disc("#00000028", bx + q * 16 + 10, by - 1, 4); disc("#3f8a3f", bx + q * 16 + 8, by - 3, 4); disc("#5aaa5a", bx + q * 16 + 7, by - 4, 2); } // street trees along the north kerb
    for (let q = 0; q * 16 < BH; q++) { disc("#3f8a3f", bx - 4, by + q * 16 + 8, 4); disc("#5aaa5a", bx - 5, by + q * 16 + 7, 2); }
  }
  // traffic: cars on every road, one stream each way
  const cols = ["#d9304a", "#2f6fa8", "#f2c36b", "#e8e8ee", "#2a2a34", "#3aa86a", "#ff8a3a"];
  for (let j = 0; j * PY < H; j++) for (let q = 0; q < 6; q++) {
    const dir = q % 2 ? -1 : 1, sp = 18 + (q % 3) * 7, x = wrap(dir * t * sp + q * 173 + j * 97, W + 40) - 20, y = j * PY + (dir > 0 ? 17 : 5);
    r(cols[(q + j) % 7], x, y, 11, 5); r("#9fd0ee", x + (dir > 0 ? 7 : 2), y + 1, 3, 3); r("#00000040", x + 1, y + 4, 9, 1); r("#fff6c0", x + (dir > 0 ? 11 : -1), y + 1, 1, 3);
  }
  for (let i = 0; i * PX < W; i++) for (let q = 0; q < 6; q++) {
    const dir = q % 2 ? -1 : 1, sp = 16 + (q % 3) * 8, y = wrap(dir * t * sp + q * 151 + i * 83, H + 40) - 20, x = i * PX + (dir > 0 ? 17 : 5);
    r(cols[(q + i * 2) % 7], x, y, 5, 11); r("#9fd0ee", x + 1, y + (dir > 0 ? 7 : 2), 3, 3); r("#00000040", x + 4, y + 1, 1, 9); r("#fff6c0", x + 1, y + (dir > 0 ? 11 : -1), 3, 1);
  }
  for (let i = 0; i < 5; i++) { const cx = wrap(t * (6 + i) + i * 260, W + 200) - 100, cy = (i * 197) % H; r("#00000014", cx, cy, 120, 48); r("#00000014", cx + 14, cy - 10, 90, 68); } // cloud shadows crossing the city
};

/** The city at night from high above: midnight-blue blocks of towers with lit windows and neon billboards, and winding elevated highways
 *  whose lanes stream with white headlights one way and red taillights the other. */
const highway: Painter = (c, W, H, t, v) => {
  const k = kit(c, W, H, v), { r, disc, grad } = k;
  grad([[0, "#0a0f2e"], [0.5, "#101640"], [1, "#1a1450"]], 0, H);
  const { x: PX, y: PY, road: RW } = PITCH, BW = PX - RW, BH = PY - RW;
  for (let i = 0; i * PX < W; i++) r("#05081c", i * PX, 0, RW, H);
  for (let j = 0; j * PY < H; j++) r("#05081c", 0, j * PY, W, RW);
  for (let i = 0; i * PX < W; i++) for (let j = 0; j * PY < H; j++) { // the street grid has faint traffic dots too
    for (let q = 0; q < 3; q++) { const y = wrap(t * (20 + q * 9) + q * 90 + i * 40, H + 20) - 10; r(q % 2 ? "#ff2a3a" : "#fff2c0", i * PX + 8 + (q % 2) * 10, y, 2, 3); }
    if (j === 0) continue;
  }
  for (let i = 0; i * PX < W; i++) for (let j = 0; j * PY < H; j++) {
    const bx = i * PX + RW, by = j * PY + RW;
    if (!k.on(bx - 8, by - 8, BW + 16, BH + 40)) continue;
    const s2 = i * 29 + j * 11;
    const towers = 1 + Math.floor(rnd(s2) * 3);
    for (let q = 0; q < towers; q++) {
      const w = 34 + rnd(s2 + q + 1) * 38, h = 26 + rnd(s2 + q + 5) * 52, x = bx + 4 + rnd(s2 + q + 9) * (BW - w - 8), y = by + 4 + rnd(s2 + q + 13) * (BH - h - 18);
      const roof = ["#1c2458", "#26206a", "#182a64", "#2a2258"][(s2 + q) % 4];
      r("#00000050", x + 7, y + h + 1, w, 8); // shadow on the street below
      r("#0e1238", x, y + h * 0.35, w, h * 0.65 + 10); // the lit south face
      for (let wy = y + h * 0.35 + 3; wy < y + h + 8; wy += 5) for (let wx = x + 3; wx < x + w - 3; wx += 5) if (rnd(wx * 7 + wy * 3 + s2) > 0.45) r(["#ffd36b", "#ffe8a0", "#58e1ff", "#ffffff"][Math.floor(rnd(wx + wy * 5) * 4)], wx, wy, 3, 3);
      r(roof, x, y, w, h * 0.35 + 2); r("#ffffff18", x, y, w, 1); r(["#58e1ff", "#ff2bd6"][(s2 + q) % 2], x, y + h * 0.35 + 1, w, 1); // a glowing roof edge
      if (rnd(s2 + q + 20) > 0.55) { const bc = ["#ff2bd6", "#00e5ff", "#ffd23a", "#7cff3a"][(s2 + q) % 4], on = Math.sin(t * 2.5 + s2 + q) > -0.5; if (on) { r(bc + "50", x + 2, y - 4, w - 4, 10); r(bc, x + 4, y - 2, w - 8, 5); } else r("#2a2a50", x + 4, y - 2, w - 8, 5); } // a rooftop billboard
      r("#9aa0c0", x + w - 8, y + 3, 4, 3); r(Math.sin(t * 3 + q + s2) > 0 ? "#ff3a3a" : "#501a1a", x + 2, y + 2, 2, 2);
    }
  }
  // elevated highways that wind across the whole canvas: a deck, a shadow, dashed lanes and streams of lights
  const deckY = (x: number, h: number) => H * (0.2 + h * 0.3) + Math.sin(x / 95 + h * 2.2) * 46 + Math.sin(x / 38 + h) * 7;
  for (let h = 0; h < 3; h++) {
    for (let x = 0; x < W; x += 2) {
      const y = deckY(x, h); if (!k.on(x, y - 14, 2, 38)) continue;
      r("#00000060", x, y - 6, 2, 30); r("#1a1e3a", x, y - 12, 2, 24); r("#5a64a0", x, y - 12, 2, 1); r("#5a64a0", x, y + 11, 2, 1);
      if (x % 20 < 10) r("#d8d8f0", x, y - 1, 2, 1);
      if (x % 90 === 0) { r("#2a2e50", x, y + 14, 3, 12); r("#00000060", x + 2, y + 24, 6, 3); } // pillars
    }
    for (let q = 0; q < 14; q++) {
      const dir = q % 2 ? -1 : 1, sp = 50 + (q % 4) * 22, x0 = wrap(dir * t * sp + q * 83 + h * 211, W + 60) - 30, lane = dir > 0 ? -7 : 4;
      for (let s = 0; s < 16; s += 2) { const x = x0 - dir * s, a = 1 - s / 18, y = deckY(x, h) + lane; r(dir > 0 ? `rgba(255,242,192,${a})` : `rgba(255,42,58,${a})`, x, y, 2, 3); if (s < 6) r(dir > 0 ? "rgba(255,242,192,0.18)" : "rgba(255,42,58,0.18)", x - 1, y - 2, 4, 7); }
    }
  }
  const bx = wrap(t * 9, W + 240) - 120, by = H * 0.12; // a blimp with a glowing screen drifts over the city
  r("#7a80b0", bx, by, 80, 18); r("#a0a8d8", bx + 6, by + 2, 68, 4); r("#ff2bd6", bx + 18, by + 8, 44, 6); r("#58e1ff", bx + 24, by + 9, 12, 3); r("#4a5080", bx + 70, by + 14, 14, 8);
  r(Math.sin(t * 5) > 0 ? "#ff3a3a" : "#501a1a", bx + 2, by + 8, 3, 3);
  for (let i = 0; i < 70; i++) { const tw = Math.sin(t * 1.6 + i) > 0.85; r("#ffffff", rnd(i + 200) * W, rnd(i + 300) * H, tw ? 2 : 1, tw ? 2 : 1); } // stars through the haze
  disc("#e8f0ff22", W * 0.9, H * 0.08, 36); disc("#e8f0ff", W * 0.9, H * 0.08, 12);
};


const suburban: Painter = (c, W, H, t, v) => {
  const k = kit(c, W, H, v), { r, disc, grad, cloud, hy } = k;
  grad([[0, "#5aa8f0"], [1, "#bfe4ff"]], 0, hy);
  disc("#fff6a8", W * 0.78, hy * 0.28, 22); disc("#ffffff88", W * 0.78, hy * 0.28, 30);
  for (let i = 0; i < 9; i++) cloud(drift(t, 4 + (i % 3) * 3, W, i + 1), hy * (0.1 + 0.5 * rnd(i + 20)), 3 + (i % 3));
  for (let i = 0; i < 20; i++) { const x = i * (W / 18) - 10, h = 14 + rnd(i + 3) * 24; r("#6aa86a", x, hy - h, W / 18 + 2, h); } // far trees
  r("#8fc66a", 0, hy, W, H - hy);
  for (let i = 0; i < 13; i++) { // little houses
    const x = i * (W / 11) + 6, w = 50 + rnd(i + 40) * 20, h = 34 + rnd(i + 50) * 14, col = ["#e8d8b8", "#d8b8a0", "#b8d0e0", "#e0c0c0"][i % 4];
    r(col, x, hy - 2, w, h); r(["#a04a3a", "#6a4a8a", "#3a6a8a"][i % 3], x - 4, hy - 14, w + 8, 14); r("#6a4a2e", x + w * 0.4, hy + h - 20, 10, 20); r("#8fd0ff", x + 6, hy + 8, 10, 10); r("#8fd0ff", x + w - 18, hy + 8, 10, 10);
  }
  r("#7a7a84", 0, hy + 70, W, 46); r("#ffffff", 0, hy + 92, W, 3); for (let x = 0; x < W; x += 36) r("#f2d36b", x, hy + 92, 18, 3);
  for (let i = 0; i < 3; i++) { const x = wrap(t * (20 + i * 9) + i * 330, W + 80) - 40; r(["#d9304a", "#2f6fa8", "#f2c36b"][i], x, hy + 78, 34, 12); r("#222233", x + 4, hy + 88, 6, 4); r("#222233", x + 24, hy + 88, 6, 4); }
  r("#6aa850", 0, hy + 116, W, H - hy - 116);
};

const cyberpunk: Painter = (c, W, H, t, v) => {
  const k = kit(c, W, H, v), { r, disc, grad, hy } = k;
  grad([[0, "#0a0420"], [0.6, "#2a0a4a"], [1, "#6a1a6a"]], 0, hy);
  for (let i = 0; i < 40; i++) r("#ffffff", rnd(i) * W, rnd(i + 9) * hy * 0.6, 1, 1);
  for (let layer = 0; layer < 3; layer++) { // three layers of towers with neon signs
    const col = ["#120a2a", "#1c1040", "#281658"][layer];
    for (let x = -10, i = 0; x < W; i++) {
      const w = 26 + rnd(i * 3 + layer * 100) * 34, h = 60 + rnd(i * 7 + layer * 50) * (150 - layer * 30);
      r(col, x, hy - h + layer * 10, w, h + 20);
      for (let wy = hy - h + layer * 10 + 6; wy < hy; wy += 8) for (let wx = x + 4; wx < x + w - 4; wx += 7) if (rnd(wx * 3 + wy + layer) > 0.55) r(["#ffd36b", "#58e1ff", "#ff2bd6"][Math.floor(rnd(wx + wy) * 3)], wx, wy, 3, 4);
      if (layer === 0 && rnd(i + 5) > 0.55) { const sc = ["#ff2bd6", "#00e5ff", "#7cff3a", "#ffd23a"][i % 4], on = Math.sin(t * 3 + i) > -0.6; if (on) { r(sc, x + 4, hy - h + 14, w - 8, 6); r(sc + "40", x - 2, hy - h + 10, w + 4, 14); } }
      x += w + 3;
    }
  }
  r("#0a0818", 0, hy, W, H - hy);
  for (let x = 0; x < W; x += 24) r("#ff2bd6", x, hy + 58, 12, 2);
  for (let i = 0; i < 5; i++) { const x = wrap(t * (40 + i * 14) + i * 210, W + 60) - 30, y = hy * (0.35 + 0.1 * i); r("#58e1ff", x, y, 16, 3); r("#58e1ff55", x - 14, y, 14, 3); } // hover traffic
  for (let i = 0; i < 70; i++) { const x = (rnd(i) * W + t * 6) % W, y = (rnd(i + 3) * H + t * 120) % H; r("#9fc8ff40", x, y, 1, 4); }
  for (let i = 0; i < 9; i++) r("#00e5ff30", 20 + i * 90, hy + 4, 40, H - hy - 8);
  disc("#ff2bd655", W * 0.2, hy - 80, 12);
};

const beach: Painter = (c, W, H, t, v) => {
  const k = kit(c, W, H, v), { r, disc, grad, cloud, hy } = k;
  grad([[0, "#1c1450"], [0.25, "#6a2a7a"], [0.55, "#e0507a"], [0.8, "#f8905a"], [1, "#ffd27a"]], 0, hy); // orange-to-purple sunset
  for (let i = 0; i < 50; i++) { const tw = Math.sin(t * 1.5 + i) > 0.8; r("#ffffff", rnd(i + 700) * W, rnd(i + 710) * hy * 0.35, tw ? 2 : 1, tw ? 2 : 1); }
  const sx = W * 0.5, sy = hy - 22 + Math.sin(t * 0.1) * 2;
  disc("#ffd27a30", sx, sy, 90); disc("#ffd27a60", sx, sy, 58); disc("#ffe9a0", sx, sy, 36); disc("#fff6d0", sx - 4, sy - 4, 28);
  for (let i = 0; i < 7; i++) cloud(drift(t, 2.5 + i * 0.8, W, i + 70), hy * (0.12 + 0.5 * rnd(i + 8)), 3 + (i % 2), i % 3 === 0 ? "#ffb0a0" : i % 3 === 1 ? "#d070a0" : "#ffc8a0");
  for (let i = 0; i < 4; i++) { const ix = W * (0.08 + i * 0.27), iw = 80 + rnd(i) * 70; for (let y = 0; y < 14; y++) r("#3a1a50", ix + y * 1.4, hy - 14 + y, iw - y * 2.8, 1); } // far islands
  const shore = hy + (H - hy) * 0.4;
  grad([[0, "#f2905a"], [0.3, "#c0507a"], [1, "#12306a"]], hy, shore);
  for (let row = 0; row < 12; row++) { // rolling swells: rows get bigger and faster towards the camera
    const y = hy + 5 + row * ((shore - hy - 10) / 12), sp = 5 + row * 2.2, amp = 1 + row * 0.35;
    for (let x = 0; x < W; x += 14) { const xx = x + ((t * sp) % 14), yy = y + Math.sin(x / 9 + t * 1.6 + row) * amp; r(row % 2 ? "#ffffff44" : "#ffd27a66", xx, yy, 8 + row * 0.5, 2); r("#0a2a5a60", xx + 2, yy + 2, 8, 1); }
  }
  for (let y = 0; y < (shore - hy) * 0.9; y += 3) r("#ffe9a0" + (y < 40 ? "90" : "50"), sx - 24 + Math.sin(y / 3 + t * 3) * 8 + y * 0.05, hy + 6 + y, 36 - y * 0.12, 2); // the sun's glitter on the water
  r("#d8bc84", 0, shore, W, H - shore); r("#b89a66", 0, shore + 6, W, 10); // wet sand
  for (let s = 0; s < 3; s++) { const sw = Math.sin(t * 0.9 + s * 2) * 6; for (let x = 0; x < W; x += 6) r(s ? "#ffffffaa" : "#ffffff", x, shore - 4 + s * 4 + sw + Math.sin(x / 12 + t * 2 + s) * 2, 6, 3 - s); } // seafoam surging up the shore
  for (let i = 0; i < 40; i++) r("#e8d098", rnd(i + 800) * W, shore + 22 + rnd(i + 810) * (H - shore) * 0.5, 2, 1);
  for (let i = 0; i < 12; i++) { const x = 40 + i * 38; r("#b89a66", x, shore + 30 + (i % 3) * 6, 3, 2); r("#b89a66", x + 5, shore + 33 + (i % 3) * 6, 3, 2); } // footprints
  // the boardwalk: planks, a railing, lamp posts with warm string lights
  const bw = H - (H - shore) * 0.34, bh = (H - shore) * 0.22;
  r("#5a3a22", 0, bw, W, bh); for (let x = 0; x < W; x += 12) r("#7a5232", x, bw, 11, bh); for (let y = 0; y < bh; y += 8) r("#3a2412", 0, bw + y, W, 1);
  r("#3a2412", 0, bw - 14, W, 3); for (let x = 0; x < W; x += 36) r("#3a2412", x, bw - 14, 4, 16);
  for (let i = 0; i < 12; i++) { const x = 20 + i * (W / 11.5); r("#2a2a34", x, bw - 56, 3, 44); disc("#fff2b0", x + 1, bw - 58, 4 + Math.sin(t * 2 + i) * 0.4); disc("#ffd36b40", x + 1, bw - 58, 14); }
  for (let x = 0; x < W; x += 4) { const y = bw - 40 + Math.sin((x / W) * Math.PI * 24) * 4 + 4; r("#2a2a34", x, y, 4, 1); if ((x / 4) % 3 === 0) { r(["#ffd36b", "#ff7ac8", "#58e1ff", "#fff2b0"][((x / 12) | 0) % 4], x, y + 1, 3, 3); r("#ffd36b30", x - 3, y - 2, 9, 8); } } // string lights
  // palms swaying in the sea breeze
  for (let i = 0; i < 7; i++) {
    const x = 50 + i * (W / 6.6), lean = (i % 2 ? 1 : -1) * 7, sway = Math.sin(t * 1.1 + i * 1.3) * 4, top = shore - 78 + (i % 3) * 6;
    for (let s = 0; s < 14; s++) r(s % 2 ? "#6a4a2e" : "#5a3c24", x + (lean * s) / 14 + (sway * s) / 14, shore + 8 - s * 6.2, 5 - s * 0.12, 7);
    for (let f = 0; f < 7; f++) { const a = -Math.PI / 2 + (f - 3) * 0.5 + sway * 0.02; for (let s = 0; s < 16; s++) r(s > 11 ? "#3aae4a" : "#1f7a2a", x + lean + sway + Math.cos(a) * s * 2.7, top + Math.sin(a) * s * 2.7 + s * s * 0.09, 4, 2); }
    disc("#7a4a22", x + lean + sway - 2, top + 3, 2); disc("#7a4a22", x + lean + sway + 3, top + 4, 2);
  }
  for (let i = 0; i < 6; i++) { const x = wrap(t * (18 + i * 4) + i * 190, W + 40) - 20, y = hy * (0.25 + 0.12 * (i % 4)) + Math.sin(t * 1.5 + i) * 5, fl = Math.sin(t * 8 + i) > 0 ? 2 : -1; r("#f4eee0", x, y, 3, 1); r("#f4eee0", x - 3, y + fl, 3, 1); r("#f4eee0", x + 3, y + fl, 3, 1); } // gulls
};

const alpine: Painter = (c, W, H, t, v) => {
  const k = kit(c, W, H, v), { r, disc, grad, hy } = k;
  grad([[0, "#02030f"], [0.6, "#0a1a3a"], [1, "#16305a"]], 0, hy);
  for (let i = 0; i < 220; i++) { const tw = Math.sin(t * 1.4 + i) > 0.9; r(i % 11 === 0 ? "#bcd0ff" : "#ffffff", rnd(i) * W, rnd(i + 5) * hy * 0.85, tw ? 2 : 1, tw ? 2 : 1); }
  disc("#e8f0ff", W * 0.16, hy * 0.2, 15); disc("#0a1a3a", W * 0.16 + 5, hy * 0.2 - 3, 12); disc("#e8f0ff30", W * 0.16, hy * 0.2, 30); // a crescent moon
  for (let band = 0; band < 4; band++) { // the northern lights: rippling green and violet curtains
    const col = ["58,255,140", "154,92,255", "58,220,255", "120,255,200"][band];
    for (let x = 0; x < W; x += 4) { const y = hy * (0.1 + band * 0.08) + Math.sin(x / 80 + t * 0.7 + band * 2) * 26 + Math.sin(x / 26 + t * 1.6 + band) * 6, h = 60 + Math.sin(x / 45 + t * 0.9 + band) * 28;
      for (let s = 0; s < 6; s++) r(`rgba(${col},${0.5 - s * 0.075})`, x, y + s * (h / 6), 4, h / 6 + 1); }
  }
  for (let layer = 0; layer < 3; layer++) { // three ridges of snow-capped peaks, lit green by the aurora
    const base = hy + 12 - layer * 8, rock = ["#1a2a4a", "#14203c", "#0e1830"][layer], snow = ["#9ab8d8", "#7a98c0", "#5a78a8"][layer];
    for (let x = -20, i = 0; x < W; i++) { const w = 80 + rnd(i * 5 + layer) * 80, h = 70 + rnd(i * 9 + layer * 40) * (120 - layer * 20);
      for (let y = 0; y < h; y += 2) { const half = (w / 2) * (y / h); r(y < h * 0.34 ? snow : rock, x + w / 2 - half, base - h + y, half * 2, 2); if (y < h * 0.34) r("#3aff8c18", x + w / 2 - half, base - h + y, half * 2, 2); }
      x += w * 0.68; }
  }
  for (let q = 0; q < 14; q++) { const x = rnd(q + 900) * W, y = hy - 18 - rnd(q + 910) * 40; r("#ffd36b", x, y, 2, 2); r("#ffd36b30", x - 3, y - 3, 8, 8); } // distant cabin lights on the slopes
  r("#e6efff", 0, hy + 8, W, H - hy - 8); r("#3aff8c10", 0, hy + 8, W, H - hy - 8);
  for (let i = 0; i < 60; i++) { const x = rnd(i + 20) * W, y = hy + 14 + rnd(i + 30) * (H - hy - 24); r("#b8cce8", x, y, 8 + rnd(i) * 10, 2); } // drifts
  const pine = (x: number, y: number, h: number, dark: string) => { for (let s = 0; s < 5; s++) { const w = 18 - s * 3; r(dark, x - w / 2, y - h + s * (h / 5.2), w, h / 5 + 1); r("#e8f0ff", x - w / 2 + 1, y - h + s * (h / 5.2), w - 2, 2); } r("#3a2a22", x - 1, y, 3, 5); };
  for (let i = 0; i < 30; i++) pine(rnd(i + 40) * W, hy + 30 + rnd(i + 50) * 28, 22 + rnd(i + 60) * 14, "#143a2e"); // the far pine forest
  for (let i = 0; i < 18; i++) pine(rnd(i + 70) * W, hy + 90 + rnd(i + 80) * 60, 36 + rnd(i + 90) * 22, "#0f3024");
  // the chalet in the foreground: stone base, timber walls, a deep snowy roof, warm glowing windows and a smoking chimney
  const cx = W * 0.5, cy = hy + 118;
  r("#00000050", cx - 70, cy + 54, 150, 8);
  r("#5a5a68", cx - 62, cy + 30, 124, 24); for (let q = 0; q < 8; q++) r("#4a4a58", cx - 60 + q * 16, cy + 32 + (q % 2) * 8, 10, 6);
  r("#7a4a2a", cx - 56, cy - 6, 112, 38); for (let q = 0; q < 7; q++) r("#5a3418", cx - 56, cy - 2 + q * 5, 112, 1);
  for (let s = 0; s < 22; s++) r("#f4f8ff", cx - 70 + s * 1.9, cy - 8 - s, 140 - s * 3.8, 1.6); r("#cfdcf0", cx - 70, cy - 8, 140, 3); // the roof under snow
  r("#6a3a22", cx + 22, cy - 40, 12, 24); r("#f4f8ff", cx + 20, cy - 42, 16, 4);
  for (let q = 0; q < 5; q++) { const p = (t * 0.5 + q / 5) % 1; disc(`rgba(200,205,220,${0.5 * (1 - p)})`, cx + 28 + Math.sin(p * 5 + q) * 5, cy - 44 - p * 40, 4 + p * 7); }
  for (const wx of [-42, -14, 18, 40]) { r("#0a0716", wx + cx - 1, cy + 6, 14, 14); r(Math.sin(t * 1.3 + wx) > -0.9 ? "#ffcf6a" : "#a0782a", wx + cx, cy + 7, 12, 12); r("#7a4a2a", wx + cx + 5, cy + 7, 2, 12); r("#ffcf6a40", wx + cx - 6, cy + 2, 24, 24); }
  r("#0a0716", cx - 7, cy + 18, 16, 32); r("#5a3418", cx - 6, cy + 19, 14, 31); disc("#f2c36b", cx + 4, cy + 36, 1.5); r("#ffcf6a30", cx - 18, cy + 50, 36, 10); // the door and its glow on the snow
  for (let q = 0; q < 6; q++) { r("#2a2a34", cx - 110 + q * 8, cy + 52, 2, 14); disc("#ffd36b", cx - 109 + q * 8, cy + 51, 2); } // lantern-lined path
  for (let i = 0; i < 180; i++) { const sp = 22 + (i % 5) * 9; const x = (rnd(i) * W + Math.sin(t * 0.8 + i) * 12 + t * 6) % W, y = (rnd(i + 7) * H + t * sp) % H; r("#ffffff", x, y, i % 4 ? 2 : 3, i % 4 ? 2 : 3); } // snowfall at three depths
};

const space: Painter = (c, W, H, t, v) => {
  const k = kit(c, W, H, v), { r, disc, grad, hy } = k;
  grad([[0, "#02020c"], [0.5, "#0a0620"], [1, "#05081a"]], 0, H);
  for (let n = 0; n < 9; n++) { // a nebula: layers of soft coloured clouds
    const col = ["154,92,255", "58,200,255", "255,90,170", "90,120,255"][n % 4], nx = rnd(n + 1000) * W, ny = rnd(n + 1010) * H;
    for (let s = 0; s < 9; s++) r(`rgba(${col},${0.05 - s * 0.004})`, nx - 130 + s * 12 + Math.sin(t * 0.1 + n) * 6, ny - 70 + s * 8, 260 - s * 24, 140 - s * 14);
  }
  for (let i = 0; i < 320; i++) { const tw = Math.sin(t * (1.5 + (i % 4) * 0.5) + i) > 0.86; r(["#ffffff", "#bcd0ff", "#ffe8c0", "#ffc0d0"][i % 4], rnd(i) * W, rnd(i + 5) * H, tw ? 2 : 1, tw ? 2 : 1); }
  const px = W * 0.7, py = hy * 0.85, PR = 86, tilt = -0.32;
  c.save(); // the ringed gas giant: back half of the ring, the planet, then the front half
  const ring = (a0: number, a1: number, rx: number, col: string, w: number) => { if (!k.on(px - rx, py - rx * 0.4, rx * 2, rx * 0.8)) return; c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.ellipse(px, py, rx, rx * 0.28, tilt, a0, a1); c.stroke(); };
  for (const [rx, col, w] of [[118, "#c8a878", 7], [132, "#a08860", 5], [144, "#d8c098", 4], [154, "#8a7048", 2]] as const) ring(Math.PI, Math.PI * 2, rx, col, w);
  c.restore();
  disc("#7a4a2a", px, py, PR); disc("#c8884a", px - 5, py - 5, PR - 5);
  for (let i = 0; i < 11; i++) { const y = py - PR + 6 + i * 15.5, half = Math.sqrt(Math.max(0, PR * PR - (y - py) ** 2)); r(["#e8b878", "#b8683a", "#f2d09a", "#9a5a30", "#d89a5a"][i % 5], px - half, y, half * 2, 8); const gx = (t * (3 + (i % 3)) + i * 17) % (half * 2); r(["#f8dcaa", "#d08a50"][i % 2], px - half + gx, y + 2, Math.min(18, half * 2 - gx), 4); } // bands that turn, each at its own speed
  const sx2 = px + Math.cos(t * 0.05) * 40 - 20, sy2 = py + 24; disc("#d9304a", sx2, sy2, 11); disc("#ff7a5a", sx2 - 2, sy2 - 2, 7); // the storm eye drifting
  c.save(); c.beginPath(); c.arc(px, py, PR, 0, Math.PI * 2); c.clip(); r("#00000070", px + 28, py - PR, 70, PR * 2); c.restore(); // night side
  c.save(); for (const [rx, col, w] of [[118, "#c8a878", 7], [132, "#a08860", 5], [144, "#d8c098", 4], [154, "#8a7048", 2]] as const) ring(0, Math.PI, rx, col, w); c.restore();
  for (let i = 0; i < 9; i++) { // tumbling asteroids
    const x = wrap(t * (4 + (i % 4) * 2) + i * 130, W + 60) - 30, y = hy * 0.2 + rnd(i + 300) * H * 0.7, s = 5 + (i % 4) * 3, rot = Math.floor(t * 2 + i) % 3;
    r("#5a5260", x, y, s, s - 2); r("#7a7080", x + 1, y - 1, s - 2, 2); r("#3a3440", x + 2 + rot, y + s - 3, s - 3, 2); r("#8a8090", x + s - 3, y + 1, 2, 2);
  }
  const sx = wrap(t * 8, W + 420) - 210, sy = hy * 0.4; // the orbital station
  r("#b8c0d0", sx, sy, 130, 12); r("#8a92a8", sx + 46, sy - 28, 34, 68); r("#e0e6f0", sx + 46, sy - 28, 34, 3);
  for (const ox of [-46, 134]) { r("#1a3a78", sx + ox, sy - 20, 40, 52); r("#58a6ff", sx + ox + 2, sy - 18, 36, 48); for (let q = 0; q < 4; q++) r("#1a3a78", sx + ox + 2, sy - 18 + q * 12, 36, 1); r("#8a92a8", sx + ox + (ox < 0 ? 40 : -4), sy + 4, 4, 4); } // solar wings
  for (let q = 0; q < 6; q++) r(Math.sin(t * 2 + q * 1.7) > -0.3 ? "#ffd36b" : "#4a3a1a", sx + 52 + (q % 2) * 12, sy - 20 + q * 9, 5, 4); // porthole windows
  r("#d0d6e4", sx + 62, sy - 42, 2, 16); r(Math.sin(t * 4) > 0 ? "#ff3a3a" : "#501a1a", sx + 60, sy - 44, 6, 3); // antenna and its beacon
  r("#7fe8ff", sx + 126, sy + 4, 8, 4);
  for (let i = 0; i < 3; i++) { const x = wrap(t * (60 + i * 25) + i * 300, W + 120) - 60, y = hy + 70 + i * 70; // passing orbital shuttles with engine glow and nav lights
    r("#d0d6e4", x, y, 28, 8); r("#8a92a8", x + 6, y - 4, 12, 4); r("#58e1ff", x + 22, y + 2, 4, 3); r("#7fe8ff", x - 12, y + 3, 12, 2); r("#7fe8ff50", x - 26, y + 1, 22, 6); r(Math.sin(t * 6 + i) > 0 ? "#ff3a3a" : "#501a1a", x + 2, y - 1, 2, 2); r("#3aff7a", x + 24, y + 6, 2, 2); }
  disc("#2a3a5a", W * 0.16, H * 0.86, 40); disc("#3a4e78", W * 0.16 - 5, H * 0.86 - 4, 34); // a small cratered moon
  for (const [dx, dy, rr] of [[-12, -8, 6], [8, 6, 8], [-4, 14, 4]] as const) disc("#2a3a5a", W * 0.16 + dx, H * 0.86 + dy, rr);
};

const tokyo: Painter = (c, W, H, t, v) => {
  const k = kit(c, W, H, v), { r, disc, grad, hy } = k;
  grad([[0, "#05050f"], [0.7, "#12122a"], [1, "#241a3e"]], 0, hy);
  for (let i = 0; i < 40; i++) r("#ffffff40", rnd(i + 400) * W, rnd(i + 410) * hy * 0.4, 1, 1); // a few stars through the rain haze
  const NEON = ["#ff2b8a", "#00e5ff", "#ffb02a", "#b06bff", "#3aff9a"];
  // two rows of narrow towers with stacked vertical neon signs
  for (let layer = 0; layer < 2; layer++) for (let x = -10, i = 0; x < W; i++) {
    const w = 32 + rnd(i + layer * 70) * 38, h = (layer ? 80 : 130) + rnd(i + 11 + layer * 9) * (layer ? 90 : 170), base = hy - (layer ? 6 : 0);
    r(layer ? "#0e0e24" : ["#14142c", "#1a1a38", "#181830"][i % 3], x, base - h, w, h + 30);
    r("#ffffff10", x, base - h, 2, h); r("#00000040", x + w - 3, base - h, 3, h);
    for (let wy = base - h + 8; wy < base - 8; wy += 9) for (let wx = x + 4; wx < x + w - 5; wx += 7) if (rnd(wx * 3 + wy + layer * 5) > 0.58) r(["#ffd36b", "#ffe9a8", "#58e1ff"][Math.floor(rnd(wx + wy) * 3)], wx, wy, 3, 4);
    if (!layer && rnd(i + 31) > 0.3) { // a vertical neon sign: glyph blocks stacked down a lit bar
      const col = NEON[i % 5], sy = base - h + 14 + rnd(i + 13) * 40, flick = Math.sin(t * 4 + i * 2.3) > -0.75, sx = x + w - 13;
      if (flick) { r(col + "30", sx - 5, sy - 4, 24, 66); r(col, sx, sy, 5, 56); for (let g = 0; g < 6; g++) r("#0a0716", sx + 1 + (g % 2), sy + 3 + g * 9, 3, 4); } else r("#2a2a40", sx, sy, 5, 56);
    }
    x += w + 2;
  }
  // the alley: ground-floor shopfronts all along the street
  const sf = hy - 6;
  for (let x = 0, i = 0; x < W; i++) {
    const w = 62 + rnd(i + 90) * 26, kind = i % 3;
    r("#181830", x, sf, w, 40); r("#0a0716", x, sf, w, 3);
    if (kind === 0) { // a ramen shop: red noren curtain, steaming bowl sign
      r("#ffcf7a", x + 4, sf + 6, w - 8, 26); r("#d9304a", x + 4, sf + 6, w - 8, 9); for (let q = 0; q < 5; q++) r("#fff0e0", x + 8 + q * ((w - 16) / 5), sf + 9, 4, 6);
      r("#ffffff", x + w / 2 - 8, sf + 18, 16, 5); r("#e8a050", x + w / 2 - 6, sf + 19, 12, 3); disc("#ffffff50", x + w / 2, sf + 14 - (t * 8 + i * 3) % 8, 3);
      r("#ff8a3a", x + 6, sf - 12, 28, 10); r("#0a0716", x + 10, sf - 9, 20, 4);
    } else if (kind === 1) { // an arcade: glowing cabinet row and a flashing sign
      r("#1a0e3a", x + 4, sf + 6, w - 8, 28); for (let q = 0; q < 4; q++) { r("#0a0716", x + 8 + q * 13, sf + 12, 9, 20); r(NEON[(q + i) % 5], x + 9 + q * 13, sf + 14, 7, 7); r("#ffffff", x + 11 + q * 13 + (Math.floor(t * 4 + q) % 3), sf + 24, 2, 2); }
      const on = Math.sin(t * 6 + i) > -0.2; r(on ? "#ff2bd6" : "#702060", x + 6, sf - 14, w - 12, 10); r("#0a0716", x + 10, sf - 11, w - 20, 4);
    } else { // a convenience store with a white-lit window
      r("#f4f8ff", x + 4, sf + 6, w - 8, 28); r("#58a6ff", x + 4, sf + 6, w - 8, 5); for (let q = 0; q < 3; q++) { r("#ff8a3a", x + 8 + q * 16, sf + 16, 10, 14); r("#ffd36b", x + 9 + q * 16, sf + 18, 8, 3); }
      r("#2ad06a", x + 6, sf - 10, w - 12, 7);
    }
    r(["#ffd36b", "#ff7ac8", "#58e1ff"][i % 3] + "50", x - 4, sf + 34, w + 8, 8); // spill of light onto the pavement
    x += w + 3;
  }
  // wet asphalt: dark, shining, reflecting every neon colour as wobbling vertical streaks
  const st = sf + 40;
  grad([[0, "#1c1c30"], [1, "#0a0a18"]], st, H);
  r("#2c2c46", 0, st, W, 4);
  for (let i = 0; i < 26; i++) { const x = rnd(i + 500) * W, col = NEON[i % 5]; for (let y = st + 6; y < H; y += 6) r(col + (y < st + 60 ? "50" : "28"), x + Math.sin(y / 9 + t * 2 + i) * 3, y, 4, 4); }
  for (let y = st + 70; y < H - 30; y += 120) { for (let x = 0; x < W; x += 14) r("#e8e8f0b0", x, y, 9, 34); r("#ffffff20", 0, y - 2, W, 2); } // zebra crossings
  for (let i = 0; i < 8; i++) { const x = rnd(i + 600) * W, y = st + 30 + rnd(i + 610) * (H - st - 60), rr = 6 + ((t * 8 + i * 5) % 14); c.strokeStyle = `rgba(190,215,255,${0.5 - rr / 40})`; if (k.on(x - rr, y - rr / 3, rr * 2, rr)) { c.beginPath(); c.ellipse(x, y, rr, rr / 3, 0, 0, Math.PI * 2); c.stroke(); } } // puddle ripples
  // steam vents puffing up out of the road
  for (let i = 0; i < 5; i++) { const x = 60 + i * (W / 4.6), y = st + 28 + (i % 2) * 40; r("#3a3a4e", x - 8, y, 16, 5); r("#0a0716", x - 6, y + 1, 12, 2);
    for (let q = 0; q < 7; q++) { const p = ((t * 0.7 + q / 7 + i * 0.3) % 1), a = 0.45 * (1 - p); disc(`rgba(220,225,240,${a})`, x + Math.sin(p * 6 + i) * 6, y - p * 70, 5 + p * 9); } }
  // pedestrians under umbrellas, and a taxi hissing past
  for (let i = 0; i < 7; i++) { const dir = i % 2 ? -1 : 1, x = wrap(dir * t * (14 + (i % 3) * 5) + i * 190, W + 40) - 20, y = st + 52 + (i % 3) * 38 + Math.abs(Math.sin(t * 5 + i)) * 1.5; r("#0a0716", x - 1, y + 4, 4, 9); r(NEON[(i + 2) % 5], x - 6, y - 2, 14, 5); r("#0a0716", x + 1, y - 4, 1, 2); r("#00000050", x - 2, y + 13, 7, 2); }
  const tx = wrap(t * 52, W + 140) - 70, ty = st + 96; r("#00000060", tx, ty + 14, 54, 4); r("#ffcf2a", tx, ty, 54, 14); r("#ffe680", tx + 8, ty - 7, 30, 8); r("#1a1a30", tx + 11, ty - 5, 12, 5); r("#1a1a30", tx + 26, ty - 5, 9, 5); r("#fff6c0", tx + 52, ty + 3, 3, 4); r("#fff6c050", tx + 54, ty + 1, 30, 9); r("#ff2a3a", tx - 2, ty + 3, 2, 4); r("#ffffff", tx + 18, ty - 9, 12, 3);
  for (let i = 0; i < 7; i++) { const x = 40 + i * (W / 6.3); r("#ffd36b", x, sf - 4, 12, 9); r("#d9304a", x + 2, sf - 2, 8, 5); r("#ffffff", x, sf - 7, 12, 2); r("#ffd36b30", x - 8, sf - 8, 28, 22); } // paper lanterns
  // angled rain, two depths of it
  for (let i = 0; i < 260; i++) { const sp = 300 + (i % 5) * 40, x = (rnd(i) * (W + 120) + t * 70) % (W + 120) - 60, y = (rnd(i + 4) * H + t * sp) % H; const col = i % 3 ? "#9fc8ff80" : "#cfe4ffb0"; r(col, x, y, 1, 3); r(col, x - 1, y + 3, 1, 3); r(col, x - 2, y + 6, 1, 2); }
};

const zen: Painter = (c, W, H, t, v) => {
  const k = kit(c, W, H, v), { r, disc, grad, cloud, hy } = k;
  grad([[0, "#a8d0f0"], [1, "#fde8f0"]], 0, hy);
  disc("#fff6e8", W * 0.2, hy * 0.3, 24);
  for (let i = 0; i < 5; i++) cloud(drift(t, 2 + i, W, i + 120), hy * (0.1 + 0.4 * rnd(i + 3)), 3, "#ffffffdd");
  for (let i = 0; i < 12; i++) { const x = i * (W / 11), h = 40 + rnd(i) * 40; r("#9ab8d0", x - 20, hy - h, 110, h); } // soft hills
  const px = W * 0.7; // the pagoda silhouette
  for (let f = 0; f < 4; f++) { const w = 70 - f * 12, y = hy - 34 - f * 26; r("#3a2a4a", px - w / 2, y, w, 18); r("#2a1a3a", px - w / 2 - 12, y - 6, w + 24, 8); }
  r("#2a1a3a", px - 3, hy - 160, 6, 22);
  r("#8fd09a", 0, hy, W, H - hy);
  for (let i = 0; i < 60; i++) r(i % 2 ? "#6fb67a" : "#a0dca8", rnd(i) * W, hy + 6 + rnd(i + 3) * (H - hy - 12), 4, 2);
  const sy0 = hy + 90; // a stream of koi crossing the garden
  for (let x = 0; x < W; x += 8) r("#6ab8e8", x, sy0 + Math.sin(x / 40) * 14, 10, 36);
  for (let i = 0; i < 6; i++) { const x = wrap(t * (18 + i * 5) + i * 160, W + 40) - 20, y = sy0 + 14 + (i % 3) * 7 + Math.sin(x / 40) * 14; r(["#ff8a3a", "#ffffff", "#ff5a3a"][i % 3], x, y, 12, 5); r("#ffffff80", x + 12, y + 1, 4, 3); }
  for (let i = 0; i < 6; i++) { const x = 40 + i * (W / 5.4); r("#5a3a2a", x, hy + 160, 7, 40); r("#e88aa8", x - 28, hy + 128, 62, 38); r("#f4b0c8", x - 18, hy + 120, 44, 24); r("#e88aa8", x - 14, hy + 160, 40, 14); } // blossom trees
  for (let i = 0; i < 120; i++) { const x = (rnd(i) * W + t * (10 + (i % 5) * 4) + Math.sin(t * 1.3 + i) * 14) % W, y = (rnd(i + 1) * H + t * (24 + (i % 4) * 8)) % H; r(i % 3 ? "#f4a0c0" : "#ffd0e0", x, y, 3, 2); } // sakura petals
};

const skyisland: Painter = (c, W, H, t, v) => {
  const k = kit(c, W, H, v), { r, disc, grad, cloud, hy } = k;
  grad([[0, "#4a90e0"], [0.6, "#a8d8ff"], [1, "#ffe8b0"]], 0, H * 0.7);
  r("#cfe8ff", 0, H * 0.7, W, H * 0.3);
  for (let i = 0; i < 9; i++) cloud(drift(t, 5 + (i % 4) * 4, W, i + 150), H * (0.04 + 0.8 * rnd(i + 3)), 3 + (i % 3), "#ffffffee");
  const isle = (cx: number, cy: number, w: number, fall: boolean) => { // an island with a rocky underside and (maybe) a waterfall
    const bob = Math.sin(t * 0.6 + cx) * 4, y = cy + bob;
    r("#6fc06a", cx - w / 2, y - 8, w, 10); r("#4a9a4a", cx - w / 2 + 6, y - 14, w - 12, 8); r("#8a6a4a", cx - w / 2 + 4, y + 2, w - 8, 12);
    for (let s = 0; s < 8; s++) r("#6a4a32", cx - w / 2 + 12 + s * 5, y + 14 + s * 3, w - 24 - s * 10, 4);
    r("#2f9e3a", cx - 8, y - 26, 16, 12); r("#5a3a22", cx - 2, y - 14, 4, 6);
    if (fall) for (let i = 0; i < 40; i++) { const fy = y + 6 + ((i * 11 + t * 90) % 150); r("#bfe8ff", cx + w / 2 - 14 + (i % 3), fy, 4, 8); } };
  isle(W * 0.25, H * 0.28, 150, true); isle(W * 0.62, H * 0.18, 190, true); isle(W * 0.85, H * 0.4, 110, false); isle(W * 0.45, H * 0.5, 120, false);
  for (let i = 0; i < 5; i++) { const a = 0.18 + Math.sin(t * 0.5 + i) * 0.05; for (let s = 0; s < 40; s++) r(`rgba(255,220,120,${a})`, W * (0.15 + i * 0.18) + s * 5, s * 14, 16, 18); } // golden sunbeams
  disc("#fff2b0", W * 0.1, hy * 0.2, 26);
};

const volcano: Painter = (c, W, H, t, v) => {
  const k = kit(c, W, H, v), { r, grad, hy } = k;
  grad([[0, "#1a0508"], [0.6, "#5a1010"], [1, "#d9501a"]], 0, hy);
  for (let layer = 0; layer < 3; layer++) { const base = hy + 8 - layer * 8, col = ["#14090c", "#1c0e12", "#26141a"][layer];
    for (let x = -20, i = 0; x < W; i++) { const w = 60 + rnd(i * 5 + layer) * 70, h = 50 + rnd(i * 9 + layer * 40) * (130 - layer * 25);
      for (let y = 0; y < h; y += 2) { const half = (w / 2) * (y / h); r(col, x + w / 2 - half, base - h + y, half * 2, 2); }
      if (layer === 2 && i === 2) r("#ff7a2a", x + w / 2 - 14, base - h, 28, 6);
      x += w * 0.65; } }
  r("#120508", 0, hy, W, H - hy);
  for (let i = 0; i < 5; i++) { const y = hy + 20 + i * ((H - hy) / 5.5); for (let x = 0; x < W; x += 6) { const yy = y + Math.sin(x / 30 + i + t * 0.8) * 8; r(["#ff5a1a", "#ff9a2a", "#ffd23a"][(x / 6 + i) % 3 | 0], x, yy, 8, 6); r("#ff5a1a40", x, yy - 4, 8, 14); } } // magma rivers
  for (let i = 0; i < 90; i++) { const x = (rnd(i) * W + Math.sin(t + i) * 8) % W, y = H - ((rnd(i + 3) * H + t * (30 + (i % 5) * 12)) % H); r(i % 3 ? "#ffb04a" : "#ff6a1a", x, y, 2, 2); } // rising embers
  for (let i = 0; i < 7; i++) r("#00000030", i * (W / 6), 0, 60, hy); // smoke
};

const reef: Painter = (c, W, H, t, v) => {
  const k = kit(c, W, H, v), { r, grad, hy } = k;
  grad([[0, "#58c8e8"], [0.5, "#2a88c0"], [1, "#0a3a68"]], 0, H);
  for (let i = 0; i < 6; i++) { const a = 0.1 + Math.sin(t * 0.7 + i * 1.4) * 0.04; for (let s = 0; s < 30; s++) r(`rgba(255,255,220,${a})`, W * (0.08 + i * 0.17) + s * 6 - s * s * 0.03, s * 18, 22, 20); } // sunbeams through the water
  for (let i = 0; i < 40; i++) { const x = rnd(i) * W + Math.sin(t * 1.2 + i) * 5, y = H - ((rnd(i + 3) * H + t * (30 + (i % 6) * 10)) % H); r("#ffffff80", x, y, 3 + (i % 3), 3 + (i % 3)); } // bubbles
  r("#e8d8a0", 0, H - 90, W, 90);
  for (let i = 0; i < 18; i++) { const x = i * (W / 16), h = 30 + rnd(i) * 50, col = ["#ff5a8a", "#ff9a3a", "#9a5cff", "#3aaec8", "#ffd23a"][i % 5];
    r(col, x, H - 90 - h, 10, h); r(col, x - 8, H - 90 - h * 0.7, 8, 8); r(col, x + 10, H - 90 - h * 0.55, 8, 8); r(col, x - 4, H - 90 - h - 6, 18, 8); }
  for (let i = 0; i < 12; i++) { const x = wrap(t * (28 + (i % 3) * 8) + i * 90, W + 30) - 15, y = H * (0.2 + 0.4 * rnd(i + 9)) + Math.sin(t * 2 + i) * 4; r(["#ff8a3a", "#ffd23a", "#58e1ff"][i % 3], x, y, 8, 4); r(["#ff8a3a", "#ffd23a", "#58e1ff"][i % 3], x - 4, y + 1, 4, 2); } // schools of fish
  for (let i = 0; i < 2; i++) { const x = wrap(t * 12 + i * 480, W + 90) - 45, y = H * (0.5 + i * 0.12) + Math.sin(t + i) * 6; r("#3a9a5a", x, y, 36, 16); r("#5ac07a", x + 6, y - 4, 24, 8); r("#8ad09a", x + 34, y + 2, 10, 8); r("#3a9a5a", x + 6, y + 14, 8, 6); r("#3a9a5a", x + 24, y + 14, 8, 6); r("#0a0716", x + 40, y + 4, 2, 2); } // sea turtles
  void hy;
};

const aurora: Painter = (c, W, H, t, v) => {
  const k = kit(c, W, H, v), { r, disc, grad, hy } = k;
  grad([[0, "#02030f"], [1, "#0a1a3a"]], 0, hy);
  for (let i = 0; i < 160; i++) { const tw = Math.sin(t * 1.5 + i) > 0.92; r("#ffffff", rnd(i) * W, rnd(i + 5) * hy * 0.8, tw ? 2 : 1, tw ? 2 : 1); }
  disc("#e8f0ff", W * 0.85, hy * 0.2, 14);
  for (let band = 0; band < 3; band++) { // rippling curtains of light
    const col = ["58,255,140", "154,92,255", "58,200,255"][band];
    for (let x = 0; x < W; x += 4) { const y = hy * (0.12 + band * 0.1) + Math.sin(x / 70 + t * 0.8 + band * 2) * 26 + Math.sin(x / 23 + t * 1.7) * 6, h = 70 + Math.sin(x / 40 + t + band) * 30;
      for (let s = 0; s < 6; s++) r(`rgba(${col},${0.5 - s * 0.08})`, x, y + s * (h / 6), 4, h / 6 + 1); } }
  for (let layer = 0; layer < 2; layer++) { const base = hy + 6, col = layer ? "#e0eaff" : "#c0d0f0";
    for (let x = -20, i = 0; x < W; i++) { const w = 80 + rnd(i * 4 + layer) * 80, h = 20 + rnd(i * 8 + layer) * 40; for (let y = 0; y < h; y += 2) { const half = (w / 2) * (y / h); r(col, x + w / 2 - half, base - h + y, half * 2, 2); } x += w * 0.6; } }
  r("#eef4ff", 0, hy + 6, W, H - hy - 6); for (let i = 0; i < 80; i++) r("#ffffff", rnd(i) * W, hy + 12 + rnd(i + 9) * (H - hy - 20), 3, 1);
  for (let i = 0; i < 24; i++) { const x = rnd(i + 70) * W, y = hy + 40 + rnd(i + 80) * (H - hy - 90), h = 30 + rnd(i + 90) * 26;
    for (let s = 0; s < 4; s++) r(s % 2 ? "#1f5a3a" : "#16482e", x - 8 + s * 2, y - h + s * (h / 4), 16 - s * 4, h / 4 + 1); r("#ffffff", x - 6, y - h + 5, 12, 2); r("#5a3a22", x - 1, y, 3, 6); }
};

export const PAINTERS: Record<string, Painter> = { suburban, cityblock, highway, cyberpunk, beach, alpine, space, tokyo, zen, skyisland, volcano, reef, aurora };
export const SCENERY_IDS = Object.keys(PAINTERS);
export function paintScenery(c: Ctx, id: string, W: number, H: number, t: number, view?: View) {
  const v = view ?? { x: 0, y: 0, w: W, h: H };
  c.save();
  c.beginPath(); c.rect(v.x, v.y, v.w, v.h); c.clip();
  (PAINTERS[id] ?? suburban)(c, W, H, t, v);
  c.restore();
}
export type { Kit };
