"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BEST_POWER, GAME_BONUS, LANES, PINS, REWARD, STAKE, type BowlCallout, type BowlResultMsg, type BowlStateMsg, type Frame, type NextBall } from "@/shared/bowling";
import { ArcadeFrame, useBeans, type ArcadeProps } from "./ui";

const CW = 240, CH = 400, MID = CW / 2, HALF = 80, FOUL = 372, HEAD_Y = 118, PIN_DY = 38; // the lane canvas: the head pin is up near the top, rows behind it
const pinXY = (p: { x: number; y: number }) => ({ x: MID + p.x * HALF, y: HEAD_Y - p.y * PIN_DY * 1.05 });
const ROLL_MS = 1100, FALL_MS = 460;
type Anim = { t0: number; res: BowlResultMsg; before: number };
const ease = (p: number) => p * p;

/** One cell of the scoreboard: the rolls in the frame (X for a strike, / for a spare) and the running total. */
function Cell({ f, n, active }: { f: Frame; n: number; active: boolean }) {
  const [a, b, c] = f.rolls;
  const show = (v: number | undefined, i: number) => (v === undefined ? "" : v === 10 && (n === 10 || i === 0) ? "X" : v === 0 ? "-" : String(v));
  const second = (() => { if (b === undefined) return ""; if (n < 10) return a + b === 10 ? "/" : b === 0 ? "-" : String(b); return a === 10 ? show(b, 1) : a + b === 10 ? "/" : b === 0 ? "-" : String(b); })();
  const third = c === undefined ? "" : n === 10 && ((a === 10 && b === 10) || a + b === 10 || a === 10) ? (b !== undefined && b !== 10 && a === 10 && b + c === 10 ? "/" : show(c, 2)) : "";
  return (
    <div className={`border text-center ${active ? "border-amber bg-bark" : "border-bark bg-espresso/70"}`} aria-label={`Frame ${n}`}>
      <div className="text-[0.65rem] text-latte">{n}</div>
      <div className="flex justify-center gap-1 text-lg leading-5 text-cream"><span>{n < 10 && a === 10 ? "" : show(a, 0)}</span><span>{n < 10 && a === 10 ? "X" : second}</span>{n === 10 && <span>{third}</span>}</div>
      <div className="text-lg leading-5 text-amber">{f.cum ?? ""}</div>
    </div>
  );
}

