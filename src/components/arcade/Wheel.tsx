"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  RESPIN_MS, SPIN_MS, WEDGE_ANGLE, WEDGE_COUNT, WHEEL_WEDGES, landingTheta, pegsCrossed, thetaAt, wheelOdds, wheelRtp,
} from "@/shared/wheel";
import { WHEEL_AUTO, WHEEL_MULTI, speed, type WheelMulti } from "@/shared/autoplay";
import type { WheelResultMsg } from "@/shared/protocol";
import { ArcadeFrame, BetPicker, useBeans, type ArcadeProps } from "./ui";
import { AutoHud, AutoPanel, sleep, useAutoPlay } from "./autoplay";

const SIZE = 420, CX = SIZE / 2, CY = SIZE / 2 + 14, R = 178;
const TAU = Math.PI * 2;
const mix = (n: number) => (n === 1 ? 1 : n === 5 ? 0.55 : 0.38); // multi-spins turn faster so ten spins don't take a minute

type Spin = { from: number; to: number; t0: number; dur: number; lastTick: number; pegs: number };

/** The Big Prize Wheel: the server rolls every wedge (including free respins); the wheel only replays it, decelerating onto the winning wedge. */
export default function Wheel({ net, onClose, sfx, announce }: ArcadeProps) {
  const beans = useBeans(net);
  const auto = useAutoPlay(net, announce);
  const say = auto.say;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [bet, setBet] = useState(10);
  const [multi, setMulti] = useState<WheelMulti>(1);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; good: boolean } | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [chips, setChips] = useState<{ label: string; color: string; mult: number }[]>([]);
  const theta = useRef(0);
  const spin = useRef<Spin | null>(null);
  const flap = useRef(0); // the pointer flapper's deflection (decays)
  const glow = useRef<{ wedge: number; until: number } | null>(null);
  const busyRef = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; net.release(); }; }, [net]);

  // draw + animate
  useEffect(() => {
    let raf = 0, last = performance.now();
    const loop = (now: number) => {
      const dt = now - last; last = now;
      const s = spin.current;
      if (s) {
        const t = now - s.t0;
        const th = thetaAt(s.from, s.to, t, s.dur);
        const crossed = pegsCrossed(theta.current, th);
        if (crossed > 0) {
          flap.current = Math.min(0.6, flap.current + 0.25);
          if (now - s.lastTick > 38 || t > s.dur * 0.7) { s.lastTick = now; sfx("peg"); } // one tick per crossing; very fast spins tick at most every ~40ms
          s.pegs += crossed;
        }
        theta.current = th;
        if (t >= s.dur) spin.current = null;
      }
      flap.current = Math.max(0, flap.current - dt * 0.0035);
      const c = canvas.current?.getContext("2d");
      if (c) draw(c, theta.current, flap.current, glow.current && glow.current.until > now ? glow.current.wedge : -1, now);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [sfx]);

  /** Turn the wheel onto `wedge`; resolves when it has stopped. */
  const turnTo = useCallback((wedge: number, dur: number) => new Promise<void>((resolve) => {
    const from = theta.current;
    const to = landingTheta(from, wedge, dur > 3000 ? 5 : 3, (Math.random() - 0.5) * 0.7);
    spin.current = { from, to, t0: performance.now(), dur, lastTick: 0, pegs: 0 };
    window.setTimeout(() => { glow.current = { wedge, until: performance.now() + 1500 }; resolve(); }, dur + 60);
  }), []);

  /** One round: `multi` paid spins, settled by the server in one call; then replay each spin (and its free respins). */
  const play = useCallback(async (): Promise<WheelResultMsg | null> => {
    if (busyRef.current) return null;
    const before = net.beans;
    const cost = bet * multi;
    if (before < cost) { setMsg({ text: `That needs ${cost} Cafe Beans.`, good: false }); return null; }
    busyRef.current = true;
    setBusy(true); setMsg(null); setBanner(null); setChips([]);
    const r = await net.call<WheelResultMsg>("wheel:spin", { bet, count: multi });
    if (!r.ok) { busyRef.current = false; setBusy(false); setMsg({ text: r.reason, good: false }); return null; }
    net.hold(before - cost);
    const turbo = auto.turboRef.current;
    const quiet = turbo || auto.isActive();
    if (!quiet) sfx("spin");
    for (let i = 0; i < r.spins.length && alive.current; i++) {
      const sp = r.spins[i];
      for (let k = 0; k < sp.steps.length && alive.current; k++) {
        const w = WHEEL_WEDGES[sp.steps[k]];
        await turnTo(sp.steps[k], speed((k === 0 ? SPIN_MS : RESPIN_MS) * mix(multi), turbo));
        if (!alive.current) return null;
        if (w.respin) {
          setBanner("FREE RESPIN!"); sfx("bonus");
          await sleep(speed(650, turbo));
          setBanner(null);
          continue;
        }
        setChips((c) => [...c, { label: w.label, color: w.color, mult: w.mult }]);
        if (w.mult >= 25) { sfx("jackpot"); say("JACKPOT!"); setBanner("★ 25× JACKPOT ★"); }
        else if (w.mult >= 5) { sfx("jackpot"); say("BIG WIN!"); }
        else if (w.mult >= 1) { sfx(quiet ? "coin" : "win"); }
        else if (!quiet) sfx("lose");
        await sleep(speed(multi === 1 ? 700 : 260, turbo));
      }
    }
    net.release();
    busyRef.current = false;
    setBusy(false);
    if (!alive.current) return null;
    const stake = r.bet * r.spins.length;
    const net$ = r.totalWin - stake;
    const best = Math.max(...r.spins.map((s) => s.mult));
    if (r.spins.length === 1 && best >= 1 && best < 5) say("WINNER!");
    else if (r.spins.length === 1 && best < 1 && best > 0) say("SO CLOSE!");
    setMsg({
      text: r.spins.length === 1
        ? (r.totalWin > 0 ? `×${best} — you get ${r.totalWin} beans${net$ > 0 ? ` (+${net$})` : ""}` : "×0 — no beans this time.")
        : `${r.spins.length} spins: best ×${best} — paid ${r.totalWin} for ${stake} staked (${net$ >= 0 ? "+" : ""}${net$})`,
      good: net$ >= 0,
    });
    return r;
  }, [auto, bet, multi, net, say, sfx, turnTo]);

  /** Auto-spin: round after round (1x / 5x / 10x each) until the count, a big win / jackpot, low beans, or Stop. */
  const startAuto = useCallback(async (total: number) => {
    if (busyRef.current || auto.isActive()) return;
    auto.start(total);
    while (alive.current && auto.isActive()) {
      const r = await play();
      if (!alive.current) return;
      if (!r) { auto.stop("funds"); return; }
      const best = Math.max(...r.spins.map((s) => s.mult));
      const why = auto.record({ stake: r.bet * r.spins.length, win: r.totalWin, bestMult: best, jackpot: best >= 25 }, net.beans, bet * multi);
      if (why) return;
      await sleep(speed(400, auto.turboRef.current));
    }
  }, [auto, bet, multi, net, play]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "Enter" || e.key === " ") && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); if (!auto.isActive()) void play(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [auto, play]);

  const locked = busy || auto.view.active;
  const cost = bet * multi;
  return (
    <ArcadeFrame title="Big Prize Wheel" net={net} onClose={onClose} width="max-w-4xl" accent="text-[#ff5f7a]">
      <div className="grid gap-4 md:grid-cols-[auto_1fr]">
        <div className="mx-auto self-start border-4 border-[#ff3b6b] bg-black p-1 shadow-[0_0_28px_#ff3b6b66]">
          <canvas ref={canvas} width={SIZE} height={SIZE + 24} className="block max-w-full" aria-label="Big Prize Wheel" />
        </div>
        <div className="flex flex-col gap-3">
          <AutoHud auto={auto} label="AUTO-SPIN" />
          {banner && <p className="animate-pulse text-center font-pixel text-[0.7rem] text-[#ffe080]" role="status">{banner}</p>}
          <div role="group" aria-label="Spins per round" className="flex flex-wrap items-center gap-2">
            <span className="text-latte">Spins:</span>
            {WHEEL_MULTI.map((n) => (
              <button key={n} className={`px-btn !px-3 !py-1 ${multi === n ? "active" : "secondary"}`} disabled={locked} aria-pressed={multi === n} onClick={() => { setMulti(n); sfx("select"); }}>{n}×</button>
            ))}
          </div>
          <BetPicker value={bet} onChange={setBet} balance={beans} disabled={locked} label="Bet per spin" />
          <button className="px-btn !py-4 !text-sm" disabled={locked || beans < cost} onClick={() => void play()}>
            {busy ? "Spinning…" : multi === 1 ? `Spin the wheel (${bet})` : `Spin ${multi}× (${cost})`}
          </button>
          <AutoPanel auto={auto} counts={WHEEL_AUTO} unit="rounds" onStart={(n) => void startAuto(n)} disabled={busy || beans < cost} />
          <p className="min-h-7 text-xl" role="status">{msg && <span className={msg.good ? "text-mint" : "text-latte"}>{msg.text}</span>}</p>
          {chips.length > 0 && (
            <div className="flex flex-wrap gap-1" aria-label="This round">
              {chips.map((h, i) => <span key={i} className="px-2 py-0.5" style={{ background: h.color, color: h.mult === 0 ? "#c8b8e8" : "#1f140d" }}>{h.label}</span>)}
            </div>
          )}
          <div className="bg-espresso/70 p-3 text-latte">
            <p>Spin and the pointer decides: 0×, 0.5×, 1.5×, 2×, 3×, 5×, 10× or the rare <b className="text-[#ff7a9a]">25× JACKPOT</b>. The <b className="text-cream">FREE RESPIN</b> wedge spins again at no charge. Every result is rolled by the server; the wheel just shows it.</p>
            <p className="mt-1 text-sm">Long-run return {Math.round(wheelRtp() * 100)}% · jackpot about 1 in {Math.round(1 / wheelOdds(25)).toLocaleString()} spins · 10× about 1 in {Math.round(1 / wheelOdds(10))}. Multi-spin and Auto-Spin stop on a big win (10× or more), a jackpot, or when your beans run low.</p>
          </div>
        </div>
      </div>
    </ArcadeFrame>
  );
}

