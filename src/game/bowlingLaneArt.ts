// The lane canvas of the Bowling mini-game, drawn like a classic arcade bowling cabinet: you stand behind the bowler and look down the oiled
// wooden lane (boards foreshortened toward a vanishing point) at the ten pins, with gutters either side, an overhead masking unit showing
// the pin diagram, and the pinsetter hood at the far end. The aim arrow with its spin curve, the ball rolling (curving, or sliding into the
// gutter), pins scattering, the pinsetter sweep and re-rack, the follow camera and the pixel-font STRIKE / SPARE / SPLIT / GUTTER banners
// are all pure functions of time since the throw, so the server's one roll result replays identically every time.
// Sprites (pins, balls, the bowler) are small pixel-art canvases built once and scaled up without smoothing, so they stay crisp.
import { PINS, SPIN_HOOK, type BowlResultMsg } from "../shared/bowling.ts";

export const CW = 280, CH = 460, MID = CW / 2, HALF = 92; // (MID and HALF are the lane maths: sideways positions are (px - MID) / HALF lane units)
export const ROLL_MS = 1300, FALL_MS = 620, PAUSE_MS = 350, SWEEP_MS = 850, RACK_MS = 650, SETDOWN_MS = 300, CALL_MS = 1900;
export type Kind = "strike" | "spare" | "split" | "gutter" | "miss" | null;
export type Anim = { t0: number; res: BowlResultMsg; before: number; reset: boolean };

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const smooth = (p: number) => { const q = clamp(p, 0, 1); return q * q * (3 - 2 * q); };
/** A small stable pseudo-random number for pin `id` (so every replay scatters the same way). */
const hash = (id: number, salt: number) => { const x = Math.sin(id * 127.1 + salt * 311.7) * 43758.5453; return x - Math.floor(x); };

// ------------------------------------------------------------------------------------------------ the perspective
/** Looking down the lane: `d` is how far down it a point is (0 = the foul line, 1 = the head pin) and `lx` is sideways (-1..1 = lane edge to lane edge). */
export const PERSP = { k: 1.2, foulY: 396, horizonY: 18.3, nearHalf: 118, gutter: 1.13, deckDepth: 0.557, pitD: 1.9 };
export const scaleAt = (d: number) => 1 / (1 + PERSP.k * d);
export function project(lx: number, d: number) {
  const s = scaleAt(d);
  return { x: MID + lx * PERSP.nearHalf * s, y: PERSP.horizonY + (PERSP.foulY - PERSP.horizonY) * s, s };
}
/** Where pin lane-coordinate `py` (0 = head pin .. 1.5 = back row) stands, in `d`. */
export const pinDepth = (py: number) => 1 + (py / 1.507) * PERSP.deckDepth;
/** The depth of the arrows on the lane (what the aim is read against). */
export const ARROWS_D = 0.3;
/** Pointer x on the canvas -> aim (-1..1), read against the arrows on the lane. */
export const aimFromX = (px: number) => clamp((px - MID) / (PERSP.nearHalf * scaleAt(ARROWS_D)), -1, 1);

/** When each phase of a throw ends, in ms after the throw. */
export function timeline(a: Pick<Anim, "res" | "reset">) {
  const fallEnd = ROLL_MS + Math.max(0, ...a.res.roll.delays) + FALL_MS;
  const sweepStart = fallEnd + PAUSE_MS, sweepEnd = sweepStart + SWEEP_MS;
  return { fallEnd, sweepStart, sweepEnd, end: sweepEnd + (a.reset ? RACK_MS : SETDOWN_MS) };
}
export const kindOf = (r: BowlResultMsg): Kind => (r.strike ? "strike" : r.spare ? "spare" : r.roll.gutter ? "gutter" : r.split ? "split" : r.roll.count === 0 ? "miss" : null);

/** Sideways position (canvas px around MID, see HALF) of the ball at fraction `q` of the way down: it leaves your hand on the aim line
 *  (offset by the spin you put on it), runs straight at the aim point, and the spin hooks it over in the last stretch to where it ends up. */
export function ballX(q: number, aim: number, spin: number, endX: number) {
  const start = MID + (aim * 0.5 - spin * 0.22) * HALF, aimed = MID + aim * HALF;
  return start + (aimed - start) * q + (endX - aimed) * q * q * q;
}
export const previewEnd = (aim: number, spin: number) => MID + (aim + spin * SPIN_HOOK) * HALF;
const lane = (px: number) => (px - MID) / HALF; // canvas-px lane maths -> lane units

// ------------------------------------------------------------------------------------------------ pixel-art sprites
type Spr = HTMLCanvasElement;
const mk = (w: number, h: number): Spr => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
const px = (c: CanvasRenderingContext2D, col: string, x: number, y: number, w = 1, h = 1) => { c.fillStyle = col; c.fillRect(x, y, w, h); };

