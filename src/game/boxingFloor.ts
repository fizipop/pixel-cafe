import * as Phaser from "phaser";
import { TILE, WALL_H, WORLD_H, WORLD_W } from "./constants";
import type { FloorBuilder } from "./arcadeFloor";
import { BOARD, BOX_SOLIDS, CANVAS, CORNERS, RING, X8 } from "./boxingLayout";
import { STAIRS } from "@/shared/floors";

const label = (scene: Phaser.Scene, x: number, y: number, text: string, color: string, size = 14) =>
  scene.add.text(x, y, text, { fontFamily: "VT323, monospace", fontSize: `${size}px`, color, stroke: "#05030c", strokeThickness: 3 }).setOrigin(0.5, 1).setResolution(3);

/** Floor 8, Fight Night Boxing Club: dark arena, a spotlit ring with ropes and corner pads, bleachers and a scoreboard. The fight itself is drawn by the Boxing HUD (it is server-run, see src/shared/boxing.ts). */
export function buildBoxingFloor(b: FloorBuilder) {
  const { scene } = b;
  const g = scene.add.graphics().setDepth(0);
  // arena floor: dark boards with a faint spotlight pool under the ring
  g.fillStyle(0x140a18, 1).fillRect(X8, 0, WORLD_W, WORLD_H);
  for (let x = 0; x < WORLD_W; x += 32) g.fillStyle(x / 32 % 2 ? 0x1a0e20 : 0x170c1c, 1).fillRect(X8 + x, WALL_H, 32, WORLD_H - WALL_H);
  g.fillStyle(0x3a1a3a, 0.5).fillEllipse(RING.x + RING.w / 2, RING.y + RING.h / 2 + 30, RING.w + 180, RING.h + 150);
  // back wall with banners
  g.fillStyle(0x24102c, 1).fillRect(X8, 0, WORLD_W, WALL_H);
  g.fillStyle(0x0c0612, 1).fillRect(X8, WALL_H - 6, WORLD_W, 6);
  for (const [bx, col] of [[X8 + 120, 0xd9304a], [X8 + 270, 0x2f6fd9], [X8 + 754, 0x2f6fd9], [X8 + 904, 0xd9304a]] as const) {
    g.fillStyle(col, 1).fillRect(bx - 24, 14, 48, 58).fillStyle(0xf2c36b, 1).fillRect(bx - 24, 14, 48, 5).fillRect(bx - 24, 67, 48, 5);
    g.fillStyle(0xffffff, 0.9).fillRect(bx - 8, 30, 16, 5).fillRect(bx - 4, 30, 8, 28);
  }
  b.solid(X8, 0, WORLD_W, WALL_H);
  b.solid(X8, 0, TILE, WORLD_H);
  b.solid(X8 + WORLD_W - TILE, 0, TILE, WORLD_H);
  b.solid(X8, WORLD_H - TILE, WORLD_W, TILE);

  const sign = label(scene, X8 + WORLD_W / 2, 40, "🥊  F I G H T   N I G H T  🥊", "#ffd8a0", 26).setDepth(WALL_H + 2);
  sign.setShadow(0, 0, "#d9304a", 10, true, true);
  scene.tweens.add({ targets: sign, alpha: { from: 0.7, to: 1 }, duration: 1500, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });

  // bleachers on both sides: stepped benches with a crowd of little silhouettes
  const stands = scene.add.graphics().setDepth(140);
  for (const sx of [X8 + 40, X8 + 834]) {
    for (let row = 0; row < 4; row++) {
      const y = 140 + row * 74;
      stands.fillStyle(0x3a2438, 1).fillRect(sx, y + 40, 150, 24).fillStyle(0x5a3a52, 1).fillRect(sx, y + 40, 150, 5);
      for (let i = 0; i < 6; i++) {
        const hx = sx + 14 + i * 24 + ((row * 7 + i * 5) % 6), hue = [0xd9a066, 0xa86a44, 0xf2c36b, 0x8a5a3a, 0xe0b090][(row + i) % 5];
        stands.fillStyle([0xd9304a, 0x2f6fd9, 0x7fe0a9, 0xf2c36b, 0xc06bff][(row * 2 + i) % 5], 1).fillRect(hx - 7, y + 20, 14, 20);
        stands.fillStyle(hue, 1).fillRect(hx - 5, y + 8, 10, 12);
      }
    }
  }
  for (const s of BOX_SOLIDS.slice(1)) b.solid(s.x, s.y, s.w, s.h);

  // the ring: apron, skirt, canvas, ropes, corner posts and pads
  const ring = scene.add.graphics().setDepth(RING.y + RING.h);
  ring.fillStyle(0x0a0716, 1).fillRect(RING.x - 6, RING.y + 22, RING.w + 12, RING.h - 6);
  ring.fillStyle(0x5a3a52, 1).fillRect(RING.x, RING.y + 30, RING.w, RING.h - 22); // the apron
  ring.fillStyle(0x2a1a2a, 1).fillRect(RING.x, RING.y + RING.h - 22, RING.w, 22); // the skirt
  ring.fillStyle(0xf2c36b, 1).fillRect(RING.x, RING.y + RING.h - 24, RING.w, 3);
  ring.fillStyle(0xe8e0d0, 1).fillRect(CANVAS.x, CANVAS.y, CANVAS.w, CANVAS.h); // the canvas
  ring.fillStyle(0xd9304a, 0.18).fillRect(CANVAS.x, CANVAS.y, CANVAS.w / 2, CANVAS.h);
  ring.fillStyle(0x2f6fd9, 0.18).fillRect(CANVAS.x + CANVAS.w / 2, CANVAS.y, CANVAS.w / 2, CANVAS.h);
  ring.lineStyle(3, 0x8a7a68, 1).strokeRect(CANVAS.x + 14, CANVAS.y + 12, CANVAS.w - 28, CANVAS.h - 24);
  ring.fillStyle(0x6a5a48, 1).fillCircle(CANVAS.x + CANVAS.w / 2, CANVAS.y + CANVAS.h / 2, 26);
  ring.fillStyle(0xe8e0d0, 1).fillCircle(CANVAS.x + CANVAS.w / 2, CANVAS.y + CANVAS.h / 2, 22);
  const front = scene.add.graphics().setDepth(RING.y + RING.h + 40);
  for (const [i, y] of [RING.y + RING.h - 62, RING.y + RING.h - 44, RING.y + RING.h - 26].entries()) front.fillStyle(i === 1 ? 0xf0f0f0 : 0xd9304a, 1).fillRect(RING.x + 8, y, RING.w - 16, 3); // front ropes
  for (const c of CORNERS) {
    front.fillStyle(0x0a0716, 1).fillRect(c.post.x - 8, c.post.y - 70, 16, 76);
    front.fillStyle(c.color, 1).fillRect(c.post.x - 6, c.post.y - 68, 12, 70).fillStyle(0xffffff, 0.35).fillRect(c.post.x - 6, c.post.y - 68, 3, 70);
    front.fillStyle(0xf2c36b, 1).fillRect(c.post.x - 9, c.post.y - 72, 18, 5);
    const lab = label(scene, c.spot.x, c.spot.y - 24, c.name, c.css, 16).setDepth(c.spot.y + 200);
    scene.tweens.add({ targets: lab, alpha: { from: 0.65, to: 1 }, duration: 900, yoyo: true, repeat: -1 });
    scene.add.graphics().setDepth(c.spot.y - 1).fillStyle(c.color, 0.45).fillEllipse(c.spot.x, c.spot.y + 6, 62, 22); // the corner's glowing pad
  }
  const s0 = BOX_SOLIDS[0]; b.solid(s0.x, s0.y, s0.w, s0.h);

  // spotlights and the hanging scoreboard
  for (const dx of [-120, 0, 120]) scene.add.image(RING.x + RING.w / 2 + dx, RING.y + 60, "glow").setScale(5).setTint(0xffe9b0).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.16).setDepth(90001);
  scene.add.rectangle(BOARD.x, BOARD.y + 12, 250, 52, 0x0a0716).setStrokeStyle(3, 0x5a3a52).setDepth(WALL_H + 3);
  boardText = scene.add.text(BOARD.x, BOARD.y + 12, "STEP INTO A CORNER (E)", { fontFamily: "VT323, monospace", fontSize: "22px", color: "#ffd8a0" }).setOrigin(0.5).setResolution(3).setDepth(WALL_H + 4);

  // the elevator back down
  const lift = STAIRS[8];
  b.place("elevator_down", lift.x, lift.y);
  b.solid(lift.solid.x, lift.solid.y, lift.solid.w, lift.solid.h);
  label(scene, lift.x + lift.w / 2, lift.y - 2, "ELEVATOR ▼", "#7fe0a9").setDepth(lift.y + lift.h + 1);
}

let boardText: Phaser.GameObjects.Text | null = null;
/** The hanging scoreboard's words (the scene sets them from the live ring state). */
export function setBoardText(text: string) { if (boardText && boardText.scene && boardText.text !== text) boardText.setText(text); }
