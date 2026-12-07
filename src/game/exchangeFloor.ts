import * as Phaser from "phaser";
import { exchangeFeed } from "@/net/exchangeFeed";
import {
  GROUPS, SESSION_LABEL, TICKERS, T_CLOSE, T_OPEN, clockLabel, equitySession, fmtBig, fmtPrice, minuteOfDay, type Candle, type Group, type Mood,
} from "@/shared/exchange";
import { STAIRS } from "@/shared/floors";
import type { SfxName } from "@/lib/sfx";
import { WALL_H } from "./constants";
import { DESK_IDLE, DESK_SHOUTS } from "./exchangeCrowd";
import { ALCOVE, BULL, DESKS, GAZETTE, DOOR, EXCHANGE_PLANTS, EXCHANGE_SIGN, WALL, X7, floor7Solids } from "./exchangeLayout";
import type { Npc } from "./npcs";
import { PROFILES, type PerfProfile } from "@/lib/perf";

// The living parts of Bean Street Exchange, a classic Wall Street office: the overhead session clock (analog and digital), the
// sector heatmap, the index board, two candlestick boards, two crisp LED ticker ribbons, ringing phones and the traders' moods.
// Halts show as a quiet amber banner on the clock: no lightning, no sirens. Everything reads the shared `exchangeFeed`
// (the server's market), so every player sees the very same boards.
const GREEN = "#38e07a", RED = "#ff5a5a", AMBER = "#f2b84a", CYAN = "#58e1ff", DIM = "#7a8a86", IVORY = "#f2ead6";
const FONT = "VT323, monospace";

type Deps = {
  /** Add a solid box (physics only; the scene's builder). */
  solid: (x: number, y: number, w: number, h: number, nav?: boolean) => void;
  place: (key: string, x: number, y: number) => Phaser.GameObjects.Image;
  crew: () => Npc[];
  sfx: (n: SfxName) => void;
};

const pct = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;
const col = (x: number) => (x >= 0 ? GREEN : RED);
/** A red-to-green heat colour for a day change (about +-4% is full strength). */
function heat(x: number): string {
  const k = Math.max(-1, Math.min(1, x / 0.04)), a = Math.abs(k);
  const [r, g, b] = k >= 0 ? [16 + 24 * a, 70 + 130 * a, 44 + 30 * a] : [70 + 150 * a, 28 + 16 * (1 - a), 30 + 10 * (1 - a)];
  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
}

type TexKey = "heat" | "candleL" | "candleR" | "clock" | "board" | "ticker" | "ticker2";

export class ExchangeFloor {
  private scene: Phaser.Scene;
  private d: Deps;
  private tex: Record<TexKey, Phaser.Textures.CanvasTexture>;
  private glows: Phaser.GameObjects.Image[] = [];
  private bullGlow!: Phaser.GameObjects.Image;
  private bulb!: Phaser.GameObjects.Image;
  private ring!: Phaser.GameObjects.Text;
  private nextDraw = { clock: 0, wall: 0, ticker: 0, shout: 0, ring: 0 };
  private lastMood: Mood | null = null;
  private tickerSegs: { text: string; color: string; w: number }[] = [];
  private tickerSegs2: { text: string; color: string; w: number }[] = [];
  private tickerW = 1;
  private tickerW2 = 1;
  private tickerBuiltAt = 0;
  private offAlert: (() => void) | null = null;
  private perf: PerfProfile = PROFILES.high;
  private traderCache: Npc[] = [];
  private traderCacheAt = -1;

