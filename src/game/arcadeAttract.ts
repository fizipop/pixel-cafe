// "Attract mode" for the Arcade (Floor 2): the CRT screens of the cabinets, the Top Scores kiosk and the Sportsbook kiosk never sit still.
// Each screen is a tiny canvas laid over the baked cabinet sprite and redrawn about 9 times a second while it is in view: blinking Mines
// tiles, a rocket climbing on To The Moon, a penguin hopping across the ice, two fighters sparring, invaders marching under laser fire,
// cycling bars on Top Scores and flickering odds on the Sportsbook. The drawing functions are pure (they only fill rectangles);
// arcadeAttractFloor.ts puts them on the cabinets.

/** Just the one drawing call the screens use, so tests can run them without a canvas. */
export type Pen = { fillStyle: string | CanvasGradient | CanvasPattern; fillRect: (x: number, y: number, w: number, h: number) => void };
export const r = (c: Pen, col: string, x: number, y: number, w: number, h: number) => { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
const tri = (t: number, period: number) => { const p = (t % period) / period; return p < 0.5 ? p * 2 : 2 - p * 2; }; // 0..1..0
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

type Draw = (c: Pen, t: number, w: number, h: number) => void;

/** Cafe Mines: a 5x4 field of tiles; a ring of tiles lights up as if being revealed, now and then a mine blinks red. */
const mines: Draw = (c, t, w, h) => {
  r(c, "#0f2a1c", 0, 0, w, h);
  const step = Math.floor(t * 3);
  for (let row = 0; row < 4; row++) for (let q = 0; q < 5; q++) {
    const i = row * 5 + q, since = (step - i + 20) % 20; // a wave of reveals sweeping the grid
    const revealed = since < 6, mine = revealed && i % 7 === 3 && since < 3;
    r(c, mine ? (Math.floor(t * 8) % 2 ? "#ff5a4a" : "#d9304a") : revealed ? (since < 2 ? "#a6ffcf" : "#7fe0a9") : "#4aa070", 1 + q * 5, 1 + row * 5, 4, 4);
    if (revealed && !mine && since < 4) r(c, "#0f2a1c", 2 + q * 5, 2 + row * 5, 2, 2);
  }
};

/** To The Moon: stars twinkle while a rocket climbs a rising curve, trailing flame; it bursts at the top and a new one launches. */
const moon: Draw = (c, t, w, h) => {
  r(c, "#0c1030", 0, 0, w, h);
  for (let i = 0; i < 9; i++) if ((Math.floor(t * 4) + i) % 5) r(c, "#fff6e0", (i * 7) % w, (i * 5) % h, 1, 1);
  r(c, "#e8e0c0", 18, 3, 4, 4);
  const p = (t % 4.2) / 4.2, boom = p > 0.9;
  const px = 2 + p * p * 18, py = h - 4 - p * 15;
  for (let k = 1; k <= 5; k++) { const q = Math.max(0, p - k * 0.035); r(c, k < 3 ? "#f2a93b" : "#9fb8d8", 2 + q * q * 18, h - 4 - q * 15 + 2, 1, 1); } // the trail (the curve it flew)
  if (!boom) { r(c, "#fff6e0", px, py - 3, 2, 4); r(c, "#d9304a", px, py - 4, 2, 1); r(c, Math.floor(t * 12) % 2 ? "#f2a93b" : "#ff6a2a", px, py + 1, 2, 2); }
  else { const e = (p - 0.9) / 0.1; for (let k = 0; k < 6; k++) r(c, k % 2 ? "#ffd23a" : "#ff6a2a", 20 + Math.cos(k) * e * 5, 4 + Math.sin(k) * e * 4, 1, 1); }
  r(c, "#58e1ff", 1, h - 2, Math.round(p * (w - 2)), 1); // the multiplier bar
};

/** Penguin Cross: a penguin hops from ice tile to ice tile over a rippling sea. */
const penguin: Draw = (c, t, w, h) => {
  r(c, "#173a5a", 0, 0, w, h);
  r(c, "#2a6a9a", 0, 14, w, 6);
  for (let i = 0; i < 6; i++) r(c, "#7fc8f0", ((i * 5 + Math.floor(t * 3)) % w), 15 + (i % 3) * 2, 2, 1); // ripples
  const tiles = [1, 9, 17];
  for (const tx of tiles) r(c, "#d8f4ff", tx, 10, 6, 4);
  const leg = Math.floor(t / 0.9) % 3, f = (t % 0.9) / 0.9, hop = Math.sin(clamp(f * 1.6, 0, 1) * Math.PI) * 6;
  const x0 = tiles[leg] + 1, x1 = tiles[(leg + 1) % 3] + 1, px = leg === 2 ? x0 + (x1 - x0) * clamp(f * 1.6, 0, 1) : x0 + (x1 - x0) * clamp(f * 1.6, 0, 1);
  const py = 3 - hop;
  r(c, "#05030c", px, py + 3, 4, 7); r(c, "#fff6e0", px + 1, py + 5, 2, 4); r(c, "#f2a93b", px + 4, py + 4, 1, 1); r(c, "#f2a93b", px, py + 10, 4, 1);
  if (f > 0.7 && hop < 1) r(c, "#ffffff", px - 1, 12, 6, 1); // a little splash on landing
};

/** Fighter II: two fighters spar under their health bars, trading punches and a fireball now and then. */
const fighter: Draw = (c, t, w, h) => {
  r(c, "#2a1030", 0, 0, w, h);
  const hpA = 9 - Math.floor(tri(t, 9) * 3), hpB = 9 - Math.floor(tri(t + 3, 11) * 3);
  r(c, "#d9304a", 1, 1, hpA, 2); r(c, "#f2c36b", w - 1 - hpB, 1, hpB, 2);
  r(c, "#4a3a5a", 0, 16, w, 4);
  const beat = Math.floor(t * 2.2) % 6, step = Math.sin(t * 3) * 1.5;
  const ax = 3 + step + (beat === 1 ? 2 : 0), bx = 17 - step - (beat === 4 ? 2 : 0);
  r(c, "#f4f4f4", ax, 8, 3, 7); r(c, "#f1c27d", ax, 5, 3, 3);
  r(c, "#3a5fd9", bx, 8, 3, 7); r(c, "#8a6446", bx, 5, 3, 3);
  if (beat === 1) r(c, "#f1c27d", ax + 3, 9, 4, 1); // a jab
  else r(c, "#f1c27d", ax + 3, 10, 2, 1);
  if (beat === 4) r(c, "#8a6446", bx - 4, 9, 4, 1);
  else r(c, "#8a6446", bx - 2, 10, 2, 1);
  if (beat === 2 || beat === 3) { const fx = 8 + (t * 14) % 8; r(c, "#ff8a3a", fx, 9, 2, 2); r(c, "#ffd23a", fx + 1, 9, 1, 1); } // the fireball
  if (beat === 1 || beat === 4) r(c, "#fff6e0", beat === 1 ? 11 : 13, 7, 2, 2); // a hit spark
};

/** The space shooter: a wave of invaders marches side to side and steps down while the ship slides along the bottom, firing lasers. */
const invaders: Draw = (c, t, w, h) => {
  r(c, "#0b1a10", 0, 0, w, h);
  for (let i = 0; i < 6; i++) r(c, "#1f4a2a", (i * 9 + 3) % w, (i * 7) % 12, 1, 1);
  const sway = Math.round(tri(t, 3.2) * 6), drop = Math.floor(t / 3.2) % 3, frame = Math.floor(t * 2) % 2;
  const dead = Math.floor(t / 1.4) % 6;
  for (let row = 0; row < 2; row++) for (let q = 0; q < 3; q++) {
    if (row * 3 + q === dead) continue;
    const ix = 2 + q * 7 + sway, iy = 2 + row * 5 + drop;
    r(c, row ? "#7fe0a9" : "#ff8ac8", ix, iy, 5, 3); r(c, row ? "#7fe0a9" : "#ff8ac8", ix + 1, iy - 1, 3, 1);
    r(c, "#05030c", ix + 1, iy + 1, 1, 1); r(c, "#05030c", ix + 3, iy + 1, 1, 1);
    r(c, row ? "#7fe0a9" : "#ff8ac8", ix + (frame ? 0 : 1), iy + 3, 1, 1); r(c, row ? "#7fe0a9" : "#ff8ac8", ix + (frame ? 4 : 3), iy + 3, 1, 1);
  }
  const sx = 2 + tri(t, 2.6) * 17;
  r(c, "#fff6e0", sx, 17, 3, 2); r(c, "#fff6e0", sx + 1, 16, 1, 1);
  const shot = (t * 1.2) % 1; // a laser leaving the ship
  if (shot < 0.8) r(c, "#ffe36a", sx + 1, 16 - shot * 16, 1, 3);
  if (shot > 0.78 && shot < 0.9) r(c, "#ffffff", sx - 1 + 2, 3, 3, 1); // it connects
  const eb = (t * 0.9 + 0.4) % 1; r(c, "#ff6a6a", 4 + ((Math.floor(t * 0.9) * 7) % 16), 6 + eb * 10, 1, 2); // an enemy bomb falls
};

/** Top Scores: a trophy gleams over three bars that rise and fall like a live leaderboard. */
const board: Draw = (c, t, w, h) => {
  r(c, "#0b1020", 0, 0, w, h);
  const shine = Math.floor(t * 3) % 8;
  r(c, "#f2c36b", 12, 2, 8, 6); r(c, "#f2c36b", 10, 3, 2, 3); r(c, "#f2c36b", 20, 3, 2, 3); r(c, "#f2c36b", 15, 8, 2, 4); r(c, "#f2c36b", 12, 12, 8, 2);
  if (shine < 4) r(c, "#fff6e0", 13 + shine, 3 + (shine % 2), 1, 1); // a twinkle sweeping across the cup
  [[2, "#d9304a", 0], [12, "#58e1ff", 2.1], [22, "#7fe0a9", 4.2]].forEach(([bx, col, ph]) => {
    const bh = 4 + Math.round(tri(t + (ph as number), 3.6) * 9);
    r(c, col as string, bx as number, h - bh, 8, bh); r(c, "#ffffff55", bx as number, h - bh, 8, 1);
  });
  r(c, "#ffffff", 3 + ((t * 9) % 26), 15, 1, 1); // the ticker dot
};

/** Sportsbook: four rows of odds that tick up and down, flashing green or red when a price moves. */
const sports: Draw = (c, t, w, h) => {
  r(c, "#05030c", 0, 0, w, h);
  for (let row = 0; row < 4; row++) {
    r(c, ["#e8642a", "#fff6e0", "#7a3a1a", "#9fc8f0"][row], 2, 2 + row * 7, 4, 4);
    r(c, "#3a4a5a", 8, 3 + row * 7, 10, 2);
    const tick = Math.floor(t * 2.5 + row * 1.7), dir = (tick * 7 + row * 3) % 3; // 0 steady, 1 up, 2 down
    const flash = Math.floor(t * 10) % 2 === 0 && (t * 2.5 + row * 1.7) % 1 < 0.35;
    const col = dir === 1 ? (flash ? "#b6ffd0" : "#2fbf6a") : dir === 2 ? (flash ? "#ff9a8a" : "#d9304a") : row % 2 ? "#ffe080" : "#7fe0a9";
    r(c, col, 21, 2 + row * 7, 9, 4);
    if (dir === 1) { r(c, "#05030c", 25, 3 + row * 7, 1, 1); r(c, "#05030c", 24, 4 + row * 7, 3, 1); }
    if (dir === 2) { r(c, "#05030c", 24, 3 + row * 7, 3, 1); r(c, "#05030c", 25, 4 + row * 7, 1, 1); }
  }
  r(c, "#7fe0a955", 0, (t * 12) % h, w, 1); // a scan line rolling down the board
};

/** Where each animated screen sits on its cabinet sprite, and how it is drawn. */
export const ATTRACT: { id: string; ox: number; oy: number; w: number; h: number; draw: Draw }[] = [
  { id: "mines", ox: 10, oy: 17, w: 24, h: 20, draw: mines },
  { id: "moon", ox: 10, oy: 17, w: 24, h: 20, draw: moon },
  { id: "penguin", ox: 10, oy: 17, w: 24, h: 20, draw: penguin },
  { id: "fighter", ox: 10, oy: 17, w: 24, h: 20, draw: fighter },
  { id: "deco-d", ox: 10, oy: 17, w: 24, h: 20, draw: invaders },
  { id: "kiosk", ox: 12, oy: 14, w: 32, h: 28, draw: board },
  { id: "sportsbook", ox: 8, oy: 12, w: 32, h: 30, draw: sports },
];
