// Pixel art for the train arrival cutscene, drawn straight onto a 256x144 canvas in a 3/4 overhead view:
// back wall and upper platform at the top, the train's roof and its lit side wall in the trench below them, a tunnel on the right,
// and the foreground platform where the player walks. No image files: every shape is a rectangle.
import { CAFE_DOOR_X, DOOR_L, DOOR_R, SCENE_H, SCENE_W, TRAIN_W, type ArrivalFrame } from "../lib/arrival.ts";

type Ctx = CanvasRenderingContext2D;
const R = (c: Ctx, x: number, y: number, w: number, h: number, fill: string, alpha = 1) => {
  if (w <= 0 || h <= 0) return;
  c.globalAlpha = alpha; c.fillStyle = fill; c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); c.globalAlpha = 1;
};

export const CHAR_SIZE = 20; // the 32x32 player sprite is drawn at this size so it fits the train doors
const TUNNEL_X = 216;
const EDGE_Y = 104; // trackside edge of the foreground platform

const C = {
  brick: "#4d3a5a", brickDark: "#35283f", mortar: "#2a2033", slate: "#3a3550", slateHi: "#4f4a6b", stone: "#5b5370", stoneHi: "#6a6280", stoneDark: "#453d58",
  yellow: "#f6c90e", yellowDark: "#b8920a", teal: "#2d7388", tealDark: "#1f5565", tealHi: "#3f93a8", doorBlue: "#1b2b5a", doorHi: "#2f4fa8",
  window: "#ffd66b", windowHi: "#fff0b0", wood: "#5a3a24", woodDark: "#3a2418", ink: "#120d1c",
};

/** The whole scene for one frame. `sprite` is the player's own 32x32 character. */
export function drawStation(c: Ctx, sprite: CanvasImageSource, f: ArrivalFrame): void {
  c.imageSmoothingEnabled = false;
  R(c, 0, 0, SCENE_W, SCENE_H, C.ink);
  backWall(c, f);
  upperPlatform(c);
  trench(c);
  tunnel(c, f.tick);
  train(c, f, sprite);
  lowerPlatform(c, f);
  if (f.scene === "cafe") cafeFront(c, f.tick); else departuresPost(c);
  if (f.char.visible && f.char.y > 100) drawChar(c, sprite, f); // on the foreground platform: in front of everything
  R(c, 0, 0, SCENE_W, SCENE_H, "#000", f.cover);
}

function drawChar(c: Ctx, sprite: CanvasImageSource, f: ArrivalFrame) {
  const { x, y } = f.char, bob = f.tick % 2 === 0 ? 0 : 1;
  R(c, x - 6, y - 1, 12, 3, "#000", 0.3); // shadow
  c.drawImage(sprite, 0, 0, 32, 32, Math.round(x - CHAR_SIZE / 2), Math.round(y - CHAR_SIZE - bob), CHAR_SIZE, CHAR_SIZE);
}

