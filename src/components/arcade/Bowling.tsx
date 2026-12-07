"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { guides } from "@/lib/guides";
import { BEST_POWER, GAME_BONUS, LANES, REWARD, STAKE, type BowlCallout, type BowlResultMsg, type BowlStateMsg, type Frame, type NextBall } from "@/shared/bowling";
import { ArcadeFrame, useBeans, type ArcadeProps } from "./ui";
import { CH, CW, aimFromX, ROLL_MS, drawLane, kindOf, timeline, type Anim, type Kind } from "@/game/bowlingLaneArt";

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
  const [spin, setSpin] = useState(0);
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
  const spinRef = useRef(0);
  const callRef = useRef<{ kind: Kind; t0: number } | null>(null);
  const dragging = useRef(false);
  const alive = useRef(true);
  useEffect(() => { aimRef.current = aim; }, [aim]);
  useEffect(() => { spinRef.current = spin; }, [spin]);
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
      drawLane(c, now, anim.current, maskRef.current, aimRef.current, spinRef.current, true, callRef.current);
      const a = anim.current;
      if (a && now - a.t0 > timeline(a).end) { anim.current = null; maskRef.current = a.reset ? 0b1111111111 : a.res.standing; }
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
    const r = await net.call<BowlResultMsg>("bowl:roll", { aim, power, spin });
    if (!r.ok) { setBusy(false); sfx("lose"); setMsg({ text: r.reason, kind: "info" }); return; }
    net.hold(before); // the balance only changes once the pins have fallen
    const reset = !r.next.done && r.next.fresh, t0 = performance.now();
    anim.current = { t0, res: r, before: maskRef.current, reset };
    const tl = timeline({ res: r, reset }), kind = kindOf(r);
    callRef.current = { kind, t0: t0 + tl.fallEnd - 150 };
    window.setTimeout(() => { if (alive.current) sfx(r.roll.gutter ? "splash" : r.roll.count >= 7 ? "boom" : r.roll.count > 0 ? "click" : "page"); }, ROLL_MS - 50);
    sfx("whoosh");
    const wait = tl.end + 80;
    window.setTimeout(() => {
      if (!alive.current) return;
      net.release(); setBusy(false);
      const pay = r.reward + r.bonus;
      sfx(r.strike ? "jackpot" : r.spare ? "win" : r.roll.gutter ? "lose" : "click");
      if (r.strike) announce("INCREDIBLE!"); else if (r.bonus >= 100) announce("JACKPOT!");
      setMsg({ text: `${r.text}${pay > 0 ? `  +${pay} 🫘` : ""}${r.next.done ? `  Game over: ${r.total}${r.bonus ? ` (bonus +${r.bonus})` : ""}` : ""}`, kind: r.strike || r.spare ? "good" : r.roll.gutter ? "bad" : "info" });
      setSt((s) => (s ? { ...s, mine: { lane: r.lane, standing: r.standing, frames: r.frames, total: r.total, next: r.next } } : s));
      maskRef.current = reset ? 0b1111111111 : r.standing;
    }, wait);
  }, [aim, spin, announce, busy, net, sfx, st]);

  // keys: arrows aim, space / enter throws
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") setAim((a) => Math.max(-1, +(a - 0.03).toFixed(2)));
      else if (e.key === "ArrowRight") setAim((a) => Math.min(1, +(a + 0.03).toFixed(2)));
      else if (e.key === "q" || e.key === "Q") setSpin((s) => Math.max(-1, +(s - 0.1).toFixed(2)));
      else if (e.key === "e" || e.key === "E") setSpin((s) => Math.min(1, +(s + 0.1).toFixed(2)));
      else if (e.key === " " || e.key === "Enter") { e.preventDefault(); void throwBall(); }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [throwBall]);

  // drag on the lane to move the aim arrow
  const aimFromPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (anim.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    setAim(+aimFromX(((e.clientX - r.left) / r.width) * CW).toFixed(2));
  };
  const mine = st?.mine ?? null;
  const frames = mine?.frames ?? Array.from({ length: 10 }, () => ({ rolls: [], cum: null, mark: "" as const }));
  const next: NextBall | null = mine?.next ?? null;
  const playing = !!next && !next.done;
  useEffect(() => { if (playing) guides.request("bowling"); }, [playing]); // the spy explains aim, spin and throw the first time you bowl
  const giveUp = async () => { await net.call("bowl:leave"); setSt((s) => (s ? { ...s, mine: null } : s)); setMsg(null); void load(); };

  return (
    <ArcadeFrame title="🎳 Bowling Alley" net={net} onClose={onClose} width="max-w-4xl" accent="text-[#58e1ff]">
      <div className="grid gap-4 md:grid-cols-[300px_1fr]">
        <div>
          <canvas data-guide="bowl-lane" ref={canvas} width={CW} height={CH} className="w-full touch-none cursor-crosshair border-2 border-bark bg-[#120d26]" aria-label="Your lane: drag to aim" role="img"
            onPointerDown={(e) => { dragging.current = true; (e.target as HTMLElement).setPointerCapture(e.pointerId); aimFromPointer(e); }}
            onPointerMove={(e) => { if (dragging.current) aimFromPointer(e); }}
            onPointerUp={() => { dragging.current = false; }} onPointerCancel={() => { dragging.current = false; }} />
          {mine && (
            <div className="mt-2 space-y-2">
              <label className="block text-sm text-latte">Aim <b className="text-cream">{aim < -0.02 ? "left" : aim > 0.02 ? "right" : "centre"}</b>
                <input type="range" min={-1} max={1} step={0.01} value={aim} onChange={(e) => setAim(Number(e.target.value))} className="w-full" aria-label="Aim" />
              </label>
              <label className="block text-sm text-latte">Spin <b className="text-cream">{spin < -0.05 ? `curls left ${Math.round(-spin * 100)}%` : spin > 0.05 ? `curls right ${Math.round(spin * 100)}%` : "straight"}</b>
                <input data-guide="bowl-spin" type="range" min={-1} max={1} step={0.05} value={spin} onChange={(e) => setSpin(Number(e.target.value))} className="w-full" aria-label="Spin" />
              </label>
              <div>
                <div data-guide="bowl-power" className="relative h-5 w-full border-2 border-bark bg-espresso" aria-label="Power meter">
                  <div className="absolute inset-y-0 bg-[#2f9e5b]/60" style={{ left: `${(BEST_POWER - 0.07) * 100}%`, width: "14%" }} />
                  <div className="absolute inset-y-0 w-1.5 bg-amber" style={{ left: `calc(${powerShown}% - 3px)` }} />
                </div>
                <p className="text-xs text-latte">Throw (Space) with the marker in the green. Drag the lane or use ← → to aim, Q / E for spin.</p>
              </div>
              <button data-guide="bowl-throw" className="px-btn w-full" disabled={busy || !!next?.done} onClick={() => void throwBall()}>{next?.done ? "Game over" : "THROW!"}</button>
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
              <div data-guide="bowl-score" className="grid grid-cols-5 gap-1 border-2 border-[#58e1ff]/40 bg-[#0a0716] p-1 shadow-[0_0_14px_#58e1ff33] sm:grid-cols-10" aria-label="Scoreboard">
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

