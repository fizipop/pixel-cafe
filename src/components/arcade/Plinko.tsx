"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { PLINKO_GATES, PLINKO_ROWS, PLINKO_SLOTS, PLINKO_TABLES, plinkoOdds, type PlinkoGate } from "@/shared/casino";
import type { PlinkoBatchResult } from "@/shared/protocol";
import { PLINKO_AUTO, PLINKO_BATCHES, dropOffsets, speed, type PlinkoBatch } from "@/shared/autoplay";
import { ArcadeFrame, BetPicker, useBeans, type ArcadeProps } from "./ui";
import { AutoHud, AutoPanel, sleep, useAutoPlay } from "./autoplay";

// Board geometry (canvas pixels). Positions are counted in half-peg steps from the centre, like the shared rules.
const W = 380, H = 470, DX = 13, DY = 28, TOP = 58, CX = W / 2;
const px = (x: number) => CX + x * DX;
const rowY = (r: number) => TOP + r * DY;
const SLOT_Y = rowY(PLINKO_ROWS) + 6;
const ROW_MS = 165;

type Ball = { path: (-1 | 1)[]; gate: PlinkoGate; t0: number; slot: number; done: boolean; rowMs: number; idx: number; hit: number; onLand: () => void };

function multColour(m: number) {
  return m >= 6 ? "#ff3b6b" : m >= 2 ? "#ff8a3a" : m >= 1 ? "#f2c36b" : m >= 0.5 ? "#7fc8a9" : "#58a6e0";
}

/** Where the ball is `ms` into its fall: a hop off each peg, then a drop into the slot. Replays the server's path exactly. */
function ballAt(b: Ball, ms: number) {
  let x = PLINKO_GATES[b.gate] * 2;
  const rowMs = b.rowMs;
  const row = Math.floor(ms / rowMs);
  if (row < 0) return { x: px(x), y: TOP - 34 + Math.min(1, (ms + 300) / 300) * 20, row: -1 };
  if (row >= PLINKO_ROWS) {
    for (const d of b.path) x += d;
    const t = Math.min(1, (ms - PLINKO_ROWS * rowMs) / 220);
    return { x: px(x), y: rowY(PLINKO_ROWS) - 6 + t * 18, row: PLINKO_ROWS };
  }
  for (let r = 0; r < row; r++) x += b.path[r];
  const t = (ms - row * rowMs) / rowMs;
  const x1 = x + b.path[row];
  // off the peg: a little hop up, then gravity brings it down onto the next row's peg
  const y = rowY(row) - 7 - 9 * t + (DY + 9) * t * t;
  return { x: px(x) + (px(x1) - px(x)) * t, y, row };
}

