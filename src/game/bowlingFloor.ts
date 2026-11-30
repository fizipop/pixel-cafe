import * as Phaser from "phaser";
import { FLOOR2_X } from "@/shared/floors";
import { ALL_PINS, LANES, PINS, type BowlCallout, type LaneView } from "@/shared/bowling";
import type { LiveStore } from "@/net/live";
import { BENCH, BOWL, BOWL_BENCHES, BOWL_RETURNS, MACHINES, bowlSolids, pinSpot } from "./arcadeLayout";
import type { FloorBuilder } from "./arcadeFloor";

const NEON = [0x58e1ff, 0xff5fa8];
/** The pin deck of each lane as sprites: a pin that is knocked down is thrown aside (so everyone watches the same roll), then the rack resets. */
type LaneGfx = { pins: Phaser.GameObjects.Image[]; mask: number; seq: number; ball: Phaser.GameObjects.Image; board: Phaser.Textures.CanvasTexture };

/**
 * Builds the bowling alley's furniture on Floor 2 (the floor texture itself is drawn with the rest of the arcade) and keeps its six
 * lanes in step with the server: pins, a rolling ball and a live scoreboard on each lane's stand, for everyone on the floor.
 */
export function buildBowlingAlley(b: FloorBuilder, live: LiveStore | null) {
  const { scene } = b;
  scene.add.image(FLOOR2_X, BOWL.y0, "bowl_bg").setOrigin(0).setDepth(1);
  BOWL_BENCHES.forEach((bn) => b.place("bowl_bench", bn.x, bn.y).setDepth(bn.y + BENCH.h));
  for (const r of BOWL_RETURNS) b.place("bowl_return", r.x, r.y).setDepth(r.y + r.h);
  for (const s of bowlSolids()) b.solid(s.x, s.y, s.w, s.h); // the lane block, ball returns and benches
  const gfx: LaneGfx[] = [];
  for (let i = 0; i < LANES; i++) {
    const m = MACHINES.find((q) => q.id === `bowl-${i}`)!;
    const cx = BOWL.laneCx(i), tint = NEON[i % 2];
    b.place("bowl_stand", m.x, m.y);
    b.solid(m.solid.x, m.solid.y, m.solid.w, m.solid.h);
    // the lane's overhead light and a soft glow on the pin deck
    const g1 = scene.add.image(cx, 1330, "glow").setScale(2.4, 3.8).setTint(tint).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.07).setDepth(90001);
    scene.tweens.add({ targets: g1, alpha: { from: 0.05, to: 0.1 }, duration: 1500 + i * 130, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
    scene.add.image(cx, BOWL.headY + 28, "glow").setScale(1.6, 1.1).setTint(0xfff2c0).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.18).setDepth(90001);
    scene.add.image(m.x + m.w / 2, m.y + 30, "glow").setScale(0.9).setTint(tint).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.28).setDepth(90001);
    // the pins
    const pins = PINS.map((p) => { const s = pinSpot(i, p); return scene.add.image(s.x, s.y + 8, "bowl_pin").setOrigin(0.5, 1).setDepth(s.y + 8); });
    const ball = scene.add.image(cx, BOWL.foulY, "bowl_ball").setOrigin(0.5, 0.5).setVisible(false).setDepth(BOWL.foulY + 400);
    // the stand's scoreboard
    const key = `bowl_board_${i}`;
    const board = scene.textures.exists(key) ? (scene.textures.get(key) as Phaser.Textures.CanvasTexture) : scene.textures.createCanvas(key, 34, 26)!;
    scene.add.image(m.x + 5, m.y + 4, key).setOrigin(0).setDepth(m.y + 40);
    gfx.push({ pins, mask: ALL_PINS, seq: 0, ball, board });
    drawBoard(board, i, null);
  }
  if (!live) return;
  const apply = (lanes: LaneView[]) => {
    for (const v of lanes) {
      const g = gfx[v.lane]; if (!g) continue;
      if (v.seq !== g.seq || v.standing !== g.mask) { roll(scene, g, v); g.seq = v.seq; g.mask = v.standing; }
      drawBoard(g.board, v.lane, v);
    }
  };
  apply(live.lanes);
  const offLanes = live.on("bowl:lanes", apply);
  const offCall = live.on("bowl:callout", (c: BowlCallout) => callout(scene, c));
  scene.events.once("shutdown", () => { offLanes(); offCall(); });
}