function draw(c: CanvasRenderingContext2D, theta: number, flap: number, glowWedge: number, now: number) {
  c.clearRect(0, 0, SIZE, SIZE + 24);
  const bg = c.createLinearGradient(0, 0, 0, SIZE + 24);
  bg.addColorStop(0, "#1a0c2e"); bg.addColorStop(1, "#0a0618");
  c.fillStyle = bg; c.fillRect(0, 0, SIZE, SIZE + 24);
  // marquee bulbs around the rim, chasing
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * TAU;
    c.fillStyle = (i + Math.floor(now / 140)) % 3 === 0 ? "#fff6e0" : "#f2c36b";
    c.beginPath(); c.arc(CX + Math.cos(a) * (R + 14), CY + Math.sin(a) * (R + 14), 3, 0, TAU); c.fill();
  }
  c.save();
  c.translate(CX, CY);
  c.rotate(theta);
  for (let i = 0; i < WEDGE_COUNT; i++) {
    const w = WHEEL_WEDGES[i];
    const a0 = -Math.PI / 2 + i * WEDGE_ANGLE - WEDGE_ANGLE / 2, a1 = a0 + WEDGE_ANGLE;
    c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, R, a0, a1); c.closePath();
    c.fillStyle = i === glowWedge && Math.floor(now / 140) % 2 === 0 ? "#fff6e0" : w.color;
    c.fill();
    c.strokeStyle = "#0a0716"; c.lineWidth = 2; c.stroke();
    // label, reading outward from the hub
    c.save();
    c.rotate(-Math.PI / 2 + i * WEDGE_ANGLE);
    c.fillStyle = w.text; c.textAlign = "right"; c.textBaseline = "middle";
    c.font = w.label.length > 5 ? "bold 12px monospace" : "bold 17px monospace";
    c.fillText(w.label, R - 12, 0);
    c.restore();
  }
  // the pegs between wedges
  for (let i = 0; i < WEDGE_COUNT; i++) {
    const a = -Math.PI / 2 + i * WEDGE_ANGLE + WEDGE_ANGLE / 2;
    c.fillStyle = "#fff6e0"; c.beginPath(); c.arc(Math.cos(a) * (R - 3), Math.sin(a) * (R - 3), 3.2, 0, TAU); c.fill();
  }
  c.restore();
  // hub
  c.fillStyle = "#0a0716"; c.beginPath(); c.arc(CX, CY, 26, 0, TAU); c.fill();
  c.fillStyle = "#f2c36b"; c.beginPath(); c.arc(CX, CY, 21, 0, TAU); c.fill();
  c.fillStyle = "#fff6e0"; c.beginPath(); c.arc(CX - 5, CY - 6, 6, 0, TAU); c.fill();
  // the pointer (it flicks as pegs pass)
  c.save();
  c.translate(CX, CY - R - 6);
  c.rotate(-flap);
  c.fillStyle = "#0a0716"; c.beginPath(); c.moveTo(-13, -14); c.lineTo(13, -14); c.lineTo(0, 24); c.closePath(); c.fill();
  c.fillStyle = "#d9304a"; c.beginPath(); c.moveTo(-9, -11); c.lineTo(9, -11); c.lineTo(0, 17); c.closePath(); c.fill();
  c.restore();
  c.fillStyle = "#ff5fa8"; c.font = "bold 12px monospace"; c.textAlign = "center"; c.fillText("★ BIG PRIZE WHEEL ★", CX, SIZE + 16);
}
