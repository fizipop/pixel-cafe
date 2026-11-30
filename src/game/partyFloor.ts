import * as Phaser from "phaser";
import { WALL_H, WORLD_W } from "./constants";
import {
  DISCO_BALL, DJ_BOOTH, PARTY_COFFEE, PARTY_PLANTS, PARTY_SOFAS, PARTY_TABLES, SPEAKERS, partySeats, partyWalls, plantBox, speakerBox, tableSolid,
} from "./partyLayout";
import type { FloorBuilder } from "./arcadeFloor";
import { FLOOR4_X, STAIRS } from "@/shared/floors";
import { PARTY_INFO } from "@/shared/party/common";

const label = (scene: Phaser.Scene, x: number, y: number, text: string, color: string, size = 16) =>
  scene.add.text(x, y, text, { fontFamily: "VT323, monospace", fontSize: `${size}px`, color, stroke: "#05030c", strokeThickness: 3 }).setOrigin(0.5, 1).setResolution(3);

function glow(scene: Phaser.Scene, x: number, y: number, scale: number, tint: number, alpha: number, pulse = 0.4) {
  const g = scene.add.image(x, y, "glow").setScale(scale).setTint(tint).setBlendMode(Phaser.BlendModes.ADD).setAlpha(alpha).setDepth(90001);
  if (pulse) scene.tweens.add({ targets: g, alpha: { from: alpha * (1 - pulse), to: alpha }, duration: 700 + ((x * 7) % 600), yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
  return g;
}

const TABLE_ICON: Record<string, string> = { spell: "🐝", uno: "🃏", sketch: "🎨", trivia: "❓", bomb: "💣" };

/** Floor 4, the Party Games floor: five game tables, lounge couches, a dance floor, a DJ corner and party lighting. */
export function buildPartyFloor(b: FloorBuilder) {
  const { scene } = b;
  const X0 = FLOOR4_X;

  scene.add.image(X0, 0, "party_bg").setOrigin(0).setDepth(0);
  for (const w of partyWalls(32, WALL_H)) b.solid(w.x, w.y, w.w, w.h);

  const sign = label(scene, X0 + WORLD_W / 2, 68, "★  P A R T Y   G A M E S  ★", "#ffe9b0", 28).setDepth(WALL_H + 2);
  sign.setShadow(0, 0, "#ff5fa8", 12, true, true);
  scene.tweens.add({ targets: sign, alpha: { from: 0.7, to: 1 }, duration: 900, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });

  // the elevator back down
  const lift = STAIRS[4];
  b.place("elevator_down", lift.x, lift.y);
  b.solid(lift.solid.x, lift.solid.y, lift.solid.w, lift.solid.h);
  glow(scene, lift.x + lift.w / 2, lift.y + 12, 0.5, 0x7fe0a9, 0.28, 0.3);
  label(scene, lift.x + lift.w / 2, lift.y - 2, "ELEVATOR ▼", "#7fe0a9", 14).setDepth(lift.y + lift.h + 1);

  // the five game tables, each with its chairs, a neon sign, a table prop and a glow in its colour
  const seats = partySeats();
  for (const t of PARTY_TABLES) {
    b.place(t.w === 64 ? "table" : "table_long", t.x, t.y);
    const sb = tableSolid(t);
    b.solid(sb.x, sb.y, sb.w, sb.h);
    for (const s of seats.filter((q) => q.id.startsWith(`f4-${t.kind}-`))) {
      const dy = s.y - t.y;
      if (dy < 20) b.place("chair_front", s.x - 12, t.y - 14).setDepth(t.y + 10);
      else if (dy > 50) b.place("chair_back", s.x - 12, t.y + 44).setDepth(t.y + 80);
      else if (s.x < t.x) b.place("chair_side", s.x - 9, t.y + 18);
      else b.place("chair_side", s.x - 11, t.y + 18, true);
    }
    const cx = t.x + t.w / 2;
    scene.add.text(cx, t.y + 30, TABLE_ICON[t.kind], { fontSize: "18px" }).setOrigin(0.5).setDepth(t.y + 57).setResolution(2);
    const sg = label(scene, cx, t.y - 24, t.sign, t.css, 18).setDepth(t.y + 200);
    sg.setShadow(0, 0, t.css, 8, true, true);
    scene.tweens.add({ targets: sg, alpha: { from: 0.78, to: 1 }, duration: 800 + (t.x % 500), yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
    label(scene, cx, t.y - 9, `${PARTY_INFO[t.kind].min}-${PARTY_INFO[t.kind].max} players · bots join solo`, "#c8b8e8", 12).setDepth(t.y + 200).setAlpha(0.85);
    glow(scene, cx, t.y + 40, t.w === 64 ? 2.4 : 3, t.color, 0.17);
  }

  // lounge couches + coffee table
  const [sa, sb2] = PARTY_SOFAS;
  b.place("sofa_back", sa.x, sa.y);
  b.solid(sa.x, sa.y + 4, 96, 36);
  b.place("coffee_table", PARTY_COFFEE.x, PARTY_COFFEE.y);
  b.solid(PARTY_COFFEE.x + 4, PARTY_COFFEE.y + 8, 48, 18);
  b.place("sofa_front", sb2.x, sb2.y);
  b.solid(sb2.x, sb2.y, 96, 36);
  label(scene, sa.x + 48, sa.y - 14, "LOUNGE", "#ff9bd0", 16).setDepth(sa.y + 200);
  glow(scene, PARTY_COFFEE.x + 28, PARTY_COFFEE.y + 20, 1.6, 0xff5fa8, 0.16);

  // the DJ corner: booth, speakers that thump, a banner
  b.place("party_dj", DJ_BOOTH.x, DJ_BOOTH.y);
  b.solid(DJ_BOOTH.solid.x, DJ_BOOTH.solid.y, DJ_BOOTH.solid.w, DJ_BOOTH.solid.h);
  label(scene, DJ_BOOTH.x + 48, DJ_BOOTH.y - 4, "DJ CORNER", "#58e1ff", 16).setDepth(DJ_BOOTH.y + 200);
  for (const [x, y] of SPEAKERS) {
    const sp = b.place("party_speaker", x - 10, y - 30).setDepth(y);
    const sbx = speakerBox([x, y]);
    b.solid(sbx.x, sbx.y, sbx.w, sbx.h);
    scene.tweens.add({ targets: sp, scaleY: { from: 1, to: 1.04 }, scaleX: { from: 1, to: 1.05 }, duration: 250, yoyo: true, repeat: -1, repeatDelay: 250, ease: "Sine.easeOut" });
  }
  glow(scene, DJ_BOOTH.x + 48, DJ_BOOTH.y + 30, 2.2, 0x58e1ff, 0.18);

  // dance floor sign + a pulsing glow
  label(scene, X0 + 512, 316, "DANCE FLOOR", "#ffe9b0", 14).setDepth(400);
  glow(scene, X0 + 512, 366, 4.5, 0xc06bff, 0.16, 0.5);

  // plants and balloons
  for (const [x, y] of PARTY_PLANTS) {
    b.place("plant", x - 12, y - 40).setDepth(y);
    const pb = plantBox([x, y]);
    b.solid(pb.x, pb.y, pb.w, pb.h);
  }
  for (const [x, y] of [[X0 + 100, 120], [X0 + 930, 120], [X0 + 420, 330]]) {
    const bl = b.place("party_balloons", x - 18, y - 4).setDepth(y + 20);
    scene.tweens.add({ targets: bl, y: bl.y - 5, duration: 1700 + (x % 400), yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
  }

  // party lighting: the disco ball scatters sparkles, coloured spotlights sweep the room
  const ball = scene.add.image(DISCO_BALL.x, DISCO_BALL.y, "disco_ball").setOrigin(0.5, 0).setDepth(WALL_H + 1);
  scene.tweens.add({ targets: ball, angle: { from: -6, to: 6 }, duration: 2200, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
  const tints = [0xff5f7a, 0x58e1ff, 0xf2c36b, 0xc06bff, 0x7fe0a9];
  scene.time.addEvent({
    delay: 140, loop: true,
    callback: () => {
      const a = Math.random() * Math.PI * 2, r = 40 + Math.random() * 180;
      const sp = scene.add.image(DISCO_BALL.x + Math.cos(a) * r, 150 + Math.abs(Math.sin(a)) * r * 1.8, "px").setTint(tints[Math.floor(Math.random() * tints.length)]).setScale(1.2).setBlendMode(Phaser.BlendModes.ADD).setDepth(90004).setAlpha(0.9);
      scene.tweens.add({ targets: sp, alpha: 0, scale: 0.2, duration: 700, onComplete: () => sp.destroy() });
    },
  });
  tints.slice(0, 4).forEach((tint, i) => {
    const g = scene.add.image(X0 + 200 + i * 200, 110, "glow").setScale(2.6, 3.6).setTint(tint).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.12).setDepth(90001);
    scene.tweens.add({ targets: g, x: g.x + (i % 2 ? -150 : 150), alpha: { from: 0.06, to: 0.17 }, duration: 2600 + i * 350, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
  });
  // a little confetti drifting down now and then
  scene.time.addEvent({
    delay: 380, loop: true,
    callback: () => {
      const x = X0 + 60 + Math.random() * (WORLD_W - 120);
      const c = scene.add.image(x, WALL_H, "px").setTint(tints[Math.floor(Math.random() * tints.length)]).setScale(1.4, 0.8).setDepth(90004).setAlpha(0.9).setAngle(Math.random() * 90);
      scene.tweens.add({ targets: c, y: c.y + 140 + Math.random() * 280, x: x + (Math.random() - 0.5) * 60, angle: c.angle + 200, alpha: 0, duration: 2600 + Math.random() * 1600, ease: "Sine.easeIn", onComplete: () => c.destroy() });
    },
  });

  scene.add.image(X0, 0, "vignette").setOrigin(0).setDepth(100000);
}
