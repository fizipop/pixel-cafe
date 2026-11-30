// The pets let out in a private room: each one idles, wanders to free floor cells (never through furniture or the doorway),
// sometimes sits, trots after you when you are far away, and answers a click with a happy pat: it sits and hearts float up.
// Positions are simulated on each screen (the server saves who is out; nobody needs the exact footsteps).
import * as Phaser from "phaser";
import { CELL, cellX, floorCellY, type Placed } from "@/shared/decor";
import { freeCell } from "./petWalk";
import { PET_BY_ID, type PetDef } from "@/shared/pets";
import { poseOf } from "./petTrail";
import { PET_ORIGIN_Y, petScale, petTexture } from "./petTextures";
import type { PetPose } from "./petArt";

type Pet = {
  def: PetDef; stage: 1 | 2 | 3; img: Phaser.GameObjects.Image; glow: Phaser.GameObjects.Image | null; x: number; y: number;
  tx: number; ty: number; mode: "idle" | "walk" | "sit"; until: number; face: 1 | -1; seed: number;
};
export type PetDeps = { sfx: (n: "interact" | "bonus") => void; player: () => { x: number; y: number } };
const SPEED = 40; // world px per second
export class RoomPets {
  private scene: Phaser.Scene;
  private d: PetDeps;
  private pets = new Map<string, Pet>();
  private last = 0;
  constructor(scene: Phaser.Scene, deps: PetDeps) { this.scene = scene; this.d = deps; }

  private texture(def: PetDef, pose: PetPose, stage: 1 | 2 | 3 = 1) { return petTexture(this.scene, def, pose, stage); }

