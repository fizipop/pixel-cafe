// Pixel art for the pets, drawn in code (no image files). Each pet is a 56x42 sprite facing right, in six poses:
//   0 idle   1 idle (breathing, a tail flick, a blink)   2 / 3 walking (diagonal legs, wings beating)   4 sitting   5 sitting (tail wag)
// Shapes (shaded ellipses and polygons) are rasterised into a pixel grid, light from the top-left: highlights up there, a darker
// underside, and a one-pixel dark outline traced around the whole silhouette at the end. Every animal has its own anatomy:
// pointed or floppy ears, curled, ringed or feathered tails, gills, wings, horns and spines, glowing accents on the exotic ones.
import type { PetDef } from "../shared/pets.ts";

/** The sprite is 56 wide: the drawers work in a 40-wide space and are shifted 8px in, leaving room for tail tips, flames and sparkles. */
export const PET_W = 56, PET_H = 42;
const PAD_X = 8;
/** Where the ground sits in the sprite (a fraction of its height), so a pet stands exactly on the spot it is placed at. */
export const PET_ORIGIN_Y = 38 / 42;
export const PET_POSES = 6;
export type PetPose = 0 | 1 | 2 | 3 | 4 | 5;
const OUT = "#120a1c";
const G = 37; // the ground line (feet stand on y = 37)

// ---- colours
const rgb = (hex: string): [number, number, number] => { const h = hex.replace("#", ""); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; };
const toHex = (c: number[]) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;
export const lighten = (hex: string, k: number) => toHex(rgb(hex).map((v) => v + (255 - v) * k));
export const darken = (hex: string, k: number) => toHex(rgb(hex).map((v) => v * (1 - k)));

/** A pixel grid you draw shapes into. */
class Pix {
  cells: (string | null)[] = new Array(PET_W * PET_H).fill(null);
  /** Where the head is (each pet's drawer sets it), so evolution accessories (a scarf, a crown) sit in the right place. */
  head = { x: 28, y: 20, r: 6 };
  set(x: number, y: number, col: string) { x = Math.round(x) + PAD_X; y = Math.round(y); if (x >= 0 && y >= 0 && x < PET_W && y < PET_H) this.cells[y * PET_W + x] = col; }
  get(x: number, y: number) { x += PAD_X; return x >= 0 && y >= 0 && x < PET_W && y < PET_H ? this.cells[y * PET_W + x] : null; }
  /** A shaded ellipse: base colour in the middle, a highlight toward the top-left, a shadow toward the bottom-right. */
  ell(cx: number, cy: number, rx: number, ry: number, col: string, shade = true) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const nx = (x - cx) / rx, ny = (y - cy) / ry;
      if (nx * nx + ny * ny > 1) continue;
      const l = -(nx * 0.55 + ny * 0.85);
      this.set(x, y, !shade ? col : l > 0.5 ? lighten(col, 0.28) : l < -0.45 ? darken(col, 0.3) : col);
    }
  }
  rect(x: number, y: number, w: number, h: number, col: string, shade = false) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, shade && j === h - 1 ? darken(col, 0.25) : shade && j === 0 ? lighten(col, 0.2) : col);
  }
  poly(pts: [number, number][], col: string, shade = true) {
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) for (let x = Math.floor(Math.min(...xs)); x <= Math.ceil(Math.max(...xs)); x++) {
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if (yi > y !== yj > y && x + 0.5 < ((xj - xi) * (y + 0.5 - yi)) / (yj - yi) + xi) inside = !inside; }
      if (inside) this.set(x, y, shade && y > Math.min(...ys) + (Math.max(...ys) - Math.min(...ys)) * 0.65 ? darken(col, 0.22) : col);
    }
  }
  /** A thick curved stroke: discs along a path. */
  path(pts: [number, number][], r: number, col: string, tip?: string) {
    pts.forEach(([x, y], i) => this.ell(x, y, r, r, tip && i >= pts.length - 2 ? tip : col, true));
  }
  line(x0: number, y0: number, x1: number, y1: number, col: string) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= n; i++) this.set(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, col);
  }
  /** Trace the dark outline around everything drawn. */
  outline() {
    const filled = this.cells.map((c) => c !== null);
    for (let y = 0; y < PET_H; y++) for (let x = 0; x < PET_W; x++) {
      if (filled[y * PET_W + x]) continue;
      if ((x > 0 && filled[y * PET_W + x - 1]) || (x < PET_W - 1 && filled[y * PET_W + x + 1]) || (y > 0 && filled[(y - 1) * PET_W + x]) || (y < PET_H - 1 && filled[(y + 1) * PET_W + x])) this.cells[y * PET_W + x] = OUT;
    }
  }
}

/** A curved tail path from (x, y) sweeping up and out, `wag` shifts the tip. */
const curve = (x: number, y: number, len: number, rise: number, bend: number, n = 9): [number, number][] =>
  Array.from({ length: n }, (_, i) => { const t = i / (n - 1); return [x - bend * Math.sin(t * 2.4) - t * len * 0.35, y - t * rise] as [number, number]; });