function backWall(c: Ctx, f: ArrivalFrame) {
  R(c, 0, 6, SCENE_W, 36, C.brick);
  for (let y = 6; y < 42; y += 4) { R(c, 0, y, SCENE_W, 1, C.mortar); for (let x = ((y / 4) % 2) * 6; x < SCENE_W; x += 12) R(c, x, y, 1, 4, C.mortar); }
  for (let i = 0; i < 18; i++) R(c, (i * 53) % SCENE_W, 8 + ((i * 29) % 30), 4, 3, C.brickDark); // weathered bricks
  // ceiling overhang and hanging cables
  R(c, 0, 0, SCENE_W, 5, "#17111f"); R(c, 0, 5, SCENE_W, 2, "#3a2d4d");
  for (const x of [24, 70, 128, 176, 236]) { R(c, x, 7, 1, 5, "#000"); R(c, x + 1, 11, 4, 1, "#000"); R(c, x + 5, 10, 1, 2, "#000"); R(c, x + 6, 9, 4, 1, "#000"); }
  R(c, 206, 7, 3, 35, "#5a5a70"); R(c, 211, 7, 2, 35, "#4a4a60"); // vertical pipes by the tunnel
  // vending machine (left): bright blue, DRINKS / SNACKS
  R(c, 12, 13, 22, 29, "#10286a"); R(c, 13, 14, 20, 27, "#1e5fd0"); R(c, 15, 18, 12, 14, "#58e1ff"); R(c, 15, 18, 12, 14, "#fff", 0.12);
  for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) R(c, 16 + k * 3, 19 + r * 4, 2, 3, ["#ff5a5a", "#ffd66b", "#6ae08a", "#c07aff"][(r + k) % 4]);
  R(c, 15, 15, 12, 2, C.windowHi); R(c, 28, 19, 4, 3, "#ffd66b"); R(c, 28, 24, 4, 3, "#ff8a3a"); R(c, 17, 34, 8, 3, "#0a1640"); R(c, 28, 33, 4, 6, "#ffd66b"); R(c, 29, 34, 2, 4, "#1e5fd0"); // buttons, slot, battery-style bar
  R(c, 8, 12, 30, 30, "#58e1ff", 0.07); // its glow
  // dark arched brick stairwell
  R(c, 42, 16, 24, 26, "#2a2033"); R(c, 44, 18, 20, 24, "#07040d"); R(c, 46, 15, 16, 3, "#2a2033"); R(c, 48, 14, 12, 2, "#2a2033");
  for (let i = 0; i < 4; i++) R(c, 46, 34 + i * 2, 16, 1, "#1a1426"); // steps going down
  // tickets booth with a barred window
  R(c, 94, 12, 52, 30, C.woodDark); R(c, 96, 14, 48, 26, C.wood); R(c, 98, 16, 44, 5, "#241a14"); R(c, 100, 17, 40, 3, "#f2c36b"); R(c, 108, 18, 24, 1, C.woodDark);
  R(c, 104, 23, 32, 14, "#07040d"); for (let x = 106; x < 136; x += 4) R(c, x, 23, 1, 14, "#8a8a9a"); R(c, 104, 29, 32, 1, "#8a8a9a"); R(c, 105, 24, 30, 12, C.window, 0.18);
  for (const [x, y] of [[82, 33], [86, 36], [150, 34], [154, 37], [148, 38]] as const) R(c, x, y, 5, 3, C.brickDark); // rubble
  // framed red-and-gold poster
  R(c, 162, 13, 22, 20, "#f2c36b"); R(c, 164, 15, 18, 16, "#a8243a"); R(c, 170, 18, 6, 6, "#f2c36b"); R(c, 168, 26, 10, 2, "#f2e8cf"); R(c, 170, 29, 6, 1, "#f2e8cf");
  // wooden bench
  R(c, 186, 34, 22, 3, C.wood); R(c, 186, 31, 22, 2, C.woodDark); R(c, 188, 37, 2, 4, C.woodDark); R(c, 204, 37, 2, 4, C.woodDark);
  if (f.scene === "cafe") { R(c, 98, 6, 44, 6, "#241a30"); R(c, 100, 7, 40, 4, "#f2c36b"); R(c, 104, 8, 32, 2, "#241a30"); } // PIXEL CAFE station name board
}

function upperPlatform(c: Ctx) {
  R(c, 0, 42, TUNNEL_X, 9, C.stone);
  for (let x = 0; x < TUNNEL_X; x += 16) { R(c, x, 42, 1, 9, C.stoneDark); R(c, x + 8, 46, 1, 5, C.stoneDark); }
  R(c, 0, 46, TUNNEL_X, 1, C.stoneDark);
  for (const [x, y, w] of [[20, 44, 6], [120, 48, 5], [180, 43, 4]] as const) R(c, x, y, w, 2, C.stoneHi); // cracks and wear
  R(c, 70, 47, 4, 2, "#e6dfc8"); R(c, 150, 44, 3, 3, "#f2e8cf"); R(c, 151, 43, 1, 1, "#a8243a"); // a newspaper and a cup
  yellowStrip(c, 0, 49, TUNNEL_X);
}

function yellowStrip(c: Ctx, x: number, y: number, w: number) {
  R(c, x, y, w, 3, C.yellow); R(c, x, y + 2, w, 1, C.yellowDark);
  for (let i = x + 1; i < x + w; i += 3) R(c, i, y, 1, 1, C.yellowDark); // the tactile studs
}

