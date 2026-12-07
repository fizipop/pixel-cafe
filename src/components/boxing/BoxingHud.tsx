"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { NetClient } from "@/net/client";
import type { SfxName } from "@/lib/sfx";
import { BTN, MAX_HP, MAX_ST, MOVES, RING_W, type BoxEvent, type BoxView, type FighterView } from "@/shared/boxing";
import { guides } from "@/lib/guides";
import { BOT_LEVELS, BOT_NAMES } from "@/shared/boxingBot";

const CW = 640, CH = 210, GROUND = 168, RX = 120; // ring x 0..400 is drawn at canvas x 120..520
const COLORS = [{ trunks: "#d9304a", glove: "#ff5a6a", name: "#ff8a8a" }, { trunks: "#2f6fd9", glove: "#5a9aff", name: "#8ab8ff" }];
const SKIN = ["#e0a878", "#c88c60"];

type Pose = { x: number; v: FighterView };
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** One boxer, drawn in chunky pixel blocks. `x` is the canvas x of their feet; they face `v.face`. */
function drawBoxer(c: CanvasRenderingContext2D, p: Pose, now: number) {
  const { v } = p, col = COLORS[v.side], skin = SKIN[v.side], f = v.face;
  c.save();
  c.translate(Math.round(p.x), GROUND);
  c.scale(f, 1);
  const bob = v.act === "idle" || v.act === "block" ? Math.sin(now / 170 + v.side * 2) * 2 : 0;
  const mv = v.act === "jab" || v.act === "heavy" ? MOVES[v.act] : null;
  const prog = mv ? clamp(v.t / mv.dur, 0, 1) : 0;
  // how far the lead glove is thrown, and how far the body leans
  let reach = 0, lean = 0;
  if (v.act === "jab") reach = Math.sin(prog * Math.PI) * 40;
  else if (v.act === "heavy") { reach = v.t < mv!.hitAt ? -14 * (v.t / mv!.hitAt) : Math.sin(clamp((v.t - mv!.hitAt) / (mv!.dur - mv!.hitAt), 0, 1) * Math.PI) * 56 - 4; lean = v.t < mv!.hitAt ? -5 : 7; }
  else if (v.act === "dodge") lean = -16;
  else if (v.act === "hurt") lean = -9;
  if (v.act === "down") { // lying on the canvas
    c.rotate(-Math.PI / 2 * 0.98); c.translate(0, -18);
    c.fillStyle = "#00000040"; c.fillRect(-26, 20, 52, 5);
  }
  const flash = v.act === "hurt" && Math.floor(now / 60) % 2 === 0;
  const y = -bob + (v.act === "dodge" ? 8 : 0);
  // legs and trunks
  c.fillStyle = "#0a0716"; c.fillRect(-13, y - 30, 11, 30); c.fillRect(2, y - 30, 11, 30);
  c.fillStyle = skin; c.fillRect(-12, y - 22, 9, 22); c.fillRect(3, y - 22, 9, 22);
  c.fillStyle = "#f6f6fa"; c.fillRect(-14, y - 6, 12, 6); c.fillRect(2, y - 6, 12, 6); // boots
  c.fillStyle = col.trunks; c.fillRect(-15 + lean * 0.3, y - 42, 30, 20); c.fillStyle = "#ffffff"; c.fillRect(-15 + lean * 0.3, y - 42, 30, 3);
  // torso
  c.fillStyle = flash ? "#ffffff" : skin; c.fillRect(-13 + lean * 0.6, y - 74, 26, 33);
  c.fillStyle = "#0a0716"; c.fillRect(-13 + lean * 0.6, y - 74, 26, 2);
  // head
  const hx = lean + (v.act === "hurt" ? -6 : 0);
  c.fillStyle = "#0a0716"; c.fillRect(-11 + hx, y - 98, 24, 25);
  c.fillStyle = flash ? "#ffffff" : skin; c.fillRect(-10 + hx, y - 97, 22, 23);
  c.fillStyle = "#2a1a10"; c.fillRect(-10 + hx, y - 98, 22, 6); // hair
  c.fillStyle = "#0a0716"; c.fillRect(5 + hx, y - 88, 4, 4); // eye (facing right)
  if (v.act === "hurt" || v.act === "down") { c.fillStyle = "#d9304a"; c.fillRect(9 + hx, y - 80, 3, 3); }
  // gloves
  const glove = (gx: number, gy: number) => { c.fillStyle = "#0a0716"; c.fillRect(gx - 8, gy - 8, 17, 17); c.fillStyle = col.glove; c.fillRect(gx - 7, gy - 7, 15, 15); c.fillStyle = "#ffffff55"; c.fillRect(gx - 5, gy - 6, 4, 4); };
  const arm = (ax: number, ay: number, gx: number, gy: number) => { c.strokeStyle = "#0a0716"; c.lineWidth = 8; c.beginPath(); c.moveTo(ax, ay); c.lineTo(gx, gy); c.stroke(); c.strokeStyle = skin; c.lineWidth = 5; c.stroke(); };
  if (v.act === "block") { arm(8, y - 66, 14, y - 86); arm(4, y - 62, 20, y - 78); glove(14, y - 88); glove(20, y - 76); }
  else if (v.act === "jab" || v.act === "heavy") { arm(6, y - 66, 20 + reach, y - 70); glove(20 + reach, y - 70); arm(-4, y - 62, 12, y - 66); glove(14, y - 64); }
  else { arm(8, y - 66, 26, y - 66); glove(28, y - 66); arm(2, y - 60, 14, y - 56); glove(16, y - 56); }
  c.restore();
}

