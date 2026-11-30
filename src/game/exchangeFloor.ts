import * as Phaser from "phaser";
import { exchangeFeed } from "@/net/exchangeFeed";
import {
  SESSION_LABEL, TICKERS, T_CLOSE, T_OPEN, clockLabel, equitySession, fmtPrice, minuteOfDay, type Candle, type Mood,
} from "@/shared/exchange";
import { STAIRS } from "@/shared/floors";
import type { SfxName } from "@/lib/sfx";
import { WALL_H } from "./constants";
import { PIT_IDLE, PIT_SHOUTS } from "./exchangeCrowd";
import { DESKS, EXCHANGE_PLANTS, EXCHANGE_SIGN, PIT, WALL, X7, floor7Solids, plantSolid, ringScreens } from "./exchangeLayout";
import type { Npc } from "./npcs";

// The living parts of Bean Street Exchange: the Central Jumbotron and Circuit Breaker display, the two giant candlestick
// screens, the scrolling ticker ribbon, the ring of screens round the pit, the red lightning, and the floor traders' moods.
// Everything reads the shared `exchangeFeed` (the server's market), so every player sees the very same board.
const GREEN = "#38e07a", RED = "#ff4a4a", GOLD = "#f2c36b", CYAN = "#58e1ff", DIM = "#7a86b8";
const FONT = "VT323, monospace";
const RING = 360;

type Deps = {
  /** Add a solid box (physics only; the scene's builder). */
  solid: (x: number, y: number, w: number, h: number, nav?: boolean) => void;
  place: (key: string, x: number, y: number) => Phaser.GameObjects.Image;
  crew: () => Npc[];
  sfx: (n: SfxName) => void;
};

const pct = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;
const col = (x: number) => (x >= 0 ? GREEN : RED);

export class ExchangeFloor {
  private scene: Phaser.Scene;
  private d: Deps;
  private tex: Record<"jumbo" | "left" | "right" | "ticker" | "ring", Phaser.Textures.CanvasTexture>;
  private fx!: Phaser.GameObjects.Graphics;
  private tint!: Phaser.GameObjects.Rectangle;
  private glows: Phaser.GameObjects.Image[] = [];
  private nextDraw = { jumbo: 0, wall: 0, ticker: 0, ring: 0, fx: 0, shout: 0 };
  private lastMood: Mood | null = null;
  private tickerSegs: { text: string; color: string; w: number }[] = [];
  private tickerW = 1;
  private tickerBuiltAt = 0;
  private offAlert: (() => void) | null = null;

  constructor(scene: Phaser.Scene, deps: Deps) {
    this.scene = scene;
    this.d = deps;
    const mk = (key: string, w: number, h: number) => (scene.textures.exists(key) ? (scene.textures.get(key) as Phaser.Textures.CanvasTexture) : scene.textures.createCanvas(key, w, h)!);
    this.tex = { jumbo: mk("ex_jumbo", WALL.jumbo.w, WALL.jumbo.h), left: mk("ex_wall_l", WALL.left.w, WALL.left.h), right: mk("ex_wall_r", WALL.right.w, WALL.right.h), ticker: mk("ex_ticker", WALL.ticker.w, WALL.ticker.h), ring: mk("ex_ring", RING, RING) };
  }