/** Replay a lane's last roll: the ball runs down the lane, then the knocked pins fly off (a fresh rack just reappears). */
function roll(scene: Phaser.Scene, g: LaneGfx, v: LaneView) {
  const cx = BOWL.laneCx(v.lane);
  const target = g.pins.map((_, id) => !!(v.standing & (1 << id)));
  // a new bowler, a reset rack, or the same roll again: there is no ball to watch, just show the pins that are standing
  if (!v.roll || v.seq === g.seq) { g.pins.forEach((p, id) => p.setVisible(target[id]).setAngle(0).setAlpha(1)); return; }
  const travel = 900;
  g.ball.setVisible(true).setPosition(cx, BOWL.foulY + 4).setScale(1);
  const endX = cx + Phaser.Math.Clamp(v.roll!.x, -1.1, 1.1) * BOWL.half;
  scene.tweens.add({ targets: g.ball, x: { from: cx + (endX - cx) * 0.1, to: endX }, y: { from: BOWL.foulY + 4, to: v.roll!.gutter ? BOWL.pitY : BOWL.headY - 6 }, scale: { from: 1.3, to: 0.9 }, duration: travel, ease: "Quad.easeIn", onComplete: () => { scene.tweens.add({ targets: g.ball, y: BOWL.pitY + 8, alpha: 0, duration: 260, onComplete: () => { g.ball.setVisible(false).setAlpha(1); } }); } });
  g.pins.forEach((p, id) => {
    if (target[id]) { if (!p.visible) p.setVisible(true).setAngle(0).setAlpha(1); return; }
    if (!p.visible) return;
    const at = v.roll!.knocked.indexOf(id), delay = travel - 120 + (at >= 0 ? v.roll!.delays[at] : 0);
    const dir = id % 2 ? 1 : -1;
    scene.tweens.add({ targets: p, x: p.x + dir * (10 + (id % 3) * 6), y: p.y + 10 + (id % 4) * 4, angle: dir * (70 + (id % 3) * 25), alpha: 0, delay, duration: 420, ease: "Cubic.easeOut", onComplete: () => { p.setVisible(false).setAngle(0).setAlpha(1).setPosition(pinSpot(v.lane, PINS[id]).x, pinSpot(v.lane, PINS[id]).y + 8); } });
  });
}

function callout(scene: Phaser.Scene, c: BowlCallout) {
  const cx = BOWL.laneCx(c.lane);
  const t = scene.add.text(cx, BOWL.headY - 30, c.text, { fontFamily: "VT323, monospace", fontSize: c.strike ? "26px" : "18px", color: c.strike ? "#ffd23a" : c.spare ? "#7fe0a9" : "#fff6e0", stroke: "#05030c", strokeThickness: 4 }).setOrigin(0.5).setDepth(90003).setResolution(3);
  scene.tweens.add({ targets: t, y: t.y - 44, alpha: { from: 1, to: 0 }, duration: 1900, delay: 900, ease: "Cubic.easeOut", onComplete: () => t.destroy() });
}

function drawBoard(tex: Phaser.Textures.CanvasTexture, lane: number, v: LaneView | null) {
  const c = tex.getContext();
  c.fillStyle = "#05060a"; c.fillRect(0, 0, 34, 26);
  c.fillStyle = NEON[lane % 2] === 0x58e1ff ? "#58e1ff" : "#ff5fa8"; c.fillRect(0, 0, 34, 2);
  c.font = "9px monospace"; c.textBaseline = "top"; c.textAlign = "left"; c.fillStyle = "#fff6e0"; c.fillText(`LANE ${lane + 1}`, 2, 4);
  c.fillStyle = v?.bowler ? "#7fe0a9" : "#7a7a90"; c.fillText(v?.bowler ? v.bowler.slice(0, 6) : "OPEN", 2, 13);
  if (v?.bowler) { c.fillStyle = "#ffd23a"; c.textAlign = "right"; c.fillText(String(v.total), 32, 13); c.fillStyle = "#58e1ff"; c.fillText(v.done ? "END" : `F${v.frame}`, 32, 4); }
  tex.refresh();
}