function trench(c: Ctx) {
  R(c, 0, 52, SCENE_W, 54, "#17121f"); // dark recessed bed
  R(c, 0, 52, SCENE_W, 8, "#2e2640"); R(c, 0, 59, SCENE_W, 1, "#0f0b16"); // the platform's vertical face
  for (let x = 0; x < SCENE_W; x += 7) R(c, x, 84 + (x % 2), 3, 16, "#3b2c22"); // wooden sleepers
  R(c, 0, 82, SCENE_W, 4, "#0d0a12"); // gravel shadow
  for (let x = 0; x < SCENE_W; x += 5) R(c, x, 100 + (x % 3), 1, 1, "#2a2438");
  for (const y of [87, 97]) { R(c, 0, y, SCENE_W, 2, "#9a9ab0"); R(c, 0, y, SCENE_W, 1, "#c8c8d8"); R(c, 0, y + 2, SCENE_W, 1, "#3a3a4a"); } // two steel rails
}

function tunnel(c: Ctx, tick: number) {
  R(c, TUNNEL_X - 6, 40, SCENE_W - TUNNEL_X + 6, 66, "#3a2d4d"); // brick surround
  for (let y = 40; y < 106; y += 4) R(c, TUNNEL_X - 6, y, SCENE_W - TUNNEL_X + 6, 1, C.mortar);
  R(c, TUNNEL_X, 46, SCENE_W - TUNNEL_X, 58, "#020105"); // the dark mouth
  R(c, TUNNEL_X - 4, 44, 3, 62, "#6a6a82"); R(c, TUNNEL_X - 4, 44, SCENE_W - TUNNEL_X + 4, 3, "#6a6a82"); R(c, TUNNEL_X + 8, 47, 2, 57, "#4a4a62"); // steel girder frame
  for (let y = 50; y < 104; y += 8) R(c, TUNNEL_X - 4, y, 3, 1, "#2a2a3a"); // rivets
  // small red caged lantern with a crimson glow on the brick
  const pulse = tick % 8 < 5 ? 1 : 0.6;
  R(c, TUNNEL_X - 22, 54, 24, 22, "#ff2a2a", 0.06 * pulse); R(c, TUNNEL_X - 16, 59, 12, 12, "#ff2a2a", 0.1 * pulse);
  R(c, TUNNEL_X - 12, 58, 6, 9, "#2a1414"); R(c, TUNNEL_X - 11, 59, 4, 7, "#ff3b3b", pulse); R(c, TUNNEL_X - 10, 60, 2, 3, "#ffb0a0"); R(c, TUNNEL_X - 12, 62, 6, 1, "#2a1414");
  R(c, TUNNEL_X + 3, 56, 1, 6, "#8a0000", 0.8 * pulse); // a red speck deep inside
}