type Quad = {
  len: number; h: number; legH: number; headR: number;
  ears: "pointy" | "floppy" | "upright" | "round";
  tail: "long" | "feather" | "stub" | "curlOver" | "ringed" | "fluffcurl";
  snout: "cat" | "dog" | "fox" | "short";
  belly: string; paws: string; legCol?: string; earCol?: string;
};
const QUAD: Record<string, Quad> = {
  tabby: { len: 9, h: 6, legH: 5, headR: 5.5, ears: "pointy", tail: "long", snout: "cat", belly: "#f6e0bc", paws: "#f6e0bc" },
  retriever: { len: 11, h: 7.5, legH: 6, headR: 6, ears: "floppy", tail: "feather", snout: "dog", belly: "#f8e0a0", paws: "#f8e8b8" },
  corgi: { len: 12, h: 6, legH: 2.5, headR: 6, ears: "upright", tail: "stub", snout: "dog", belly: "#fff6e0", paws: "#fff6e0" },
  calico: { len: 8, h: 5.2, legH: 5, headR: 5.8, ears: "pointy", tail: "long", snout: "cat", belly: "#ffffff", paws: "#ffffff" },
  shiba: { len: 10, h: 6.3, legH: 5.5, headR: 5.6, ears: "pointy", tail: "curlOver", snout: "fox", belly: "#fff2dc", paws: "#fff2dc" },
  redpanda: { len: 10, h: 6, legH: 4, headR: 5.6, ears: "round", tail: "ringed", snout: "short", belly: "#4a1a12", paws: "#3a1410", legCol: "#3a1410" },
  arcticfox: { len: 9, h: 5.6, legH: 5, headR: 5.4, ears: "pointy", tail: "feather", snout: "fox", belly: "#ffffff", paws: "#3a3a48", legCol: "#e6f0fa" },
  babypanda: { len: 9, h: 6.5, legH: 3.5, headR: 6.2, ears: "round", tail: "stub", snout: "short", belly: "#f4f4f8", paws: "#1c1c26", legCol: "#1c1c26", earCol: "#1c1c26" },
  unicorn: { len: 10, h: 6.3, legH: 6.5, headR: 5.8, ears: "pointy", tail: "feather", snout: "short", belly: "#ffffff", paws: "#c9a0ff" },
  cyberhusky: { len: 11, h: 7, legH: 6, headR: 6, ears: "upright", tail: "fluffcurl", snout: "dog", belly: "#e8f0ff", paws: "#e8f0ff" },
  beagle: { len: 8, h: 5.5, legH: 3.5, headR: 5.8, ears: "floppy", tail: "stub", snout: "dog", belly: "#fff4e0", paws: "#fff4e0" }, // entry-level pets: own proportions, so each keeps its own silhouette
  gingerkit: { len: 7, h: 4.6, legH: 3.5, headR: 6.2, ears: "pointy", tail: "long", snout: "cat", belly: "#ffe0b8", paws: "#ffe0b8" },
};