/** A ten-pin: head, neck with two red stripes, wide belly and a flat base, shaded from a light on the left (20 x 40 px). */
function pinSprite(): Spr {
  const s = mk(20, 40), c = s.getContext("2d")!;
  const hw = [2, 3, 4, 4, 5, 5, 5, 5, 4, 4, 3, 3, 3, 3, 3, 3, 4, 4, 5, 6, 7, 7, 8, 8, 8, 8, 8, 8, 8, 8, 7, 7, 7, 6, 6, 6, 5, 5, 5, 5];
  for (let y = 0; y < 40; y++) {
    const w = hw[y], red = (y >= 11 && y <= 12) || y === 15;
    for (let x = 10 - w; x < 10 + w; x++) {
      const u = (x - 10 + 0.5) / w, edge = x === 10 - w || x === 10 + w - 1 || y === 0 || y === 39;
      const pal = red ? ["#ff7a8c", "#e8304c", "#b01e36", "#7a1224"] : ["#ffffff", "#eef0fa", "#c6cae0", "#8f96b8"];
      px(c, edge ? "#1a1426" : u < -0.5 ? pal[0] : u < 0.15 ? pal[1] : u < 0.6 ? pal[2] : pal[3], x, y);
    }
  }
  px(c, "#ffffff", 7, 3, 2, 2); // a glint on the head
  return s;
}

/** A bowling ball rotated to `frame` (of 8): a 3-D shaded sphere with a swirl band and three finger holes that turn with the roll (24 px). */
function ballSprite(frame: number): Spr {
  const s = mk(24, 24), c = s.getContext("2d")!, R = 11, ang = (frame / 8) * Math.PI * 2, ca = Math.cos(ang), sa = Math.sin(ang);
  const pal = ["#0e2a6a", "#1c4ab0", "#2f6fd9", "#5a96f0", "#a8ccff"];
  for (let y = -R; y < R; y++) for (let x = -R; x < R; x++) {
    const nx = (x + 0.5) / R, ny = (y + 0.5) / R, r2 = nx * nx + ny * ny;
    if (r2 > 1) continue;
    const nz = Math.sqrt(1 - r2), lit = clamp(-0.5 * nx - 0.55 * ny + 0.65 * nz, 0, 1);
    // spin the sphere around its sideways axis: the swirl band and holes ride on the rotated normal
    const ry = ny * ca - nz * sa, rz = ny * sa + nz * ca;
    const swirl = Math.abs(ry - 0.15 * nx) < 0.1 && rz > -0.2;
    px(c, r2 > 0.86 ? "#06143a" : swirl ? "#9fc4ff" : pal[Math.min(4, Math.floor(lit * 4.2))], 12 + x, 12 + y);
  }
  const hole = (hx: number, hy: number, hz: number) => { const y2 = hy * ca + hz * sa, z2 = -hy * sa + hz * ca; if (z2 > 0.15) px(c, "#04040c", Math.round(12 + hx * R * 0.9), Math.round(12 + y2 * R * 0.9), 2, 2); };
  hole(-0.22, -0.55, 0.8); hole(0.1, -0.62, 0.78); hole(-0.04, -0.3, 0.95);
  px(c, "#ffffff", 7, 6, 2, 2);
  return s;
}

type Pose = "stance" | "back" | "release" | "follow";
/** The bowler seen from behind (32 x 48 px): jeans, a red shirt, dark hair and white shoes, with four arm poses. */
function bowlerSprite(pose: Pose): Spr {
  const s = mk(32, 48), c = s.getContext("2d")!;
  const dy = pose === "release" ? 3 : pose === "back" ? 1 : 0; // knees bend through the delivery
  c.save(); c.translate(0, dy);
  c.fillStyle = "#0000004a"; c.fillRect(7, 45 - dy, 18, 3);
  for (const lx of [10, 17]) { px(c, "#0a0716", lx - 1, 28, 7, 17 - dy); px(c, "#2a3f7a", lx, 29, 5, 15 - dy); px(c, "#3d5aa8", lx, 29, 2, 15 - dy); px(c, "#f4f4fa", lx - 1, 43 - dy, 7, 3); px(c, "#0a0716", lx - 1, 46 - dy, 7, 1); }
  px(c, "#0a0716", 8, 14, 17, 17); px(c, "#d9304a", 9, 15, 15, 15); px(c, "#ff6a7e", 9, 15, 4, 15); px(c, "#a01c34", 20, 15, 4, 15); px(c, "#ffffff", 12, 18, 9, 1); // shirt with a collar stripe
  px(c, "#0a0716", 11, 3, 11, 12); px(c, "#d9a066", 12, 9, 9, 6); px(c, "#2a1810", 11, 2, 11, 9); px(c, "#4a2e1c", 12, 3, 4, 5); // head: hair covers the back
  px(c, "#e8b27a", 10, 8, 1, 3); px(c, "#e8b27a", 22, 8, 1, 3); // ears
  const arm = (x: number, y: number, w: number, h: number) => { px(c, "#0a0716", x - 1, y - 1, w + 2, h + 2); px(c, "#d9304a", x, y, w, h); };
  const fist = (x: number, y: number) => { px(c, "#0a0716", x - 1, y - 1, 6, 6); px(c, "#e8b27a", x, y, 4, 4); };
  if (pose === "stance") { arm(5, 16, 3, 11); arm(24, 16, 3, 11); fist(4, 26); fist(24, 26); px(c, "#2f6fd9", 11, 25, 10, 6); px(c, "#8ac0ff", 12, 26, 3, 2); } // both hands cradle the ball at the chest
  else if (pose === "back") { arm(5, 17, 3, 10); fist(4, 26); arm(25, 16, 3, 8); arm(27, 22, 3, 8); fist(27, 29); px(c, "#0a0716", 25, 31, 10, 9); px(c, "#2f6fd9", 26, 32, 8, 7); } // the swinging arm goes back, the ball behind
  else if (pose === "release") { arm(5, 18, 3, 9); fist(4, 26); arm(25, 12, 3, 8); arm(24, 8, 3, 6); fist(22, 4); } // follows through, up and forward
  else { arm(3, 10, 3, 9); fist(2, 6); arm(25, 8, 3, 10); fist(24, 4); } // arms up after the throw
  c.restore();
  return s;
}

