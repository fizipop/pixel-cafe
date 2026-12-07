import * as Phaser from "phaser";
import type { HomeStore } from "@/net/home";
import type { RoomView } from "@/shared/protocol";
import type { SfxName } from "@/lib/sfx";
import type { Seat } from "./layout";
import { DECOR_FOOT, DECOR_UP, drawScreen } from "./roomArt";
import { RoomPets } from "./roomPets";
import { BAND, SHELL, SIDE, paintChunk } from "./roomShell";
import { SCENERY_SCALE, paintScenery } from "./sceneryArt";
import { rect as fill } from "./art";
import {
  CELL, CRT_GAMES, DECOR_BY_ID, FLOOR_TOP, LED_COLORS, MURALS, NEON_GLOWS, TV_CHANNELS, ULTRA_MODES, WALL_ROWS, TOP_SINK, apertureOf, cellX, flipOf, chunkRect, decorSeats, exposedSides, floorCellY, isSolid, itemRect, placementError, planOf, roomX0, snapToSurface, standPoint, supportOf, topAnchor, wallCellY, wallSlot, wingPrice, wingSpots,
  type DecorDef, type Flip, type Placed, type Wing,
} from "@/shared/decor";
import { FLOOR6_X, ROOM_ARENA } from "@/shared/floors";

type Deps = {
  hitbox: Phaser.Physics.Arcade.Image;
  selfId: () => string;
  posOf: (sockId: string) => { x: number; y: number } | null;
  sfx: (n: SfxName) => void;
  toast: (t: string) => void;
};
type View = { sig: string; st: number; objs: Phaser.GameObjects.GameObject[]; update?: (t: number, st: number) => void; zone?: Phaser.GameObjects.Zone; collider?: Phaser.Physics.Arcade.Collider; setState?: (st: number) => void };

const NEON: Record<string, { text: string; color: string; size: number }> = {
  neon_pixel: { text: "PIXEL", color: "#ff2bd6", size: 26 }, neon_gg: { text: "GG", color: "#00e5ff", size: 30 },
  neon_palm: { text: "🌴", color: "#ff7ac8", size: 40 }, neon_bolt: { text: "⚡", color: "#ffd23a", size: 40 },
};
const hsl = (h: number) => Phaser.Display.Color.HSLToColor(h % 1, 0.9, 0.55).color;

/**
 * Floor 6: a private room. Draws the owner's wall paint and flooring, every placed item (with its animation), keeps the furniture
 * solid, offers the items to use and the seats to sit on, and runs the drag-and-drop decorator for the owner. The server decides
 * everything; this only shows the room and sends requests.
 */
export class RoomWorld {
  private scene: Phaser.Scene;
  private home: HomeStore;
  private d: Deps;
  private sceneTex: Phaser.Textures.CanvasTexture;
  private sceneId = "suburban";
  private nextScene = 0;
  private chunks = new Map<string, { tex: Phaser.Textures.CanvasTexture; img: Phaser.GameObjects.Image }>();
  private shellKey = "";
  /** The window openings (world px): the outdoor picture is only visible through these, never past the room's walls. */
  private holes: { x: number; y: number; w: number; h: number }[] = [];
  private doorImg: Phaser.GameObjects.Image;
  private spotTxt: Phaser.GameObjects.Text;
  private views = new Map<string, View>();
  private ver = -1;
  private grid: Phaser.GameObjects.Graphics;
  private ghost: Phaser.GameObjects.Rectangle;
  private ghostImg: Phaser.GameObjects.Image;
  private ghostTxt: Phaser.GameObjects.Text;
  private sel: Phaser.GameObjects.Rectangle;
  private drag: { uid: string; dx: number; dy: number; moved: boolean } | null = null;
  private walls: Phaser.GameObjects.Zone[] = [];
  private offs: (() => void)[] = [];
  private nextBeat = 0;
  private pets: RoomPets;
  active = false;

  constructor(scene: Phaser.Scene, home: HomeStore, deps: Deps) {
    this.scene = scene; this.home = home; this.d = deps;
    // the outside: one big animated picture behind the whole room (4 world pixels per picture pixel); windows are openings in the walls onto it
    const SW = Math.ceil((ROOM_ARENA.cols * CELL) / SCENERY_SCALE), SH = Math.ceil((ROOM_ARENA.rows * CELL) / SCENERY_SCALE);
    this.sceneTex = scene.textures.exists("room_scene") ? (scene.textures.get("room_scene") as Phaser.Textures.CanvasTexture) : scene.textures.createCanvas("room_scene", SW, SH)!;
    scene.add.image(FLOOR6_X, 0, "room_scene").setOrigin(0).setScale(SCENERY_SCALE).setDepth(0);
    this.doorImg = scene.add.image(roomX0() - 24, floorCellY(4) - 18, "room_door").setOrigin(0).setDepth(floorCellY(5));
    this.spotTxt = scene.add.text(0, 0, "", { fontFamily: "VT323, monospace", fontSize: "18px", color: "#fff6e0", stroke: "#0a0716", strokeThickness: 3, align: "center" }).setOrigin(0.5).setDepth(90002).setResolution(3).setVisible(false);
    this.grid = scene.add.graphics().setDepth(90000).setVisible(false);
    this.ghost = scene.add.rectangle(0, 0, 10, 10, 0x00ff00, 0.25).setOrigin(0).setDepth(90001).setVisible(false);
    this.ghostImg = scene.add.image(0, 0, "px").setOrigin(0, 1).setAlpha(0.65).setDepth(90001).setVisible(false);
    this.ghostTxt = scene.add.text(0, 0, "", { fontFamily: "VT323, monospace", fontSize: "14px", color: "#fff6e0", stroke: "#0a0716", strokeThickness: 3 }).setOrigin(0.5, 1).setDepth(90002).setResolution(3).setVisible(false);
    this.sel = scene.add.rectangle(0, 0, 10, 10, 0xffffff, 0).setOrigin(0).setStrokeStyle(2, 0xf2c36b).setDepth(90001).setVisible(false);

    this.pets = new RoomPets(scene, { sfx: (n) => this.d.sfx(n), player: () => ({ x: this.d.hitbox.x, y: this.d.hitbox.y }) });
    scene.input.on("pointerdown", this.onDown, this);
    scene.input.on("pointermove", this.onMove, this);
    scene.input.on("pointerup", this.onUp, this);
    const onKey = (e: KeyboardEvent) => this.onKey(e);
    scene.input.keyboard?.on("keydown", onKey);
    this.offs.push(() => { scene.input.off("pointerdown", this.onDown, this); scene.input.off("pointermove", this.onMove, this); scene.input.off("pointerup", this.onUp, this); scene.input.keyboard?.off("keydown", onKey); });
    this.offs.push(home.on("room:fx", (fx) => this.onFx(fx)));
  }

  destroy() { this.pets.destroy(); this.offs.forEach((f) => f()); for (const v of this.views.values()) this.drop(v); this.views.clear(); this.walls.forEach((z) => z.destroy()); for (const c of this.chunks.values()) { c.img.destroy(); c.tex.destroy(); } this.chunks.clear(); this.doorImg.destroy(); this.spotTxt.destroy(); }

  // ------------------------------------------------------------------------------------------------ what the scene asks
  private room() { return this.home.room; }
  /** Items you can walk up to and press E at. */
  targets() {
    const r = this.room();
    if (!r || this.home.decorate.on) return [];
    return r.placed.flatMap((p) => {
      const def = DECOR_BY_ID.get(p.id)!;
      if (def.act === "none") return [];
      const u = standPoint(p, r.placed);
      return [{ uid: p.uid, id: p.id, x: u.x, y: u.y, label: this.labelFor(p, def) }];
    });
  }
  private labelFor(p: Placed, d: DecorDef) {
    if (d.id === "tv65") return `${d.verb} (now: ${TV_CHANNELS[p.st] ?? "OFF"})`;
    if (d.id === "win_neon") return `${d.verb} (now: ${NEON_GLOWS[p.st] ?? NEON_GLOWS[0]})`;
    if (d.id === "ultrawide") return `${d.verb} (now: ${ULTRA_MODES[p.st]})`;
    if (d.id === "crtgc") return `${d.verb} (now: ${CRT_GAMES[p.st]})`;
    if (d.id === "mural") return `${d.verb} (now: ${MURALS[p.st]})`;
    if (d.id === "ledstrip") return `${d.verb}`;
    return d.verb ?? "Use";
  }
  seats(): Seat[] {
    const r = this.room();
    return r && !this.home.decorate.on ? decorSeats(r.owner, r.placed) : [];
  }
  seatById(id: string): Seat | undefined { return this.seats().find((s) => s.id === id); }