function quadruped(p: Pix, d: PetDef, pose: PetPose, q: Quad) {
  const sit = pose >= 4, walk = pose === 2 || pose === 3, breathe = pose === 1 || pose === 5;
  const wag = pose === 1 || pose === 3 || pose === 5 ? 1 : 0;
  const bob = walk && pose === 3 ? -1 : 0;
  const cx = sit ? 17 : 17 + (q.len > 10 ? 0 : 1), by = G - q.legH; // by = underside of the body
  const cy = sit ? G - 9 : by - q.h + 1 + bob, ry = q.h + (breathe ? 0.7 : 0);
  const hx = sit ? cx + 8 : cx + q.len + 1, hy = sit ? G - 19 : cy - q.h * 0.55 - (breathe ? 1 : 0);
  p.head = { x: hx, y: hy, r: q.headR };
  const RAINBOW = ["#ff7ac8", "#ffd23a", "#7cff3a", "#58e1ff", "#c06bff"];
  const tailCol = d.id === "redpanda" ? d.body : d.body;
  // --- tail (behind the body)
  const ty = sit ? G - 3 : cy - 1;
  if (q.tail === "long") { const pts = curve(cx - q.len + 1, ty, 8, sit ? 4 : 11, 3 + wag * 2.5); p.path(pts, 1.5, tailCol, d.id === "tabby" ? d.accent : d.light); if (d.id === "tabby") pts.forEach(([x, y], i) => { if (i % 2) p.set(x, y, d.accent); }); }
  if (q.tail === "feather") { const pts = curve(cx - q.len + 1, ty, 9, sit ? 3 : 9, 2.5 + wag * 3); p.path(pts, 2.2, d.body); pts.slice(2).forEach(([x, y]) => p.set(x - 2, y + 1, lighten(d.body, 0.35))); if (d.id === "unicorn") pts.forEach(([x, y], i) => p.ell(x - 1, y + 1, 1.7, 1.7, RAINBOW[i % 5])); }
  if (q.tail === "stub") p.ell(cx - q.len + (sit ? 2 : 0), ty + 1 + (wag ? -1 : 0), 2.2, 2, d.body);
  if (q.tail === "curlOver") { const ox = cx - q.len + 3 + (wag ? 1 : 0); p.ell(ox, ty - 5, 4.5, 4.8, d.body); p.ell(ox + 1, ty - 5, 2.4, 2.8, d.light); p.ell(ox - 1, ty - 8, 1.6, 1.4, lighten(d.body, 0.3)); }
  if (q.tail === "fluffcurl") { const ox = cx - q.len + 3 + (wag ? 1 : 0); p.ell(ox, ty - 5, 5, 5, d.body); p.ell(ox + 1, ty - 6, 3, 3, d.light); p.ell(ox, ty - 5, 5, 5, d.body, true); p.ell(ox + 1, ty - 5, 2.4, 2.4, d.light); }
  if (q.tail === "ringed") { const pts = curve(cx - q.len + 1, ty, 12, sit ? 5 : 8, 4 + wag * 3, 11); pts.forEach(([x, y], i) => p.ell(x, y, 3.2 - i * 0.05, 3.2, i % 2 ? d.accent : d.body)); p.ell(pts[10][0] - 1, pts[10][1] - 1, 2.6, 2.6, d.accent); }
  // --- legs
  const legX = sit ? [] : [cx - q.len + 3, cx - q.len + 6, cx + q.len - 8, cx + q.len - 5];
  const legCol = q.legCol ?? d.body;
  legX.forEach((lx, i) => {
    let dx = 0, up = 0;
    if (walk) { const front = i >= 2, a = (i % 2 === 0) === (pose === 2); dx = (a ? 1 : -1) * 2 * (front ? 1 : -1) * (i % 2 ? 1 : 1); up = a ? 0 : 2; }
    const h = q.legH + 1 - up;
    p.rect(lx + dx, by - 1 + up, 3, Math.max(2, h), legCol, true);
    p.rect(lx + dx - (i >= 2 ? 0 : 0), G - 1 - (up ? 1 : 0), 4, 2, q.paws, true);
  });
  if (sit) { // haunch and front legs
    p.ell(cx - 3, G - 5, 6.5, 5, d.body); p.rect(cx - 7, G - 2, 6, 2, q.paws, true);
    p.rect(cx + 7, G - 10, 3, 9, legCol, true); p.rect(cx + 6, G - 2, 4, 2, q.paws, true);
  }
  // --- body (and the lighter belly underneath)
  if (sit) { p.ell(cx + 2, cy - 1, 6, 9, d.body); p.ell(cx + 5, cy + 1, 3, 6, q.belly); }
  else { p.ell(cx, cy, q.len, ry, d.body); p.ell(cx + 1, cy + ry * 0.55, q.len - 3, ry * 0.45, q.belly, false); p.ell(cx + q.len - 3, cy, 4.5, ry * 0.9, q.belly === d.light ? d.body : d.body); }
  // --- markings
  if (d.id === "tabby") for (let i = 0; i < 4; i++) { p.rect(cx - 5 + i * 3, cy - ry + 1, 1, 3, d.accent); p.set(cx - 5 + i * 3 + 1, cy - ry + 3, d.accent); }
  if (d.id === "calico") { p.ell(cx - 3, cy - 1, 3.5, 2.8, d.accent); p.ell(cx + 4, cy, 3, 2.4, d.glow ?? "#34343f"); }
  if (d.id === "retriever" || d.id === "shiba") { for (let i = 0; i < 5; i++) p.set(cx - 6 + i * 3, cy - ry + 1, lighten(d.body, 0.3)); }
  if (d.id === "corgi") { p.ell(cx + 2, cy + 1, q.len - 4, ry - 1.5, d.light, false); p.ell(cx - 2, cy - ry + 2, q.len - 3, 2.5, d.body); }
  if (d.id === "redpanda") { p.ell(cx + 1, cy + ry * 0.4, q.len - 3, ry * 0.5, d.accent); }
  if (d.id === "babypanda") { p.ell(cx + q.len - 5, cy, 2.6, ry, d.accent); p.ell(cx - q.len + 5, cy + 1, 2.6, ry - 1, d.accent); } // the black shoulder and hip bands
  if (d.id === "arcticfox") { for (let i = 0; i < 5; i++) p.set(cx - 5 + i * 3, cy - ry + 1, lighten(d.accent, 0.4)); }
  if (d.id === "cyberhusky") { // glowing circuit traces
    const g = d.glow ?? d.accent;
    p.line(cx - 6, cy - 1, cx + 2, cy - 1, g); p.line(cx + 2, cy - 1, cx + 2, cy + 3, g); p.line(cx - 3, cy + 2, cx - 3, cy - 4, g); p.set(cx + 2, cy + 3, "#ffffff"); p.set(cx - 6, cy - 1, "#ffffff");
    p.rect(hx - 3, hy + 4, 7, 1, g); // a glowing collar
  }
  // --- head
  const R = q.headR;
  p.ell(hx, hy, R, R * 0.92, d.body);
  if (d.id === "retriever") p.ell(hx - 1, hy - 2, R - 1, 2.2, lighten(d.body, 0.2), false);
  const sx = hx + R * 0.7, sy = hy + R * 0.28;
  if (q.snout === "cat") p.ell(sx, sy, R * 0.45, R * 0.38, d.light);
  if (q.snout === "dog") { p.ell(sx + 0.5, sy, R * 0.62, R * 0.42, d.light); }
  if (q.snout === "fox") { p.ell(sx + 0.5, sy, R * 0.6, R * 0.38, d.light); p.ell(hx + 1, hy + R * 0.4, R * 0.75, R * 0.4, d.light); }
  if (q.snout === "short") { p.ell(sx - 0.5, sy, R * 0.5, R * 0.4, d.light); p.ell(hx, hy - R * 0.55, R * 0.4, 1.4, d.light); }
  if (d.id === "corgi") { p.rect(hx + 1, hy - R + 1, 2, R, d.light); }
  if (d.id === "cyberhusky") { p.ell(hx + 1, hy + 2, R * 0.8, R * 0.55, d.light); p.rect(hx - 1, hy - R + 1, 3, 3, d.light); }
  if (d.id === "calico") p.ell(hx - 2, hy - 2, 2.6, 2.4, d.accent);
  if (d.id === "tabby") { p.rect(hx - 1, hy - R + 1, 1, 3, d.accent); p.rect(hx + 1, hy - R + 1, 1, 3, d.accent); }
  // --- ears
  if (q.ears === "pointy") { p.poly([[hx - R + 1, hy - R * 0.5], [hx - R * 0.5, hy - R - 4], [hx - 1, hy - R + 1]], d.body); p.poly([[hx, hy - R + 1], [hx + R * 0.35, hy - R - 4], [hx + R * 0.8, hy - R * 0.4]], d.body); p.set(hx - R * 0.5, hy - R - 1, "#ff9aa8"); p.set(hx + R * 0.35, hy - R - 1, "#ff9aa8"); }
  if (q.ears === "upright") { p.poly([[hx - R + 1, hy - R * 0.4], [hx - R * 0.4, hy - R - 6], [hx, hy - R + 1]], d.body); p.poly([[hx, hy - R + 1], [hx + R * 0.5, hy - R - 6], [hx + R * 0.9, hy - R * 0.3]], d.body); p.poly([[hx - R * 0.5, hy - R + 1], [hx - R * 0.4, hy - R - 3], [hx - 1, hy - R + 1]], "#ff9aa8"); }
  if (q.ears === "floppy") { p.ell(hx - R + 1, hy + 1, 2.8, 5, darken(d.body, 0.18)); p.ell(hx + 2, hy - 1, 2.4, 4.2, darken(d.body, 0.3)); }
  if (q.ears === "round") { const ec = q.earCol ?? d.body; p.ell(hx - R + 2, hy - R + 1, 2.8, 2.8, ec); p.ell(hx + R - 3, hy - R + 1, 2.8, 2.8, ec); if (!q.earCol) { p.ell(hx - R + 2, hy - R + 1, 1.4, 1.4, d.light); p.ell(hx + R - 3, hy - R + 1, 1.4, 1.4, d.light); } }
  if (d.id === "babypanda") { p.ell(hx + 1, hy, 2.6, 3, d.accent); p.ell(hx + R - 1, hy, 2.2, 2.8, d.accent); } // the dark eye patches
  if (d.id === "unicorn") { // a spiral horn, and a rainbow mane down the neck
    p.poly([[hx + 1, hy - R + 1], [hx + 3.5, hy - R - 10], [hx + 5, hy - R + 1]], "#ffe08a", false); for (let i = 0; i < 3; i++) p.set(hx + 3 + (i % 2), hy - R - 2 - i * 2.4, "#ffffff"); p.set(hx + 3, hy - R - 10, d.glow ?? "#ffffff");
    for (let i = 0; i < 6; i++) p.ell(hx - 3 - i * 2.2, hy - R + 2 + i * 1.1, 2.2, 2.2, RAINBOW[i % 5]);
  }
  if (d.id === "redpanda") { p.line(hx + 1, hy + 1, hx + 2, hy + 3, d.accent); p.line(hx + 4, hy + 1, hx + 5, hy + 3, d.accent); } // tear marks
  // --- face: eye, nose, mouth, blush, tongue
  const blink = pose === 1 && (d.id.length % 2 === 0);
  const eyeX = hx + R * 0.35, eyeY = hy - 1;
  const eyeCol = d.id === "cyberhusky" ? d.accent : d.id === "babypanda" ? "#ffffff" : "#0a0716";
  if (blink) p.rect(eyeX - 1, eyeY + 1, 3, 1, "#0a0716");
  else { p.rect(eyeX - 1, eyeY, 3, 3, eyeCol); p.set(eyeX - 1, eyeY, "#ffffff"); if (d.id === "cyberhusky") p.set(eyeX + 1, eyeY + 2, "#ffffff"); }
  p.rect(sx + R * 0.3, sy - 1, 2, 2, "#2a1520"); // nose
  p.set(sx - 1, sy + 2, "#2a1520"); p.set(sx, sy + 3, "#2a1520"); // smile
  p.set(eyeX - 2, eyeY + 3, "#ff9aa8"); // blush
  if (d.id === "retriever" || d.id === "corgi" || (d.kind === "dog" && breathe && d.id !== "cyberhusky")) p.rect(sx - 1, sy + 3, 2, 2, "#ff7a90"); // a happy tongue
  if (d.kind === "cat") { for (const w of [-1, 1]) { p.set(sx + 2, sy + w, "#ffffffa0".slice(0, 7)); p.set(sx + 3, sy + w * 2, "#ffffff"); } }
}