/** Plinko: pick a gate and a bet, drop the ball. The server rolls the path and pays; this window replays it. */
export default function Plinko({ net, onClose, sfx, announce }: ArcadeProps) {
  const beans = useBeans(net);
  const auto = useAutoPlay(net, announce);
  const say = auto.say;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [bet, setBet] = useState(10);
  const [gate, setGate] = useState<PlinkoGate>(1);
  const [batch, setBatch] = useState<PlinkoBatch>(1);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; good: boolean } | null>(null);
  const [history, setHistory] = useState<{ mult: number; win: number }[]>([]);
  const balls = useRef<Ball[]>([]);
  const flash = useRef<Map<number, number>>(new Map()); // slot -> flash until
  const hitPeg = useRef<Map<string, number>>(new Map()); // "row:x" -> lit until
  const gateRef = useRef(gate);
  useEffect(() => { gateRef.current = gate; }, [gate]);
  const busyRef = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; net.release(); }; }, [net]); // closing mid-drop: the payout already happened server-side

  /** Show the result of a whole batch (all balls have landed): sounds, announcer, message, history. */
  const settle = useCallback((r: PlinkoBatchResult, quiet: boolean) => {
    net.release();
    const stake = r.bet * r.balls.length;
    const table = PLINKO_TABLES[r.gate], top = Math.max(...table);
    const best = Math.max(...r.balls.map((b) => b.mult));
    setHistory((h) => [...r.balls.map((b) => ({ mult: b.mult, win: b.win })).reverse(), ...h].slice(0, 10));
    if (best >= top) { sfx("jackpot"); say("JACKPOT!"); }
    else if (best >= 3) { sfx("jackpot"); say("BIG WIN!"); }
    else if (r.totalWin > stake) { sfx("win"); if (!quiet) sfx("coin"); say("WINNER!"); }
    else if (r.totalWin > 0) { if (!quiet) sfx("coin"); }
    else if (!quiet) sfx("lose");
    if (r.balls.length === 1 && best < top && (r.balls[0].slot === 1 || r.balls[0].slot === PLINKO_SLOTS - 2)) { sfx("nearMiss"); say("SO CLOSE!"); } // one slot off the top prize
    const net$ = r.totalWin - stake;
    setMsg(r.balls.length === 1
      ? (r.totalWin > 0
        ? { text: `×${best} — you get ${r.totalWin} beans${r.totalWin > r.bet ? ` (+${r.totalWin - r.bet})` : ""}`, good: r.totalWin >= r.bet }
        : { text: `×${best} — no beans this time.`, good: false })
      : { text: `${r.balls.length} balls: best ×${best} — paid ${r.totalWin} for ${stake} staked (${net$ >= 0 ? "+" : ""}${net$})`, good: net$ >= 0 });
  }, [net, say, sfx]);

  // draw loop
  useEffect(() => {
    let raf = 0;
    const loop = (now: number) => {
      const c = canvas.current?.getContext("2d");
      if (c) {
        const g = balls.current[0]?.gate ?? gateRef.current;
        const table = PLINKO_TABLES[g];
        // cabinet glass
        const bg = c.createLinearGradient(0, 0, 0, H);
        bg.addColorStop(0, "#160c2e"); bg.addColorStop(1, "#0a0618");
        c.fillStyle = bg; c.fillRect(0, 0, W, H);
        c.fillStyle = "rgba(160,200,255,0.05)";
        for (let k = 0; k < 6; k++) { c.beginPath(); c.moveTo(30 + k * 70, 0); c.lineTo(70 + k * 70, 0); c.lineTo(k * 70 - 40, H); c.lineTo(k * 70 - 80, H); c.fill(); } // glass reflections
        // drop chute and gates
        c.fillStyle = "#2a1a4a"; c.fillRect(px(-6) - 10, 8, px(6) - px(-6) + 20, 20);
        PLINKO_GATES.forEach((off, k) => {
          const on = k === g;
          c.fillStyle = on ? "#f2c36b" : "#4a3a6a"; c.fillRect(px(off * 2) - 9, 10, 18, 16);
          c.fillStyle = on ? "#1f140d" : "#9a8ab8"; c.font = "bold 11px monospace"; c.textAlign = "center"; c.fillText(["L", "C", "R"][k], px(off * 2), 22);
        });
        // pegs: a staggered field (every row has the parity the ball will have when it reaches it)
        for (let r = 0; r < PLINKO_ROWS; r++) for (let x = -PLINKO_ROWS; x <= PLINKO_ROWS; x++) {
          if ((x + r) % 2 !== 0) continue;
          const lit = (hitPeg.current.get(`${r}:${x}`) ?? 0) > now;
          c.fillStyle = lit ? "#fff6e0" : "#9fb8d8";
          c.beginPath(); c.arc(px(x), rowY(r), lit ? 3.6 : 2.8, 0, Math.PI * 2); c.fill();
          c.fillStyle = "rgba(255,255,255,0.6)"; c.fillRect(px(x) - 1.5, rowY(r) - 1.8, 1.4, 1.4);
        }
        // walls
        c.fillStyle = "#3a2a5a"; c.fillRect(px(-PLINKO_ROWS) - 14, TOP - 10, 6, SLOT_Y - TOP + 40); c.fillRect(px(PLINKO_ROWS) + 8, TOP - 10, 6, SLOT_Y - TOP + 40);
        // multiplier slots
        for (let s = 0; s < PLINKO_SLOTS; s++) {
          const x = px(s * 2 - PLINKO_ROWS), m = table[s];
          const lit = (flash.current.get(s) ?? 0) > now && Math.floor(now / 120) % 2 === 0;
          c.fillStyle = lit ? "#fff6e0" : multColour(m);
          c.fillRect(x - 12, SLOT_Y + 6, 24, 34);
          c.fillStyle = "#0a0618"; c.fillRect(x - 12, SLOT_Y + 6, 1, 34);
          c.fillStyle = "#0a0618"; c.font = "bold 10px monospace"; c.textAlign = "center";
          c.fillText(m >= 10 ? String(Math.round(m)) : String(m), x, SLOT_Y + 22);
          c.fillText("×", x, SLOT_Y + 34);
        }
        // the balls (a multi-drop is a staggered cascade; each one replays its own server-rolled path)
        for (const b of balls.current) {
          const ms = now - b.t0;
          if (ms < 0) continue; // not released yet
          const p = ballAt(b, ms);
          if (p.row >= 0 && p.row < PLINKO_ROWS && p.row !== b.hit) {
            b.hit = p.row;
            let x = PLINKO_GATES[b.gate] * 2; for (let r = 0; r < p.row; r++) x += b.path[r];
            hitPeg.current.set(`${p.row}:${x}`, now + 120);
            if (b.idx % 4 === 0 && b.rowMs > 100) sfx("peg"); // a few ticks from the cascade, not a wall of noise
          }
          c.fillStyle = "rgba(0,0,0,0.35)"; c.beginPath(); c.ellipse(p.x + 2, p.y + 4, 6, 3, 0, 0, Math.PI * 2); c.fill();
          const grd = c.createRadialGradient(p.x - 2, p.y - 2, 1, p.x, p.y, 7);
          grd.addColorStop(0, "#fffbe8"); grd.addColorStop(0.5, "#f2c36b"); grd.addColorStop(1, "#b07a10");
          c.fillStyle = grd; c.beginPath(); c.arc(p.x, p.y, 6.5, 0, Math.PI * 2); c.fill();
          if (!b.done && ms > PLINKO_ROWS * b.rowMs + 220) {
            b.done = true; // finish exactly once, whatever the frame timing
            flash.current.set(b.slot, now + 1600);
            if (b.idx % 3 === 0) sfx("land");
            b.onLand();
          }
        }
        balls.current = balls.current.filter((b) => !b.done || now - b.t0 < PLINKO_ROWS * b.rowMs + 600);
        // marquee
        c.fillStyle = "#ff5fa8"; c.font = "bold 12px monospace"; c.textAlign = "center"; c.fillText("★ PIXEL PLINKO ★", CX, H - 8);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [sfx]);

  /**
   * Drop `count` balls. The server settles the whole batch in one request (stake once, payouts once); this replays every
   * ball from its seeded path, released 120-180ms apart so the cascade looks smooth. Resolves when the last ball has landed.
   */
  const drop = useCallback(async (count: PlinkoBatch = batch): Promise<PlinkoBatchResult | null> => {
    if (busyRef.current) return null;
    const before = net.beans;
    if (before < bet * count) { setMsg({ text: count > 1 ? `${count} balls need ${bet * count} beans.` : "Not enough Cafe Beans for that bet.", good: false }); return null; }
    busyRef.current = true;
    setBusy(true);
    setMsg(null);
    const r = await net.call<PlinkoBatchResult>("plinko:batch", { bet, gate, count });
    if (!r.ok) { busyRef.current = false; setBusy(false); setMsg({ text: r.reason, good: false }); return null; }
    net.hold(before - bet * count); // the balance shows the stakes gone until the last ball lands
    const quiet = auto.turboRef.current || auto.isActive();
    if (!quiet) sfx("coin");
    const turbo = auto.turboRef.current;
    const rowMs = speed(ROW_MS, turbo);
    const t0 = performance.now() + 250;
    const offsets = dropOffsets(count);
    return new Promise((resolve) => {
      let landed = 0;
      const finish = () => {
        if (++landed < count) return;
        busyRef.current = false;
        setBusy(false);
        if (alive.current) settle(r, quiet);
        resolve(r);
      };
      balls.current = [...balls.current, ...r.balls.map((b, i): Ball => ({ path: b.path, gate: r.gate, t0: t0 + offsets[i], slot: b.slot, done: false, rowMs, idx: i, hit: -1, onLand: finish }))];
    });
  }, [auto, batch, bet, gate, net, settle, sfx]);

  /** Auto-Drop: batch after batch until the count runs out, a big win / jackpot lands, the beans run low, or Stop. */
  const startAuto = useCallback(async (total: number) => {
    if (busyRef.current || auto.isActive()) return;
    auto.start(total);
    const table = PLINKO_TABLES[gate], top = Math.max(...table);
    while (alive.current && auto.isActive()) {
      const r = await drop();
      if (!alive.current) return;
      if (!r) { auto.stop("funds"); return; }
      const best = Math.max(...r.balls.map((b) => b.mult));
      const why = auto.record({ stake: r.bet * r.balls.length, win: r.totalWin, bestMult: best, jackpot: best >= top }, net.beans, bet * batch);
      if (why) return;
      await sleep(speed(300, auto.turboRef.current));
    }
  }, [auto, batch, bet, drop, gate, net]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if ((e.key === "Enter" || e.key === " ")) { e.preventDefault(); if (!auto.isActive()) void drop(); }
      if (!busy && !auto.isActive() && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { setGate((g) => Math.max(0, Math.min(2, g + (e.key === "ArrowLeft" ? -1 : 1))) as PlinkoGate); sfx("select"); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [auto, busy, drop, sfx]);

  const odds = plinkoOdds(gate);
  const best = Math.max(...PLINKO_TABLES[gate]);
  const bestOdds = odds.reduce((s, p, i) => s + (PLINKO_TABLES[gate][i] === best ? p : 0), 0);
  const locked = busy || auto.view.active;
  return (
    <ArcadeFrame title="Pixel Plinko" net={net} onClose={onClose} width="max-w-3xl" accent="text-[#ff5fa8]">
      <div className="grid gap-4 md:grid-cols-[auto_1fr]">
        <div className="mx-auto self-start border-4 border-[#ff5fa8] bg-black p-1 shadow-[0_0_28px_#ff5fa866]">
          <canvas ref={canvas} width={W} height={H} className="block max-w-full" aria-label="Plinko board" />
        </div>
        <div className="flex flex-col gap-3">
          <AutoHud auto={auto} label="AUTO-DROP" />
          <div role="group" aria-label="Drop gate" className="flex items-center gap-2">
            <span className="text-latte">Drop gate:</span>
            {(["Left", "Centre", "Right"] as const).map((name, k) => (
              <button key={name} className={`px-btn !px-3 !py-1 ${gate === k ? "active" : "secondary"}`} disabled={locked} aria-pressed={gate === k} onClick={() => { setGate(k as PlinkoGate); sfx("select"); }}>{name}</button>
            ))}
          </div>
          <div role="group" aria-label="Balls per drop" className="flex flex-wrap items-center gap-2">
            <span className="text-latte">Balls:</span>
            {PLINKO_BATCHES.map((n) => (
              <button key={n} className={`px-btn !px-3 !py-1 ${batch === n ? "active" : "secondary"}`} disabled={locked} aria-pressed={batch === n} onClick={() => { setBatch(n); sfx("select"); }}>{n}×</button>
            ))}
          </div>
          <BetPicker value={bet} onChange={setBet} balance={beans} disabled={locked} label="Bet per ball" />
          <button className="px-btn !py-4 !text-sm" disabled={locked || beans < bet * batch} onClick={() => void drop()}>
            {busy ? "Dropping…" : batch === 1 ? `Drop ball (${bet})` : `Drop ${batch} balls (${bet * batch})`}
          </button>
          <AutoPanel auto={auto} counts={PLINKO_AUTO} unit="drops" onStart={(n) => void startAuto(n)} disabled={busy || beans < bet * batch} />
          <p className="min-h-7 text-xl" role="status">{msg && <span className={msg.good ? "text-mint" : "text-latte"}>{msg.text}</span>}</p>
          <div className="bg-espresso/70 p-3 text-latte">
            <p>The ball bounces off 12 rows of pegs and pays the multiplier of the slot it lands in. Each gate has its own multiplier row (the side gates land near the big edge slots more often, so those slots pay less there): every gate returns the same {Math.round(94)}% in the long run.</p>
            <p className="mt-1">Top prize from this gate: <b className="text-cream">×{best}</b> (about 1 in {Math.round(1 / bestOdds).toLocaleString()} drops).</p>
            <p className="mt-1 text-sm">Multi-drop (5×, 10×, 25×) releases the balls one after another and pays each ball. Auto-Drop stops on a big win, a jackpot, or when your beans run low. Arrow keys pick a gate · Enter or Space drops.</p>
          </div>
          {history.length > 0 && (
            <div className="flex flex-wrap gap-1" aria-label="Recent drops">
              {history.map((h, i) => <span key={i} className="px-2 py-0.5 text-espresso" style={{ background: multColour(h.mult) }}>×{h.mult}</span>)}
            </div>
          )}
        </div>
      </div>
    </ArcadeFrame>
  );
}