type Sprites = { pin: Spr; balls: Spr[]; bowler: Record<Pose, Spr> };
let SP: Sprites | null = null;
const sprites = (): Sprites => (SP ??= { pin: pinSprite(), balls: Array.from({ length: 8 }, (_, i) => ballSprite(i)), bowler: { stance: bowlerSprite("stance"), back: bowlerSprite("back"), release: bowlerSprite("release"), follow: bowlerSprite("follow") } });

/** Draw a sprite with its bottom-centre at (x, y), `scale` times its pixel size (no smoothing), optionally rotated about that point. */
function put(c: CanvasRenderingContext2D, spr: Spr, x: number, y: number, scale: number, rot = 0, alpha = 1, lift = 0) {
  c.save(); c.imageSmoothingEnabled = false; c.globalAlpha = alpha;
  c.translate(Math.round(x), Math.round(y - lift)); if (rot) c.rotate(rot);
  c.drawImage(spr, Math.round(-spr.width * scale / 2), Math.round(-spr.height * scale), Math.round(spr.width * scale), Math.round(spr.height * scale));
  c.restore();
}

// ------------------------------------------------------------------------------------------------ the pixel-font banners
const GLYPH: Record<string, string[]> = {
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."], T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"], I: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
  K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"], E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."], A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"], G: [".####", "#....", "#....", "#.###", "#...#", "#...#", ".###."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."], M: ["#...#", "##.##", "#.#.#", "#...#", "#...#", "#...#", "#...#"],
  "!": ["..#..", "..#..", "..#..", "..#..", "..#..", ".....", "..#.."],
};
const BANNER: Record<Exclude<Kind, null>, { text: string; top: string; mid: string; low: string; glow: string; bulbs: [string, string] }> = {
  strike: { text: "STRIKE!", top: "#fff6a0", mid: "#ffd23a", low: "#ff8a00", glow: "#ff5a00", bulbs: ["#ffd23a", "#ff5fa8"] },
  spare: { text: "SPARE!", top: "#d8ffe0", mid: "#7cff9a", low: "#1fa84a", glow: "#1fa84a", bulbs: ["#7cff9a", "#58e1ff"] },
  split: { text: "SPLIT!", top: "#ffe0b0", mid: "#ff9a3a", low: "#d9304a", glow: "#d9304a", bulbs: ["#ff9a3a", "#ffd23a"] },
  gutter: { text: "GUTTER!", top: "#e0e4f0", mid: "#aab0c0", low: "#5a6078", glow: "#4a4f66", bulbs: ["#6a7090", "#3a3f56"] },
  miss: { text: "MISS", top: "#e0e4f0", mid: "#aab0c0", low: "#5a6078", glow: "#4a4f66", bulbs: ["#6a7090", "#3a3f56"] },
};
function pixelText(c: CanvasRenderingContext2D, text: string, cx: number, cy: number, sc: number, pal: { top: string; mid: string; low: string }) {
  const w = text.length * 6 * sc - sc, x0 = Math.round(cx - w / 2), y0 = Math.round(cy - (7 * sc) / 2);
  const each = (fn: (gx: number, gy: number, row: number) => void) => text.split("").forEach((ch, i) => (GLYPH[ch] ?? GLYPH.I).forEach((line, row) => line.split("").forEach((on, col) => { if (on === "#") fn(x0 + (i * 6 + col) * sc, y0 + row * sc, row); })));
  c.fillStyle = "#0a0716";
  each((gx, gy) => { for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) c.fillRect(gx + dx * sc * 0.6, gy + dy * sc * 0.6, sc, sc); });
  each((gx, gy, row) => { c.fillStyle = row < 2 ? pal.top : row < 5 ? pal.mid : pal.low; c.fillRect(gx, gy, sc, sc); });
}