function guinea(p: Pix, d: PetDef, pose: PetPose) {
  const sit = pose >= 4, walk = pose === 2 || pose === 3, br = pose === 1 || pose === 5 ? 0.6 : 0, bob = walk && pose === 3 ? -1 : 0;
  const cy = G - 8 + bob;
  p.ell(18, cy, 12, 7.5 + br, d.body);
  p.ell(14, cy - 2, 5.5, 4, d.accent); p.ell(22, cy + 1, 5, 4, d.light); p.ell(10, cy + 2, 3, 3, d.light);
  p.ell(17, cy + 5, 9, 2.5, lighten(d.body, 0.25), false);
  const feet = walk ? (pose === 2 ? [[10, 0], [24, 1]] : [[12, 1], [22, 0]]) : [[11, 0], [14, 0], [22, 0], [25, 0]];
  for (const [fx, up] of feet) { p.rect(fx, G - 2 - up, 3, 3, "#f0b8a8", true); }
  p.head = { x: 29, y: cy - 1, r: 6 };
  p.ell(29, cy - 1, 6, 5.6, d.body); p.ell(31, cy + 1, 3.6, 3, d.light);
  p.ell(25, cy - 5.5, 2.4, 2.8, d.accent); p.ell(25, cy - 5, 1.2, 1.6, "#ff9aa8"); p.ell(30, cy - 6, 2.2, 2.6, d.accent); p.ell(30, cy - 5.5, 1.1, 1.4, "#ff9aa8");
  const blink = pose === 1;
  if (blink) p.rect(29, cy - 3, 3, 1, "#0a0716"); else { p.rect(29, cy - 4, 3, 3, "#0a0716"); p.set(29, cy - 4, "#ffffff"); }
  p.rect(33, cy, 2, 2, "#ff9aa8"); p.set(32, cy + 3, "#2a1520"); p.set(34, cy + 3, "#2a1520");
  for (const w of [-1, 0, 1]) p.set(36, cy + 1 + w, "#ffffff");
  if (sit) p.ell(14, G - 3, 3, 2, d.light, false);
}

