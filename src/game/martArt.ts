import * as Phaser from "phaser";
import { ellipse, make, rect, type Ctx } from "./art";
import { WALL_H, WORLD_H, WORLD_W } from "./constants";

// Pixel Mart art, drawn in code like the rest of the cafe: glass-door beverage coolers, a snack rack, a slushie machine,
// the register counter, the corner-store floor, and the golden bean and king crown.
const OUT = "#0a0716";

function drawCooler(c: Ctx) {
  const W = 48, H = 76;
  ellipse(c, "#00000055", W / 2, H - 2, 22, 3);
  rect(c, OUT, 0, 4, W, H - 6); rect(c, "#2a3a4a", 1, 5, W - 2, H - 8);
  rect(c, "#58e1ff", 2, 6, W - 4, 3); rect(c, "#fff6e0", 6, 7, W - 12, 1); // lit header
  rect(c, OUT, 4, 12, W - 8, H - 22); rect(c, "#9fd8f0", 5, 13, W - 10, H - 24); // glass door
  rect(c, "#ffffff44", 7, 14, 4, H - 26); // glare
  const cans = ["#0a0a0a", "#f2c36b", "#58a6e0", "#2f9e5b", "#d9304a"]; // Beast, Popstar and friends
  for (let row = 0; row < 3; row++) for (let k = 0; k < 4; k++) {
    const x = 7 + k * 9, y = 16 + row * 17;
    rect(c, OUT, x, y, 7, 13); rect(c, cans[(row + k) % cans.length], x + 1, y + 1, 5, 11);
    if ((row + k) % cans.length === 0) rect(c, "#7fff3a", x + 2, y + 3, 3, 6); // neon green claw
    if ((row + k) % cans.length === 1) rect(c, "#0a0a0a", x + 2, y + 5, 3, 3); // star
  }
  rect(c, "#d9c8a0", W - 8, 36, 2, 10); // door handle
  rect(c, OUT, 3, H - 9, W - 6, 6); rect(c, "#3a4a5a", 4, H - 8, W - 8, 4);
}

function drawRack(c: Ctx) {
  const W = 56, H = 72;
  ellipse(c, "#00000055", W / 2, H - 2, 26, 3);
  rect(c, OUT, 1, 2, W - 2, H - 4); rect(c, "#6a4a2e", 2, 3, W - 4, H - 6);
  rect(c, "#8a6a3e", 2, 3, W - 4, 3);
  for (let shelf = 0; shelf < 4; shelf++) {
    const y = 8 + shelf * 15;
    rect(c, OUT, 3, y + 12, W - 6, 2); rect(c, "#c8a060", 3, y + 11, W - 6, 1);
    for (let k = 0; k < 4; k++) {
      const x = 5 + k * 12;
      const bags = [["#7a2fb0", "#d9304a"], ["#f2c36b", "#8a4a1a"], ["#e0c080", "#b07a30"], ["#d9304a", "#fff6e0"]];
      const [a, b] = bags[(shelf + k) % bags.length];
      rect(c, OUT, x, y + 1, 10, 11); rect(c, a, x + 1, y + 2, 8, 9); rect(c, b, x + 2, y + 4, 6, 3); rect(c, "#ffffff55", x + 1, y + 2, 2, 8);
    }
  }
  rect(c, OUT, 1, H - 6, W - 2, 4); rect(c, "#3a2a1a", 2, H - 5, W - 4, 2);
}

function drawSlushie(c: Ctx) {
  const W = 44, H = 60;
  ellipse(c, "#00000055", W / 2, H - 2, 20, 3);
  rect(c, OUT, 2, 4, W - 4, H - 8); rect(c, "#3a3a50", 3, 5, W - 6, H - 10);
  rect(c, "#ff5fa8", 3, 5, W - 6, 4); // header
  // two flavour tanks, blue raz and red
  for (const [x, col] of [[6, "#2fa8ff"], [24, "#ff4a6a"]] as const) {
    rect(c, OUT, x, 12, 14, 24); rect(c, col, x + 1, 13, 12, 22); rect(c, "#ffffff77", x + 2, 14, 3, 18);
    for (let i = 0; i < 4; i++) rect(c, "#ffffffaa", x + 3 + (i * 3) % 8, 18 + i * 4, 2, 1);
  }
  rect(c, "#d9c8a0", 10, 38, 5, 3); rect(c, "#d9c8a0", 28, 38, 5, 3); // taps
  rect(c, OUT, 8, 44, 28, 10); rect(c, "#1a1a2a", 9, 45, 26, 8); // drip tray
  rect(c, "#9fd8f0", 17, 40, 10, 8); rect(c, "#2fa8ff", 18, 42, 8, 5); // a cup
}