  // ------------------------------------------------------------------------------------------------ frame
  update(time: number) {
    const r = this.room();
    this.active = !!r;
    if (!r) { this.pets.destroy(); return; }
    if (this.home.getVersion() !== this.ver) { this.ver = this.home.getVersion(); this.sync(r); }
    for (const v of this.views.values()) v.update?.(time / 1000, v.st);
    this.pets.update(time, r.wings, r.placed);
    this.animateScene(time, r.scenery);
    const dec = this.home.decorate;
    this.grid.setVisible(dec.on && r.mine);
    if (dec.on && r.mine) this.drawDecorate();
    else { this.ghost.setVisible(false); this.ghostImg.setVisible(false); this.ghostTxt.setVisible(false); this.sel.setVisible(false); }
    // a DJ booth that is on thumps (only while you are near it)
    if (time > this.nextBeat) {
      const near = r.placed.some((p) => p.id === "dj" && p.st === 1 && Math.hypot(itemRect(p).x - this.d.hitbox.x, itemRect(p).y - this.d.hitbox.y) < 520);
      if (near) { this.d.sfx(Math.floor(time / 480) % 4 === 3 ? "beatHit" : "kick"); this.nextBeat = time + 480; } else this.nextBeat = time + 400;
    }
  }

  private sync(r: RoomView) {
    const placed = r.placed;
    const holes = placed.map((p) => apertureOf(p)).filter((a): a is NonNullable<typeof a> => !!a);
    this.holes = holes;
    const key = JSON.stringify([r.wings, r.wall, r.floor, holes]);
    if (key !== this.shellKey) { this.shellKey = key; this.buildShell(r.wings, r.wall, r.floor, holes); }
    this.sceneId = r.scenery;
    this.pets.sync(r.pets ?? [], r.wings, placed, r.petStages ?? {});
    const live = new Set(placed.map((p) => p.uid));
    for (const [uid, v] of this.views) if (!live.has(uid)) { this.drop(v); this.views.delete(uid); }
    for (const p of placed) {
      const sup = supportOf(placed, p);
      const sig = `${p.id}|${p.x}|${p.y}|${flipOf(p)}|${p.wr ?? 0}|${sup ? sup.uid : ""}|${sup ? `${sup.x},${sup.y},${flipOf(sup)}` : ""}`;
      const cur = this.views.get(p.uid);
      if (cur && cur.sig === sig) { if (cur.st !== p.st) { cur.st = p.st; cur.setState?.(p.st); } continue; }
      if (cur) this.drop(cur);
      const v = this.build(p, placed);
      v.sig = sig; v.st = p.st; v.setState?.(p.st);
      this.views.set(p.uid, v);
    }
  }

  /** The floors and walls of every chunk of the room (with window openings cut through), and the solid outside walls. */
  private buildShell(wings: Wing[], wall: string, floor: string, holes: { x: number; y: number; w: number; h: number }[]) {
    const plan = planOf(wings), s = this.scene;
    const want = new Set(plan.chunks.map((c) => `${c[0]}_${c[1]}`));
    for (const [k, c] of this.chunks) if (!want.has(k)) { c.img.destroy(); c.tex.destroy(); this.chunks.delete(k); }
    this.walls.forEach((z) => z.destroy()); this.walls = [];
    const solid = (x: number, y: number, w: number, h: number) => { const z = s.add.zone(x + w / 2, y + h / 2, w, h); s.physics.add.existing(z, true); s.physics.add.collider(this.d.hitbox, z); this.walls.push(z); };
    for (const [cx, cy] of plan.chunks) {
      const k = `${cx}_${cy}`, r = chunkRect(cx, cy);
      let ch = this.chunks.get(k);
      if (!ch) {
        const key = `room_chunk_${k}`;
        const tex = s.textures.exists(key) ? (s.textures.get(key) as Phaser.Textures.CanvasTexture) : s.textures.createCanvas(key, SHELL.w, SHELL.h)!;
        ch = { tex, img: s.add.image(r.x - SHELL.offX, r.y - SHELL.offY, key).setOrigin(0).setDepth(1) };
        this.chunks.set(k, ch);
      }
      paintChunk(ch.tex.getContext(), plan, cx, cy, wall, floor, holes); ch.tex.refresh();
      const ex = exposedSides(plan, cx, cy);
      if (ex.north) solid(r.x - (ex.west ? 40 : 0), r.y - BAND - 40, r.w + (ex.west ? 40 : 0) + (ex.east ? 40 : 0), BAND + 40 - 4);
      if (ex.south) solid(r.x - (ex.west ? 40 : 0), r.y + r.h, r.w + (ex.west ? 40 : 0) + (ex.east ? 40 : 0), 40);
      if (ex.west) solid(r.x - 40, r.y, 40, r.h);
      if (ex.east) solid(r.x + r.w, r.y, 40, r.h);
    }
    void SIDE;
  }

  /** The animated outdoor picture: redrawn a few times a second, and only the part the camera can see. */
  private animateScene(time: number, scenery: string) {
    if (time < this.nextScene) return;
    this.nextScene = time + 130;
    const cam = this.scene.cameras.main, wv = cam.worldView, K = SCENERY_SCALE;
    const view = { x: Math.floor((wv.x - FLOOR6_X) / K) - 6, y: Math.floor(wv.y / K) - 6, w: Math.ceil(wv.width / K) + 12, h: Math.ceil(wv.height / K) + 12 };
    const ctx = this.sceneTex.getContext();
    paintScenery(ctx, scenery, this.sceneTex.width, this.sceneTex.height, time / 1000, view);
    // keep the picture only behind the windows: everywhere else (past the walls, around the house) is plain dark floor, so no
    // lawn, roof or neighbouring-floor colour bleeds past the room's boundary
    ctx.save();
    if (!this.holes.length) ctx.clearRect(0, 0, this.sceneTex.width, this.sceneTex.height); // no windows: no picture at all
    ctx.globalCompositeOperation = "destination-in";
    ctx.fillStyle = "#000";
    ctx.beginPath();
    for (const h of this.holes) ctx.rect(Math.floor((h.x - FLOOR6_X) / K), Math.floor(h.y / K), Math.ceil(h.w / K) + 1, Math.ceil(h.h / K) + 1);
    ctx.fill();
    ctx.restore();
    this.sceneTex.refresh();
  }

  private drop(v: View) { v.objs.forEach((o) => o.destroy()); v.collider?.destroy(); v.zone?.destroy(); }