/** Draws the train (and the character while they stand in its doorway). */
function train(c: Ctx, f: ArrivalFrame, sprite: CanvasImageSource) {
  const x = Math.round(f.trainX), W = TRAIN_W;
  if (x > SCENE_W || x + W < -40) return;
  const roofY = 58, wallY = 76, wallH = 22;
  // headlight cones sweep forward along the rails (behind the nose, so draw first)
  const hx = x + W, sweep = Math.sin(f.tick / 3) * 3;
  for (let i = 0; i < 46; i += 2) { const spread = 2 + i * 0.22; R(c, hx + i, 91 + sweep * (i / 46) - spread, 2, spread * 2, "#ffe9a0", 0.34 - i * 0.006); }
  // roof: dark slate steel with rivets, HVAC pods, marker lights and slit windows
  R(c, x + 12, roofY, W - 12, wallY - roofY, C.slate); R(c, x + 12, roofY, W - 12, 2, C.slateHi); R(c, x + 12, wallY - 2, W - 12, 2, "#2a2640");
  for (let rx = x + 16; rx < x + W - 8; rx += 9) { R(c, rx, roofY + 4, 1, 1, "#9a96b8"); R(c, rx, roofY + 13, 1, 1, "#9a96b8"); }
  for (const px of [x + 30, x + 80, x + 124]) { R(c, px, roofY + 5, 22, 10, "#2a2640"); R(c, px + 1, roofY + 4, 22, 9, C.slateHi); for (let v = 0; v < 4; v++) R(c, px + 3, roofY + 6 + v * 2, 18, 1, "#1a1730"); } // pods with louvres
  R(c, x + W - 16, roofY + 3, 3, 3, "#ffb020"); R(c, x + W - 16, roofY + 2, 3, 1, "#ff7a1a"); R(c, x + W - 16, roofY + 13, 3, 3, "#ffb020"); R(c, x + W - 16, roofY + 12, 3, 1, "#ff7a1a"); // amber marker lights and beacon caps
  R(c, x + W - 9, roofY + 6, 6, 2, C.window); R(c, x + W - 9, roofY + 11, 6, 2, C.window); // warm roof slits
  // black accordion bellows on the left
  R(c, x, roofY + 2, 12, wallH + 18, "#0b0912"); for (let b = 0; b < 12; b += 3) R(c, x + b, roofY + 2, 1, wallH + 18, "#26213a");
  // side wall: deep teal steel with seams and weathering
  R(c, x + 12, wallY, W - 12, wallH, C.teal); R(c, x + 12, wallY, W - 12, 2, C.tealHi); R(c, x + 12, wallY + wallH - 5, W - 12, 5, C.tealDark);
  for (let sx = x + 38; sx < x + 140; sx += 24) R(c, sx, wallY + 2, 1, wallH - 2, C.tealDark);
  R(c, x + 12, wallY + wallH - 6, W - 12, 1, "#f2c36b", 0.6); // trim stripe
  for (const [wx, wy, ww] of [[50, 6, 3], [96, 4, 4], [118, 8, 2]] as const) R(c, x + wx, wallY + wy, ww, 9, C.tealDark, 0.7); // streaks
  // cab front on the right: riveted, flat, with two headlights
  R(c, x + 162, wallY - 2, 14, wallH + 2, "#27677a"); R(c, x + 162, wallY - 2, 14, 2, C.tealHi); R(c, x + 164, wallY + 3, 9, 8, C.doorBlue); R(c, x + 165, wallY + 4, 7, 6, C.window, 0.75);
  for (const ry of [wallY + 1, wallY + 13, wallY + 18]) { R(c, x + 164, ry, 1, 1, "#9ad0dc"); R(c, x + 172, ry, 1, 1, "#9ad0dc"); }
  for (const hy of [wallY + 13, wallY + 17]) { R(c, x + 173, hy - 1, 5, 4, "#ffe9a0", 0.35); R(c, x + 174, hy, 3, 2, "#fffbe0"); }
  // four big warm windows, with glow spilling onto the platform edge below
  for (let i = 0; i < 4; i++) {
    const wx = x + 42 + i * 24;
    R(c, wx - 1, wallY + 3, 22, 11, C.doorBlue); R(c, wx, wallY + 4, 20, 9, C.window); R(c, wx, wallY + 4, 20, 2, C.windowHi); R(c, wx + 9, wallY + 4, 1, 9, "#e8a838");
    R(c, wx - 2, EDGE_Y + 3, 24, 8, C.window, 0.09); R(c, wx - 4, EDGE_Y + 3, 28, 14, C.window, 0.05);
  }
  // recessed sliding double doors, left and right of the window bank
  for (const dc of [DOOR_L, DOOR_R]) door(c, x + dc, wallY, f.doors);
  // the character while inside a doorway: in front of the dark interior, behind the sliding leaves
  if (f.char.visible && f.char.y <= 100) {
    const cx = f.char.x;
    c.drawImage(sprite, 0, 0, 32, 32, Math.round(cx - CHAR_SIZE / 2), Math.round(f.char.y - CHAR_SIZE), CHAR_SIZE, CHAR_SIZE);
  }
  leaves(c, x + DOOR_L, wallY, f.doors); leaves(c, x + DOOR_R, wallY, f.doors);
}

const DOOR_W = 20;
function door(c: Ctx, cx: number, wallY: number, open: number) {
  R(c, cx - DOOR_W / 2 - 1, wallY + 1, DOOR_W + 2, 22, "#0a1230"); // recess frame
  R(c, cx - DOOR_W / 2, wallY + 2, DOOR_W, 20, open > 0 ? "#2a2440" : C.doorBlue); // dark interior when open
  if (open > 0) R(c, cx - DOOR_W / 2, wallY + 2, DOOR_W, 20, C.window, 0.12 * open); // a little warm light inside
}
function leaves(c: Ctx, cx: number, wallY: number, open: number) {
  const half = DOOR_W / 2, slide = Math.round((half - 1) * open), w = half - slide;
  if (w <= 0) return;
  for (const side of [-1, 1] as const) {
    const lx = side < 0 ? cx - half : cx + half - w;
    R(c, lx, wallY + 2, w, 20, C.doorBlue); R(c, lx, wallY + 2, w, 1, C.doorHi); if (w > 4) R(c, side < 0 ? lx + 2 : lx + w - 5, wallY + 5, 3, 7, C.window); // door window
  }
}

