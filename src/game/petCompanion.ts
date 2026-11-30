// One companion pet walking around the cafe with a person (you, or another player you can see). It follows their trail on every floor
// (the cafe, the arcade, the bowling alley, the rooftop, the party floor, the store), keeps its own depth so people walk in front of
// and behind it, and takes its look (and who it follows) from the pet id the server tells everyone about. As it evolves it grows a scarf,
// then a crown, a glowing aura and a row of stars above its head.
import * as Phaser from "phaser";
import { PET_BY_ID, STAGE_COLOR, STAGE_STARS } from "@/shared/pets";
import { PetBrain } from "./petTrail";
import { PET_ORIGIN_Y, petScale, petTexture } from "./petTextures";

export class PetCompanion {
  private scene: Phaser.Scene;
  private id: string | null = null;
  private stage: 1 | 2 | 3 = 1;
  private img: Phaser.GameObjects.Image | null = null;
  private glow: Phaser.GameObjects.Image | null = null;
  private aura: Phaser.GameObjects.Image | null = null;
  private badge: Phaser.GameObjects.Text | null = null;
  private brain: PetBrain | null = null;
  private last = 0;
  private hopUntil = 0;
  constructor(scene: Phaser.Scene) { this.scene = scene; }

  get petId() { return this.id; }
  setPet(id: string | null, stage: 1 | 2 | 3 = 1) {
    if (id === this.id) { this.stage = stage; return; }
    this.clear();
    this.id = id && PET_BY_ID.has(id) ? id : null;
    this.stage = stage;
  }
  private clear() { this.img?.destroy(); this.glow?.destroy(); this.aura?.destroy(); this.badge?.destroy(); this.img = this.glow = this.aura = null; this.badge = null; this.brain = null; }

  /** Hearts float up and the pet gives a happy hop (a pat, or a snack). */
  react(kind: "yum" | "love" = "love") {
    if (!this.img || !this.brain) return;
    this.hopUntil = this.last + 600;
    const x = this.brain.x, y = this.brain.y - 30 * petScale(this.id ?? "", this.stage);
    for (let i = 0; i < (kind === "yum" ? 4 : 3); i++) {
      const h = this.scene.add.text(x + (i - 1) * 9, y, kind === "yum" && i === 0 ? "😋" : "♥", { fontFamily: "VT323, monospace", fontSize: "18px", color: ["#ff5a7a", "#ff8aa8", "#ff3a5a", "#ffb0c8"][i % 4], stroke: "#0a0716", strokeThickness: 3 }).setOrigin(0.5).setDepth(90003).setResolution(3);
      this.scene.tweens.add({ targets: h, y: y - 30 - i * 5, alpha: 0, duration: 1000 + i * 120, delay: i * 90, ease: "Cubic.easeOut", onComplete: () => h.destroy() });
    }
  }

  /** Call every frame with the person's feet position. `show` = false hides it (for instance in a room that already shows it). */
  update(time: number, x: number, y: number, seated: boolean, show = true) {
    const def = this.id ? PET_BY_ID.get(this.id) : undefined;
    if (!def || !show) { this.img?.setVisible(false); this.glow?.setVisible(false); this.aura?.setVisible(false); this.badge?.setVisible(false); return; }
    const dt = this.last ? Math.min(0.1, (time - this.last) / 1000) : 0.016;
    this.last = time;
    if (!this.brain) this.brain = new PetBrain(x, y + 6);
    const sc = petScale(def.id, this.stage);
    if (!this.img) {
      this.img = this.scene.add.image(this.brain.x, this.brain.y, petTexture(this.scene, def, 0, this.stage)).setOrigin(0.5, PET_ORIGIN_Y);
      if (def.glow) this.glow = this.scene.add.image(0, 0, "glow").setScale(0.7).setTint(Phaser.Display.Color.HexStringToColor(def.glow).color).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.2);
    }
    // evolved pets get an aura (and a row of stars): Stage 2 a soft cyan glow, Stage 3 a bigger golden one
    if (this.stage >= 2 && !this.aura) this.aura = this.scene.add.image(0, 0, "glow").setBlendMode(Phaser.BlendModes.ADD);
    if (this.stage < 2 && this.aura) { this.aura.destroy(); this.aura = null; }
    if (this.stage >= 2 && !this.badge) this.badge = this.scene.add.text(0, 0, "", { fontFamily: "VT323, monospace", fontSize: "12px", color: "#ffd23a", stroke: "#0a0716", strokeThickness: 3 }).setOrigin(0.5, 1).setResolution(3);
    if (this.stage < 2 && this.badge) { this.badge.destroy(); this.badge = null; }
    const pose = this.brain.update(x, y + 6, time, dt, seated);
    const hop = time < this.hopUntil ? Math.abs(Math.sin(((this.hopUntil - time) / 600) * Math.PI * 2)) * 8 : 0;
    const bob = (this.brain.mode === "walk" ? Math.abs(Math.sin(time / 90)) * 1.2 : 0) + hop;
    const bx = Math.round(this.brain.x), by = Math.round(this.brain.y - bob);
    this.img.setVisible(true).setTexture(petTexture(this.scene, def, pose, this.stage)).setScale(sc).setPosition(bx, by).setFlipX(this.brain.face < 0).setDepth(this.brain.y);
    const mid = by - 16 * sc * 1.6;
    this.glow?.setVisible(true).setPosition(bx, mid).setDepth(this.brain.y + 1).setAlpha(0.14 + 0.07 * Math.sin(time / 400));
    this.aura?.setVisible(true).setTint(Phaser.Display.Color.HexStringToColor(STAGE_COLOR[this.stage]).color).setScale(this.stage === 3 ? 1.5 : 1.1).setPosition(bx, mid).setDepth(this.brain.y - 1).setAlpha((this.stage === 3 ? 0.3 : 0.18) + 0.06 * Math.sin(time / 350));
    this.badge?.setVisible(true).setText(STAGE_STARS[this.stage]).setPosition(bx, by - 40 * sc - 6 + Math.sin(time / 500) * 1.5).setDepth(90002);
  }
  destroy() { this.clear(); }
}