  /** Build the floor's scenery, collisions and screens. Call once. */
  build() {
    const s = this.scene, d = this.d;
    s.add.image(X7, 0, "ex_bg").setOrigin(0).setDepth(0);
    for (const w of floor7Solids()) d.solid(w.x, w.y, w.w, w.h, false);
    s.add.image(WALL.jumbo.x, WALL.jumbo.y, "ex_jumbo").setOrigin(0).setDepth(1);
    s.add.image(WALL.left.x, WALL.left.y, "ex_wall_l").setOrigin(0).setDepth(1);
    s.add.image(WALL.right.x, WALL.right.y, "ex_wall_r").setOrigin(0).setDepth(1);
    s.add.image(WALL.ticker.x, WALL.ticker.y, "ex_ticker").setOrigin(0).setDepth(2);
    s.add.image(PIT.x - RING / 2, PIT.y - RING / 2, "ex_ring").setOrigin(0).setDepth(3);
    this.fx = s.add.graphics().setDepth(4);
    const sign = s.add.text(EXCHANGE_SIGN.x, EXCHANGE_SIGN.y, EXCHANGE_SIGN.text, { fontFamily: FONT, fontSize: "26px", color: GOLD, stroke: "#06081a", strokeThickness: 5 }).setOrigin(0.5, 1).setResolution(3).setDepth(WALL_H + 4);
    sign.setShadow(0, 0, "#f2c36b", 10, true, true);
    s.tweens.add({ targets: sign, alpha: { from: 0.85, to: 1 }, duration: 1500, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
    const lift = STAIRS[7];
    d.place("elevator_down", lift.x, lift.y);
    s.add.text(lift.x + lift.w / 2, lift.y - 2, "ELEVATOR ▼", { fontFamily: FONT, fontSize: "14px", color: "#7fe0a9", stroke: "#0a0716", strokeThickness: 3 }).setOrigin(0.5, 1).setResolution(3).setDepth(lift.y + lift.h + 1);
    for (const desk of DESKS) {
      d.place(desk.art, desk.x, desk.y);
      this.glows.push(s.add.image(desk.x + desk.w / 2, desk.y + 8, "glow").setScale(1.0).setTint(0x58e1ff).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.22).setDepth(90001));
    }
    for (const [x, y] of EXCHANGE_PLANTS) { d.place("plant", x - 12, y - 40).setDepth(y); void plantSolid; }
    s.add.text(X7 + 512, 700, "▼ ▼  PIT GATE  ▼ ▼", { fontFamily: FONT, fontSize: "12px", color: "#c9a24a" }).setOrigin(0.5, 1).setResolution(3).setDepth(3).setAlpha(0.0);
    this.tint = s.add.rectangle(X7, 0, 1024, 768, 0xff1010, 0).setOrigin(0).setDepth(99990);
    s.add.image(X7, 0, "vignette").setOrigin(0).setDepth(100000);
    this.offAlert = exchangeFeed.onAlert((a) => this.onAlert(a));
    this.draw(0, true);
  }

  destroy() { this.offAlert?.(); this.offAlert = null; }

  // ---------------------------------------------------------------- alerts and moods
  private onAlert(a: { kind: string; text: string }) {
    const here = (this.scene as unknown as { floor?: number }).floor === 7;
    if (!here) return;
    const cam = this.scene.cameras.main;
    const traders = this.d.crew().filter((n) => n.spec.id.startsWith("tr_"));
    if (a.kind === "breaker" || a.kind === "rug") {
      cam.shake(520, 0.004);
      cam.flash(260, 255, 40, 40);
      for (const n of traders) { n.cheer(3500); }
    } else if (a.kind === "bell-open" || a.kind === "bell-close") {
      cam.flash(220, 255, 240, 180);
      for (const n of traders) { n.cheer(3000); }
      this.shout(traders, a.kind === "bell-open" ? ["OPENING BELL!", "We're open!"] : ["CLOSING BELL!", "That's the close!"], 4);
    } else if (a.kind === "bull") {
      for (const n of traders) { n.cheer(2500); }
      this.shout(traders, PIT_SHOUTS.bull, 4);
    }
  }

  private shout(traders: Npc[], lines: string[], count: number) {
    const picks = [...traders].sort(() => Math.random() - 0.5).slice(0, count);
    for (const n of picks) n.say(lines[Math.floor(Math.random() * lines.length)], 2600);
  }

  private moods(time: number) {
    const mood = exchangeFeed.mood;
    const traders = this.d.crew().filter((n) => n.spec.id.startsWith("tr_"));
    if (mood !== this.lastMood) {
      this.lastMood = mood;
      for (const n of traders) n.spec.idle = PIT_IDLE[mood];
      if (mood === "panic") for (const n of traders) n.cheer(2500);
      this.shout(traders, PIT_SHOUTS[mood], mood === "panic" ? 6 : 3);
    } else if (time > this.nextDraw.shout) {
      this.nextDraw.shout = time + 3200 + Math.random() * 2600;
      this.shout(traders, PIT_SHOUTS[mood], mood === "panic" ? 3 : 1);
    }
  }

  // ---------------------------------------------------------------- per-frame
  /** Called every frame while the player is on Floor 7. */
  update(time: number) {
    if (!exchangeFeed.ready) { if (time > this.nextDraw.jumbo) { this.nextDraw.jumbo = time + 500; this.draw(time, false); } return; }
    this.moods(time);
    if (time >= this.nextDraw.jumbo) { this.nextDraw.jumbo = time + 120; this.drawJumbo(time); }
    if (time >= this.nextDraw.wall) { this.nextDraw.wall = time + 500; this.drawWalls(); }
    if (time >= this.nextDraw.ticker) { this.nextDraw.ticker = time + 70; this.drawTicker(time); }
    if (time >= this.nextDraw.ring) { this.nextDraw.ring = time + 260; this.drawRing(time); }
    if (time >= this.nextDraw.fx) { this.nextDraw.fx = time + 110; this.drawFx(time); }
    const brk = this.breaking();
    this.tint.setAlpha(brk ? 0.05 + 0.05 * Math.sin(time / 90) : 0);
    const up = exchangeFeed.idxChg >= 0;
    for (const g of this.glows) g.setTint(brk ? 0xff3a3a : up ? 0x38e07a : 0xff5a5a).setAlpha(0.16 + 0.07 * Math.sin(time / 420 + g.x));
  }

  private breaking() { const b = exchangeFeed.breaker; return !!b && b.until > exchangeFeed.nowGm(); }

  private draw(time: number, first: boolean) {
    this.drawJumbo(time); this.drawWalls(); this.drawTicker(time); this.drawRing(time);
    void first;
  }

  // ---------------------------------------------------------------- the Central Jumbotron
  private drawJumbo(time: number) {
    const t = this.tex.jumbo, c = t.getContext(), W = WALL.jumbo.w, H = WALL.jumbo.h;
    const f = exchangeFeed;
    const brk = f.ready && this.breaking();
    const flash = Math.floor(time / 260) % 2 === 0;
    c.clearRect(0, 0, W, H);
    c.fillStyle = brk ? (flash ? "#3a0608" : "#1c0204") : "#050a18"; c.fillRect(0, 0, W, H);
    c.imageSmoothingEnabled = false;
    if (!f.ready) {
      c.fillStyle = DIM; c.font = `22px ${FONT}`; c.textAlign = "center"; c.fillText("CONNECTING TO THE EXCHANGE...", W / 2, H / 2 + 6); c.textAlign = "left";
      t.refresh(); return;
    }
    const gm = f.nowGm(), m = minuteOfDay(gm), sess = equitySession(gm);
    if (brk) {
      const b = f.breaker!;
      c.fillStyle = flash ? RED : "#ff9a9a"; c.font = `40px ${FONT}`; c.textAlign = "center";
      c.fillText(b.rug ? "⚡ RUG PULL ⚡" : "⚡ CIRCUIT BREAKER ⚡", W / 2, 38);
      c.fillStyle = "#fff6e0"; c.font = `22px ${FONT}`;
      c.fillText(`${b.sym === "MARKET" ? "ALL EQUITIES" : "$" + b.sym} HALTED  -${(b.drop * 100).toFixed(0)}%  ·  RESUMES ${clockLabel(b.until)}`, W / 2, 64);
      c.textAlign = "left";
      c.strokeStyle = flash ? "#ffd0d0" : RED; c.lineWidth = 2; // lightning bolts either side
      for (const bx of [30, W - 44]) { c.beginPath(); c.moveTo(bx, 6); c.lineTo(bx - 10, 30); c.lineTo(bx + 2, 34); c.lineTo(bx - 12, 62); c.lineTo(bx + 6, 38); c.lineTo(bx - 4, 34); c.closePath(); c.fillStyle = flash ? "#ffe060" : "#ff3030"; c.fill(); }
      t.refresh(); return;
    }
    const bell = (m >= T_OPEN && m < T_OPEN + 3) ? "OPENING BELL" : (m >= T_CLOSE && m < T_CLOSE + 3) ? "CLOSING BELL" : "";
    // left: the clock and session
    c.fillStyle = "#e8f0ff"; c.font = `44px ${FONT}`; c.fillText(clockLabel(gm), 10, 38);
    const label = sess === "closed" ? SESSION_LABEL.closed : SESSION_LABEL[sess];
    const badge = sess === "open" ? GREEN : sess === "closed" ? "#7a86b8" : GOLD;
    c.fillStyle = badge; c.fillRect(10, 46, 112, 16); c.fillStyle = "#06081a"; c.font = `16px ${FONT}`; c.fillText(label, 14, 59);
    c.fillStyle = CYAN; c.font = `14px ${FONT}`; c.fillText("CRYPTO 24/7 ●", 10, 78);
    // middle: the index
    const up = f.idxChg >= 0;
    c.fillStyle = DIM; c.font = `16px ${FONT}`; c.fillText("BEAN 500", 140, 18);
    c.fillStyle = col(f.idxChg); c.font = `38px ${FONT}`; c.fillText(f.idx.toFixed(1), 140, 52);
    c.font = `22px ${FONT}`; c.fillText(`${up ? "▲" : "▼"} ${pct(f.idxChg)}`, 140, 76);
    // right: movers
    const rows = TICKERS.map((s, i) => ({ s: s.sym, d: f.day[i] ?? 0, halted: (f.halts[i] ?? 0) > gm })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 4);
    c.font = `17px ${FONT}`;
    rows.forEach((r, i) => { c.fillStyle = r.halted ? "#ffb04a" : col(r.d); c.fillText(`${r.s.padEnd(6, " ")} ${pct(r.d)}${r.halted ? " HALT" : ""}`, 268, 20 + i * 18); });
    c.fillStyle = DIM; c.font = `12px ${FONT}`; c.fillText("TOP MOVERS", 268, H - 4);
    if (f.mood === "bull") { // green rays rising behind everything
      c.fillStyle = "#38e07a22";
      for (let k = 0; k < 8; k++) { const x = 20 + k * 52 + ((time / 40) % 52); c.fillRect(x % W, 0, 4, H); }
    }
    if (bell) { c.fillStyle = "#f2c36bdd"; c.fillRect(0, 0, W, 22); c.fillStyle = "#06081a"; c.font = `22px ${FONT}`; c.textAlign = "center"; c.fillText(`🔔 ${bell} 🔔`, W / 2, 17); c.textAlign = "left"; }
    c.strokeStyle = up ? "#38e07a66" : "#ff4a4a66"; c.lineWidth = 2; c.strokeRect(1, 1, W - 2, H - 2);
    t.refresh();
  }

  // ---------------------------------------------------------------- the candlestick wall screens
  private candles(c: CanvasRenderingContext2D, w: number, h: number, list: Candle[], title: string, chg: number) {
    c.fillStyle = "#050a18"; c.fillRect(0, 0, w, h);
    const colr = col(chg);
    c.fillStyle = colr + "22"; c.fillRect(0, 0, w, h);
    c.fillStyle = "#e8f0ff"; c.font = `18px ${FONT}`; c.fillText(title, 6, 16);
    c.fillStyle = colr; c.font = `18px ${FONT}`; c.textAlign = "right"; c.fillText(pct(chg), w - 6, 16); c.textAlign = "left";
    const n = Math.min(26, list.length);
    if (n < 2) return;
    const vis = list.slice(-n);
    const lo = Math.min(...vis.map((x) => x[3])), hi = Math.max(...vis.map((x) => x[2])), span = Math.max(hi - lo, hi * 1e-4);
    const top = 22, bot = h - 4, bw = Math.floor((w - 12) / n);
    const y = (p: number) => bot - ((p - lo) / span) * (bot - top);
    vis.forEach((k, i) => {
      const x = 6 + i * bw, up = k[4] >= k[1];
      c.fillStyle = up ? GREEN : RED;
      c.fillRect(x + Math.floor(bw / 2), Math.round(y(k[2])), 1, Math.max(1, Math.round(y(k[3]) - y(k[2]))));
      c.fillRect(x + 1, Math.round(Math.min(y(k[1]), y(k[4]))), Math.max(2, bw - 3), Math.max(1, Math.round(Math.abs(y(k[1]) - y(k[4])))));
    });
  }
  private drawWalls() {
    const f = exchangeFeed;
    const il = TICKERS.findIndex((s) => s.sym === "CAFE"), ir = TICKERS.findIndex((s) => s.sym === "BBTC");
    for (const [key, i, name] of [["left", il, "$CAFE · BEAN 500 ETF"], ["right", ir, "$BBTC · BEANCOIN"]] as const) {
      const t = this.tex[key], c = t.getContext();
      this.candles(c, t.width, t.height, f.ready ? (f.candles[i] ?? []) : [], name, f.ready ? (f.day[i] ?? 0) : 0);
      t.refresh();
    }
  }

  // ---------------------------------------------------------------- the ticker ribbon
  private buildTicker(c: CanvasRenderingContext2D) {
    const f = exchangeFeed;
    c.font = `14px ${FONT}`;
    this.tickerSegs = TICKERS.map((s, i) => {
      const d = f.day[i] ?? 0, halted = (f.halts[i] ?? 0) > f.nowGm();
      const text = `${s.sym} ${fmtPrice(f.prices[i] ?? s.price0)} ${halted ? "HALT" : (d >= 0 ? "▲" : "▼") + Math.abs(d * 100).toFixed(1) + "%"}    `;
      return { text, color: halted ? "#ffb04a" : col(d), w: c.measureText(text).width };
    });
    this.tickerW = Math.max(1, this.tickerSegs.reduce((a, s) => a + s.w, 0));
  }
  private drawTicker(time: number) {
    const t = this.tex.ticker, c = t.getContext(), W = WALL.ticker.w, H = WALL.ticker.h;
    c.fillStyle = "#04060f"; c.fillRect(0, 0, W, H);
    c.fillStyle = "#c9a24a"; c.fillRect(0, 0, W, 1); c.fillRect(0, H - 1, W, 1);
    if (!exchangeFeed.ready) { c.fillStyle = DIM; c.font = `14px ${FONT}`; c.fillText("BEAN STREET WIRE · connecting...", 8, 11); t.refresh(); return; }
    if (time - this.tickerBuiltAt > 600 || !this.tickerSegs.length) { this.tickerBuiltAt = time; this.buildTicker(c); }
    c.font = `14px ${FONT}`;
    let x = -((time * 0.06) % this.tickerW);
    for (let pass = 0; pass < 3 && x < W; pass++) for (const s of this.tickerSegs) { c.fillStyle = s.color; c.fillText(s.text, Math.round(x), 11); x += s.w; if (x > W) break; }
    t.refresh();
  }

  // ---------------------------------------------------------------- the ring of screens round the pit
  private drawRing(time: number) {
    const t = this.tex.ring, c = t.getContext(), f = exchangeFeed;
    c.clearRect(0, 0, RING, RING);
    const screens = ringScreens();
    const brk = f.ready && this.breaking();
    screens.forEach((p, k) => {
      const i = k % TICKERS.length;
      const x = p.x - (PIT.x - RING / 2), y = p.y - (PIT.y - RING / 2);
      c.save(); c.translate(x, y); c.rotate(p.th + Math.PI / 2);
      c.fillStyle = "#06081a"; c.fillRect(-10, -14, 20, 28);
      c.fillStyle = "#2a3050"; c.fillRect(-9, -13, 18, 26);
      const d = f.ready ? (f.day[i] ?? 0) : 0;
      const colr = brk && Math.floor(time / 200) % 2 === 0 ? RED : f.ready ? col(d) : DIM;
      c.fillStyle = "#050a18"; c.fillRect(-8, -3, 16, 15);
      // a tiny line chart of the ticker's recent candles, facing the pit
      const list = f.ready ? (f.candles[i] ?? []).slice(-14) : [];
      if (list.length > 1) {
        const lo = Math.min(...list.map((x2) => x2[3])), hi = Math.max(...list.map((x2) => x2[2])), span = Math.max(hi - lo, hi * 1e-4);
        c.strokeStyle = colr; c.lineWidth = 1; c.beginPath();
        list.forEach((k2, j) => { const px = -7 + (j / (list.length - 1)) * 14, py = 10 - ((k2[4] - lo) / span) * 11; if (j) c.lineTo(px, py); else c.moveTo(px, py); });
        c.stroke();
      }
      c.fillStyle = colr; c.fillRect(-8, -3, 16, 1); c.fillRect(-8, 11, 16, 1); // lit edges
      c.fillStyle = colr + "55"; c.fillRect(-9, -13, 18, 8); // a glow on the outer lip
      c.restore();
    });
    t.refresh();
  }

  // ---------------------------------------------------------------- lightning and bull pulses over the pit
  private drawFx(time: number) {
    const g = this.fx;
    g.clear();
    if (!exchangeFeed.ready) return;
    if (this.breaking()) {
      const flash = Math.floor(time / 200) % 2 === 0;
      g.fillStyle(0xff2020, flash ? 0.22 : 0.1); g.fillCircle(PIT.x, PIT.y, PIT.floor + 8);
      for (let b = 0; b < 7; b++) {
        const th = Math.random() * Math.PI * 2;
        let x = PIT.x + Math.cos(th) * (PIT.screens - 8), y = PIT.y + Math.sin(th) * (PIT.screens - 8);
        g.lineStyle(2, flash ? 0xffe0e0 : 0xff4040, 0.9);
        g.beginPath(); g.moveTo(x, y);
        for (let s = 0; s < 6; s++) { x += (PIT.x - x) * 0.18 + (Math.random() - 0.5) * 22; y += (PIT.y - y) * 0.18 + (Math.random() - 0.5) * 22; g.lineTo(x, y); }
        g.strokePath();
      }
    } else if (exchangeFeed.mood === "bull") {
      for (let r = 0; r < 3; r++) { const k = ((time / 900 + r / 3) % 1); g.lineStyle(3, 0x38e07a, 0.5 * (1 - k)); g.strokeCircle(PIT.x, PIT.y, 20 + k * (PIT.floor - 10)); }
    } else if (exchangeFeed.mood === "bear") {
      g.fillStyle(0xff4a4a, 0.05 + 0.03 * Math.sin(time / 500)); g.fillCircle(PIT.x, PIT.y, PIT.floor);
    }
  }
}