// ------------------------------------------------------------------------------------------------ camera
type Cam = { s: number; fx: number; fy: number; shake: number };
function camera(t: number, a: Anim | null): Cam {
  if (!a) return { s: 1, fx: MID, fy: CH / 2, shake: 0 };
  const tl = timeline(a), big = a.res.strike ? 1.7 : 1.55, headY = project(0, 1).y;
  const endFx = MID + (project(clamp(a.res.roll.x, -1.2, 1.2), 1).x - MID) * 0.35; // where the camera settles: a fixed point, so no phase ever jumps
  if (t < ROLL_MS) { const q = smooth(t / ROLL_MS); return { s: 1 + (big - 1) * q * 0.9, fx: MID + (endFx - MID) * q, fy: 300 - (300 - headY) * q, shake: 0 }; }
  const impact = clamp(1 - (t - ROLL_MS) / 500, 0, 1);
  if (t < tl.fallEnd + 200) return { s: 1 + (big - 1) * 0.9, fx: endFx, fy: headY, shake: (a.res.strike ? 7 : 3.5) * impact };
  const back = smooth((t - tl.fallEnd - 200) / (SWEEP_MS * 0.8));
  return { s: 1 + (big - 1) * 0.9 * (1 - back), fx: endFx + (MID - endFx) * back, fy: headY + (CH / 2 - headY) * back, shake: 0 };
}

// ------------------------------------------------------------------------------------------------ the scene
const laneQuad = (c: CanvasRenderingContext2D, x0: number, x1: number, d0: number, d1: number) => {
  const a = project(x0, d0), b = project(x1, d0), cc = project(x1, d1), d = project(x0, d1);
  c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.lineTo(cc.x, cc.y); c.lineTo(d.x, d.y); c.closePath();
};

function drawRoom(c: CanvasRenderingContext2D, now: number, shown: number) {
  const P = PERSP, far = project(0, P.pitD).y;
  // the far wall, the carpeted sides and the approach floor
  const g = c.createLinearGradient(0, 0, 0, CH); g.addColorStop(0, "#1a1236"); g.addColorStop(0.35, "#120d26"); g.addColorStop(1, "#0a0716"); c.fillStyle = g; c.fillRect(-CW, -CH, CW * 3, CH * 3);
  c.fillStyle = "#1c1238";
  c.beginPath(); c.moveTo(0, P.horizonY + 40); c.lineTo(project(-P.gutter - 0.3, P.pitD).x, far); c.lineTo(project(-P.gutter - 0.3, 0).x, P.foulY); c.lineTo(0, P.foulY + 70); c.closePath(); c.fill();
  c.beginPath(); c.moveTo(CW, P.horizonY + 40); c.lineTo(project(P.gutter + 0.3, P.pitD).x, far); c.lineTo(project(P.gutter + 0.3, 0).x, P.foulY); c.lineTo(CW, P.foulY + 70); c.closePath(); c.fill();
  // neon strips along the side walls running to the vanishing point
  for (const sgn of [-1, 1]) for (let i = 0; i < 6; i++) { const d = i * 0.32 + ((now / 900) % 0.32), p = project(sgn * (P.gutter + 0.22), d), q = project(sgn * (P.gutter + 0.22), d + 0.12); c.strokeStyle = i % 2 ? "#58e1ff" : "#ff5fa8"; c.globalAlpha = 0.6 * q.s + 0.15; c.lineWidth = 2 * p.s + 0.6; c.beginPath(); c.moveTo(p.x, p.y - 6 * p.s); c.lineTo(q.x, q.y - 6 * q.s); c.stroke(); c.globalAlpha = 1; }
  c.fillStyle = "#3a2410"; c.fillRect(0, P.foulY + 2, CW, CH - P.foulY); // the approach: polished wood
  for (let y = P.foulY + 6; y < CH; y += 9) { c.fillStyle = (y / 9) % 2 ? "#4a2e16" : "#3f2812"; c.fillRect(0, y, CW, 4); }

  // the overhead masking unit: a big scoring display showing the pin diagram, with a marquee of chasing bulbs
  const mu = { x: 26, y: 6, w: CW - 52, h: 70 };
  c.fillStyle = "#0a0716"; c.fillRect(mu.x - 4, mu.y - 4, mu.w + 8, mu.h + 8);
  c.fillStyle = "#2a1a4a"; c.fillRect(mu.x, mu.y, mu.w, mu.h);
  c.fillStyle = "#05030c"; c.fillRect(mu.x + 6, mu.y + 14, mu.w - 12, mu.h - 20);
  for (let i = 0; i < 22; i++) { c.fillStyle = (i + Math.floor(now / 160)) % 3 ? "#5a3a82" : "#ffd23a"; c.fillRect(mu.x + 4 + i * ((mu.w - 12) / 21), mu.y + 3, 4, 4); }
  c.font = "10px VT323, monospace"; c.textAlign = "left"; c.fillStyle = "#58e1ff"; c.fillText("PIXEL BOWL", mu.x + 8, mu.y + 22);
  for (const p of PINS) { // the pin diagram: lit = standing
    const ux = MID + p.x * 22, uy = mu.y + 28 + p.y * 13, on = (shown & (1 << p.id)) !== 0;
    c.fillStyle = on ? "#0a0716" : "#1a1030"; c.fillRect(ux - 4, uy - 1, 9, 10); c.fillStyle = on ? "#fff6e0" : "#2c2046"; c.fillRect(ux - 3, uy, 7, 8);
    if (on) { c.fillStyle = "#d9304a"; c.fillRect(ux - 3, uy + 3, 7, 1); }
  }
  c.fillStyle = "#3a2a5a"; c.fillRect(mu.x + 8, mu.y + mu.h - 4, 14, 4); c.fillRect(mu.x + mu.w - 22, mu.y + mu.h - 4, 14, 4); // its hanging brackets
  // the pinsetter hood over the far end of the lane
  const hoodY = P.horizonY + 98;
  c.fillStyle = "#0a0716"; c.fillRect(project(-1.25, 1.55).x, hoodY - 6, project(1.25, 1.55).x - project(-1.25, 1.55).x, 30);
  c.fillStyle = "#33344a"; c.fillRect(project(-1.2, 1.55).x, hoodY - 4, project(1.2, 1.55).x - project(-1.2, 1.55).x, 26);
  c.fillStyle = "#4a4c66"; c.fillRect(project(-1.2, 1.55).x, hoodY - 4, project(1.2, 1.55).x - project(-1.2, 1.55).x, 4);
  c.fillStyle = "#05030c"; c.fillRect(project(-1.05, 1.55).x, hoodY + 14, project(1.05, 1.55).x - project(-1.05, 1.55).x, 6); // the dark slot the pins are lifted into
}