function axolotl(p: Pix, d: PetDef, pose: PetPose) {
  const sit = pose >= 4, walk = pose === 2 || pose === 3, sway = pose === 1 || pose === 3 || pose === 5 ? 1 : 0, bob = walk && pose === 3 ? -1 : 0;
  const cy = G - 6 + bob, g = d.glow ?? d.accent;
  // tail with a fin
  p.path(Array.from({ length: 7 }, (_, i) => [14 - i * 2.2, cy + 1 - i * 0.3 + (sway ? Math.sin(i) * 1.2 : 0) - (sit ? i * 1.3 : 0)] as [number, number]), 3, d.body); // (sitting, the tail curls up)
  const up = sit ? -6 : 0; // the fin follows the curled tail
  p.poly([[4, cy - 7 + up], [14, cy - 5], [16, cy], [4, cy + 4 + up], [1, cy - 2 + up]], darken(d.body, 0.1));
  p.poly([[2, cy - 3 + up], [9, cy - 7 + up], [15, cy - 4], [12, cy - 2]], lighten(d.body, 0.12), false);
  p.ell(18, cy, 11, 5, d.body); p.ell(19, cy + 2, 9, 2.5, d.light, false);
  for (let i = 0; i < 7; i++) p.set(9 + i * 2, cy - 4 + (i % 2), g); // a glowing dorsal ridge
  for (const [x, y, c] of [[12, cy - 1, g], [17, cy + 1, "#ffffff"], [21, cy - 2, d.accent], [15, cy - 3, "#ffffff"], [24, cy + 1, g]] as [number, number, string][]) p.set(x, y, c); // cosmic speckles
  const lx = walk ? (pose === 2 ? [10, 21] : [13, 18]) : [11, 14, 22, 25];
  for (const x of lx) { p.rect(x, G - 3, 3, 4, darken(d.body, 0.12), true); p.set(x, G, d.light); p.set(x + 2, G, d.light); }
  p.ell(29, cy - 1, 7, 5.6, d.body); p.ell(30, cy + 1.5, 5, 2.6, d.light, false);
  // feathery gills: a crown of three plumes fanning up and back from each side of the head, with feather ticks and glowing tips
  for (let i = 0; i < 3; i++) {
    const sx = 27 + i * 1.6, sy = cy - 4, ex = 21 + i * 3.4 + (sway ? 1 : 0), ey = cy - 12 - (i === 1 ? 2 : 0);
    p.line(sx, sy, ex, ey, i === 1 ? g : d.accent);
    for (let k = 1; k <= 5; k++) {
      const t = k / 5.5, x = sx + (ex - sx) * t, y = sy + (ey - sy) * t;
      p.set(x - 1, y, k % 2 ? g : d.accent); p.set(x + 1, y, k % 2 ? d.accent : g); if (k > 2) { p.set(x - 2, y, g); p.set(x + 2, y, g); }
    }
    p.set(ex, ey - 1, "#ffffff");
  }
  p.head = { x: 30, y: cy, r: 7 };
  p.ell(29, cy, 7.5, 5.4, d.body); p.ell(31, cy + 2, 5, 2.4, d.light, false); // the broad flat head again, over the plume roots
  p.line(25, cy - 4, 25, cy + 4, darken(d.body, 0.3)); // a neck crease
  const blink = pose === 1;
  if (blink) { p.rect(30, cy - 3, 3, 1, "#0a0716"); p.rect(35, cy - 3, 3, 1, "#0a0716"); }
  else for (const ex of [30, 35]) { p.rect(ex, cy - 4, 3, 4, "#0a0716"); p.set(ex, cy - 4, "#ffffff"); p.set(ex + 1, cy - 2, "#8a7aff"); }
  p.set(32, cy + 2, "#ff6a8a"); p.set(33, cy + 3, "#ff6a8a"); p.set(34, cy + 3, "#ff6a8a"); p.set(35, cy + 2, "#ff6a8a"); p.set(36, cy + 1, "#ff6a8a"); // a big smile
  p.set(29, cy, "#ff9aa8"); p.set(38, cy, "#ff9aa8");
  void sit;
}