  /** Bring the set of pets on screen in line with who is out (spawning new ones by the door). */
  sync(out: readonly string[], wings: readonly [number, number][], placed: readonly Placed[], stages: Record<string, 1 | 2 | 3> = {}) {
    for (const [id, p] of this.pets) if (!out.includes(id)) { p.img.destroy(); p.glow?.destroy(); this.pets.delete(id); }
    for (const id of out) {
      const def = PET_BY_ID.get(id);
      if (!def) continue;
      const st0 = stages[id] ?? 1, have = this.pets.get(id);
      if (have && have.stage !== st0) { have.stage = st0; have.img.setScale(petScale(id, st0)); continue; }
      if (have) continue;
      const spots: [number, number][] = [];
      for (let cx = 3; cx < 9; cx++) for (let cy = 2; cy < 8; cy++) if (freeCell(cx, cy, wings, placed)) spots.push([cx, cy]);
      const seed = [...id].reduce((a, c) => a + c.charCodeAt(0), 0);
      const [cx, cy] = spots.length ? spots[seed % spots.length] : [3, 6];
      const x = cellX(cx) + CELL / 2, y = floorCellY(cy) + CELL - 4;
      const img = this.scene.add.image(x, y, this.texture(def, 0, stages[id] ?? 1)).setOrigin(0.5, PET_ORIGIN_Y).setScale(petScale(id, stages[id] ?? 1)).setDepth(y).setInteractive({ useHandCursor: true });
      const glow = def.glow ? this.scene.add.image(x, y - 12, "glow").setScale(1.1).setTint(Phaser.Display.Color.HexStringToColor(def.glow).color).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.2).setDepth(y + 1) : null;
      img.on("pointerdown", () => this.pat(id));
      this.pets.set(id, { def, img, glow, stage: stages[id] ?? 1, x, y, tx: x, ty: y, mode: "idle", until: 0, face: 1, seed });
    }
  }

  /** A pat: the pet sits happily and hearts float up. */
  pat(id: string) {
    const p = this.pets.get(id); if (!p) return;
    p.mode = "sit"; p.until = this.last + 2800; this.d.sfx("interact");
    for (let i = 0; i < 4; i++) {
      const h = this.scene.add.text(p.x + (i - 1.5) * 10, p.y - 34 * petScale(id, p.stage) / 2, "♥", { fontFamily: "VT323, monospace", fontSize: "22px", color: ["#ff5a7a", "#ff8aa8", "#ff3a5a", "#ffb0c8"][i], stroke: "#0a0716", strokeThickness: 3 }).setOrigin(0.5).setDepth(90003).setResolution(3);
      this.scene.tweens.add({ targets: h, y: h.y - 34 - i * 6, alpha: 0, duration: 1100 + i * 140, delay: i * 110, ease: "Cubic.easeOut", onComplete: () => h.destroy() });
    }
  }

  /** Where each pet is now (for tests and for the scene to read). */
  positions() { return [...this.pets.values()].map((p) => ({ id: p.def.id, x: p.x, y: p.y, mode: p.mode })); }

  update(time: number, wings: readonly [number, number][], placed: readonly Placed[]) {
    const dt = this.last ? Math.min(0.1, (time - this.last) / 1000) : 0;
    this.last = time;
    const me = this.d.player();
    for (const p of this.pets.values()) {
      if (time >= p.until && p.mode !== "walk") {
        const far = Math.hypot(p.x - me.x, p.y - me.y) > 6 * CELL;
        const roll = Math.random();
        p.until = time + 1500 + Math.random() * 3500;
        if (far && roll < 0.5) { // trot after you
          const cx = Math.round((me.x - cellX(0)) / CELL) + (Math.random() < 0.5 ? -1 : 1) * (1 + Math.floor(Math.random() * 2)), cy = Math.round((me.y - floorCellY(0)) / CELL);
          if (freeCell(cx, cy, wings, placed)) { p.tx = cellX(cx) + CELL / 2; p.ty = floorCellY(cy) + CELL - 4; p.mode = "walk"; }
        } else if (roll < 0.55) { // wander
          const cx = Math.round((p.x - cellX(0)) / CELL) + Math.floor(Math.random() * 7) - 3, cy = Math.round((p.y - floorCellY(0)) / CELL) + Math.floor(Math.random() * 5) - 2;
          if (freeCell(cx, cy, wings, placed)) { p.tx = cellX(cx) + CELL / 2; p.ty = floorCellY(cy) + CELL - 4; p.mode = "walk"; } else p.mode = "idle";
        } else if (roll < 0.8) p.mode = "sit";
        else p.mode = "idle";
      }
      let pose: PetPose = poseOf(p.mode === "sit" ? "sit" : "idle", time + p.seed * 97);
      if (p.mode === "walk") {
        const dx = p.tx - p.x, dy = p.ty - p.y, dist = Math.hypot(dx, dy);
        if (dist < 3) { p.mode = "idle"; p.until = time + 800 + Math.random() * 2000; }
        else {
          const nx = p.x + (dx / dist) * SPEED * dt, ny = p.y + (dy / dist) * SPEED * dt;
          const ccx = Math.floor((nx - cellX(0)) / CELL), ccy = Math.floor((ny - floorCellY(0)) / CELL);
          if (freeCell(ccx, ccy, wings, placed)) { p.x = nx; p.y = ny; if (Math.abs(dx) > 1) p.face = dx > 0 ? 1 : -1; }
          else { p.mode = "idle"; p.until = time + 600; } // blocked: give up this walk
          pose = poseOf("walk", time);
        }
      }
      const bob = p.mode === "walk" ? Math.abs(Math.sin(time / 110)) * 1.5 : p.mode === "idle" ? Math.sin(time / 600 + p.seed) * 0.4 : 0;
      p.img.setTexture(this.texture(p.def, pose, p.stage)).setPosition(p.x, p.y - bob).setFlipX(p.face < 0).setDepth(p.y);
      p.glow?.setPosition(p.x, p.y - 12).setDepth(p.y + 1).setAlpha(0.14 + 0.07 * Math.sin(time / 400 + p.seed));
    }
  }

  destroy() { for (const p of this.pets.values()) { p.img.destroy(); p.glow?.destroy(); } this.pets.clear(); }
}