function drawLaneSurface(c: CanvasRenderingContext2D, now: number) {
  const P = PERSP;
  // gutters, then the boards (planks foreshortened toward the pins)
  c.fillStyle = "#15151f"; laneQuad(c, -P.gutter, P.gutter, 0, P.pitD); c.fill();
  c.fillStyle = "#2a2a3a"; laneQuad(c, -P.gutter, -1, 0, P.pitD); c.fill(); laneQuad(c, 1, P.gutter, 0, P.pitD); c.fill();
  c.fillStyle = "#0a0a14"; laneQuad(c, -1.08, -1.02, 0, P.pitD); c.fill(); laneQuad(c, 1.02, 1.08, 0, P.pitD); c.fill();
  const cols = ["#e6b46a", "#dcab60", "#d2a158", "#e0b066"];
  for (let i = 0; i < 13; i++) { c.fillStyle = cols[i % 4]; laneQuad(c, -1 + (i * 2) / 13, -1 + ((i + 1) * 2) / 13, 0, 1.0 + P.deckDepth + 0.02); c.fill(); }
  // lengthwise shading: darker toward the pin deck (the oil carries the light), with a moving sheen
  const top = project(0, 1.6).y, bot = P.foulY, gl = c.createLinearGradient(0, top, 0, bot); gl.addColorStop(0, "rgba(40,20,0,0.55)"); gl.addColorStop(0.6, "rgba(40,20,0,0.12)"); gl.addColorStop(1, "rgba(255,240,200,0.16)");
  c.fillStyle = gl; laneQuad(c, -1, 1, 0, 1.6); c.fill();
  const sh = (now / 2400) % 1.2; c.fillStyle = "rgba(255,255,255,0.1)"; laneQuad(c, -0.34, 0.12, Math.max(0, sh - 0.2), Math.min(1.6, sh)); c.fill();
  // board seams, the arrows (darts) and the dots, the foul line
  c.strokeStyle = "rgba(90,50,10,0.35)"; c.lineWidth = 1;
  for (let i = 1; i < 13; i++) { const a = project(-1 + (i * 2) / 13, 0), b = project(-1 + (i * 2) / 13, 1.6); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); }
  c.fillStyle = "#7a4a22";
  for (let k = 0; k < 7; k++) { const lx = -0.7 + k * 0.233, d = ARROWS_D + 0.1 - Math.abs(k - 3) * 0.055, p = project(lx, d), q = project(lx, d + 0.06), w = 5 * p.s * 2.4; c.beginPath(); c.moveTo(p.x, q.y); c.lineTo(p.x - w, p.y); c.lineTo(p.x + w, p.y); c.closePath(); c.fill(); }
  for (const lx of [-0.55, -0.1, 0.35]) { const p = project(lx, 0.07); c.fillRect(p.x - 1, p.y - 1, 3, 2); }
  const fl = project(-1, 0), fr = project(1, 0); c.fillStyle = "#d9304a"; c.fillRect(fl.x, fl.y - 1, fr.x - fl.x, 4);
  c.fillStyle = "#0a0716"; laneQuad(c, -P.gutter, P.gutter, 1.62, P.pitD); c.fill(); // the pit behind the pin deck
}

