import * as Phaser from "phaser";
import { ellipse, make, rect, type Ctx } from "./art";
import type { NetClient } from "@/net/client";
import type { PosterLatest } from "@/shared/posters";
import { POSTER_WALL } from "./layout";

// The Poster Wall display in the cafe: a standing gallery panel just right of the rumour board. Its cork shows the newest posters as little
// thumbnails (a picture, or a play button for a video), pulled live from the server, so everyone can see what has been pinned.
const OUT = "#0a0716";
const SLOTS = 4, SLOT_W = 25, SLOT_H = 30, GAP = 4;

export function buildPosterTextures(scene: Phaser.Scene) {
  make(scene, "poster_wall", POSTER_WALL.w, POSTER_WALL.h, (c: Ctx) => {
    const { w, h } = POSTER_WALL;
    ellipse(c, "#00000044", w / 2, h - 3, w / 2 - 4, 3);
    rect(c, OUT, 0, 0, w, h - 6); rect(c, "#6a4a2e", 1, 1, w - 2, h - 8); rect(c, "#8a6a42", 1, 1, w - 2, 2); rect(c, "#4a3220", 1, h - 10, w - 2, 3);
    rect(c, OUT, 5, 12, w - 10, h - 24); rect(c, "#c8955a", 6, 13, w - 12, h - 26); // the cork
    for (let i = 0; i < 40; i++) rect(c, i % 2 ? "#b8824a" : "#d8a56e", 8 + ((i * 37) % (w - 18)), 15 + ((i * 17) % (h - 31)), 2, 1);
    rect(c, OUT, 8, h - 6, 6, 6); rect(c, "#4a3220", 9, h - 6, 4, 5); rect(c, OUT, w - 14, h - 6, 6, 6); rect(c, "#4a3220", w - 13, h - 6, 4, 5); // feet
    rect(c, "#ff5fa8", 8, 5, w - 16, 2); rect(c, "#58e1ff", 8, 7, w - 16, 1); // a neon strip over the top
  });
  if (!scene.textures.exists("poster_thumbs")) scene.textures.createCanvas("poster_thumbs", POSTER_WALL.w - 12, POSTER_WALL.h - 26);
}

type Slot = { id: string; img: HTMLImageElement | null; kind: "image" | "video"; ready: boolean };

export class PosterDisplay {
  private scene: Phaser.Scene;
  private net: NetClient | null;
  private tex: Phaser.Textures.CanvasTexture;
  private slots: Slot[] = [];
  private sig = "\u0000";
  private off: (() => void) | null = null;
  constructor(scene: Phaser.Scene, net: NetClient | null) {
    this.scene = scene; this.net = net;
    const W = POSTER_WALL;
    scene.add.image(W.x, W.y, "poster_wall").setOrigin(0).setDepth(W.y + W.h);
    this.tex = scene.textures.get("poster_thumbs") as Phaser.Textures.CanvasTexture;
    scene.add.image(W.x + 6, W.y + 13, "poster_thumbs").setOrigin(0).setDepth(W.y + W.h + 1);
    scene.add.text(W.x + W.w / 2, W.y - 2, "POSTER WALL", { fontFamily: "VT323, monospace", fontSize: "15px", color: "#ff9bd0", stroke: "#05030c", strokeThickness: 3 }).setOrigin(0.5, 1).setResolution(3).setDepth(W.y + W.h + 2);
    scene.add.image(W.x + W.w / 2, W.y + 36, "glow").setScale(1.6, 0.9).setTint(0xff5fa8).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.12).setDepth(90001);
    this.draw();
    if (net) { this.off = net.subscribe(() => this.sync()); this.sync(); }
    scene.events.once("shutdown", () => this.destroy());
  }
  destroy() { this.off?.(); this.off = null; }

  /** The wall changed (or we just arrived): show the newest few. */
  private sync() {
    const latest: PosterLatest[] = this.net?.posterLatest ?? [];
    const sig = latest.map((p) => p.id).join(",");
    if (sig === this.sig) return;
    this.sig = sig;
    this.slots = latest.slice(0, SLOTS).map((p) => {
      const s: Slot = { id: p.id, img: null, kind: p.kind, ready: p.kind === "video" };
      if (p.kind === "image" && typeof Image !== "undefined" && this.net) {
        const img = new Image(); img.crossOrigin = "anonymous";
        img.onload = () => { s.ready = true; if (this.sig === sig) this.draw(); };
        img.onerror = () => { s.ready = true; s.img = null; if (this.sig === sig) this.draw(); };
        img.src = this.net.mediaUrl(p.file); s.img = img;
      }
      return s;
    });
    this.draw();
  }

  private draw() {
    const c = this.tex.getContext(), W = POSTER_WALL.w - 12, H = POSTER_WALL.h - 26;
    c.clearRect(0, 0, W, H);
    if (this.slots.length === 0) { c.font = "11px monospace"; c.textAlign = "center"; c.fillStyle = "#4a3220"; c.fillText("pin yours!", W / 2, H / 2 + 3); this.tex.refresh(); return; }
    this.slots.forEach((s, i) => {
      const x = 2 + i * (SLOT_W + GAP), y = 6 + (i % 2) * 3, tilt = (i % 2 ? 1 : -1) * 0.04;
      c.save(); c.translate(x + SLOT_W / 2, y + SLOT_H / 2); c.rotate(tilt);
      c.fillStyle = "#0a0716"; c.fillRect(-SLOT_W / 2 - 1, -SLOT_H / 2 - 1, SLOT_W + 2, SLOT_H + 2);
      c.fillStyle = "#fff6e0"; c.fillRect(-SLOT_W / 2, -SLOT_H / 2, SLOT_W, SLOT_H);
      const iw = SLOT_W - 4, ih = SLOT_H - 4;
      if (s.kind === "video") { c.fillStyle = "#20203a"; c.fillRect(-iw / 2, -ih / 2, iw, ih); c.fillStyle = "#ff5fa8"; c.beginPath(); c.moveTo(-3, -5); c.lineTo(6, 0); c.lineTo(-3, 5); c.closePath(); c.fill(); }
      else if (s.img && s.ready && s.img.naturalWidth > 0) { // "cover" fit: fill the frame, cropping the middle
        const k = Math.max(iw / s.img.naturalWidth, ih / s.img.naturalHeight), sw = iw / k, sh = ih / k;
        c.drawImage(s.img, (s.img.naturalWidth - sw) / 2, (s.img.naturalHeight - sh) / 2, sw, sh, -iw / 2, -ih / 2, iw, ih);
      } else { c.fillStyle = "#d8c8a8"; c.fillRect(-iw / 2, -ih / 2, iw, ih); }
      c.fillStyle = "#d9304a"; c.beginPath(); c.arc(0, -SLOT_H / 2 + 2, 2, 0, 7); c.fill(); // the pin
      c.restore();
    });
    this.tex.refresh();
  }
}