  // ------------------------------------------------------------------------------------------------ one item
  private build(p: Placed, all: Placed[]): View {
    const s = this.scene, def = DECOR_BY_ID.get(p.id)!, r = itemRect(p);
    const v: View = { sig: "", st: p.st, objs: [] };
    const add = <T extends Phaser.GameObjects.GameObject>(o: T) => { v.objs.push(o); return o; };
    const base = supportOf(all, p); // a tabletop piece rests on its desk, table or shelf: a little above it, drawn in front of it
    const bottom = base ? topAnchor(p, base).bottom + (DECOR_FOOT[p.id] ?? TOP_SINK) : r.y + r.h; // flush on the surface's top plane; it moves and rotates with its parent because it is rebuilt whenever either changes
    const baseRect = base ? itemRect(base) : null;
    const depth = def.kind === "rug" ? 2 : def.kind === "wall" ? 6 : base ? baseRect!.y + baseRect!.h + 1 : bottom - 2;
    const flip = !!p.fx, flipV = def.kind !== "wall" && def.kind !== "top" && !!p.fy; // tabletop pieces always stand upright (a vertical flip would turn them upside down)
    const glow = (x: number, y: number, scale: number, tint: number, alpha: number) => add(s.add.image(x, y, "glow").setScale(scale).setTint(tint).setBlendMode(Phaser.BlendModes.ADD).setAlpha(alpha).setDepth(90001));

    if (isSolid(all, p)) { // solid furniture (and tabletop pieces standing on the bare floor)
      const z = s.add.zone(r.x + r.w / 2, r.y + r.h / 2, r.w - 4, r.h - 4);
      s.physics.add.existing(z, true);
      v.zone = z; v.collider = s.physics.add.collider(this.d.hitbox, z);
    }
    const tex = `decor_${def.id}`;
    const up = DECOR_UP[def.id] ?? 0;
    if (s.textures.exists(tex) && def.id !== "aquarium") add(s.add.image(r.x, def.kind === "rug" ? r.y : def.kind === "wall" ? r.y + r.h : bottom, tex).setOrigin(0, def.kind === "rug" ? 0 : 1).setDepth(depth).setFlipX(flip).setFlipY(flipV));
    void up;

    switch (def.id) {
      case "tv65": {
        const key = `roomscr_${p.uid}_${p.x}_${p.y}`;
        const W = r.w, H = r.h;
        const tex2 = s.textures.exists(key) ? (s.textures.get(key) as Phaser.Textures.CanvasTexture) : s.textures.createCanvas(key, W, H)!;
        add(s.add.image(r.x, r.y, key).setOrigin(0).setDepth(depth));
        const g = def.id === "tv65" ? glow(r.x + W / 2, r.y + H + 10, 3.2, 0x58a6ff, 0) : null;
        let lastDraw = -1;
        v.update = (t, st) => {
          const step = Math.floor(t * 9);
          if (step === lastDraw) return; lastDraw = step;
          const c = tex2.getContext();
          if (def.id === "tv65") {
            fill(c, "#0a0716", 0, 0, W, H); fill(c, "#2a2a34", 2, 2, W - 4, H - 4);
            const inner = document.createElement("canvas"); inner.width = W - 12; inner.height = H - 16;
            const ic = inner.getContext("2d")!; drawScreen(ic, st, W - 12, H - 16, t);
            c.drawImage(inner, 6, 6);
            fill(c, "#ffffff18", 8, 8, 18, 4); fill(c, "#1a1a24", W / 2 - 12, H - 8, 24, 3);
            if (st > 0) fill(c, "#58e1ff", W - 14, H - 7, 3, 2); else fill(c, "#d9304a", W - 14, H - 7, 3, 2);
            g?.setAlpha(st > 0 ? 0.16 + 0.05 * Math.sin(t * 6) : 0).setTint([0, 0x7fc8f0, 0x2a8a48, 0xff9bd0, 0xc06bff, 0xff8a3a][st] || 0x58a6ff);
          }
          tex2.refresh();
        };
        v.objs.push({ destroy: () => { if (s.textures.exists(key)) s.textures.remove(key); } } as Phaser.GameObjects.GameObject);
        break;
      }
      case "ledstrip": {
        const strip = add(s.add.rectangle(r.x, r.y + 2, r.w, 5, 0xffffff).setOrigin(0).setDepth(depth)) as Phaser.GameObjects.Rectangle;
        const wash = add(s.add.rectangle(r.x - 8, r.y + 4, r.w + 16, 74, 0xffffff, 0.12).setOrigin(0).setBlendMode(Phaser.BlendModes.ADD).setDepth(depth - 1)) as Phaser.GameObjects.Rectangle;
        const floorGlow = glow(r.x + r.w / 2, FLOOR_TOP + 40, 3, 0xffffff, 0.12);
        v.update = (t, st) => {
          const col = LED_COLORS[st] === "rainbow" ? hsl(t * 0.15) : Phaser.Display.Color.HexStringToColor(LED_COLORS[st]).color;
          strip.setFillStyle(col); wash.setFillStyle(col, 0.14 + 0.03 * Math.sin(t * 3)); (floorGlow as Phaser.GameObjects.Image).setTint(col);
        };
        break;
      }
      case "neon_pixel": case "neon_gg": case "neon_palm": case "neon_bolt": {
        const n = NEON[def.id];
        const t = add(s.add.text(r.x + r.w / 2, r.y + r.h / 2, n.text, { fontFamily: "VT323, monospace", fontSize: `${n.size}px`, color: n.color, stroke: n.color, strokeThickness: 2 }).setOrigin(0.5).setDepth(depth).setResolution(3)) as Phaser.GameObjects.Text;
        t.setShadow(0, 0, n.color, 14, true, true);
        const g = glow(r.x + r.w / 2, r.y + r.h / 2, 1.3, Phaser.Display.Color.HexStringToColor(n.color).color, 0.3);
        v.setState = (st) => { const on = st === 0; t.setAlpha(on ? 1 : 0.25); (g as Phaser.GameObjects.Image).setAlpha(on ? 0.3 : 0); };
        v.update = (tm, st) => { if (st === 0) t.setAlpha(0.88 + 0.12 * Math.sin(tm * 9 + r.x)); };
        break;
      }
      case "lamp": {
        const g = glow(r.x + 16, bottom - 40, 1.7, 0xffe2a0, 0);
        v.setState = (st) => (g as Phaser.GameObjects.Image).setAlpha(st === 1 ? 0.45 : 0);
        break;
      }
      case "ps5": case "xbox": {
        const g = glow(r.x + 32, bottom - 30, 1.1, def.id === "ps5" ? 0x58b8ff : 0x5aff3a, 0);
        v.setState = (st) => (g as Phaser.GameObjects.Image).setAlpha(st === 1 ? 0.4 : 0.05);
        v.update = (t, st) => { if (st === 1) (g as Phaser.GameObjects.Image).setAlpha(0.32 + 0.1 * Math.sin(t * 4)); };
        break;
      }
      case "gamingdesk": { const g = glow(r.x + 48, bottom - 34, 1.6, 0xff2bd6, 0.2); v.update = (t) => (g as Phaser.GameObjects.Image).setTint(hsl(t * 0.2)); break; }
      case "rug_grid": { const g = glow(r.x + r.w / 2, r.y + r.h / 2, 2.6, 0x58e1ff, 0.1); void g; break; }
      case "dj": {
        const g = glow(r.x + r.w / 2, bottom - 20, 2.4, 0xff5fa8, 0);
        v.update = (t, st) => (g as Phaser.GameObjects.Image).setAlpha(st === 1 ? 0.22 + 0.12 * Math.sin(t * 13) : 0).setTint(hsl(t * 0.4));
        break;
      }
      case "trophy": glow(r.x + 16, bottom - 28, 1.2, 0xffd36b, 0.3); break;
      case "aquarium": {
        add(s.add.image(r.x, bottom, tex).setOrigin(0, 1).setDepth(depth).setFlipX(false));
        for (let i = 0; i < 3; i++) {
          const f = add(s.add.image(r.x + 12 + i * 24, bottom - 34 - (i % 2) * 12, "room_fish").setDepth(depth + 1).setTint([0xff8a3a, 0x58e1ff, 0xffd23a][i])) as Phaser.GameObjects.Image;
          const to = r.x + r.w - 20;
          s.tweens.add({ targets: f, x: { from: r.x + 10, to }, duration: 5000 + i * 1700, yoyo: true, repeat: -1, ease: "Sine.easeInOut", delay: i * 700, onYoyo: () => f.setFlipX(true), onRepeat: () => f.setFlipX(false) });
          s.tweens.add({ targets: f, y: f.y + 8, duration: 1800 + i * 500, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
        }
        glow(r.x + r.w / 2, bottom - 26, 2, 0x58a8f0, 0.12);
        break;
      }
      case "ultrawide": {
        const L = this.layer(v, r.x, r.y, r.w, r.h, depth, `ultra_${p.uid}`);
        v.update = (t, st) => L.draw(t, st, (c, W, H, tt) => {
          fill(c, "#0a0716", 0, 0, W, H); fill(c, "#2a2a34", 2, 2, W - 4, H - 4);
          const x0 = 6, y0 = 6, w = W - 12, h = H - 14;
          if (st === 0) { fill(c, "#05060a", x0, y0, w, h); fill(c, "#d9304a", W - 14, H - 7, 3, 2); return; }
          if (st === 1) { // racing sim: a road rushing at you
            fill(c, "#3a2a6a", x0, y0, w, h * 0.45); fill(c, "#1a1a24", x0, y0 + h * 0.45, w, h * 0.55);
            for (let i = 0; i < 7; i++) { const k = ((i + tt * 2.8) % 7) / 7; fill(c, "#f2c36b", Math.round(x0 + w / 2 - 1 - k * 2), Math.round(y0 + h * 0.45 + k * k * h * 0.55), Math.round(2 + k * 4), 2); }
            fill(c, "#d9304a", Math.round(x0 + w / 2 - 6), y0 + h - 12, 12, 6);
          } else if (st === 2) { // stock ticker
            fill(c, "#05140f", x0, y0, w, h);
            for (let i = 0; i < 18; i++) { const hh = 6 + ((i * 17 + Math.floor(tt * 3)) % 22), up = (i + Math.floor(tt)) % 3 !== 0; fill(c, up ? "#3aff7a" : "#ff4a5a", x0 + 4 + i * 8, y0 + h - hh - 2, 4, hh); }
          } else { // falling code
            fill(c, "#020a04", x0, y0, w, h);
            for (let i = 0; i < 24; i++) { const yy = ((i * 13 + tt * 40) % (h + 10)) - 4; fill(c, i % 3 ? "#1fae4a" : "#9fffb0", x0 + 3 + i * 6, y0 + Math.round(yy), 3, 5); }
          }
          fill(c, "#ffffff14", 8, 7, 24, 3); fill(c, "#58e1ff", W - 14, H - 7, 3, 2);
        });
        break;
      }
      case "mural": {
        const L = this.layer(v, r.x, r.y, r.w, r.h, depth, `mural_${p.uid}`);
        let shown = -1;
        v.update = (_t, st) => { if (st === shown) return; shown = st; L.draw(0, st, (c, W, H) => this.paintMural(c, st, W, H), 0); };
        break;
      }
      case "cloudceiling": {
        const L = this.layer(v, r.x, r.y, r.w, r.h, depth, `cloud_${p.uid}`);
        const g = glow(r.x + r.w / 2, r.y + r.h + 24, 3.2, 0xffffff, 0.2) as Phaser.GameObjects.Image;
        v.update = (t, st) => {
          const col = LED_COLORS[st] === "rainbow" ? hsl(t * 0.12) : Phaser.Display.Color.HexStringToColor(LED_COLORS[st]).color;
          g.setTint(col).setAlpha(0.18 + 0.05 * Math.sin(t * 2));
          L.draw(Math.floor(t * 2), st * 100 + (LED_COLORS[st] === "rainbow" ? Math.floor(t * 2) : 0), (c, W, H) => {
            c.clearRect(0, 0, W, H);
            c.fillStyle = "#" + col.toString(16).padStart(6, "0");
            for (const [x, y, rx, ry] of [[20, 18, 18, 9], [44, 14, 22, 11], [70, 18, 20, 9], [96, 14, 20, 10], [112, 19, 12, 7]] as const) for (let dy = -ry; dy <= ry; dy++) { const w = Math.round(rx * Math.sqrt(1 - (dy * dy) / (ry * ry))); c.fillRect(x - w, y + dy, w * 2, 1); }
            c.fillStyle = "#ffffff55"; c.fillRect(30, 8, 20, 2); c.fillRect(80, 10, 18, 2);
          }, 0);
        };
        break;
      }
      case "crtgc": {
        const L = this.layer(v, r.x + 13, bottom - (r.h + (DECOR_UP.crtgc ?? 0)) + 11, 36, 22, depth + 1, `crt_${p.uid}`);
        const g = glow(r.x + 32, bottom - 34, 1.1, 0x58a6ff, 0) as Phaser.GameObjects.Image;
        v.update = (t, st) => {
          g.setAlpha(st ? 0.16 : 0);
          if (!st) { L.hide(); return; }
          L.draw(t, st, (c, W, H, tt) => { const i = document.createElement("canvas"); i.width = W; i.height = H; drawScreen(i.getContext("2d")!, st === 1 ? 4 : 2, W, H, tt); c.drawImage(i, 0, 0); });
        };
        break;
      }
      case "soundbar": {
        // the grille sits on the front of the bar (mirrored when the item is flipped); the equaliser lights up over it
        const L = this.layer(v, flip ? r.x + r.w - 60 : r.x + 31, bottom - 11, 29, 6, depth + 1, `snd_${p.uid}`);
        const g = glow(flip ? r.x + r.w - 13 : r.x + 13, bottom - 12, 1.3, 0x58e1ff, 0) as Phaser.GameObjects.Image;
        v.update = (t, st) => {
          g.setAlpha(st ? 0.12 + 0.1 * Math.max(0, Math.sin(t * 9)) : 0);
          if (!st) { L.hide(); return; }
          L.draw(t, st, (c, W, H, tt) => { c.clearRect(0, 0, W, H); for (let i = 0; i < 6; i++) { const k = flip ? 5 - i : i, hh = 1 + Math.round((Math.sin(tt * 9 + i * 1.3) * 0.5 + 0.5) * (H - 1)); c.fillStyle = i < 4 ? "#7cff3a" : "#ffd23a"; c.fillRect(k * 5, H - hh, 3, hh); } });
        };
        break;
      }
      case "hologram": {
        const L = this.layer(v, r.x, bottom - 62, 32, 40, 90002, `holo_${p.uid}`);
        const g = glow(r.x + 16, bottom - 40, 1.3, 0x58e1ff, 0) as Phaser.GameObjects.Image;
        v.update = (t, st) => {
          g.setAlpha(st ? 0.22 + 0.06 * Math.sin(t * 3) : 0);
          if (!st) { L.hide(); return; }
          L.draw(t, st, (c, W, H, tt) => {
            c.clearRect(0, 0, W, H); c.strokeStyle = "#7fe8ff"; c.lineWidth = 1;
            c.beginPath(); c.arc(W / 2, H / 2, 13, 0, Math.PI * 2); c.stroke();
            for (let i = 0; i < 4; i++) { const w = Math.abs(Math.cos(tt * 1.5 + (i * Math.PI) / 4)) * 13; c.beginPath(); c.ellipse(W / 2, H / 2, Math.max(1, w), 13, 0, 0, Math.PI * 2); c.stroke(); }
            c.beginPath(); c.moveTo(W / 2 - 13, H / 2); c.lineTo(W / 2 + 13, H / 2); c.stroke();
            c.fillStyle = "#7fe8ff55"; c.fillRect(W / 2 - 6, H - 5, 12, 4);
          });
        };
        break;
      }
      case "koipond": {
        for (let i = 0; i < 4; i++) {
          const f = add(s.add.image(r.x, r.y, "room_fish").setScale(1.5).setDepth(depth + 1).setTint([0xff8a3a, 0xffffff, 0xff5a3a, 0xffd23a][i])) as Phaser.GameObjects.Image;
          const cx = r.x + r.w / 2, cy = r.y + r.h / 2 + 4, rx = r.w / 2 - 22 - i * 4, ry = r.h / 2 - 18 - (i % 2) * 4, ph = (i * Math.PI) / 2;
          const tw = s.tweens.addCounter({ from: 0, to: Math.PI * 2, duration: 9000 + i * 2500, repeat: -1, onUpdate: (t2) => { const a = (t2.getValue() ?? 0) * (i % 2 ? -1 : 1) + ph; const nx = cx + Math.cos(a) * rx, ny = cy + Math.sin(a) * ry; f.setFlipX(nx < f.x).setPosition(nx, ny); } });
          v.objs.push({ destroy: () => { tw.remove(); } } as unknown as Phaser.GameObjects.GameObject);
        }
        glow(r.x + r.w / 2, r.y + r.h / 2, 3.4, 0x58a8f0, 0.1);
        break;
      }
      case "laser": {
        const gr = add(s.add.graphics().setDepth(90000).setBlendMode(Phaser.BlendModes.ADD)) as Phaser.GameObjects.Graphics;
        const ox = r.x + 16, oy = bottom - 36;
        v.update = (t, st) => {
          gr.clear();
          if (!st) return;
          for (let i = 0; i < 7; i++) {
            const a = -Math.PI / 2 + Math.sin(t * 1.4 + i * 0.9) * 1.1, col = st === 2 ? hsl(t * 0.3 + i / 7) : 0x40ff70;
            gr.lineStyle(2, col, 0.55); gr.lineBetween(ox, oy, ox + Math.cos(a) * 420, oy + Math.sin(a) * 420);
          }
          gr.fillStyle(0xffffff, 0.8); gr.fillCircle(ox, oy, 3);
        };
        break;
      }
      case "lavalamp": {
        const L = this.layer(v, r.x + 12, bottom - 56, 8, 38, depth + 1, `lava_${p.uid}`);
        const g = glow(r.x + 16, bottom - 36, 1.1, 0xff7ac8, 0) as Phaser.GameObjects.Image;
        v.update = (t, st) => {
          g.setAlpha(st ? 0.35 : 0);
          L.draw(st ? t : 0, st, (c, W, H, tt) => {
            fill(c, st ? "#3a1a5a" : "#2a1a4a", 0, 0, W, H);
            if (st) for (let i = 0; i < 3; i++) { const y = Math.round(((Math.sin(tt * 0.9 + i * 2.1) + 1) / 2) * (H - 10) + 3); fill(c, i % 2 ? "#ff7ac8" : "#ff8a3a", 1, y, 6, 8); fill(c, "#ffffff55", 2, y + 1, 1, 3); }
          });
        };
        break;
      }
      case "recordplayer": {
        const cx = r.x + 22, cy = bottom - 52;
        add(s.add.circle(cx, cy, 11, 0x14141c).setDepth(depth + 1));
        const lab = add(s.add.circle(cx, cy, 4, 0xd9304a).setDepth(depth + 2)) as Phaser.GameObjects.Arc;
        const notch = add(s.add.rectangle(cx, cy, 11, 1, 0x666678).setDepth(depth + 2)) as Phaser.GameObjects.Rectangle;
        let nextNote = 0;
        v.update = (t, st) => {
          notch.setAngle(st ? t * 220 : 0); lab.setFillStyle(st ? 0xff8a3a : 0xd9304a);
          if (st && t > nextNote) {
            nextNote = t + 0.8;
            const n = s.add.text(cx + (Math.random() - 0.5) * 20, cy - 12, Math.random() < 0.5 ? "♪" : "♫", { fontFamily: "VT323, monospace", fontSize: "16px", color: "#ff9bd0" }).setDepth(90003).setResolution(2);
            s.tweens.add({ targets: n, y: n.y - 34, alpha: 0, duration: 1600, onComplete: () => n.destroy() });
          }
        };
        break;
      }
      case "streamrig": {
        const ring = glow(r.x + r.w - 4, bottom - 54, 1.3, 0xffffff, 0) as Phaser.GameObjects.Image;
        const tag = add(s.add.text(r.x + r.w - 4, bottom - 82, "● LIVE", { fontFamily: "VT323, monospace", fontSize: "15px", color: "#ff4a4a", stroke: "#0a0716", strokeThickness: 3 }).setOrigin(0.5).setDepth(90003).setResolution(3).setVisible(false)) as Phaser.GameObjects.Text;
        v.update = (t, st) => { ring.setAlpha(st ? 0.5 : 0.08); tag.setVisible(!!st).setAlpha(0.6 + 0.4 * Math.sin(t * 6)); };
        break;
      }
      case "win_neon": { // a pulsing neon bevel; the tap changes the glow
        const a = glow(r.x + r.w / 2, r.y + r.h / 2, 2.6, 0x00e5ff, 0.18) as Phaser.GameObjects.Image;
        const b = glow(r.x + r.w / 2, r.y + r.h / 2, 2.0, 0xff2bd6, 0.18) as Phaser.GameObjects.Image;
        v.update = (t, st) => { const k = 0.14 + 0.05 * Math.sin(t * 3); a.setAlpha(st === 2 ? 0 : k); b.setAlpha(st === 1 ? 0 : k); };
        break;
      }
      case "win_screen": { // an opaque switchable display: tap to cycle code terminal / lo-fi / arcade / ticker / clock
        const vp = def.screen!, L = this.layer(v, r.x, r.y, r.w, r.h, depth + 1, `screen_${p.uid}`);
        v.update = (t, st) => L.draw(t, st, (c, W, H, tt) => {
          const x0 = vp.l, y0 = vp.t, w = W - vp.l - vp.r, h = H - vp.t - vp.b, bar = 10, tb = 9, bodyH = h - bar - tb, by = y0 + bar;
          const R = (col: string, x: number, y: number, ww: number, hh: number) => fill(c, col, Math.round(x), Math.round(y), Math.round(ww), Math.round(hh));
          const d = new Date(), hhmm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
          R("#05060a", x0, y0, w, h);
          const title = ["terminal — ~/pixel-cafe", "lofi-radio.exe", "arcade.exe", "cafe-ticker", "clock & weather"][st] ?? "";
          R("#2a4a9a", x0, y0, w, bar); R("#3a6ad0", x0, y0, w, 2);
          c.font = "9px monospace"; c.textBaseline = "middle"; c.fillStyle = "#cfe0ff"; c.textAlign = "left"; c.fillText(title, x0 + 4, y0 + bar / 2 + 1);
          R("#e8c53a", x0 + w - 22, y0 + 2, 5, 5); R("#3aa84a", x0 + w - 15, y0 + 2, 5, 5); R("#d9304a", x0 + w - 8, y0 + 2, 5, 5);
          if (st === 0) { // code terminal
            R("#0b1220", x0, by, w, bodyH);
            const lines = ["$ npm run dev", "ready - cafe online", "> brewing beans...", "const mug = new Cup();", "mug.fill(\"latte\");", "if (rush) hire(barista);", "// ship it", "$ git push origin main"];
            const off = Math.floor(tt * 1.5);
            for (let i = 0; i < Math.floor(bodyH / 9); i++) {
              const ln = lines[(i + off) % lines.length]; c.fillStyle = ln.startsWith("$") ? "#3aff7a" : ln.startsWith("//") ? "#6a7a9a" : ln.startsWith(">") ? "#58e1ff" : "#e8d8a8"; c.textAlign = "left"; c.fillText(ln, x0 + 4, by + 6 + i * 9);
            }
            if (Math.floor(tt * 2) % 2) R("#3aff7a", x0 + 4, by + bodyH - 7, 5, 7);
          } else if (st === 1) { // lo-fi visualizer
            for (let i = 0; i < 8; i++) R(["#2a1a5a", "#4a2a7a", "#7a3a8a", "#b0507a", "#e0806a", "#f2a85a", "#f2c36b", "#ffe09a"][i], x0, by + (bodyH * i) / 8, w, bodyH / 8 + 1);
            R("#fff6c0", x0 + w - 34, by + 6, 14, 14); R("#e8d8a8", x0 + w - 30, by + 8, 10, 10);
            const bars = 28, bw = Math.floor(w / bars);
            for (let i = 0; i < bars; i++) { const hh = 4 + Math.abs(Math.sin(tt * 2.2 + i * 0.7) * Math.cos(tt * 1.3 + i * 0.31)) * (bodyH - 18); R("#ffffffcc", x0 + i * bw + 1, by + bodyH - hh, bw - 2, hh); R("#ff7ac8", x0 + i * bw + 1, by + bodyH - hh, bw - 2, 2); }
            c.fillStyle = "#ffffff"; c.textAlign = "left"; c.fillText("♪ lo-fi beats to brew to", x0 + 4, by + 8);
          } else if (st === 2) { // retro arcade: a tiny paddle-and-ball game that plays itself
            R("#05140f", x0, by, w, bodyH);
            for (let y = by; y < by + bodyH; y += 6) R("#1a3a2a", x0 + w / 2 - 1, y, 2, 3);
            const bx = (Math.sin(tt * 1.7) * 0.5 + 0.5) * (w - 8), byy = (Math.abs(Math.sin(tt * 2.9))) * (bodyH - 8);
            R("#ffffff", x0 + bx, by + byy, 4, 4);
            R("#58e1ff", x0 + 4, by + Math.max(0, Math.min(bodyH - 18, byy - 7)), 3, 16); R("#ff7ac8", x0 + w - 7, by + Math.max(0, Math.min(bodyH - 18, byy - 7 + Math.sin(tt) * 4)), 3, 16);
            c.fillStyle = "#3aff7a"; c.textAlign = "center"; c.fillText(`${Math.floor(tt / 7) % 10}   ${Math.floor(tt / 5) % 10}`, x0 + w / 2, by + 8);
          } else if (st === 3) { // cafe / sports ticker
            R("#0a1020", x0, by, w, bodyH);
            const rows = [["Brew Bros", "3", "Latte FC", "2"], ["Mocha City", "1", "Beans U.", "1"], ["Espresso", "4", "Chai Town", "0"]];
            rows.forEach((row, i) => { const yy = by + 4 + i * 13; R("#162240", x0 + 3, yy, w - 6, 11); c.fillStyle = "#e8f0ff"; c.textAlign = "left"; c.fillText(row[0], x0 + 6, yy + 6); c.textAlign = "right"; c.fillText(`${row[1]}–${row[3]}`, x0 + w - 6, yy + 6); });
            R("#d9304a", x0, by + bodyH - 11, w, 11);
            const msg = "  ☕ TODAY: fresh croissants at the counter  •  SPORTS LOUNGE: live odds open  •  Happy hour on lattes!  ";
            c.fillStyle = "#fff"; c.textAlign = "left"; c.fillText(msg + msg, x0 - ((tt * 24) % (msg.length * 5)), by + bodyH - 5);
          } else { // clock & weather
            for (let i = 0; i < 6; i++) R(["#1a2a5a", "#2a4a8a", "#3a6ab0", "#5a8ad0", "#7aaae0", "#9acaf0"][i], x0, by + (bodyH * i) / 6, w, bodyH / 6 + 1);
            const sx = x0 + w - 28, sy = by + 14; R("#ffe066", sx - 6, sy - 6, 12, 12); R("#fff2a8", sx - 3, sy - 3, 6, 6);
            const cx = x0 + 18 + ((tt * 4) % (w - 30)); R("#ffffffcc", cx, by + 22, 16, 5); R("#ffffffcc", cx + 4, by + 19, 9, 5);
            c.font = "bold 22px monospace"; c.fillStyle = "#ffffff"; c.textAlign = "left"; c.fillText(hhmm, x0 + 6, by + 14);
            c.font = "9px monospace"; c.fillStyle = "#e8f4ff"; c.fillText("Sunny · 72°F · Pixel Cafe", x0 + 6, by + bodyH - 6);
          }
          // the taskbar (always the current time) and a CRT-ish sheen so it reads as glass
          R("#1a2236", x0, y0 + h - tb, w, tb); R("#3a7ad0", x0 + 2, y0 + h - tb + 1, 10, tb - 2);
          for (let i = 0; i < 5; i++) R(i === st ? "#ffffff" : "#58e1ff80", x0 + 18 + i * 8, y0 + h - 4, 5, 2);
          c.font = "8px monospace"; c.fillStyle = "#dfe8ff"; c.textAlign = "right"; c.fillText(hhmm, x0 + w - 3, y0 + h - tb / 2 + 1);
          c.fillStyle = "#00000022"; for (let y = y0; y < y0 + h; y += 3) c.fillRect(x0, y, w, 1);
          R("#ffffff1a", x0 + 3, by + 2, 24, 2);
        }, 6);
        break;
      }
      case "pooltable": glow(r.x + r.w / 2, r.y + r.h / 2, 3, 0xff2bd6, 0.14); break;
      case "sneakerwall": glow(r.x + r.w / 2, r.y + r.h / 2, 2.4, 0xffd23a, 0.1); break;
      case "espressobar": glow(r.x + r.w / 2, bottom - 30, 1.6, 0xffd36b, 0.14); break;
      default: break;
    }
    return v;
  }

  /** A small canvas texture an item's animation draws into (only when `key` changes, so cheap), shown at a world rectangle. */
  private layer(v: View, x: number, y: number, w: number, h: number, depth: number, key: string) {
    const s = this.scene;
    const tex = s.textures.exists(key) ? (s.textures.get(key) as Phaser.Textures.CanvasTexture) : s.textures.createCanvas(key, w, h)!;
    const img = s.add.image(x, y, key).setOrigin(0).setDepth(depth);
    v.objs.push(img, { destroy: () => { if (s.textures.exists(key)) s.textures.remove(key); } } as Phaser.GameObjects.GameObject);
    let last = Number.NaN;
    return {
      /** Redraw when the frame (t at `fps`) or the state changes. fps 0 = only when the state changes. */
      draw: (t: number, st: number, fn: (c: CanvasRenderingContext2D, W: number, H: number, t: number) => void, fps = 8) => {
        const k = (fps > 0 ? Math.floor(t * fps) : 0) * 16 + st;
        if (k === last) return;
        last = k;
        img.setVisible(true);
        fn(tex.getContext(), w, h, t);
        tex.refresh();
      },
      hide: () => { img.setVisible(false); last = Number.NaN; },
    };
  }

  /** The four pixel-art murals (picked with the item's state). */
  private paintMural(c: CanvasRenderingContext2D, which: number, W: number, H: number) {
    const R = (col: string, x: number, y: number, w: number, h: number) => fill(c, col, Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    R("#0a0716", 0, 0, W, H);
    const x0 = 3, y0 = 3, w = W - 6, h = H - 6;
    if (which === 0) { // sunset city
      for (let i = 0; i < 8; i++) R(["#2a1a5a", "#5a2a7a", "#9a3a8a", "#d9507a", "#f2805a", "#f2a85a", "#f2c36b", "#ffe09a"][i], x0, y0 + (h * i) / 8, w, h / 8 + 1);
      R("#fff6c0", x0 + w * 0.62, y0 + h * 0.42, 22, 22);
      for (let i = 0; i < 14; i++) { const bw = 10 + ((i * 7) % 12), bh = 18 + ((i * 29) % 40); R("#1a0f2e", x0 + i * 13, y0 + h - bh, bw, bh); for (let k = 0; k < 4; k++) R("#ffd36b", x0 + i * 13 + 2 + (k % 2) * 4, y0 + h - bh + 4 + k * 8, 2, 3); }
    } else if (which === 1) { // enchanted forest
      R("#0a1f2a", x0, y0, w, h); R("#f4f0c0", x0 + w * 0.8, y0 + 6, 14, 14);
      for (let i = 0; i < 9; i++) { const x = x0 + 6 + i * 20, th = 30 + ((i * 17) % 30); R("#3a2a1a", x + 4, y0 + h - 16, 4, 16); for (let k = 0; k < 4; k++) R(["#1f6a3a", "#2f9e5b", "#3aae6a", "#7fe0a9"][k], x - k * 2, y0 + h - 16 - th + k * 12, 12 + k * 4, 14); }
      for (let i = 0; i < 18; i++) R("#ffe080", x0 + ((i * 53) % w), y0 + 10 + ((i * 31) % (h - 30)), 2, 2);
    } else if (which === 2) { // deep space
      R("#05051a", x0, y0, w, h);
      for (let i = 0; i < 60; i++) R(i % 7 === 0 ? "#ffffff" : "#8aa0ff", x0 + ((i * 37) % w), y0 + ((i * 53) % h), i % 7 === 0 ? 2 : 1, i % 7 === 0 ? 2 : 1);
      R("#f2a85a", x0 + w * 0.3 - 14, y0 + h * 0.4 - 12, 28, 24); R("#c8502a", x0 + w * 0.3 - 20, y0 + h * 0.4 - 4, 40, 4);
      R("#9a5cff", x0 + w * 0.75, y0 + h * 0.25, 18, 18); R("#c8a0ff", x0 + w * 0.75 + 3, y0 + h * 0.25 + 3, 6, 6);
    } else { // ocean wave
      for (let i = 0; i < 10; i++) R(["#bfe8ff", "#8ad0f0", "#58b8e8", "#3a98d8", "#2a78c0", "#2060a8", "#184a90", "#143a78", "#102a60", "#0a1a48"][i], x0, y0 + (h * i) / 10, w, h / 10 + 1);
      for (let rr = 0; rr < 4; rr++) for (let x = 0; x < w; x += 4) R(rr % 2 ? "#ffffff" : "#bfe8ff", x0 + x, y0 + h * (0.35 + rr * 0.14) + Math.round(Math.sin(x / 9 + rr) * 4), 4, 2);
      R("#f2e6a0", x0 + w * 0.12, y0 + 8, 14, 14);
    }
  }

  // ------------------------------------------------------------------------------------------------ effects of using things
  private onFx(fx: { uid: string; by: string } & Record<string, unknown>) {
    const r = this.room();
    const p = r?.placed.find((q) => q.uid === fx.uid);
    if (!p) return;
    const rc = itemRect(p), mine = fx.by === this.d.selfId();
    const pop = (text: string, color = "#fff6e0") => {
      const t = this.scene.add.text(rc.x + rc.w / 2, rc.y - 6, text, { fontFamily: "VT323, monospace", fontSize: "18px", color, stroke: "#0a0716", strokeThickness: 3 }).setOrigin(0.5, 1).setDepth(90003).setResolution(3);
      this.scene.tweens.add({ targets: t, y: t.y - 26, alpha: 0, duration: 1500, onComplete: () => t.destroy() });
    };
    if (fx.act === "shoot" && p.id === "puttinggreen") { // a putt rolls along the turf to the hole
      const from = this.d.posOf(fx.by) ?? { x: rc.x - 20, y: rc.y + rc.h };
      const start = { x: rc.x + 18, y: rc.y + rc.h / 2 + 2 }, hole = { x: rc.x + rc.w - 30, y: rc.y + rc.h / 2 };
      void from;
      const ball = this.scene.add.image(start.x, start.y, "room_ball").setScale(0.6).setDepth(90003);
      const make = fx.make === true;
      this.d.sfx("whoosh");
      this.scene.tweens.add({ targets: ball, x: make ? hole.x : hole.x - 26 - Math.random() * 10, y: make ? hole.y : hole.y + (Math.random() < 0.5 ? -7 : 7), duration: 900, ease: "Quad.easeOut", onComplete: () => {
        if (make) { this.scene.tweens.add({ targets: ball, scale: 0.1, alpha: 0, duration: 220, onComplete: () => ball.destroy() }); this.d.sfx("land"); pop(Number(fx.streak) > 1 ? `HOLE! x${fx.streak}` : "HOLE IN ONE!", "#7cff3a"); }
        else { this.scene.tweens.add({ targets: ball, alpha: 0, duration: 600, delay: 400, onComplete: () => ball.destroy() }); this.d.sfx("peg"); pop("Just missed!", "#c8b8e8"); }
      } });
    } else if (fx.act === "shoot") {
      const from = this.d.posOf(fx.by) ?? { x: rc.x - 30, y: rc.y + rc.h };
      const ball = this.scene.add.image(from.x, from.y - 26, "room_ball").setDepth(90003);
      const rim = { x: rc.x + rc.w * 0.5, y: rc.y + 28 };
      const make = fx.make === true;
      this.d.sfx("whoosh");
      this.scene.tweens.addCounter({
        from: 0, to: 1, duration: 650, ease: "Linear",
        onUpdate: (tw) => { const k = tw.getValue() ?? 0; ball.x = from.x + (rim.x - from.x) * k; ball.y = from.y - 26 + (rim.y - from.y + 26) * k - Math.sin(k * Math.PI) * 70; },
        onComplete: () => {
          if (make) { this.scene.tweens.add({ targets: ball, y: rim.y + 40, duration: 260, ease: "Quad.easeIn", onComplete: () => ball.destroy() }); this.d.sfx("land"); pop(Number(fx.streak) > 1 ? `SWISH! x${fx.streak}` : "SWISH!", "#ffd23a"); }
          else { this.scene.tweens.add({ targets: ball, x: ball.x + 30, y: ball.y + 50, alpha: 0, duration: 420, onComplete: () => ball.destroy() }); this.d.sfx("peg"); pop("Brick!", "#c8b8e8"); }
        },
      });
    } else if (fx.act === "feed") {
      for (let i = 0; i < 8; i++) {
        const f = this.scene.add.image(rc.x + 12 + Math.random() * (rc.w - 24), rc.y - 8, "px").setTint(0xffb86b).setDepth(90003);
        this.scene.tweens.add({ targets: f, y: rc.y + rc.h - 8, alpha: 0, duration: 1400, delay: i * 80, onComplete: () => f.destroy() });
      }
      this.d.sfx("splash");
    } else if (fx.act === "play" && p.id === "pooltable") {
      pop(`BREAK! ${Number(fx.score).toLocaleString()}`, "#ff9bd0"); this.d.sfx("clack");
      for (let i = 0; i < 9; i++) { const b = this.scene.add.image(rc.x + rc.w * 0.6, rc.y + rc.h * 0.5, "room_ball").setScale(0.6).setTint([0xffd23a, 0xd9304a, 0x2f6fa8, 0xffffff, 0x8a1a2a][i % 5]).setDepth(90003); this.scene.tweens.add({ targets: b, x: rc.x + 12 + Math.random() * (rc.w - 24), y: rc.y + 14 + Math.random() * (rc.h - 28), duration: 700, ease: "Quad.easeOut", onComplete: () => this.scene.tweens.add({ targets: b, alpha: 0, duration: 500, onComplete: () => b.destroy() }) }); }
    } else if (fx.act === "play") { pop(`HIGH SCORE ${Number(fx.score).toLocaleString()}`, "#58e1ff"); this.d.sfx("combo"); }
    else if (fx.act === "drink" && mine) { pop(`${fx.label}`, p.id === "espressobar" ? "#ffd36b" : "#9fd8f0"); this.d.sfx("sip"); }
  }

  // ------------------------------------------------------------------------------------------------ the decorator
  /** The cell a pointer means. Wall items also pick which wall row they hang on (`wr`): upper, middle or lower. */
  private cellAt(wx: number, wy: number, d: DecorDef, rot: Flip, dx = 0, dy = 0): { x: number; y: number; wr?: number } {
    const f = { w: d.w, h: d.h };
    const cx = Math.round((wx - dx - roomX0()) / CELL);
    if (d.kind === "wall") {
      const row = Math.round((wy - dy - (FLOOR_TOP - WALL_ROWS * CELL)) / CELL); // = base row + wall row
      const slot = wallSlot(planOf(this.room()?.wings ?? []), cx, row, f.h);
      return slot ? { x: cx, y: slot.y, wr: slot.wr } : { x: cx, y: row, wr: 0 };
    }
    const raw = { x: cx, y: Math.round((wy - dy - FLOOR_TOP) / CELL) };
    // a tabletop piece snaps onto the desk, table or shelf under the pointer, flush on its top plane
    const snap = d.kind === "top" ? snapToSurface(this.room()?.placed ?? [], d, raw.x, raw.y, rot) : null;
    return snap ? { x: snap.x, y: snap.y } : raw;
  }
  /** A snack or a pat for a pet that is out in this room: hearts and a happy sit. */
  reactPet(id: string) { this.pets.pat(id); }

  /** H / V: mirror what you are holding, or the selected item (a desk takes its things with it). */
  flip(bit: 1 | 2) {
    const dec = this.home.decorate, p = this.selected();
    if (dec.hold) { this.home.setDecorate({ flip: (dec.flip ^ bit) as Flip }); return; }
    if (p) void this.act(this.home.actions.move(p.uid, p.x, p.y, (flipOf(p) ^ bit) as Flip, p.wr));
  }
  private selected(): Placed | null { const r = this.room(); const u = this.home.decorate.sel; return r && u ? r.placed.find((p) => p.uid === u) ?? null : null; }

  /** Where an item is actually DRAWN (world pixels): a tabletop piece sits up on its table, so its clickable area and selection box follow the sprite, not the floor cell underneath. */
  private visual(p: Placed, all: readonly Placed[]) {
    const d = DECOR_BY_ID.get(p.id)!, r = itemRect(p), up = d.kind === "floor" || d.kind === "top" ? (DECOR_UP[p.id] ?? 0) : 0;
    const base = d.kind === "top" ? supportOf(all, p) : null;
    if (base) { const bottom = topAnchor(p, base).bottom + (DECOR_FOOT[p.id] ?? TOP_SINK); return { x: r.x, y: bottom - (r.h + up), w: r.w, h: r.h + up }; }
    return { x: r.x, y: r.y - up, w: r.w, h: r.h + up };
  }
  private hit(wx: number, wy: number): Placed | null {
    const r = this.room(); if (!r) return null;
    const order = [...r.placed].sort((a, b) => {
      const k = (p: Placed) => { const kd = DECOR_BY_ID.get(p.id)!.kind; return kd === "rug" ? 0 : kd === "wall" ? 1 : kd === "floor" ? 2 : 3; };
      return k(b) - k(a) || itemRect(b).y - itemRect(a).y;
    });
    return order.find((p) => { const v = this.visual(p, r.placed); return wx >= v.x && wx <= v.x + v.w && wy >= v.y && wy <= v.y + v.h; }) ?? null;
  }

  private onDown(pointer: Phaser.Input.Pointer) {
    const r = this.room(), dec = this.home.decorate;
    if (!r || !r.mine || !dec.on) return;
    const wx = pointer.worldX, wy = pointer.worldY;
    if (dec.blueprint) {
      const spot = wingSpots(r.wings).find((sp) => { const c = chunkRect(sp.cx, sp.cy); return wx >= c.x && wx <= c.x + c.w && wy >= c.y - BAND && wy <= c.y + c.h; });
      this.home.setDecorate({ spot: spot ? { cx: spot.cx, cy: spot.cy } : null });
      if (spot) return;
    }
    if (dec.hold) { void this.tryPlace(wx, wy); return; }
    const p = this.hit(wx, wy);
    if (!p) { this.home.setDecorate({ sel: null }); return; }
    const rc = itemRect(p);
    this.home.setDecorate({ sel: p.uid });
    this.drag = { uid: p.uid, dx: wx - rc.x, dy: wy - rc.y, moved: false };
  }
  private onMove(pointer: Phaser.Input.Pointer) { if (this.drag && pointer.isDown) this.drag.moved = true; }
  private onUp(pointer: Phaser.Input.Pointer) {
    const dr = this.drag; this.drag = null;
    const r = this.room();
    if (!dr || !dr.moved || !r) return;
    const p = r.placed.find((q) => q.uid === dr.uid); if (!p) return;
    const def = DECOR_BY_ID.get(p.id)!;
    const c = this.cellAt(pointer.worldX, pointer.worldY, def, flipOf(p), dr.dx, dr.dy);
    if (c.x === p.x && c.y === p.y && (c.wr ?? 0) === (p.wr ?? 0)) return;
    void this.act(this.home.actions.move(p.uid, c.x, c.y, flipOf(p), c.wr));
  }
  private async tryPlace(wx: number, wy: number) {
    const dec = this.home.decorate, r = this.room(); if (!r || !dec.hold) return;
    const def = DECOR_BY_ID.get(dec.hold)!;
    const f = { w: def.w, h: def.h };
    const c = this.cellAt(wx - (f.w * CELL) / 2 + CELL / 2, wy - (f.h * CELL) / 2 + CELL / 2, def, dec.flip);
    const res = await this.home.actions.place(def.id, c.x, c.y, dec.flip, c.wr);
    if (res.ok) { this.d.sfx("place"); const left = (res.home.owned[def.id] ?? 0) - res.home.placed.filter((q) => q.id === def.id).length; if (left <= 0) this.home.setDecorate({ hold: null }); }
    else { this.d.toast(res.reason); this.d.sfx("lose"); }
  }
  private async act(p: Promise<{ ok: boolean; reason?: string }>) { const r = await p; if (!r.ok) { this.d.toast(r.reason ?? "Can't do that."); this.d.sfx("lose"); } else this.d.sfx("place"); }

  private onKey(e: KeyboardEvent) {
    const dec = this.home.decorate, r = this.room();
    if (!r || !r.mine || !dec.on || e.repeat) return;
    if (e.code === "KeyH" || e.code === "KeyV") this.flip(e.code === "KeyH" ? 1 : 2); // nothing turns: H mirrors left-right, V top-bottom
    else if (e.code === "Delete" || e.code === "Backspace" || e.code === "KeyX") {
      const p = this.selected();
      if (p) { this.home.setDecorate({ sel: null }); void this.act(this.home.actions.stow(p.uid)); }
    } else if (e.code === "Escape") this.home.setDecorate({ hold: null, sel: null });
  }

  private drawDecorate() {
    const r = this.room()!, dec = this.home.decorate, ptr = this.scene.input.activePointer;
    const g = this.grid; g.clear();
    const plan = planOf(r.wings);
    // subtle guides only while you are actually placing or dragging something (or planning a wing): otherwise the room stays clean
    const guides = !!dec.hold || !!(this.drag?.moved && this.selected()) || dec.blueprint;
    g.lineStyle(1, 0xffffff, 0.09);
    if (guides) for (const [cx, cy] of plan.chunks) {
      const c = chunkRect(cx, cy), ex = exposedSides(plan, cx, cy);
      for (let i = 0; i <= 9; i++) { g.lineBetween(c.x + i * CELL, c.y, c.x + i * CELL, c.y + c.h); g.lineBetween(c.x, c.y + i * CELL, c.x + c.w, c.y + i * CELL); }
      if (ex.north) { for (let i = 0; i <= 9; i++) g.lineBetween(c.x + i * CELL, c.y - BAND, c.x + i * CELL, c.y); for (let k = 0; k <= WALL_ROWS; k++) g.lineBetween(c.x, c.y - BAND + k * CELL, c.x + c.w, c.y - BAND + k * CELL); }
      g.lineStyle(2, 0x58e1ff, 0.22); // chunk edges (an open archway where two rooms meet)
      g.strokeRect(c.x, c.y, c.w, c.h); g.lineStyle(1, 0xffffff, 0.09);
    }
    if (guides) { g.lineStyle(2, 0xf2c36b, 0.35); g.strokeRect(cellX(0), floorCellY(3), 3 * CELL, 3 * CELL); } // the doorway stays clear
    this.spotTxt.setVisible(false);
    if (dec.blueprint) { // the blueprint: every place a new 9x9 wing could attach
      for (const sp of wingSpots(r.wings)) {
        const c = chunkRect(sp.cx, sp.cy), chosen = dec.spot?.cx === sp.cx && dec.spot?.cy === sp.cy;
        g.fillStyle(chosen ? 0x3aff6a : 0xf2c36b, chosen ? 0.32 : 0.16); g.fillRect(c.x, c.y, c.w, c.h);
        g.lineStyle(3, chosen ? 0x3aff6a : 0xf2c36b, 0.9); g.strokeRect(c.x + 2, c.y + 2, c.w - 4, c.h - 4);
        g.lineBetween(c.x + c.w / 2 - 14, c.y + c.h / 2, c.x + c.w / 2 + 14, c.y + c.h / 2); g.lineBetween(c.x + c.w / 2, c.y + c.h / 2 - 14, c.x + c.w / 2, c.y + c.h / 2 + 14);
        if (chosen) this.spotTxt.setText(`New 9x9 wing (${sp.side} of your room)\n${wingPrice(r.wings.length).toLocaleString()} Cafe Beans`).setPosition(c.x + c.w / 2, c.y + c.h / 2 + 40).setVisible(true);
      }
    }
    const p = this.selected();
    if (p) { const rc = this.visual(p, r.placed); this.sel.setPosition(rc.x, rc.y).setSize(rc.w, rc.h).setVisible(true); } else this.sel.setVisible(false);
    // the ghost: what you are holding, or what you are dragging
    let def: DecorDef | null = null, rot: Flip = dec.flip, ignore: string | undefined, c: { x: number; y: number; wr?: number } = { x: 0, y: 0 };
    if (dec.hold) { def = DECOR_BY_ID.get(dec.hold)!; const f = { w: def.w, h: def.h }; c = this.cellAt(ptr.worldX - (f.w * CELL) / 2 + CELL / 2, ptr.worldY - (f.h * CELL) / 2 + CELL / 2, def, rot); }
    else if (this.drag?.moved && p) { def = DECOR_BY_ID.get(p.id)!; rot = flipOf(p); ignore = p.uid; c = this.cellAt(ptr.worldX, ptr.worldY, def, rot, this.drag.dx, this.drag.dy); }
    if (!def) { this.ghost.setVisible(false); this.ghostImg.setVisible(false); this.ghostTxt.setVisible(false); return; }
    const err = placementError(r.placed, def, c.x, c.y, rot, ignore, { wings: r.wings, wr: c.wr });
    const f = { w: def.w, h: def.h };
    const x = cellX(c.x), y = def.kind === "wall" ? wallCellY(c.y, c.wr ?? 0) : floorCellY(c.y);
    this.ghost.setPosition(x, y).setSize(f.w * CELL, f.h * CELL).setFillStyle(err ? 0xff3a3a : 0x3aff6a, 0.28).setStrokeStyle(2, err ? 0xff3a3a : 0x3aff6a).setVisible(true);
    const key = `decor_${def.id}`;
    if (this.scene.textures.exists(key)) this.ghostImg.setTexture(key).setPosition(x, y + f.h * CELL).setOrigin(0, 1).setFlipX(!!(rot & 1)).setFlipY(def.kind !== "wall" && !!(rot & 2)).setVisible(true); else this.ghostImg.setVisible(false);
    this.ghostTxt.setText(err ?? def.name).setPosition(x + (f.w * CELL) / 2, y - 4).setColor(err ? "#ff9a9a" : "#fff6e0").setVisible(true);
  }
}