function drawRing(c: CanvasRenderingContext2D, now: number) {
  c.clearRect(0, 0, CW, CH);
  const g = c.createLinearGradient(0, 0, 0, CH); g.addColorStop(0, "#1c1030"); g.addColorStop(1, "#0e0818"); c.fillStyle = g; c.fillRect(0, 0, CW, CH);
  // crowd silhouettes with a few flashing cameras
  for (let i = 0; i < 40; i++) { const hx = 8 + i * 16, hy = 30 + (i * 37) % 22 + Math.sin(now / 400 + i) * 1.5; c.fillStyle = ["#2a1a3a", "#34204a", "#241634"][i % 3]; c.fillRect(hx, hy, 11, 14); c.fillRect(hx - 3, hy + 14, 17, 22); }
  const fl = Math.floor(now / 90) % 31; c.fillStyle = "#ffffffcc"; c.fillRect(20 + fl * 19, 36 + (fl % 5) * 7, 3, 3);
  // ring: canvas floor, back ropes, corner posts
  c.fillStyle = "#e8e0d0"; c.fillRect(RX - 30, GROUND, RING_W + 60, 30);
  c.fillStyle = "#c9bfa8"; c.fillRect(RX - 30, GROUND, RING_W + 60, 4);
  c.fillStyle = "#d9304a22"; c.fillRect(RX - 30, GROUND + 4, RING_W / 2 + 30, 26); c.fillStyle = "#2f6fd922"; c.fillRect(RX + RING_W / 2, GROUND + 4, RING_W / 2 + 30, 26);
  for (const [i, y] of [GROUND - 96, GROUND - 68, GROUND - 40].entries()) { c.fillStyle = i === 1 ? "#f0f0f0" : "#d9304a"; c.fillRect(RX - 30, y, RING_W + 60, 4); c.fillStyle = "#00000040"; c.fillRect(RX - 30, y + 4, RING_W + 60, 2); }
  for (const [px, col] of [[RX - 30, "#d9304a"], [RX + RING_W + 30, "#2f6fd9"]] as const) { c.fillStyle = "#0a0716"; c.fillRect(px - 7, GROUND - 112, 14, 120); c.fillStyle = col; c.fillRect(px - 5, GROUND - 110, 10, 116); c.fillStyle = "#f2c36b"; c.fillRect(px - 8, GROUND - 114, 16, 5); }
}

function Bar({ value, max, color, label, right }: { value: number; max: number; color: string; label: string; right?: boolean }) {
  return (
    <div className="flex items-center gap-1" style={{ flexDirection: right ? "row-reverse" : "row" }} aria-label={`${label} ${Math.round(value)} of ${max}`}>
      <span className="w-6 text-center font-pixel text-[0.45rem] text-latte" aria-hidden>{label}</span>
      <div className="relative h-3 flex-1 border-2 border-[#0a0716] bg-[#1b1024]">
        <div className="absolute inset-y-0" style={{ [right ? "right" : "left"]: 0, width: `${clamp((value / max) * 100, 0, 100)}%`, background: color, transition: "width 120ms linear" }} />
      </div>
    </div>
  );
}