/** A winged, horned, spined dragon (the Mini Dragon and the Grandmaster Bean Wyvern share this body). */
function dragon(p: Pix, d: PetDef, pose: PetPose, big: boolean) {
  const sit = pose >= 4, walk = pose === 2 || pose === 3, beat = pose === 1 || pose === 3;
  const flap = walk || pose === 1 ? (beat ? -4 : 2) : sit ? 5 : 0; // wing tip height offset
  const cy = sit ? G - 9 : G - 12 + (walk && pose === 3 ? -1 : 0), g = d.glow ?? d.accent;
  const R = big ? 1.12 : 1;
  const membrane = big ? "#241a5a" : d.accent;
  // wings (behind the body): finger bones and a membrane, folded when sitting
  const wx = 17, wy = cy - 5;
  const tip: [number, number] = sit ? [wx - 5, wy - 6] : [wx - 3 + (beat ? 1 : 0), wy - 12 + flap * 0.4 - (big ? 3 : 0)];
  p.poly([[wx + 2, wy + 1], tip, [wx - 9, wy - 2 + (sit ? 0 : -flap * 0.2)], [wx - 7, wy + 3], [wx - 3, wy + 4]], membrane);
  if (big) for (let i = 0; i < 6; i++) p.set(wx - 8 + ((i * 5) % 9), wy - 6 + ((i * 7) % 8), i % 2 ? "#ffffff" : g); // stars in the membrane
  p.line(wx + 2, wy + 1, tip[0], tip[1], big ? d.accent : darken(d.body, 0.3)); p.line(wx - 3, wy + 4, tip[0], tip[1], big ? d.accent : darken(d.body, 0.3)); p.line(wx - 7, wy + 3, tip[0] - 1, tip[1], big ? d.accent : darken(d.body, 0.3));
  // the tail: long, with a spade tip
  const tw = pose === 1 || pose === 3 || pose === 5 ? 2 : 0;
  const tail = curve(10, cy + 2, 16, sit ? 2 : -3, 2 + tw, 8).map(([x, y], i) => [x - 2, y + (i > 4 ? -i * 0.3 : i * 0.35)] as [number, number]);
  p.path(tail, 2.2, d.body); const [txp, typ] = tail[tail.length - 1];
  p.poly([[txp - 1, typ], [txp - 4, typ - 3], [txp - 6, typ], [txp - 4, typ + 3]], d.accent);
  // legs
  if (!sit) for (const [x, i] of [[11, 0], [14, 1], [22, 2], [25, 3]] as [number, number][]) { const up = walk && ((i % 2 === 0) === (pose === 2)) ? 2 : 0; p.rect(x, G - 5 + up, 3, 5 - up, darken(d.body, 0.1), true); p.rect(x - 1, G - 1, 5, 2, d.light, true); p.set(x + 3, G, "#ffffff"); }
  else { p.ell(14, G - 5, 6, 5, d.body); p.rect(24, G - 9, 3, 8, darken(d.body, 0.1), true); p.rect(23, G - 2, 5, 2, d.light, true); }
  // body, belly plates, scales and a row of spines
  p.ell(sit ? 19 : 18, sit ? cy : cy + 1, (sit ? 6 : 11) * R, (sit ? 9 : 6.5) * R, d.body);
  const belly = sit ? [[22, cy - 4, 3, 10]] : [[14, cy + 4, 10, 3]];
  for (const [x, y, w, h] of belly) { p.rect(x, y, w, h, d.light, false); for (let k = 0; k < 4; k++) p.set(x + (w > h ? k * 3 : 0), y + (w > h ? 1 : k * 3 + 1), darken(d.light, 0.25)); }
  for (let i = 0; i < 5; i++) { const x = 11 + i * 3, y = (sit ? cy - 8 : cy - 7) + (sit ? i * 2 : 0); p.poly([[x, y + 2], [x + 1.5, y - 2], [x + 3, y + 2]], d.accent, false); }
  for (let i = 0; i < 9; i++) { const x = 12 + (i % 5) * 3, y = cy - 2 + Math.floor(i / 5) * 3; p.set(x, y, darken(d.body, 0.3)); p.set(x + 1, y + 1, darken(d.body, 0.3)); p.set(x + 2, y, darken(d.body, 0.3)); }
  if (big) { p.ell(sit ? 22 : 24, cy + 1, 2.4, 3, g); p.set(sit ? 21 : 23, cy, "#ffffff"); } // a glowing bean gem on the chest
  // neck, head, horns, snout, eye
  const hx = sit ? 25 : 30, hy = sit ? cy - 10 : cy - 7;
  p.head = { x: hx, y: hy, r: 5.6 * R };
  p.path([[sit ? 22 : 25, cy - 2], [sit ? 23 : 27, cy - 5]], 3, d.body);
  p.ell(hx, hy, 5.6 * R, 4.8 * R, d.body); p.ell(hx + 4, hy + 1.5, 3.6, 2.6, d.light);
  p.poly([[hx - 4, hy - 3], [hx - 7, hy - 8], [hx - 1, hy - 4]], big ? d.accent : d.light, false); p.poly([[hx - 1, hy - 4], [hx - 2, hy - 9], [hx + 3, hy - 4]], big ? d.accent : d.light, false);
  if (big) for (let i = 0; i < 3; i++) p.poly([[hx - 5 + i * 3, hy - 4], [hx - 4.5 + i * 3, hy - 7], [hx - 3 + i * 3, hy - 4]], "#ffd23a", false); // a golden crown of horns
  const blink = pose === 1 && !big;
  if (blink) p.rect(hx + 1, hy - 1, 3, 1, "#0a0716"); else { p.rect(hx + 1, hy - 2, 3, 3, big ? g : "#ffd23a"); p.rect(hx + 2, hy - 1, 1, 2, "#0a0716"); p.set(hx + 1, hy - 2, "#ffffff"); }
  p.set(hx + 7, hy + 1, "#2a1520"); p.set(hx + 5, hy + 3, "#2a1520");
  if (pose === 1 || pose === 3 || pose === 5) { p.set(hx + 9, hy, "#ff8a3a"); p.set(hx + 10, hy - 1, "#ffd23a"); p.set(hx + 10, hy + 1, "#d9304a"); } // a puff of flame
}

function chick(p: Pix, d: PetDef, pose: PetPose) {
  const sit = pose >= 4, walk = pose === 2 || pose === 3, beat = pose === 1 || pose === 3 || pose === 5;
  const cy = sit ? G - 9 : G - 10 + (walk && pose === 3 ? -1 : 0), g = d.glow ?? d.accent;
  // trailing flame tail feathers
  const sw = beat ? 2 : 0;
  for (const [dy, col, len] of [[-7, d.accent, 10], [-3, d.body, 12], [1, d.light, 9]] as [number, string, number][]) { const pts = curve(12, cy + dy + 4, len, 6 - dy * 0.3, 2 + sw, 6); p.path(pts, 1.8, col, lighten(col, 0.3)); }
  // a round fluffy body with ruffled flame-feather edges
  p.ell(19, cy + 1, 10, 9, d.body); p.ell(20, cy + 4, 7, 4.5, d.light, false);
  for (let i = 0; i < 6; i++) p.poly([[10 + i * 3, cy - 7 + Math.abs(i - 2.5) * 0.8], [11.5 + i * 3, cy - 11 + (i % 2) * 2], [13 + i * 3, cy - 7 + Math.abs(i - 2.5) * 0.8]], i % 2 ? d.light : d.body, false);
  for (let i = 0; i < 5; i++) p.poly([[8, cy + 2 + i * 2], [4, cy + i * 2.4], [8, cy + 4 + i * 2]], i % 2 ? d.accent : d.body, false); // ruffled back
  // legs with little claws, in front of the body: a stride when walking, tucked away when sitting
  const feet = sit ? [] : walk ? (pose === 2 ? [12, 23] : [17, 18]) : [15, 21];
  for (const x of feet) { p.rect(x + 1, G - 3, 1, 3, "#ffb02a"); p.rect(x - 1, G, 5, 1, "#ffb02a"); p.set(x - 2, G, "#ffb02a"); p.set(x + 4, G - 1, "#ffb02a"); }
  // the wing (it beats)
  const wy = cy + 1 + (beat ? -3 : 0);
  p.poly([[16, wy], [10, wy - (beat ? 6 : 2)], [9, wy + 3], [15, wy + 5]], d.accent); p.line(10, wy - (beat ? 5 : 1), 15, wy + 3, lighten(d.accent, 0.35)); p.line(12, wy + 1, 15, wy + 4, lighten(d.accent, 0.35));
  // head: big round, a flame crest, a beak, big sparkling eyes
  const hx = sit ? 25 : 27, hy = cy - 7;
  p.head = { x: hx, y: hy, r: 7 };
  p.ell(hx, hy, 7, 6.6, d.body); p.ell(hx + 2, hy + 2, 4.5, 3.4, d.light, false);
  for (const [i, col] of [[0, d.accent], [1, d.body], [2, d.light]] as [number, string][]) p.poly([[hx - 3 + i * 2, hy - 5], [hx - 4 + i * 3.4 + (beat ? 1 : 0), hy - 12 - (i === 1 ? 2 : 0)], [hx - 1 + i * 2, hy - 5]], col, false);
  p.poly([[hx + 5, hy], [hx + 11, hy + 2], [hx + 5, hy + 4]], "#ffb02a"); p.line(hx + 5, hy + 2, hx + 10, hy + 2, "#d9304a");
  if (pose === 1) p.rect(hx + 1, hy - 1, 3, 1, "#0a0716"); else { p.rect(hx + 1, hy - 2, 4, 4, "#0a0716"); p.set(hx + 1, hy - 2, "#ffffff"); p.set(hx + 3, hy, "#ffffff"); }
  p.set(hx - 1, hy + 2, "#ff9a7a"); p.set(hx - 2, hy + 2, "#ff9a7a");
  for (const [x, y] of [[6, cy - 11], [31, cy - 14], [4, cy + 3], [33, cy - 6]] as [number, number][]) p.set(x + (beat ? 1 : 0), y, i2(x) ? g : "#ffe08a"); // floating embers
}
const i2 = (n: number) => n % 2 === 0;