function drawCounter(c: Ctx) {
  const W = 120, H = 48;
  ellipse(c, "#00000055", W / 2, H - 2, 56, 3);
  rect(c, OUT, 0, 14, W, H - 16); rect(c, "#5a3a22", 1, 15, W - 2, H - 18);
  rect(c, "#d9c8a0", 0, 8, W, 8); rect(c, "#fff6e0", 0, 8, W, 2); // counter top
  rect(c, OUT, 0, 7, W, 1);
  for (let i = 0; i < 6; i++) rect(c, "#3a2412", 6 + i * 19, 22, 14, 18);
  // register on the left, ticket spinner and lottery-style tickets on the right
  rect(c, OUT, 10, 0, 26, 12); rect(c, "#3a3a50", 11, 1, 24, 10); rect(c, "#7fe0a9", 14, 2, 14, 4); rect(c, "#d9304a", 30, 4, 3, 3);
  rect(c, OUT, 78, 2, 30, 6); for (let i = 0; i < 4; i++) rect(c, ["#f2c36b", "#7fe0a9", "#58e1ff", "#ff5fa8"][i], 80 + i * 7, 3, 6, 4); // scratch-off fan
  rect(c, "#ffffff", 50, 4, 16, 4); rect(c, "#d9304a", 52, 5, 12, 2); // a gum display
}

function drawBean(c: Ctx) {
  ellipse(c, OUT, 8, 8, 7, 8); ellipse(c, "#f2c36b", 8, 8, 6, 7); ellipse(c, "#ffe9a0", 7, 6, 3, 4);
  rect(c, "#b07a10", 8, 3, 1, 10); rect(c, "#fff6e0", 5, 4, 2, 2);
}

function drawCrown(c: Ctx) {
  rect(c, OUT, 0, 4, 20, 10);
  rect(c, "#f2c36b", 1, 8, 18, 5); rect(c, "#ffe9a0", 1, 8, 18, 1);
  for (const x of [1, 8, 15]) { rect(c, OUT, x - 1, 0, 6, 9); rect(c, "#f2c36b", x, 1, 4, 8); rect(c, "#ffe9a0", x, 1, 1, 6); }
  rect(c, "#d9304a", 9, 9, 2, 2); rect(c, "#58e1ff", 4, 10, 2, 2); rect(c, "#7fe0a9", 14, 10, 2, 2);
}

export function buildMartTextures(scene: Phaser.Scene) {
  make(scene, "mart_cooler", 48, 76, drawCooler);
  make(scene, "mart_rack", 56, 72, drawRack);
  make(scene, "mart_slushie", 44, 60, drawSlushie);
  make(scene, "mart_counter", 120, 48, drawCounter);
  make(scene, "store_bg", WORLD_W, WORLD_H, drawStoreHall);
  make(scene, "store_front", 128, 96, drawStoreFront);
  make(scene, "store_exit", 96, 40, drawStoreExit);
  make(scene, "store_kiosk", 40, 64, drawKiosk);
  make(scene, "store_console_ps5", 48, 52, drawConsole("#f4f6ff", "#58b8ff", true));
  make(scene, "store_console_xbox", 48, 52, drawConsole("#16181c", "#5aff3a", false));
  make(scene, "golden_bean", 16, 16, drawBean);
  make(scene, "king_crown", 20, 14, drawCrown);
}

const YEL = "#f2c200";

/** The superstore: white-and-grey floor tiles, a cream back wall with a yellow band, and black/yellow hazard-stripe baseboards. */
function drawStoreHall(c: Ctx) {
  rect(c, "#efe9d8", 0, 0, WORLD_W, WALL_H);
  rect(c, YEL, 0, WALL_H - 26, WORLD_W, 14);
  for (let x = 0; x < WORLD_W; x += 24) rect(c, OUT, x, WALL_H - 26, 12, 14); // black and yellow stripes
  rect(c, "#c8c0a8", 0, WALL_H - 12, WORLD_W, 12);
  for (let y = WALL_H; y < WORLD_H; y += 32) for (let x = 0; x < WORLD_W; x += 32) rect(c, ((x + y) / 32) % 2 ? "#e4e8ea" : "#cfd6da", x, y, 32, 32);
  rect(c, "#00000018", 0, WALL_H, WORLD_W, 6);
  // yellow lane lines to the registers
  for (let x = 40; x < WORLD_W - 40; x += 40) rect(c, YEL, x, 612, 20, 3);
  rect(c, OUT, 0, WORLD_H - 12, WORLD_W, 12);
  for (let x = 0; x < WORLD_W; x += 24) rect(c, YEL, x, WORLD_H - 12, 12, 12);
}

function drawStoreFront(c: Ctx) {
  const W = 128, H = 96;
  ellipse(c, "#00000055", W / 2, H - 2, 58, 3);
  rect(c, OUT, 0, 20, W, H - 22); rect(c, "#c8c0a8", 2, 22, W - 4, H - 26);
  for (let i = 0; i < 16; i++) { rect(c, i % 2 ? OUT : YEL, i * 8, 0, 8, 20); rect(c, i % 2 ? OUT : YEL, i * 8 + 1, 20, 6, 4); } // the striped awning
  rect(c, OUT, 10, 28, 50, 56); rect(c, "#9fd8f0", 12, 30, 46, 52); rect(c, "#ffffff55", 15, 32, 5, 46); // left glass door
  rect(c, OUT, 68, 28, 50, 56); rect(c, "#9fd8f0", 70, 30, 46, 52); rect(c, "#ffffff55", 73, 32, 5, 46);
  rect(c, OUT, 62, 28, 4, 56); rect(c, YEL, 62, 28, 4, 56); // the join
  rect(c, YEL, 44, 52, 3, 12); rect(c, YEL, 79, 52, 3, 12);
  rect(c, OUT, 4, 84, W - 8, 8); rect(c, YEL, 6, 85, W - 12, 6);
}