function ballScreen(a: Anim, t: number) {
  const q = clamp(t / ROLL_MS, 0, 1), gutter = a.res.roll.gutter, end = clamp(a.res.roll.x, -1.2, 1.2);
  let lx = lane(ballX(q, a.res.aim, a.res.spin ?? 0, MID + end * HALF));
  let d = -0.02 + q * 1.04 * (1 - (1 - q) * 0.12), inGutter = false, dip = 0;
  if (gutter) { const edge = Math.sign(lx) * 1.0, over = Math.abs(lx) - 0.93; if (over > 0) { inGutter = true; lx = Math.sign(lx) * (0.93 + Math.min(0.14, over * 1.6)); dip = clamp(over * 3, 0, 1); } void edge; }
  if (t > ROLL_MS) d = 1.04 + (t - ROLL_MS) / 1000 * 0.9; // after the impact it runs on into the pit
  return { lx, d, inGutter, dip };
}

/** Draw the whole lane. `now` and `a.t0` are performance.now() times; `mask` is the standing pins when no throw is playing. */
export function drawLane(c: CanvasRenderingContext2D, now: number, a: Anim | null, mask: number, aim: number, spin: number, aiming: boolean, callout: { kind: Kind; t0: number } | null) {
  c.clearRect(0, 0, CW, CH);
  const SPR = sprites();
  const t = a ? now - a.t0 : 0, tl = a ? timeline(a) : null;
  const shown = a ? (t < tl!.fallEnd ? a.before : a.res.standing) : mask;
  const ball = a && t < ROLL_MS + 900 ? ballScreen(a, t) : null;
  const bp = ball ? project(ball.lx, ball.d) : null;
  const cam = camera(t, a);
  const jx = cam.shake ? Math.sin(now / 17) * cam.shake * 0.5 : 0, jy = cam.shake ? Math.cos(now / 23) * cam.shake * 0.5 : 0; // (a smooth tremble, not random jumps)
  const hw = CW / 2 / cam.s, hh = CH / 2 / cam.s, fx = clamp(cam.fx, hw, CW - hw), fy = clamp(cam.fy, hh, CH - hh);
  c.save();
  c.translate(CW / 2 + jx, CH / 2 + jy); c.scale(cam.s, cam.s); c.translate(-fx, -fy);
  drawRoom(c, now, shown);
  drawLaneSurface(c, now);

  // the aim arrow with its spin curve, painted on the lane (only while you can still throw)
  const end0 = previewEnd(aim, spin);
  if (!a && aiming) {
    c.save(); c.strokeStyle = "#58e1ff"; c.fillStyle = "#58e1ff"; c.setLineDash([7, 5]);
    c.beginPath();
    for (let i = 0; i <= 28; i++) { const q = i / 28, p = project(lane(ballX(q, aim, spin, end0)), q * 1.0); c.lineWidth = Math.max(1.5, 3.2 * p.s * 2); if (i) c.lineTo(p.x, p.y); else c.moveTo(p.x, p.y); }
    c.lineWidth = 2.5; c.stroke(); c.setLineDash([]);
    const pe = project(lane(ballX(1, aim, spin, end0)), 1.0), pb = project(lane(ballX(0.92, aim, spin, end0)), 0.92), ang = Math.atan2(pe.y - pb.y, pe.x - pb.x), sz = 9 * pe.s * 2.2;
    c.translate(pe.x, pe.y); c.rotate(ang); c.beginPath(); c.moveTo(sz, 0); c.lineTo(-sz * 0.7, -sz * 0.75); c.lineTo(-sz * 0.7, sz * 0.75); c.closePath(); c.fill(); // the arrowhead at the pins
    c.restore();
  }

  // the pins, back to front, each standing on a small shadow
  const sweepP = tl && t > tl.sweepStart ? clamp((t - tl.sweepStart) / SWEEP_MS, 0, 1) : 0;
  const barD = 1.0 + sweepP * (PERSP.pitD - 1.0); // the pinsetter's sweep bar travels from the front of the deck back into the pit
  type Draw = { d: number; fn: () => void };
  const todo: Draw[] = [];
  for (const p of PINS) {
    const dd = pinDepth(p.y), pj = project(p.x, dd), size = pj.s * 1.55, bit = 1 << p.id;
    const shadow = (alpha: number, ox = 0, oy = 0) => { c.fillStyle = `rgba(0,0,0,${0.32 * alpha})`; c.beginPath(); c.ellipse(pj.x + ox, pj.y + 1 + oy, 9 * size, 3.2 * size, 0, 0, 7); c.fill(); };
    if (!a) { if (mask & bit) todo.push({ d: dd, fn: () => { shadow(1); put(c, SPR.pin, pj.x, pj.y, size); } }); continue; }
    const k = a.res.roll.knocked.indexOf(p.id), wasUp = (a.before & bit) !== 0;
    if (!wasUp) { // already down before this ball: gone, but a fresh rack lowers it back in
      if (a.reset && t > tl!.sweepEnd) { const q = smooth((t - tl!.sweepEnd) / RACK_MS); todo.push({ d: dd, fn: () => { shadow(q); put(c, SPR.pin, pj.x, pj.y, size, 0, q, (1 - q) * 70 * pj.s * 2); } }); }
      continue;
    }
    if (k < 0) { // stays standing: rattles on impact, lifted by the pinsetter during the sweep, then set down (or swapped for a fresh rack)
      let lift = 0, alpha = 1;
      if (t > tl!.sweepStart) { const up = smooth((t - tl!.sweepStart) / 220), dn = smooth((t - tl!.sweepEnd) / SETDOWN_MS); lift = 26 * pj.s * 2 * up * (1 - dn); }
      if (a.reset && t > tl!.sweepEnd) { const q = smooth((t - tl!.sweepEnd) / RACK_MS); lift = (1 - q) * 70 * pj.s * 2; alpha = 0.4 + 0.6 * q; }
      const wob = t > ROLL_MS && t < ROLL_MS + 650 ? Math.sin(t / 22 + p.id) * 0.1 * (1 - (t - ROLL_MS) / 650) : 0;
      todo.push({ d: dd, fn: () => { shadow(alpha * (lift ? 0.6 : 1)); put(c, SPR.pin, pj.x, pj.y, size, wob, alpha, lift); } });
      continue;
    }
    // knocked down: tumbles up and away (a flying arc), skids, lies on its side, then the sweep bar pushes it into the pit
    const u = clamp((t - ROLL_MS - a.res.roll.delays[k]) / FALL_MS, 0, 1);
    if (u <= 0) { todo.push({ d: dd, fn: () => { shadow(1); put(c, SPR.pin, pj.x, pj.y, size); } }); continue; }
    const side = p.x + (hash(p.id, 1) - 0.5) * 0.9 - (bp ? lane(bp.x) : 0) * 0.3, dir = side >= 0 ? 1 : -1;
    const ease = 1 - (1 - u) * (1 - u) * (1 - u), arc = Math.sin(u * Math.PI) * (26 + hash(p.id, 3) * 30);
    const dLx = dir * ease * (0.25 + Math.abs(side) * 0.35 + hash(p.id, 2) * 0.25), dD = ease * (0.08 + hash(p.id, 5) * 0.16);
    let tj = project(clamp(p.x + dLx, -1.2, 1.2), dd + dD);
    let alpha = 1, pd = dd + dD;
    if (t > tl!.sweepStart && pd < barD + 0.04) { pd = barD + 0.04; tj = project(clamp(p.x + dLx, -1.2, 1.2), pd); if (pd > PERSP.pitD - 0.1) alpha = clamp((PERSP.pitD - pd) / 0.1 + 0.2, 0, 1); }
    const ang = dir * ease * (2.0 + hash(p.id, 4) * 3.4), flying = u < 0.7;
    todo.push({ d: pd, fn: () => {
      c.fillStyle = `rgba(0,0,0,${0.3 * alpha})`; c.beginPath(); c.ellipse(tj.x, tj.y + 1, 9 * size, 3 * size, 0, 0, 7); c.fill();
      put(c, SPR.pin, tj.x, tj.y, size, ang, alpha, flying ? arc * tj.s * 2 : 0);
      if (u < 0.4) { c.fillStyle = `rgba(255,255,255,${0.7 - u * 1.6})`; c.fillRect(tj.x - 2, tj.y - 12 * size, 4, 4); } // an impact puff
    } });
  }
  todo.sort((x, y) => y.d - x.d).forEach((q) => q.fn());

  // the pinsetter's sweep bar (a rake that drops in front of the deck and drives the fallen pins into the pit)
  if (tl && t > tl.sweepStart && t < tl.sweepEnd + 140) {
    const l = project(-1.08, barD), r = project(1.08, barD);
    c.fillStyle = "#0a0716"; c.fillRect(l.x, l.y - 9 * l.s * 2, r.x - l.x, 9 * l.s * 2 + 3);
    c.fillStyle = "#6b7280"; c.fillRect(l.x, l.y - 8 * l.s * 2, r.x - l.x, 7 * l.s * 2); c.fillStyle = "#cbd5e1"; c.fillRect(l.x, l.y - 8 * l.s * 2, r.x - l.x, 2);
    for (let i = 0; i < 9; i++) { c.fillStyle = "#3a3f4d"; c.fillRect(l.x + 4 + (i * (r.x - l.x - 8)) / 8, l.y - 1, 2, 3); } // the rake's teeth
  }

  // the ball: shaded sprite that shrinks with distance, its holes turning as it rolls, dipping into the gutter on a bad throw
  if (a && bp && ball) {
    const gone = ball.d > PERSP.pitD - 0.05, size = bp.s * 2.5 * (1 - ball.dip * 0.12);
    if (!gone) {
      c.fillStyle = "rgba(0,0,0,0.34)"; c.beginPath(); c.ellipse(bp.x + 2, bp.y + 1, 11 * size, 3.6 * size, 0, 0, 7); c.fill();
      put(c, SPR.balls[(((Math.floor(t / 55) % 8) + 8) % 8)], bp.x, bp.y + 12 * size * 0.5 + (ball.inGutter ? 3 * size : 0), size, 0, 1, 0);
    }
  }

  // the bowler, seen from behind at the foul line: stance, back swing, release, follow through
  {
    const startLx = aim * 0.5 - spin * 0.22, fl = project(startLx, 0), bowlerX = fl.x, baseY = CH - 6;
    let pose: Pose = "stance", off = 0;
    if (a) { pose = t < 140 ? "back" : t < 420 ? "release" : "follow"; off = t < 140 ? -2 : t < 420 ? 4 : 0; }
    put(c, SPR.bowler[pose], bowlerX, baseY + off, 2.1);
  }
  c.restore();

  // the animated pixel banner (screen space): pops in on stepped sizes, holds with chasing bulbs, drops away; strikes and spares throw confetti
  if (callout?.kind) {
    const ct = now - callout.t0;
    if (ct > 0 && ct < CALL_MS) {
      const b = BANNER[callout.kind], steps = [0.4, 0.75, 1.2, 1.1, 1], pop = ct < 300 ? steps[Math.min(4, Math.floor(ct / 60))] : 1;
      const fade = ct > CALL_MS - 350 ? (CALL_MS - ct) / 350 : 1, fall = callout.kind === "gutter" || callout.kind === "miss" ? Math.floor(Math.max(0, ct - 700) / 40) * 2 : 0;
      if (callout.kind === "strike" && ct < 360) { c.fillStyle = `rgba(255,214,90,${0.5 * (1 - ct / 360)})`; c.fillRect(0, 0, CW, CH); }
      if (callout.kind === "strike" || callout.kind === "spare") {
        for (let i = 0; i < 40; i++) {
          const a0 = i * 2.399, sp = 60 + hash(i, 5) * 120, life = ct / 1000, x = CW / 2 + Math.cos(a0) * sp * life, y = 150 + Math.sin(a0) * sp * life + 150 * life * life;
          c.fillStyle = ["#ffd23a", "#ff5fa8", "#58e1ff", "#7cff9a", "#ffffff"][i % 5]; c.globalAlpha = fade; c.fillRect(Math.round(x), Math.round(y), 5, 5);
        }
        c.globalAlpha = 1;
      }
      c.save(); c.globalAlpha = fade; c.translate(CW / 2, 150 + fall); c.scale(pop, pop);
      if (callout.kind === "gutter") c.rotate(Math.floor(Math.sin(ct / 90) * 3) * 0.02);
      const sc = callout.kind === "miss" ? 7 : b.text.length > 6 ? 5 : 6, w = b.text.length * 6 * sc + 26, h = 7 * sc + 28;
      c.fillStyle = "#0a0716"; c.fillRect(-w / 2 - 6, -h / 2 - 6, w + 12, h + 12);
      c.fillStyle = "#1a1030"; c.fillRect(-w / 2, -h / 2, w, h); c.fillStyle = b.glow; c.globalAlpha = fade * 0.25; c.fillRect(-w / 2, -h / 2, w, h); c.globalAlpha = fade;
      for (let i = 0; i < 16; i++) { // chasing marquee bulbs round the frame
        const on = (i + Math.floor(ct / 110)) % 2 === 0, bx = -w / 2 + 6 + (i / 15) * (w - 12);
        c.fillStyle = on ? b.bulbs[0] : b.bulbs[1]; c.fillRect(Math.round(bx), Math.round(-h / 2 - 3), 5, 5); c.fillRect(Math.round(bx), Math.round(h / 2 - 2), 5, 5);
      }
      pixelText(c, b.text, 0, 0, sc, b);
      if (callout.kind === "strike" || callout.kind === "spare") for (let i = 0; i < 6; i++) { const on = (Math.floor(ct / 90) + i) % 6 === 0; if (on) { const sx = -w / 2 + 14 + hash(i, 9) * (w - 28), sy = -h / 2 + 12 + hash(i, 8) * (h - 24); c.fillStyle = "#ffffff"; c.fillRect(Math.round(sx) - 1, Math.round(sy) - 5, 3, 11); c.fillRect(Math.round(sx) - 5, Math.round(sy) - 1, 11, 3); } } // twinkling stars
      c.restore();
    }
  }
}