function bunny(p: Pix, d: PetDef, pose: PetPose) {
  const sit = pose >= 4, walk = pose === 2 || pose === 3, br = pose === 1 || pose === 5 ? 0.6 : 0, hop = walk && pose === 2 ? -4 : 0;
  const cy = (sit ? G - 9 : G - 8) + hop, hx = sit ? 25 : 27, hy = cy - (sit ? 8 : 5);
  p.head = { x: hx, y: hy, r: 5.5 };
  p.ell(sit ? 9 : 7, cy + 2, 3.4, 3.4, d.light); // the cotton tail
  p.ell(sit ? 13 : 12, G - 2, 5.2, 2.4, d.body); p.rect(sit ? 16 : 15, G - 1, 5, 2, d.light, true); // a big hind foot
  if (!sit) { p.rect(22, cy + 4, 3, G - cy - 4, d.body, true); p.rect(21, G - 1, 5, 2, d.light, true); }
  p.ell(sit ? 17 : 17, cy, sit ? 7 : 10, (sit ? 9 : 6.5) + br, d.body); p.ell(sit ? 20 : 19, cy + 2, sit ? 4 : 7, sit ? 6 : 3.5, d.light, false);
  // long ears (they flop back mid-hop) with pink insides
  const flop = walk && pose === 2 ? 3 : 0;
  const er = sit ? 6.5 : 8; // (sitting, the ears are held a little shorter)
  p.ell(hx - 3 - flop, hy - 3 - er + flop * 0.6, 2.3, er, d.body); p.ell(hx - 3 - flop, hy - 2.5 - er + flop * 0.6, 1.1, er - 2.5, d.accent);
  p.ell(hx + 1 - flop, hy - 3.5 - er + flop * 0.6, 2.3, er + 0.5, darken(d.body, 0.1)); p.ell(hx + 1 - flop, hy - 3 - er + flop * 0.6, 1.1, er - 2, d.accent);
  p.ell(hx, hy, 5.8, 5.2, d.body); p.ell(hx + 3, hy + 2, 3.2, 2.6, d.light);
  if (pose === 1) p.rect(hx + 1, hy - 1, 3, 1, "#0a0716"); else { p.rect(hx + 1, hy - 2, 3, 3, "#0a0716"); p.set(hx + 1, hy - 2, "#ffffff"); }
  p.rect(hx + 5, hy + 1, 2, 2, "#ff9aa8"); p.set(hx + 4, hy + 4, "#2a1520"); p.set(hx - 1, hy + 1, "#ffb0c0");
  for (const w of [-1, 1]) p.set(hx + 7, hy + 2 + w, "#ffffff");
}

function penguin(p: Pix, d: PetDef, pose: PetPose) {
  const sit = pose >= 4, walk = pose === 2 || pose === 3, flap = pose === 1 || pose === 3 || pose === 5;
  const by = G - 12 + (sit ? 3 : 0) + (walk && pose === 3 ? -1 : 0);
  p.head = { x: 20, y: by - 11, r: 6.5 };
  const feet = sit ? [[15, 0], [24, 0]] : walk ? (pose === 2 ? [[12, 0], [23, 2]] : [[16, 2], [19, 0]]) : [[15, 0], [21, 0]];
  for (const [x, up] of feet) { p.ell(x + 2, G - 1 - up, 4, 1.9, d.accent); p.set(x - 1, G - 1 - up, lighten(d.accent, 0.4)); }
  p.ell(10, by + 2, 2.4, 6.5 + (flap ? 1 : 0), darken(d.body, 0.1)); // the far flipper
  p.ell(19, by, 8.8, 11, d.body); p.ell(21, by + 2, 5.8, 9, d.light, false);
  p.ell(20, by - 11, 6.8, 6.2, d.body); p.ell(23, by - 10, 4.2, 3.8, d.light, false);
  p.poly([[25, by - 11], [32, by - 9], [25, by - 7]], d.accent); p.line(25, by - 9, 30, by - 9, darken(d.accent, 0.3));
  if (pose === 1) p.rect(22, by - 13, 3, 1, "#0a0716"); else { p.rect(22, by - 14, 3, 3, "#0a0716"); p.set(22, by - 14, "#ffffff"); }
  p.set(21, by - 9, "#ff9aa8"); p.set(22, by - 9, "#ff9aa8");
  p.ell(28, by + 1, 2.4, 6 + (flap ? 2 : 0), d.body); p.rect(27, by - 5, 1, 2, lighten(d.body, 0.3)); // the near flipper
}