/** Bowling: pick a lane, aim, time the power meter and throw. The server rolls the ball, scores the frames and pays the Cafe Beans; this only replays it. */
export default function Bowling({ net, onClose, sfx, announce, arg }: ArcadeProps & { arg?: string | null }) {
  const beans = useBeans(net);
  useSyncExternalStore(net.live.subscribe, net.live.getVersion, () => 0);
  const lanes = net.live.lanes;
  const [st, setSt] = useState<BowlStateMsg | null>(null);
  const [aim, setAim] = useState(0.13);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; kind: "good" | "bad" | "info" } | null>(null);
  const [feed, setFeed] = useState<string[]>([]);
  const [pick, setPick] = useState<number>(() => { const m = /^bowl-(\d)$/.exec(arg ?? ""); return m ? Number(m[1]) : 0; });
  const canvas = useRef<HTMLCanvasElement>(null);
  const powerRef = useRef(0);
  const [powerShown, setPowerShown] = useState(0);
  const anim = useRef<Anim | null>(null);
  const maskRef = useRef(0b1111111111);
  const aimRef = useRef(aim);
  const alive = useRef(true);
  useEffect(() => { aimRef.current = aim; }, [aim]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; net.release(); }; }, [net]);

  const load = useCallback(async () => { const r = await net.call<BowlStateMsg>("bowl:state"); if (r.ok && alive.current) { setSt(r); if (r.mine) maskRef.current = r.mine.standing; } }, [net]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => net.live.on("bowl:callout", (c: BowlCallout) => setFeed((f) => [`Lane ${c.lane + 1} · ${c.name}: ${c.text}`, ...f].slice(0, 6))), [net]);

  // the draw / animation loop (and the power meter that swings back and forth)
  useEffect(() => {
    let raf = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const p = (Math.sin(now / 380) + 1) / 2;
      if (!anim.current) { powerRef.current = p; setPowerShown(Math.round(p * 100)); }
      const c = canvas.current?.getContext("2d"); if (!c) return;
      draw(c, now, anim.current, maskRef.current, aimRef.current);
      const a = anim.current;
      if (a && now - a.t0 > ROLL_MS + Math.max(0, ...a.res.roll.delays) + FALL_MS + 200) { anim.current = null; maskRef.current = a.res.standing; }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const rent = async () => {
    setBusy(true); const r = await net.call<BowlStateMsg>("bowl:start", { lane: pick }); setBusy(false);
    if (!r.ok) { sfx("lose"); setMsg({ text: r.reason, kind: "info" }); return; }
    sfx("bonus"); setSt(r); maskRef.current = r.mine?.standing ?? 0b1111111111; setMsg({ text: `Lane ${pick + 1} is yours. Aim, time the power meter, and throw!`, kind: "good" });
  };

  const throwBall = useCallback(async () => {
    if (busy || anim.current || !st?.mine || st.mine.next.done) return;
    setBusy(true);
    const power = powerRef.current, before = net.beans;
    const r = await net.call<BowlResultMsg>("bowl:roll", { aim, power });
    if (!r.ok) { setBusy(false); sfx("lose"); setMsg({ text: r.reason, kind: "info" }); return; }
    net.hold(before); // the balance only changes once the pins have fallen
    anim.current = { t0: performance.now(), res: r, before: maskRef.current };
    sfx("whoosh");
    const wait = ROLL_MS + Math.max(0, ...r.roll.delays) + 500;
    window.setTimeout(() => {
      if (!alive.current) return;
      net.release(); setBusy(false);
      const pay = r.reward + r.bonus;
      sfx(r.strike ? "jackpot" : r.spare ? "win" : r.roll.gutter ? "lose" : "click");
      if (r.strike) announce("INCREDIBLE!"); else if (r.bonus >= 100) announce("JACKPOT!");
      setMsg({ text: `${r.text}${pay > 0 ? `  +${pay} 🫘` : ""}${r.next.done ? `  Game over: ${r.total}${r.bonus ? ` (bonus +${r.bonus})` : ""}` : ""}`, kind: r.strike || r.spare ? "good" : r.roll.gutter ? "bad" : "info" });
      setSt((s) => (s ? { ...s, mine: { lane: r.lane, standing: r.standing, frames: r.frames, total: r.total, next: r.next } } : s));
      if (!r.next.done && r.next.fresh) maskRef.current = 0b1111111111; // a fresh rack
    }, wait);
  }, [aim, announce, busy, net, sfx, st]);

  // keys: arrows aim, space / enter throws
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") setAim((a) => Math.max(-1, +(a - 0.03).toFixed(2)));
      else if (e.key === "ArrowRight") setAim((a) => Math.min(1, +(a + 0.03).toFixed(2)));
      else if (e.key === " " || e.key === "Enter") { e.preventDefault(); void throwBall(); }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [throwBall]);

  const mine = st?.mine ?? null;
  const frames = mine?.frames ?? Array.from({ length: 10 }, () => ({ rolls: [], cum: null, mark: "" as const }));
  const next: NextBall | null = mine?.next ?? null;
  const giveUp = async () => { await net.call("bowl:leave"); setSt((s) => (s ? { ...s, mine: null } : s)); setMsg(null); void load(); };

  return (
    <ArcadeFrame title="🎳 Bowling Alley" net={net} onClose={onClose} width="max-w-4xl" accent="text-[#58e1ff]">
      <div className="grid gap-4 md:grid-cols-[240px_1fr]">
        <div>
          <canvas ref={canvas} width={CW} height={CH} className="w-full border-2 border-bark bg-[#120d26]" aria-label="Your lane" role="img" />
          {mine && (
            <div className="mt-2 space-y-2">
              <label className="block text-sm text-latte">Aim <b className="text-cream">{aim < -0.02 ? "left" : aim > 0.02 ? "right" : "centre"}</b>
                <input type="range" min={-1} max={1} step={0.01} value={aim} onChange={(e) => setAim(Number(e.target.value))} className="w-full" aria-label="Aim" />
              </label>
              <div>
                <div className="relative h-5 w-full border-2 border-bark bg-espresso" aria-label="Power meter">
                  <div className="absolute inset-y-0 bg-[#2f9e5b]/60" style={{ left: `${(BEST_POWER - 0.07) * 100}%`, width: "14%" }} />
                  <div className="absolute inset-y-0 w-1.5 bg-amber" style={{ left: `calc(${powerShown}% - 3px)` }} />
                </div>
                <p className="text-xs text-latte">Throw (Space) when the marker is in the green. Arrow keys aim.</p>
              </div>
              <button className="px-btn w-full" disabled={busy || !!next?.done} onClick={() => void throwBall()}>{next?.done ? "Game over" : "THROW!"}</button>
            </div>
          )}
        </div>

        <div className="space-y-3">
          {!mine ? (
            <>
              <p className="text-lg text-latte">Rent a lane for {STAKE} 🫘 and bowl ten frames. Cafe Beans are play currency only.</p>
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="Lanes">
                {lanes.map((l) => {
                  const taken = !!l.bowler;
                  return (
                    <li key={l.lane}>
                      <button className={`w-full border-2 p-2 text-left ${pick === l.lane ? "border-amber bg-bark" : "border-bark bg-espresso/70"} ${taken ? "opacity-60" : ""}`} disabled={taken} onClick={() => setPick(l.lane)}>
                        <b className="text-cream">Lane {l.lane + 1}</b>
                        <span className="block text-sm text-latte">{taken ? `${l.bowler} · F${l.frame} · ${l.total}` : "open"}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <button className="px-btn" disabled={busy || beans < STAKE || !!lanes[pick]?.bowler} onClick={() => void rent()}>Rent lane {pick + 1} · {STAKE} 🫘</button>
            </>
          ) : (
            <>
              <div className="flex items-baseline justify-between"><h3 className="text-xl text-cream">Lane {mine.lane + 1}</h3><span className="font-pixel text-xs text-amber">Score {mine.total}</span></div>
              <div className="grid grid-cols-5 gap-1 sm:grid-cols-10" aria-label="Scoreboard">
                {frames.map((f, i) => <Cell key={i} f={f} n={i + 1} active={!!next && !next.done && next.frame === i + 1} />)}
              </div>
              {next && !next.done && <p className="text-latte">Frame {next.frame}, ball {next.ball}{next.fresh ? "" : " (pins still standing)"}</p>}
              {next?.done && (
                <div className="flex flex-wrap items-center gap-2"><button className="px-btn" disabled={busy || beans < STAKE} onClick={() => void giveUp().then(rent)}>Play again · {STAKE} 🫘</button><button className="px-btn secondary" onClick={() => void giveUp()}>Leave lane</button></div>
              )}
              {!next?.done && <button className="px-btn secondary !py-0.5" onClick={() => void giveUp()}>Give up this lane</button>}
            </>
          )}
          <p className={`min-h-8 text-2xl ${msg?.kind === "good" ? "text-mint" : msg?.kind === "bad" ? "text-ember" : "text-latte"}`} role="status">{msg?.text}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="bg-espresso/70 p-2"><h4 className="font-pixel text-[0.55rem] text-amber">Payouts</h4>
              <p className="text-sm text-latte">Strike +{REWARD.strike} · Spare +{REWARD.spare}</p>
              <p className="text-sm text-latte">Game score: {GAME_BONUS.slice().reverse().map(([s, b]) => `${s}+ → ${b.toLocaleString()}`).join(" · ")}</p>
            </div>
            <div className="bg-espresso/70 p-2"><h4 className="font-pixel text-[0.55rem] text-amber">Live on the alley</h4>
              <ul className="text-sm text-latte" aria-label="Alley feed">{feed.length === 0 ? <li>Quiet for now.</li> : feed.map((f, i) => <li key={i} className={i === 0 ? "text-cream" : ""}>{f}</li>)}</ul>
            </div>
          </div>
          <p className="text-xs text-latte">{LANES} lanes, shared with everyone on Floor 2: other bowlers see your ball roll and the pins fly on the lane itself.</p>
        </div>
      </div>
    </ArcadeFrame>
  );
}

function draw(c: CanvasRenderingContext2D, now: number, a: Anim | null, mask: number, aim: number) {
  c.clearRect(0, 0, CW, CH);
  const g = c.createLinearGradient(0, 0, 0, CH); g.addColorStop(0, "#1a1236"); g.addColorStop(1, "#120d26"); c.fillStyle = g; c.fillRect(0, 0, CW, CH);
  // the lane: gutters, planks, arrows and the foul line
  c.fillStyle = "#2a2a3a"; c.fillRect(MID - HALF - 14, 0, 14, CH); c.fillRect(MID + HALF, 0, 14, CH);
  for (let x = 0; x < HALF * 2; x += 8) { c.fillStyle = ["#e6b46a", "#dcab60", "#d2a158", "#e0b066"][(x / 8) % 4]; c.fillRect(MID - HALF + x, 0, 8, CH); }
  c.fillStyle = "#ffffff18"; c.fillRect(MID - HALF, 0, 4, CH);
  c.fillStyle = "#d9304a"; c.fillRect(MID - HALF, FOUL + 6, HALF * 2, 4);
  c.fillStyle = "#7a4a22"; for (let k = 0; k < 7; k++) { const ax = MID - 48 + k * 16, ay = 290 - Math.abs(k - 3) * 9; c.fillRect(ax - 1, ay, 3, 2); c.fillRect(ax, ay + 2, 1, 5); }
  const t = a ? now - a.t0 : 0;
  // the aim line (only while you can still throw)
  if (!a) { c.strokeStyle = "#58e1ff"; c.lineWidth = 2; c.setLineDash([6, 6]); c.beginPath(); c.moveTo(MID + aim * HALF * 0.5, FOUL); c.lineTo(MID + aim * HALF, HEAD_Y + 14); c.stroke(); c.setLineDash([]); c.fillStyle = "#58e1ff"; c.fillRect(MID + aim * HALF * 0.5 - 7, FOUL - 3, 14, 6); }
  // the pins
  for (const p of PINS) {
    const standing = mask & (1 << p.id), { x, y } = pinXY(p);
    let ox = 0, oy = 0, ang = 0, alpha = 1;
    if (a) {
      const k = a.res.roll.knocked.indexOf(p.id);
      if (k >= 0 && a.before & (1 << p.id)) { const q = Math.max(0, Math.min(1, (t - ROLL_MS - a.res.roll.delays[k]) / FALL_MS)); const dir = p.id % 2 ? 1 : -1; ox = dir * q * (18 + (p.id % 3) * 8); oy = -q * (24 + (p.id % 4) * 6); ang = dir * q * 2.4; alpha = 1 - q; }
      else if (!(a.before & (1 << p.id))) alpha = 0;
    } else if (!standing) continue;
    c.save(); c.globalAlpha = alpha; c.translate(x + ox, y + oy); c.rotate(ang);
    c.fillStyle = "#0a0716"; c.beginPath(); c.arc(0, 0, 8, 0, 7); c.fill(); c.fillStyle = "#f6f6fa"; c.beginPath(); c.arc(0, 0, 6.5, 0, 7); c.fill(); c.fillStyle = "#d9304a"; c.fillRect(-6, -1, 12, 2); c.fillStyle = "#ffffffaa"; c.fillRect(-3, -4, 2, 2);
    c.restore();
  }
  // the ball rolling down the lane
  if (a && t < ROLL_MS + 400) {
    const q = Math.min(1, t / ROLL_MS), e = 1 - (1 - q) * (1 - q) * 0.6;
    const x0 = MID + 0, endX = MID + Math.max(-1.1, Math.min(1.1, a.res.roll.x)) * HALF;
    const bx = x0 + (endX - x0) * ease(q) + (endX - x0) * 0.1 * (1 - q), by = FOUL - (FOUL - (a.res.roll.gutter ? 24 : HEAD_Y + 6)) * e, s = 1 - 0.35 * q;
    c.fillStyle = "#00000050"; c.beginPath(); c.ellipse(bx + 3, by + 4, 9 * s, 4 * s, 0, 0, 7); c.fill();
    c.fillStyle = "#0a0716"; c.beginPath(); c.arc(bx, by, 11 * s, 0, 7); c.fill(); c.fillStyle = "#2f6fd9"; c.beginPath(); c.arc(bx, by, 9.5 * s, 0, 7); c.fill(); c.fillStyle = "#8ac0ff"; c.beginPath(); c.arc(bx - 3 * s, by - 3 * s, 3.5 * s, 0, 7); c.fill();
  }
}