  constructor(scene: Phaser.Scene, deps: Deps) {
    this.scene = scene;
    this.d = deps;
    const mk = (key: string, w: number, h: number) => (scene.textures.exists(key) ? (scene.textures.get(key) as Phaser.Textures.CanvasTexture) : scene.textures.createCanvas(key, w, h)!);
    this.tex = {
      heat: mk("ex_heat", WALL.heat.w, WALL.heat.h), candleL: mk("ex_candle_l", WALL.candleL.w, WALL.candleL.h), candleR: mk("ex_candle_r", WALL.candleR.w, WALL.candleR.h),
      clock: mk("ex_clock", WALL.clock.w, WALL.clock.h), board: mk("ex_board", WALL.board.w, WALL.board.h),
      ticker: mk("ex_ticker", WALL.ticker.w, WALL.ticker.h), ticker2: mk("ex_ticker2", WALL.ticker2.w, WALL.ticker2.h),
    };
  }

  /** Build the floor's scenery, collisions and screens. Call once. */
  build() {
    const s = this.scene, d = this.d;
    s.add.image(X7, 0, "ex_bg").setOrigin(0).setDepth(0);
    for (const w of floor7Solids()) d.solid(w.x, w.y, w.w, w.h, false);
    for (const k of ["heat", "candleL", "clock", "board", "candleR"] as const) s.add.image(WALL[k].x, WALL[k].y, `ex_${k === "candleL" ? "candle_l" : k === "candleR" ? "candle_r" : k}`).setOrigin(0).setDepth(1);
    s.add.image(WALL.ticker.x, WALL.ticker.y, "ex_ticker").setOrigin(0).setDepth(2);
    s.add.image(WALL.ticker2.x, WALL.ticker2.y, "ex_ticker2").setOrigin(0).setDepth(2);
    // the brass name plate on the lobby wall
    const sign = s.add.text(EXCHANGE_SIGN.x, EXCHANGE_SIGN.y, EXCHANGE_SIGN.text, { fontFamily: FONT, fontSize: "22px", color: "#f0d890", stroke: "#2a1208", strokeThickness: 4, align: "center", lineSpacing: -4 }).setOrigin(0.5, 1).setResolution(3).setDepth(WALL_H + 4);
    sign.setShadow(0, 0, "#c9a24a", 6, true, true);
    s.add.text(X7 + 94, 76, "EST. 1792 · PLAY MONEY ONLY", { fontFamily: FONT, fontSize: "9px", color: "#c9a24a" }).setOrigin(0.5, 1).setResolution(3).setDepth(WALL_H + 4);
    // a brass sign over the office door and the tipster's warning
    const door = s.add.text(X7 + 182, DOOR.y0 - 12, "TRADING FLOOR ▶", { fontFamily: FONT, fontSize: "14px", color: "#f0d890", stroke: "#2a1208", strokeThickness: 3 }).setOrigin(0.5, 1).setResolution(3).setDepth(DOOR.y0 + 30);
    door.setAlpha(0.95);
    s.add.text(ALCOVE.x + ALCOVE.w - 20, ALCOVE.y + 36, "psst", { fontFamily: FONT, fontSize: "9px", color: "#a89878" }).setOrigin(0.5).setResolution(3).setDepth(ALCOVE.y + 30).setAngle(-6);
    const lift = STAIRS[7];
    d.place("elevator_down", lift.x, lift.y);
    s.add.text(lift.x + lift.w / 2, lift.y - 2, "ELEVATOR ▼", { fontFamily: FONT, fontSize: "14px", color: "#7fe0a9", stroke: "#0a0716", strokeThickness: 3 }).setOrigin(0.5, 1).setResolution(3).setDepth(lift.y + lift.h + 1);
    // the brass Wall Street Bull (and a slow golden glint on it)
    d.place("ex_bull", BULL.x, BULL.y);
    this.bullGlow = s.add.image(BULL.x + BULL.w / 2 - 6, BULL.y + 24, "glow").setScale(0.9).setTint(0xf2c36b).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.14).setDepth(BULL.y + BULL.h + 1);
    s.add.text(BULL.x + BULL.w / 2, BULL.y + BULL.h + 14, "THE BULL", { fontFamily: FONT, fontSize: "12px", color: "#c9a24a", stroke: "#2a1208", strokeThickness: 3 }).setOrigin(0.5).setResolution(3).setDepth(BULL.y + BULL.h + 2).setAlpha(0.9);
    // the Gazette newsstand
    d.place("ex_news", GAZETTE.x, GAZETTE.y);
    s.add.text(GAZETTE.x + GAZETTE.w / 2, GAZETTE.y - 4, "THE GAZETTE", { fontFamily: FONT, fontSize: "11px", color: "#efe6cf", stroke: "#2a1208", strokeThickness: 3 }).setOrigin(0.5, 1).setResolution(3).setDepth(GAZETTE.y + GAZETTE.h + 2);
    // a dim bulb flickering in the tipster's alcove
    this.bulb = s.add.image(ALCOVE.x + ALCOVE.w / 2, ALCOVE.y + 18, "glow").setScale(0.8).setTint(0xffe6a0).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.22).setDepth(ALCOVE.y + 70);
    for (const desk of DESKS) {
      d.place(desk.art, desk.x, desk.y);
      this.glows.push(s.add.image(desk.x + desk.w / 2, desk.y + 6, "glow").setScale(0.9, 0.55).setTint(0x58e1ff).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.16).setDepth(desk.y + desk.h + 2));
    }
    for (const [x, y] of EXCHANGE_PLANTS) d.place("plant", x - 12, y - 40).setDepth(y);
    this.ring = s.add.text(0, 0, "☎ brrring!", { fontFamily: FONT, fontSize: "14px", color: "#f2ead6", stroke: "#1a0c08", strokeThickness: 3 }).setOrigin(0.5, 1).setResolution(3).setDepth(99000).setAlpha(0);
    s.add.image(X7, 0, "vignette").setOrigin(0).setDepth(100000);
    this.offAlert = exchangeFeed.onAlert((a) => this.onAlert(a));
    this.draw(0);
  }

  destroy() { this.offAlert?.(); this.offAlert = null; }

  // ---------------------------------------------------------------- alerts and moods
  /** The traders at the desks. (Cached: it used to rebuild this list every frame.) */
  private traders() {
    const now = this.scene.time.now;
    if (now - this.traderCacheAt > 2000) { this.traderCacheAt = now; this.traderCache = this.d.crew().filter((n) => n.spec.id.startsWith("tr_")); }
    return this.traderCache;
  }

  /** Graphics / Performance mode: how long the live boards wait between redraws, and whether the monitor glows are drawn. */
  setPerf(p: PerfProfile) {
    this.perf = p;
    for (const g of this.glows) g.setVisible(p.glow);
    this.bullGlow?.setVisible(p.glow); this.bulb?.setVisible(p.glow);
  }

  private onAlert(a: { kind: string; text: string }) {
    const here = (this.scene as unknown as { floor?: number }).floor === 7;
    if (!here) return;
    const cam = this.scene.cameras.main;
    const traders = this.traders();
    if (a.kind === "breaker" || a.kind === "rug") {
      for (const n of traders) n.cheer(1800);
      this.shout(traders, DESK_SHOUTS.panic, 3);
    } else if (a.kind === "bell-open" || a.kind === "bell-close") {
      cam.flash(180, 255, 240, 190);
      for (const n of traders) n.cheer(3000);
      this.shout(traders, a.kind === "bell-open" ? ["OPENING BELL!", "We're open!"] : ["CLOSING BELL!", "That's the close!"], 4);
    } else if (a.kind === "bull") {
      for (const n of traders) n.cheer(2500);
      this.shout(traders, DESK_SHOUTS.bull, 4);
    }
  }

  private shout(traders: Npc[], lines: string[], count: number) {
    const picks = [...traders].sort(() => Math.random() - 0.5).slice(0, count);
    for (const n of picks) n.say(lines[Math.floor(Math.random() * lines.length)], 2600);
  }

  private moods(time: number) {
    const mood = exchangeFeed.mood;
    const traders = this.traders();
    if (mood !== this.lastMood) {
      this.lastMood = mood;
      for (const n of traders) n.spec.idle = DESK_IDLE[mood];
      if (mood === "panic") for (const n of traders) n.cheer(1500);
      this.shout(traders, DESK_SHOUTS[mood], mood === "panic" ? 5 : 3);
    } else if (time > this.nextDraw.shout) {
      this.nextDraw.shout = time + 3600 + Math.random() * 3000;
      this.shout(traders, DESK_SHOUTS[mood], mood === "panic" ? 3 : 1);
    }
  }

  /** A desk phone rings now and then: a little handset bounces over a random pod. */
  private phones(time: number) {
    if (time < this.nextDraw.ring) return;
    this.nextDraw.ring = time + (2200 + Math.random() * 4200) * this.perf.ambient;
    if (Math.random() > this.perf.fx + 0.2) return;
    const desk = DESKS[Math.floor(Math.random() * DESKS.length)];
    this.ring.setPosition(desk.x + 59, desk.y + 2).setAlpha(1).setAngle(0);
    this.scene.tweens.killTweensOf(this.ring);
    this.scene.tweens.add({ targets: this.ring, angle: { from: -8, to: 8 }, duration: 90, yoyo: true, repeat: 6 });
    this.scene.tweens.add({ targets: this.ring, alpha: 0, y: this.ring.y - 12, duration: 1500, delay: 400, ease: "Sine.easeIn" });
  }

  // ---------------------------------------------------------------- per-frame
  /** Called every frame while the player is on Floor 7. */
  update(time: number) {
    const A = this.perf.ambient;
    if (this.perf.glow) {
      this.bullGlow.setAlpha(0.1 + 0.06 * Math.sin(time / 1300));
      this.bulb.setAlpha(Math.sin(time / 90) * Math.sin(time / 233) > 0.8 ? 0.08 : 0.2 + 0.04 * Math.sin(time / 300)); // a dying bulb
    }
    if (!exchangeFeed.ready) { if (time > this.nextDraw.clock) { this.nextDraw.clock = time + 500; this.draw(time); } return; }
    this.moods(time);
    this.phones(time);
    if (time >= this.nextDraw.clock) { this.nextDraw.clock = time + 250 * A; this.drawClock(); this.drawBoard(); }
    if (time >= this.nextDraw.wall) { this.nextDraw.wall = time + 500 * A; this.drawWalls(); this.drawHeat(); }
    if (time >= this.nextDraw.ticker) { this.nextDraw.ticker = time + 60 * A; this.drawTickers(time); }
    const up = exchangeFeed.idxChg >= 0, halted = this.breaking();
    if (this.perf.glow) for (const g of this.glows) g.setTint(halted ? 0xf2b84a : up ? 0x58e1ff : 0xff8a6a).setAlpha(0.13 + 0.05 * Math.sin(time / 520 + g.x));
  }

  private breaking() { const b = exchangeFeed.breaker; return !!b && b.until > exchangeFeed.nowGm(); }

  private draw(time: number) {
    this.drawClock(); this.drawBoard(); this.drawWalls(); this.drawHeat(); this.drawTickers(time);
  }

  // ---------------------------------------------------------------- the overhead session clock
  private drawClock() {
    const t = this.tex.clock, c = t.getContext(), W = WALL.clock.w, H = WALL.clock.h, f = exchangeFeed;
    c.imageSmoothingEnabled = false;
    c.fillStyle = "#07110d"; c.fillRect(0, 0, W, H);
    c.strokeStyle = "#c9a24a"; c.lineWidth = 1; c.strokeRect(0.5, 0.5, W - 1, H - 1);
    if (!f.ready) { c.fillStyle = DIM; c.font = `16px ${FONT}`; c.textAlign = "center"; c.fillText("CONNECTING...", W / 2, H / 2 + 4); c.textAlign = "left"; t.refresh(); return; }
    const gm = f.nowGm(), m = minuteOfDay(gm), sess = equitySession(gm);
    // the analog dial
    const cx = 36, cy = 36, r = 30;
    c.fillStyle = "#f2ead6"; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill();
    c.strokeStyle = "#c9a24a"; c.lineWidth = 3; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = "#1a1210"; c.lineWidth = 1;
    for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2, r0 = k % 3 ? r - 6 : r - 9; c.beginPath(); c.moveTo(cx + Math.sin(a) * r0, cy - Math.cos(a) * r0); c.lineTo(cx + Math.sin(a) * (r - 3), cy - Math.cos(a) * (r - 3)); c.stroke(); }
    // the session arc on the dial: the open session 09:30 to 16:00 in green
    const ang = (min: number) => ((min % 720) / 720) * Math.PI * 2 - Math.PI / 2;
    c.strokeStyle = "#2f9e5b"; c.lineWidth = 3; c.beginPath(); c.arc(cx, cy, r - 12, ang(T_OPEN), ang(T_CLOSE)); c.stroke();
    const hand = (a: number, len: number, w: number, color: string) => { c.strokeStyle = color; c.lineWidth = w; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.sin(a) * len, cy - Math.cos(a) * len); c.stroke(); };
    hand(((m % 720) / 720) * Math.PI * 2, 14, 2.5, "#1a1210");
    hand(((m % 60) / 60) * Math.PI * 2, 22, 1.5, "#1a1210");
    c.fillStyle = "#c9a24a"; c.fillRect(cx - 1, cy - 1, 3, 3);
    // the digital readout and the session badge
    c.fillStyle = "#e8f0e0"; c.font = `34px ${FONT}`; c.fillText(clockLabel(gm), 74, 32);
    const label = SESSION_LABEL[sess];
    const badge = sess === "open" ? GREEN : sess === "closed" ? "#7a8a86" : sess === "pre" ? AMBER : "#7fb0ff";
    c.fillStyle = badge; c.fillRect(74, 38, 62, 12); c.fillStyle = "#06100a"; c.font = `13px ${FONT}`; c.fillText(label, 77, 48);
    const b = f.breaker;
    if (b && b.until > gm) { // a quiet amber banner (no sirens): the halt and when it lifts
      c.fillStyle = "#3a2a0a"; c.fillRect(1, H - 14, W - 2, 13); c.fillStyle = AMBER; c.font = `13px ${FONT}`;
      c.fillText(`HALT ${b.sym === "MARKET" ? "ALL EQUITIES" : "$" + b.sym} · back ${clockLabel(b.until)}`, 4, H - 4);
    } else {
      const bell = m >= T_OPEN && m < T_OPEN + 3 ? "OPENING BELL" : m >= T_CLOSE && m < T_CLOSE + 3 ? "CLOSING BELL" : "";
      c.fillStyle = bell ? "#f0d890" : CYAN; c.font = `12px ${FONT}`; c.fillText(bell ? `🔔 ${bell}` : "CRYPTO 24/7 ●", 74, 63);
    }
    t.refresh();
  }

  // ---------------------------------------------------------------- the sector heatmap
  private drawHeat() {
    const t = this.tex.heat, c = t.getContext(), W = WALL.heat.w, H = WALL.heat.h, f = exchangeFeed;
    c.fillStyle = "#07110d"; c.fillRect(0, 0, W, H);
    c.fillStyle = IVORY; c.font = `13px ${FONT}`; c.fillText("SECTOR HEATMAP", 4, 10);
    const gw = (W - 8) / 3 - 2, gh = (H - 16) / 2 - 2;
    GROUPS.forEach((g, k) => {
      const x = 4 + (k % 3) * (gw + 3), y = 14 + Math.floor(k / 3) * (gh + 3);
      const idx = TICKERS.map((s, i) => ({ s, i })).filter((q) => (f.tiers[q.i] ?? q.s.group) === (g.id as Group));
      const avg = f.ready ? idx.reduce((a, q) => a + (f.day[q.i] ?? 0), 0) / Math.max(1, idx.length) : 0;
      c.fillStyle = f.ready ? heat(avg) : "#1a2622"; c.fillRect(x, y, gw, gh);
      c.fillStyle = "#ffffff18"; c.fillRect(x, y, gw, 1);
      c.fillStyle = "#f6f2e4";
      const label = (g.id === "low" ? "Small Cap" : g.label).toUpperCase(); let size = 12; // shrink the label until it fits its tile (never runs into the next one)
      for (; size > 7; size--) { c.font = `${size}px ${FONT}`; if (c.measureText(label).width <= gw - 5) break; }
      c.font = `${size}px ${FONT}`; c.fillText(label, x + 3, y + 10);
      c.font = `15px ${FONT}`; c.fillText(f.ready ? pct(avg) : "--", x + 3, y + gh - 4);
    });
    t.refresh();
  }

  // ---------------------------------------------------------------- the index board
  private drawBoard() {
    const t = this.tex.board, c = t.getContext(), W = WALL.board.w, H = WALL.board.h, f = exchangeFeed;
    c.fillStyle = "#050a08"; c.fillRect(0, 0, W, H);
    if (!f.ready) { t.refresh(); return; }
    const gm = f.nowGm();
    c.fillStyle = DIM; c.font = `13px ${FONT}`; c.fillText("BEAN 500", 4, 11);
    c.fillStyle = col(f.idxChg); c.font = `30px ${FONT}`; c.fillText(f.idx.toFixed(1), 4, 36);
    c.font = `15px ${FONT}`; c.fillText(`${f.idxChg >= 0 ? "▲" : "▼"} ${pct(f.idxChg)}`, 4, 50);
    const rows = TICKERS.map((s, i) => ({ s: s.sym, d: f.day[i] ?? 0, halted: (f.halts[i] ?? 0) > gm })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 5);
    c.font = `13px ${FONT}`;
    rows.forEach((r, i) => { c.fillStyle = r.halted ? AMBER : col(r.d); c.fillText(`${r.s.padEnd(6, " ")}${r.halted ? "HALT" : pct(r.d)}`, 82, 11 + i * 12); });
    c.fillStyle = DIM; c.font = `11px ${FONT}`; c.fillText(f.mood === "bull" ? "RISK ON" : f.mood === "bear" ? "RISK OFF" : f.mood === "panic" ? "HALT" : f.mood === "sleep" ? "OVERNIGHT" : "STEADY", 4, H - 4);
    t.refresh();
  }

  // ---------------------------------------------------------------- the candlestick boards
  private candles(c: CanvasRenderingContext2D, w: number, h: number, list: Candle[], title: string, chg: number) {
    c.fillStyle = "#050a08"; c.fillRect(0, 0, w, h);
    const colr = col(chg);
    c.fillStyle = colr + "18"; c.fillRect(0, 0, w, h);
    c.fillStyle = IVORY; c.font = `14px ${FONT}`; c.fillText(title, 4, 11);
    c.fillStyle = colr; c.textAlign = "right"; c.fillText(pct(chg), w - 4, 11); c.textAlign = "left";
    const n = Math.min(22, list.length);
    if (n < 2) return;
    const vis = list.slice(-n);
    const lo = Math.min(...vis.map((x) => x[3])), hi = Math.max(...vis.map((x) => x[2])), span = Math.max(hi - lo, hi * 1e-4);
    const top = 18, bot = h - 3, bw = Math.floor((w - 8) / n);
    const y = (p: number) => bot - ((p - lo) / span) * (bot - top);
    vis.forEach((k, i) => {
      const x = 4 + i * bw, up = k[4] >= k[1];
      c.fillStyle = up ? GREEN : RED;
      c.fillRect(x + Math.floor(bw / 2), Math.round(y(k[2])), 1, Math.max(1, Math.round(y(k[3]) - y(k[2]))));
      c.fillRect(x + 1, Math.round(Math.min(y(k[1]), y(k[4]))), Math.max(2, bw - 3), Math.max(1, Math.round(Math.abs(y(k[1]) - y(k[4])))));
    });
  }
  private drawWalls() {
    const f = exchangeFeed;
    const il = TICKERS.findIndex((s) => s.sym === "CAFE"), ir = TICKERS.findIndex((s) => s.sym === "BBTC");
    for (const [key, i, name] of [["candleL", il, "$CAFE · BEAN 500"], ["candleR", ir, "$BBTC"]] as const) {
      const t = this.tex[key], c = t.getContext();
      this.candles(c, t.width, t.height, f.ready ? (f.candles[i] ?? []) : [], name, f.ready ? (f.day[i] ?? 0) : 0);
      t.refresh();
    }
  }

  // ---------------------------------------------------------------- the LED ticker ribbons
  private buildTickers(c: CanvasRenderingContext2D) {
    const f = exchangeFeed;
    c.font = `14px ${FONT}`;
    const gm = f.nowGm();
    this.tickerSegs = TICKERS.map((s, i) => {
      const d = f.day[i] ?? 0, halted = (f.halts[i] ?? 0) > gm;
      const text = `${s.sym} ${fmtPrice(f.prices[i] ?? s.price0)} ${halted ? "HALT" : (d >= 0 ? "▲" : "▼") + Math.abs(d * 100).toFixed(1) + "%"}   ·   `;
      return { text, color: halted ? AMBER : col(d), w: c.measureText(text).width };
    });
    this.tickerW = Math.max(1, this.tickerSegs.reduce((a, s) => a + s.w, 0));
    this.tickerSegs2 = [...TICKERS].reverse().map((s) => {
      const i = TICKERS.indexOf(s), d = f.day[i] ?? 0;
      const text = `${s.sym} VOL ${fmtBig(f.vol[i] ?? 0)}   ·   `;
      return { text, color: d >= 0 ? "#6fe3a0" : "#ff8a8a", w: c.measureText(text).width };
    });
    this.tickerW2 = Math.max(1, this.tickerSegs2.reduce((a, s) => a + s.w, 0));
  }
  private led(t: Phaser.Textures.CanvasTexture, segs: { text: string; color: string; w: number }[], total: number, off: number, W: number, H: number) {
    const c = t.getContext();
    c.fillStyle = "#04060a"; c.fillRect(0, 0, W, H);
    c.font = `14px ${FONT}`;
    let x = -(((off % total) + total) % total);
    for (let pass = 0; pass < 3 && x < W; pass++) for (const s of segs) { c.fillStyle = s.color; c.fillText(s.text, Math.round(x), 10); x += s.w; if (x > W) break; }
    c.fillStyle = "#00000066"; for (let y = 1; y < H; y += 2) c.fillRect(0, y, W, 1); // LED scanlines
    c.fillStyle = "#c9a24a"; c.fillRect(0, 0, W, 1); c.fillRect(0, H - 1, W, 1);
    t.refresh();
  }
  private drawTickers(time: number) {
    const f = exchangeFeed;
    if (!f.ready) {
      for (const [t, w, h] of [[this.tex.ticker, WALL.ticker.w, WALL.ticker.h], [this.tex.ticker2, WALL.ticker2.w, WALL.ticker2.h]] as const) {
        const c = t.getContext(); c.fillStyle = "#04060a"; c.fillRect(0, 0, w, h); c.fillStyle = DIM; c.font = `14px ${FONT}`; c.fillText("BEAN STREET WIRE · connecting...", 8, 10); t.refresh();
      }
      return;
    }
    if (time - this.tickerBuiltAt > 600 || !this.tickerSegs.length) { this.tickerBuiltAt = time; this.buildTickers(this.tex.ticker.getContext()); }
    this.led(this.tex.ticker, this.tickerSegs, this.tickerW, time * 0.06, WALL.ticker.w, WALL.ticker.h);
    this.led(this.tex.ticker2, this.tickerSegs2, this.tickerW2, this.tickerW2 * 4 - time * 0.04, WALL.ticker2.w, WALL.ticker2.h);
  }
}