function drawStoreExit(c: Ctx) {
  const W = 96, H = 40;
  rect(c, OUT, 0, 0, W, H); rect(c, "#9fd8f0", 2, 2, 42, H - 4); rect(c, "#9fd8f0", 52, 2, 42, H - 4);
  rect(c, "#ffffff55", 5, 4, 4, H - 8); rect(c, "#ffffff55", 55, 4, 4, H - 8);
  rect(c, YEL, 44, 0, 8, H); for (let i = 0; i < 6; i++) rect(c, OUT, 44, i * 7, 8, 3);
}

function drawKiosk(c: Ctx) {
  const W = 40, H = 64;
  ellipse(c, "#00000055", W / 2, H - 2, 18, 3);
  rect(c, OUT, 4, 2, 32, H - 4); rect(c, YEL, 5, 3, 30, H - 6);
  rect(c, OUT, 8, 8, 24, 20); rect(c, "#1a2a3a", 9, 9, 22, 18); rect(c, "#58e1ff", 11, 12, 18, 2); rect(c, "#f2c36b", 11, 17, 12, 2); rect(c, "#ff5fa8", 11, 21, 15, 2);
  rect(c, OUT, 8, 32, 24, 4); for (let i = 0; i < 3; i++) rect(c, "#3a3a46", 9 + i * 8, 38, 6, 6); // a keypad
  rect(c, OUT, 5, 50, 30, 10); for (let i = 0; i < 5; i++) rect(c, i % 2 ? OUT : YEL, 6 + i * 6, 52, 6, 6);
}

/** A console on a display stand: a tower with a glowing strip and a controller. */
const drawConsole = (body: string, glow: string, white: boolean) => (c: Ctx) => {
  const W = 48, H = 52;
  ellipse(c, "#00000055", W / 2, H - 2, 22, 3);
  rect(c, OUT, 6, 30, 36, 20); rect(c, YEL, 7, 31, 34, 18); rect(c, OUT, 7, 31, 34, 3); // the stand
  rect(c, OUT, 14, 2, 20, 30); rect(c, body, 15, 3, 18, 28);
  rect(c, white ? "#2a2a34" : "#26282e", 22, 3, 4, 28); // the slit
  rect(c, glow, 16, 8, 2, 20); rect(c, glow, 30, 8, 2, 20);
  rect(c, "#ffffff55", 15, 3, 3, 8);
  rect(c, OUT, 30, 38, 12, 6); rect(c, white ? "#e8ecff" : "#303238", 31, 39, 10, 4); rect(c, glow, 34, 40, 2, 2); // a controller
};

/** Dr. Sketchy's crate table: a dark board with four glowing vials (one for each flavour of trouble). */
function drawVials(c: Ctx) {
  const W = 64, H = 40;
  ellipse(c, "#00000066", W / 2, H - 2, 30, 3);
  rect(c, OUT, 2, 18, W - 4, H - 20); rect(c, "#3a2a1a", 3, 19, W - 6, H - 22); rect(c, "#5a4228", 3, 19, W - 6, 3);
  rect(c, OUT, 6, 30, 8, 8); rect(c, "#2a1a10", 7, 31, 6, 6);
  for (const [x, col] of [[8, "#9a5cff"], [20, "#ff5fa8"], [32, "#ff3a3a"], [44, "#58e1ff"]] as const) {
    rect(c, OUT, x, 4, 10, 16); rect(c, "#cfe0e8", x + 1, 5, 8, 14); rect(c, col, x + 1, 9, 8, 10); rect(c, "#ffffff", x + 2, 6, 2, 8); rect(c, "#8a6a3e", x + 2, 2, 6, 3);
  }
}
/** A beaded curtain over the doorway: coloured strands that sway (the scene gives them a gentle wobble). */
function drawCurtain(c: Ctx) {
  rect(c, OUT, 0, 0, 10, 52);
  for (let i = 0; i < 5; i++) for (let y = 2; y < 52; y += 4) rect(c, ["#7a3a9a", "#9a5cc8", "#5a2a7a", "#c070d8"][(i + y / 4) % 4], 1 + i * 2, y, 1, 3);
  rect(c, "#d9b85a", 0, 0, 10, 2);
}
export function buildAlleyTextures(scene: Phaser.Scene) {
  make(scene, "store_vials", 64, 40, drawVials);
  make(scene, "store_curtain", 10, 52, drawCurtain);
}
