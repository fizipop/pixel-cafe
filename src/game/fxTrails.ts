import * as Phaser from "phaser";
import { EFFECTS, type EffectKind, type ToyKind, type Trail } from "@/shared/mart";

// Snack trails, auras and lobby-toy bursts. All of it is short-lived particles (small images and glyphs that tween away):
// nothing is ever added to a character's look. One FxLayer per scene; it throttles itself per player.

const TRAIL_TINT: Record<Trail, number> = { spark: 0x7fff3a, star: 0xf2c36b, honey: 0xffd36b, fire: 0xff5a2a, frost: 0x7fd8ff, notes: 0xff9bd0 };
const AURA_TINT: Partial<Record<EffectKind, number>> = { beast: 0x5aff3a, popstar: 0xf2c36b, biscuit: 0xffc84a, slushie: 0x58b8ff, takis: 0xff4a2a, honeybun: 0xff9bd0, cookieshake: 0xf4ece0 };
const GLYPH: Partial<Record<Trail, string[]>> = { star: ["★", "✦"], notes: ["♪", "♫"] };
const GAP_MS = 85;

export class FxLayer {
  private scene: Phaser.Scene;
  private last = new Map<string, number>();
  private auras = new Map<string, Phaser.GameObjects.Image>();

  constructor(scene: Phaser.Scene) { this.scene = scene; }

  /** One frame for one player: emit this player's trail particles and keep their aura glow under them. */
  step(key: string, kinds: EffectKind[], x: number, y: number, moving: boolean, depth: number, now: number) {
    const aura = this.auras.get(key);
    if (!kinds.length) { if (aura) { aura.destroy(); this.auras.delete(key); } return; }
    const tint = AURA_TINT[kinds[kinds.length - 1]] ?? 0xffffff;
    const a = aura ?? this.scene.add.image(x, y, "glow").setBlendMode(Phaser.BlendModes.ADD).setScale(0.55).setDepth(depth - 1);
    if (!aura) this.auras.set(key, a);
    a.setTint(tint).setPosition(x, y - 8).setDepth(depth - 1).setAlpha(0.28 + 0.1 * Math.sin(now / 160));
    if (now - (this.last.get(key) ?? 0) < GAP_MS) return;
    this.last.set(key, now);
    for (const k of kinds) this.puff(EFFECTS[k].trail, x, y, moving, depth);
  }
  /** Drop auras of players who are no longer around (everyone not in `seen`). */
  sweep(seen: Set<string>) { for (const key of [...this.auras.keys()]) if (!seen.has(key)) this.forget(key); }
  forget(key: string) { this.auras.get(key)?.destroy(); this.auras.delete(key); this.last.delete(key); }

  private puff(trail: Trail, x: number, y: number, moving: boolean, depth: number) {
    const s = this.scene, tint = TRAIL_TINT[trail];
    const rx = x + (Math.random() - 0.5) * 16, ry = y - 4 - Math.random() * 18;
    const glyphs = GLYPH[trail];
    if (glyphs) {
      const t = s.add.text(rx, ry, glyphs[Math.floor(Math.random() * glyphs.length)], { fontFamily: "VT323, monospace", fontSize: "16px", color: `#${tint.toString(16).padStart(6, "0")}`, stroke: "#1f140d", strokeThickness: 2 }).setOrigin(0.5).setDepth(depth + 5).setResolution(2);
      s.tweens.add({ targets: t, y: ry - 26 - Math.random() * 14, x: rx + (Math.random() - 0.5) * 18, alpha: 0, duration: 900, ease: "Sine.easeOut", onComplete: () => t.destroy() });
      return;
    }
    const p = s.add.image(rx, ry, "px").setTint(tint).setDepth(depth + 5).setScale(trail === "fire" ? 2 : 1.4);
    if (trail !== "frost" && trail !== "fire") p.setBlendMode(Phaser.BlendModes.ADD);
    const up = trail === "fire" ? 22 + Math.random() * 14 : trail === "frost" ? 10 : 16;
    const dx = trail === "spark" ? (Math.random() - 0.5) * 30 : (Math.random() - 0.5) * 8 - (moving ? 6 : 0);
    s.tweens.add({ targets: p, y: ry - up, x: rx + dx, alpha: 0, scale: trail === "fire" ? 0.6 : 0.3, duration: trail === "spark" ? 350 : 650, ease: "Quad.easeOut", onComplete: () => p.destroy() });
  }

  // ---------------------------------------------------------------------------- lobby toys
  /** A toy went off at (x, y): `flip` is the way the thrower faces. Returns true if it made noise (so the caller plays the sound). */
  toy(kind: ToyKind, x: number, y: number, flip: boolean) {
    const s = this.scene;
    if (kind === "confetti") {
      const cols = [0xff5f7a, 0xf2c36b, 0x58e1ff, 0xc06bff, 0x7fe0a9, 0xff8a3a];
      for (let i = 0; i < 46; i++) {
        const p = s.add.image(x, y - 22, "px").setTint(cols[i % cols.length]).setScale(1.6, 1).setDepth(90005).setAngle(Math.random() * 180);
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.5, v = 60 + Math.random() * 110;
        s.tweens.add({ targets: p, x: x + Math.cos(a) * v, y: y - 22 + Math.sin(a) * v + 120, angle: p.angle + 400, alpha: 0, duration: 1500 + Math.random() * 900, ease: "Quad.easeOut", onComplete: () => p.destroy() });
      }
    } else if (kind === "airhorn") {
      for (let i = 0; i < 3; i++) {
        const r = s.add.circle(x, y - 24, 8, 0xffffff, 0).setStrokeStyle(3, i % 2 ? 0xff5f7a : 0x58e1ff, 0.9).setDepth(90005);
        s.tweens.add({ targets: r, scale: 7 + i * 2, alpha: 0, duration: 650, delay: i * 140, ease: "Quad.easeOut", onComplete: () => r.destroy() });
      }
      const t = s.add.text(x, y - 56, "BWAAAP!", { fontFamily: "VT323, monospace", fontSize: "20px", color: "#fff6e0", stroke: "#d9304a", strokeThickness: 4 }).setOrigin(0.5).setDepth(90006).setResolution(3);
      s.tweens.add({ targets: t, y: t.y - 16, alpha: 0, duration: 1300, ease: "Sine.easeOut", onComplete: () => t.destroy() });
      s.cameras.main.shake(180, 0.0025);
    } else {
      const dir = flip ? -1 : 1;
      const ball = s.add.circle(x + dir * 8, y - 24, 4, 0xffffff).setStrokeStyle(1, 0xbcd4f0).setDepth(90005);
      s.tweens.add({ targets: ball, x: x + dir * 150, y: { value: y - 6, ease: "Quad.easeIn" }, duration: 520, ease: "Linear", onComplete: () => {
        for (let i = 0; i < 12; i++) {
          const d = s.add.image(ball.x, ball.y, "px").setTint(0xeaf4ff).setScale(1.5).setDepth(90005);
          s.tweens.add({ targets: d, x: d.x + (Math.random() - 0.5) * 36, y: d.y - Math.random() * 16, alpha: 0, duration: 520, onComplete: () => d.destroy() });
        }
        ball.destroy();
      } });
    }
  }
}