function lowerPlatform(c: Ctx, f: ArrivalFrame) {
  R(c, 0, EDGE_Y, SCENE_W, SCENE_H - EDGE_Y, C.stone);
  R(c, 0, EDGE_Y, SCENE_W, 1, "#2e2640");
  for (let y = EDGE_Y + 4; y < SCENE_H; y += 13) { R(c, 0, y, SCENE_W, 1, C.stoneDark); for (let x = ((y / 13) % 2) * 9; x < SCENE_W; x += 20) R(c, x, y, 1, 13, C.stoneDark); }
  for (const [x, y, w] of [[60, 118, 7], [150, 132, 5], [30, 138, 6], [190, 112, 4]] as const) { R(c, x, y, w, 1, C.stoneDark); R(c, x + 2, y + 1, 1, 2, C.stoneDark); } // cracks
  R(c, 104, 126, 5, 3, "#e6dfc8"); R(c, 168, 134, 4, 3, "#f2e8cf"); R(c, 169, 133, 2, 1, "#a8243a"); R(c, 80, 112, 3, 3, "#f2e8cf"); // newspapers, cups
  yellowStrip(c, 0, EDGE_Y - 1, SCENE_W);
  // luggage near the edge: trunk, suitcase, hat box
  const lx = f.scene === "depart" ? 8 : 112;
  R(c, lx, 113, 20, 12, C.woodDark); R(c, lx + 1, 114, 18, 10, "#7a4a2a"); R(c, lx + 1, 114, 18, 2, "#9a6a3a"); R(c, lx + 5, 114, 2, 10, "#2a1a10"); R(c, lx + 13, 114, 2, 10, "#2a1a10"); R(c, lx + 8, 118, 4, 3, "#f2c36b");
  R(c, lx + 22, 116, 12, 9, "#1f5565"); R(c, lx + 23, 117, 10, 7, "#2d7388"); R(c, lx + 26, 114, 4, 2, "#0f2a33"); R(c, lx + 26, 119, 4, 1, "#f2c36b");
  R(c, lx + 36, 119, 7, 6, "#a8243a"); R(c, lx + 36, 119, 7, 1, "#d9304a");
}

function departuresPost(c: Ctx) {
  R(c, 224, 108, 3, 34, "#241a30"); R(c, 212, 104, 28, 10, "#241a30"); R(c, 213, 105, 26, 8, "#1e5fd0"); R(c, 216, 108, 20, 2, "#f2e8cf"); R(c, 216, 111, 12, 1, "#f2e8cf");
}

/** Pixel Cafe's warm storefront on the foreground platform, right beside the stop. */
function cafeFront(c: Ctx, tick: number) {
  const x = 204, w = 52;
  R(c, x - 2, 100, w + 2, 44, "#6a4232"); R(c, x, 102, w, 42, "#8a5a44");
  for (let y = 104; y < SCENE_H; y += 5) R(c, x, y, w, 1, "#74483a");
  R(c, x + 2, 94, w - 2, 9, "#241a30"); R(c, x + 4, 96, w - 6, 5, "#f2c36b"); R(c, x + 8, 97, 18, 3, "#241a30"); R(c, x + 28, 97, 16, 3, "#241a30"); // sign
  for (let i = 0; i < w; i += 6) { R(c, x + i, 104, 3, 8, "#d9304a"); R(c, x + i + 3, 104, 3, 8, "#f2e8cf"); } // awning
  R(c, x, 112, w, 2, "#000", 0.3);
  R(c, x + 4, 118, 14, 14, "#241a30"); R(c, x + 5, 119, 12, 12, "#ffd66b"); R(c, x + 5, 119, 12, 12, "#fff", 0.1); R(c, x + 11, 119, 1, 12, "#b8803a"); // window
  const dx = CAFE_DOOR_X - 12;
  R(c, dx - 1, 116, 26, 28, "#241a30"); R(c, dx, 117, 24, 27, "#ffcf6a"); R(c, dx + 11, 117, 2, 27, "#7a4a2a"); R(c, dx + 2, 119, 8, 12, "#fff0b0", 0.55); R(c, dx + 14, 119, 8, 12, "#fff0b0", 0.55); R(c, dx + 9, 130, 2, 2, "#241a30"); R(c, dx + 14, 130, 2, 2, "#241a30"); // lit double doors
  R(c, dx - 10, 130, 56, 14, "#ffcf6a", tick % 6 < 3 ? 0.1 : 0.07); // warm light across the paving
}
