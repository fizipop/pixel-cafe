import * as Phaser from "phaser";
import type { FloorBuilder } from "./arcadeFloor";
import { MACHINES } from "./arcadeLayout";
import { ATTRACT, r } from "./arcadeAttract";

/** Lay the animated screens over the Arcade's cabinets. Off screen they cost nothing but a timer tick. */
export function buildAttractScreens(b: FloorBuilder) {
  const { scene } = b;
  const screens = ATTRACT.flatMap((a) => {
    const m = MACHINES.find((q) => q.id === a.id);
    if (!m) return [];
    const key = `attract_${a.id}`;
    const tex = scene.textures.exists(key) ? (scene.textures.get(key) as Phaser.Textures.CanvasTexture) : scene.textures.createCanvas(key, a.w, a.h);
    if (!tex) return [];
    const x = m.x + a.ox, y = m.y + a.oy;
    scene.add.image(x, y, key).setOrigin(0).setDepth(m.y + m.h + 0.5);
    return [{ a, tex, x, y }];
  });
  const draw = () => {
    const view = scene.cameras.main.worldView, t = scene.time.now / 1000;
    for (const s of screens) {
      if (s.x + s.a.w < view.x || s.x > view.right || s.y + s.a.h < view.y || s.y > view.bottom) continue; // not on screen: skip
      const ctx = s.tex.getContext();
      ctx.imageSmoothingEnabled = false;
      s.a.draw(ctx, t, s.a.w, s.a.h);
      r(ctx, "#ffffff22", 0, 0, s.a.w, 3); // the glass glare stays on top
      s.tex.refresh();
    }
  };
  draw();
  const timer = scene.time.addEvent({ delay: 110, loop: true, callback: draw });
  scene.events.once("shutdown", () => timer.remove());
}