const SOUND: Partial<Record<BoxEvent["k"], SfxName>> = { jab: "click", heavy: "boom", block: "chip", guardbreak: "lose", dodge: "whoosh", whiff: "whoosh", knockdown: "boom", rise: "win", bell: "ding", ko: "jackpot" };

/** The Floor 8 fight overlay: a ring-cam of the live bout (for the two fighters and everyone watching), health and stamina bars, the clock, the referee's count and callouts.
 *  If you are a fighter it also takes your buttons: A / D (or arrows) walk, J jab, K heavy punch, L or Shift block, Space dodge. */
export default function BoxingHud({ net, side, name, sfx, onLeave }: { net: NetClient; side: 0 | 1 | null; name: string; sfx: (n: SfxName) => void; onLeave: () => void }) {
  const view = useSyncExternalStore(net.subscribe, () => net.box, () => null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<BoxView | null>(null);
  const poses = useRef<[number, number]>([RX + 120, RX + 280]);
  const [callout, setCallout] = useState<{ text: string; kind: "good" | "bad" | "big"; until: number } | null>(null);
  const bitsRef = useRef(0);
  const lastSeq = useRef(-1);
  useEffect(() => { if (side !== null) guides.request("boxing"); }, [side]);
  const fighting = side !== null && !!view && view.names[side] === name && (view.mode === "countdown" || view.mode === "fight");
  const fightingRef = useRef(fighting);
  useEffect(() => { viewRef.current = view; fightingRef.current = fighting; }, [view, fighting]);

  const show = useCallback((text: string, kind: "good" | "bad" | "big", ms = 1400) => setCallout({ text, kind, until: performance.now() + ms }), []);

  // sounds and callouts from the events in each snapshot
  useEffect(() => net.onBox((v) => {
    if (v.seq === lastSeq.current) return;
    lastSeq.current = v.seq;
    for (const e of v.events) {
      const s = SOUND[e.k]; if (s) sfx(s);
      if (e.k === "knockdown") show(e.n && e.n >= 3 ? "TKO!" : "KNOCKDOWN!", "bad", 1500);
      else if (e.k === "bell" && e.n === 1) show("FIGHT!", "big", 1100);
      else if (e.k === "ko") show("K.O.!", "big", 2200);
      else if (e.k === "guardbreak") show("GUARD BREAK!", "bad", 900);
      else if (e.k === "rise") show("BACK ON HIS FEET!", "good", 1100);
    }
    if (v.mode === "countdown" && v.countdown > 0) sfx("click");
  }), [net, sfx, show]);

  // the draw loop: ease the boxers toward the latest positions so 15 snapshots a second look smooth
  useEffect(() => {
    let raf = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const c = canvas.current?.getContext("2d"); if (!c) return;
      drawRing(c, now);
      const v = viewRef.current;
      const fs: [FighterView, FighterView] = v?.fighters ?? [
        { name: v?.names[0] ?? "", side: 0, x: 120, face: 1, hp: MAX_HP, st: MAX_ST, act: "idle", t: 0, kd: 0, count: 0, need: 0, presses: 0, grace: false },
        { name: v?.names[1] ?? "", side: 1, x: 280, face: -1, hp: MAX_HP, st: MAX_ST, act: "idle", t: 0, kd: 0, count: 0, need: 0, presses: 0, grace: false },
      ];
      for (const i of [0, 1] as const) {
        const target = RX + fs[i].x;
        poses.current[i] += (target - poses.current[i]) * 0.45;
        if (!v?.fighters && !v?.names[i]) continue; // an empty corner has nobody in it
        drawBoxer(c, { x: poses.current[i], v: fs[i] }, now);
        const who = fs[i].name; c.font = "16px VT323, monospace"; c.textAlign = "center"; c.fillStyle = COLORS[i].name; c.fillText(who.slice(0, 14), poses.current[i], GROUND - 118);
        if (fs[i].act === "down") { c.fillStyle = "#f2c36b"; for (let k = 0; k < 4; k++) c.fillRect(poses.current[i] + Math.cos(now / 160 + k * 1.6) * 22 - 2, GROUND - 38 + Math.sin(now / 160 + k * 1.6) * 5, 5, 5); }
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // expire the callout
  useEffect(() => { if (!callout) return; const t = window.setTimeout(() => setCallout((c) => (c && c.until <= performance.now() + 5 ? null : c)), Math.max(0, callout.until - performance.now()) + 20); return () => window.clearTimeout(t); }, [callout]);

  // your buttons
  const setBit = useCallback((bit: number, on: boolean) => {
    const next = on ? bitsRef.current | bit : bitsRef.current & ~bit;
    if (next === bitsRef.current) return;
    bitsRef.current = next; net.sendBoxInput(next);
  }, [net]);
  useEffect(() => {
    if (!fighting) { if (bitsRef.current) { bitsRef.current = 0; net.sendBoxInput(0); } return; }
    const map = (e: KeyboardEvent) => {
      switch (e.code) {
        case "KeyA": case "ArrowLeft": return BTN.LEFT;
        case "KeyD": case "ArrowRight": return BTN.RIGHT;
        case "KeyJ": return BTN.JAB;
        case "KeyK": return BTN.HEAVY;
        case "KeyL": case "ShiftLeft": case "ShiftRight": return BTN.BLOCK;
        case "Space": return BTN.DODGE;
        default: return 0;
      }
    };
    const down = (e: KeyboardEvent) => { const b = map(e); if (!b) return; e.preventDefault(); setBit(b, true); };
    const up = (e: KeyboardEvent) => { const b = map(e); if (!b) return; e.preventDefault(); setBit(b, false); };
    const blur = () => { bitsRef.current = 0; net.sendBoxInput(0); };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up); window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur); bitsRef.current = 0; net.sendBoxInput(0); };
  }, [fighting, net, setBit]);

  if (!view || view.mode === "empty") return null;
  const f = view.fighters;
  const me = side !== null ? f?.[side] : null;
  const clock = `${Math.floor(view.clock / 60000)}:${String(Math.floor(view.clock / 1000) % 60).padStart(2, "0")}`;
  const downed = f?.find((x) => x.act === "down");
  const ring = view.mode === "waiting" ? (side !== null ? `${view.names[side] ?? "You"} (you) in the ${side === 0 ? "red" : "blue"} corner: waiting for a challenger…` : `${view.names[0] ?? "Red corner"} is waiting for a challenger. Step into the ${view.names[0] ? "blue" : "red"} corner (E)!`) : "";
  const touch = (bit: number, label: string, cls = "") => (
    <button key={label} className={`px-btn !px-3 !py-2 select-none touch-none ${cls}`} onPointerDown={(e) => { e.preventDefault(); setBit(bit, true); }} onPointerUp={() => setBit(bit, false)} onPointerLeave={() => setBit(bit, false)} onPointerCancel={() => setBit(bit, false)}>{label}</button>
  );

  return (
    <div className="pointer-events-none absolute left-1/2 top-[6.25rem] z-20 w-[min(94vw,660px)] -translate-x-1/2" role="region" aria-label="Boxing ring" data-testid="boxing-hud" data-guide="boxing-hud">
      <div className="border-2 border-[#5a3a52] bg-[#0a0716]/90 p-1 shadow-[0_0_24px_#d9304a55]">
        {f ? (
          <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2 px-1 pb-1">
            {([0, 1] as const).map((i) => (
              <div key={i} className={i === 1 ? "text-right" : ""}>
                <div className="truncate font-pixel text-[0.55rem]" style={{ color: COLORS[i].name }}>{f[i].name}{side === i ? " (you)" : ""}</div>
                <Bar value={f[i].hp} max={MAX_HP} color={f[i].hp < 25 ? "#ff5a3a" : "#7cff9a"} label="HP" right={i === 1} />
                <Bar value={f[i].st} max={MAX_ST} color={f[i].st < 18 ? "#ffb347" : "#58c8ff"} label="ST" right={i === 1} />
                <div className="text-[0.65rem] text-latte">{f[i].kd ? `Knockdowns: ${f[i].kd}` : ""}</div>
              </div>
            ))}
            <div className="text-center"><div className="font-pixel text-sm text-amber">{view.mode === "countdown" ? "GET READY" : clock}</div><div className="text-[0.65rem] text-latte">{view.mode === "fight" ? "ROUND 1" : view.mode === "over" ? "FINAL" : ""}</div></div>
          </div>
        ) : <p className="px-2 py-1 text-center text-lg text-cream">{ring}</p>}
        <div className="relative">
          <canvas ref={canvas} width={CW} height={CH} className="block w-full border border-bark" aria-label="Live boxing match" role="img" />
          {view.mode === "countdown" && view.countdown > 0 && <div className="absolute inset-0 grid place-items-center font-pixel text-5xl text-amber" style={{ textShadow: "0 0 18px #ff8a00, 3px 3px 0 #0a0716" }}>{view.countdown}</div>}
          {callout && view.mode !== "over" && <div className={`absolute inset-x-0 top-6 text-center font-pixel ${callout.kind === "big" ? "text-3xl text-amber" : callout.kind === "bad" ? "text-2xl text-ember" : "text-xl text-mint"}`} style={{ textShadow: "0 0 14px #000, 2px 2px 0 #0a0716" }} data-testid="box-callout">{callout.text}</div>}
          {downed && view.mode === "fight" && (
            <div className="absolute inset-x-0 top-4 text-center" style={{ textShadow: "0 0 12px #000, 2px 2px 0 #0a0716" }}>
              <div className="font-pixel text-4xl text-amber" data-testid="box-count">{downed.count}</div>
              <div className="text-lg text-cream">{side !== null && f?.[side] === downed ? `Mash J / K / Space to get up! ${downed.presses}/${downed.need}` : `${downed.name} is down!`}</div>
            </div>
          )}
          {view.mode === "over" && (
            <div className="absolute inset-0 grid place-items-center bg-black/55 text-center" data-testid="box-winner">
              <div>
                <div className="font-pixel text-2xl text-amber">{view.winner === null ? "DRAW" : `${view.names[view.winner]} WINS!`}</div>
                <div className="text-xl text-cream">{view.how === "KO" ? "by knockout" : view.how === "TKO" ? "by TKO: three knockdowns" : view.how === "decision" ? "by decision" : view.how === "forfeit" ? "by forfeit" : "nobody landed more"}</div>
              </div>
            </div>
          )}
        </div>
        <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-2 px-1 pt-1">
          <p className="text-sm text-latte">
            {fighting ? <><b className="text-cream">A / D</b> walk · <b className="text-cream">J</b> jab · <b className="text-cream">K</b> heavy · <b className="text-cream">L</b>/<b className="text-cream">Shift</b> block · <b className="text-cream">Space</b> dodge</>
              : side !== null ? (view.mode === "waiting" ? `You are in the ${side === 0 ? "red" : "blue"} corner. Wait for a challenger, or spar a practice bot.` : me ? "Waiting for the bell…" : "Get ready…") : "🎟️ Ringside: you are watching live. Step into an open corner (E) to fight."}
          </p>
          {side !== null && <button className="px-btn secondary !py-0.5" onClick={onLeave}>{view.mode === "fight" || view.mode === "countdown" ? "Forfeit" : "Leave ring"}</button>}
        </div>
        {side !== null && view.mode === "waiting" && (
          <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1 pt-1" aria-label="Practice bots" data-testid="box-bots" data-guide="box-bots">
            <span className="text-sm text-latte">No challenger? Spar a practice bot:</span>
            {BOT_LEVELS.map((lv) => <button key={lv} className="px-btn !px-2 !py-0.5" onClick={() => { void net.boxCall("box:corner", { side, bot: lv }); }}>{BOT_NAMES[lv]}</button>)}
          </div>
        )}
        {fighting && (
          <div className="pointer-events-auto flex flex-wrap justify-center gap-1 pt-1 sm:hidden" aria-label="Touch controls">
            {touch(BTN.LEFT, "◀")}{touch(BTN.RIGHT, "▶")}{touch(BTN.JAB, "Jab")}{touch(BTN.HEAVY, "Heavy")}{touch(BTN.BLOCK, "Block", "secondary")}{touch(BTN.DODGE, "Dodge", "secondary")}
          </div>
        )}
      </div>
    </div>
  );
}