function owl(p: Pix, d: PetDef, pose: PetPose) {
  const sit = pose >= 4, walk = pose === 2 || pose === 3, flap = pose === 1 || pose === 3 || pose === 5, g = d.glow ?? d.accent;
  const by = G - 13 + (walk && pose === 3 ? -2 : 0) + (sit ? 1 : 0);
  p.head = { x: 20, y: by - 9, r: 7.5 };
  for (const x of sit ? [16, 23] : walk ? (pose === 2 ? [14, 24] : [17, 21]) : [16, 22]) { p.rect(x, G - 3, 3, 3, d.accent); p.set(x - 1, G, d.accent); p.set(x + 3, G, d.accent); }
  const wing = flap ? -3 : 0;
  p.ell(9.5, by + 2 + wing * 0.3, 3, 9 + (flap ? 1 : 0), darken(d.body, 0.18)); p.ell(30, by + 2 + wing * 0.3, 3, 9 + (flap ? 1 : 0), darken(d.body, 0.12)); // wings, folded (they lift when it flaps)
  p.ell(20, by, 9.4, 11, d.body); p.ell(20, by + 3, 6.2, 8, d.light, false);
  for (let r = 0; r < 4; r++) for (let k = -2; k <= 2; k++) p.set(20 + k * 2 + (r % 2), by - 1 + r * 3, darken(d.light, 0.35)); // feather chevrons
  p.ell(20, by - 9, 8.8, 7.4, d.body);
  p.poly([[12, by - 13], [12.5, by - 19], [17, by - 14]], d.body); p.poly([[23, by - 14], [27.5, by - 19], [28, by - 13]], d.body); // ear tufts
  p.ell(20, by - 9, 7.2, 5.4, d.light, false); // the facial disc
  for (const ex of [16, 24]) { if (pose === 1) p.rect(ex - 2, by - 10, 5, 1, "#0a0716"); else { p.ell(ex, by - 10, 3.2, 3.2, g); p.ell(ex, by - 10, 1.6, 1.8, "#0a0716"); p.set(ex - 1, by - 11, "#ffffff"); } }
  p.poly([[19, by - 8], [21, by - 8], [20, by - 4.5]], d.accent);
  p.set(g === d.accent ? 19 : 12, by - 3, g); // (a star-speck on the chest)
}

/** Evolution accessories: from Stage 2 a glowing scarf and sparkles, from Stage 3 also a golden crown. They sit on the head the drawer reported. */
function evolveOverlay(p: Pix, d: PetDef, stage: number) {
  if (stage < 2) return;
  const h = p.head, c1 = stage >= 3 ? "#ffd23a" : "#58e1ff", c2 = stage >= 3 ? "#d9a21a" : "#2a8aa8";
  const sx = Math.round(h.x - h.r * 0.6), sy = Math.round(h.y + h.r * 0.78), sw = Math.round(h.r * 1.5);
  const hang = Math.max(1, Math.min(4, G - sy - 2)); // (the hanging end never reaches the ground)
  p.rect(sx, sy, sw, 2, c1); p.rect(sx, sy + 2, sw, 1, c2); p.rect(sx - 1, sy + 1, 2, hang, c1); p.set(sx - 1, sy + 1 + hang, c2); // a scarf with a hanging end
  for (const [dx, dy] of [[-h.r - 3, -h.r + 1], [h.r + 3, -h.r - 1], [-h.r - 1, h.r + 1]] as [number, number][]) { const x = Math.round(h.x + dx), y = Math.min(G - 3, Math.round(h.y + dy)); p.set(x, y, "#ffffff"); p.set(x - 1, y, c1); p.set(x + 1, y, c1); p.set(x, y - 1, c1); p.set(x, y + 1, c1); } // sparkles
  if (stage >= 3) { // a golden crown with a ruby
    const bx = Math.round(h.x), base = Math.round(h.y - h.r + 1);
    p.poly([[bx - 4, base], [bx - 4, base - 4], [bx - 2, base - 2], [bx, base - 5], [bx + 2, base - 2], [bx + 4, base - 4], [bx + 4, base]], "#ffd23a", false);
    p.rect(bx - 4, base - 1, 9, 1, "#d9a21a"); p.set(bx, base - 2, "#d9304a"); p.set(bx - 4, base - 4, "#ffffff"); p.set(bx + 4, base - 4, "#ffffff"); p.set(bx, base - 5, "#ffffff");
  }
}

/** The pixels of one pet in one pose at one evolution stage (null = see-through). Exported so tests can check the art. */
export function petGrid(d: PetDef, pose: PetPose, stage: 1 | 2 | 3 = 1): (string | null)[] {
  const p = new Pix();
  if (d.id === "guinea") guinea(p, d, pose);
  else if (d.kind === "bunny") bunny(p, d, pose);
  else if (d.kind === "penguin") penguin(p, d, pose);
  else if (d.kind === "owl") owl(p, d, pose);
  else if (d.kind === "axolotl") axolotl(p, d, pose);
  else if (d.kind === "dragon") dragon(p, d, pose, false);
  else if (d.kind === "wyvern") dragon(p, d, pose, true);
  else if (d.kind === "chick") chick(p, d, pose);
  else quadruped(p, d, pose, QUAD[d.id] ?? QUAD.tabby);
  evolveOverlay(p, d, stage);
  p.outline();
  return p.cells;
}

type Ctx2 = { fillStyle: string | CanvasGradient | CanvasPattern; fillRect(x: number, y: number, w: number, h: number): void };
/** Paint one pose onto a canvas (any 2D context: tests pass a recorder). A soft ground shadow first, then runs of same-coloured pixels. */
export function drawPet(c: Ctx2, d: PetDef, pose: PetPose, stage: 1 | 2 | 3 = 1) {
  c.fillStyle = "#00000044"; c.fillRect(6 + PAD_X, G + 1, 24, 1); c.fillRect(8 + PAD_X, G + 2, 20, 1);
  const cells = petGrid(d, pose, stage);
  for (let y = 0; y < PET_H; y++) {
    let x = 0;
    while (x < PET_W) {
      const col = cells[y * PET_W + x];
      if (!col) { x++; continue; }
      let n = 1;
      while (x + n < PET_W && cells[y * PET_W + x + n] === col) n++;
      c.fillStyle = col; c.fillRect(x, y, n, 1);
      x += n;
    }
  }
}
