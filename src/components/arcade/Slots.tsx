"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { SLOT_NAMES, SLOT_PAIR, SLOT_PAYS, SLOT_SYMBOLS, type SlotSymbol } from "@/shared/arcade";
import type { SlotsResult } from "@/shared/protocol";
import { ArcadeFrame, BetPicker, SlotSprite, useBeans, type ArcadeProps } from "./ui";

import { SLOT_AUTO, speed } from "@/shared/autoplay";
import { AutoHud, AutoPanel, sleep, useAutoPlay } from "./autoplay";

const STOPS = [700, 1100, 1500]; // when each reel stops (ms after the spin starts)
const pick = () => SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)];

/** Pixel Slots: three reels with cafe symbols. The server rolls the result; this just animates it. Auto-Spin and Turbo run on top. */
export default function Slots({ net, onClose, sfx, announce }: ArcadeProps) {
  const losses = useRef(0);
  const beans = useBeans(net);
  const auto = useAutoPlay(net, announce);
  const say = auto.say;
  const [bet, setBet] = useState(10);
  const [reels, setReels] = useState<SlotSymbol[]>(["cup", "bean", "seven"]);
  const [spinning, setSpinning] = useState([false, false, false]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; good: boolean } | null>(null);
  const spinRef = useRef([false, false, false]);
  const timers = useRef<number[]>([]);
  const alive = useRef(true);
  const busyRef = useRef(false);

  const clearTimers = useCallback(() => {
    timers.current.forEach((t) => { window.clearTimeout(t); window.clearInterval(t); });
    timers.current = [];
  }, []);
  useEffect(() => { alive.current = true; return () => { alive.current = false; clearTimers(); net.release(); }; }, [clearTimers, net]);

  /** One paid spin. Resolves when the reels have stopped and the result is shown (null if it could not be played). */
  const spin = useCallback(async (): Promise<{ win: number; mult: number } | null> => {
    if (busyRef.current) return null;
    const before = net.beans;
    if (before < bet) { setMsg({ text: "Not enough Cafe Beans for that bet.", good: false }); return null; }
    busyRef.current = true;
    setBusy(true);
    setMsg(null);
    const r = await net.call<SlotsResult>("slots:spin", { bet });
    if (!r.ok) { busyRef.current = false; setBusy(false); setMsg({ text: r.reason, good: false }); return null; }
    net.hold(before - bet);
    const turbo = auto.turboRef.current;
    const quiet = turbo || auto.isActive();
    if (!quiet) sfx("spin");
    spinRef.current = [true, true, true];
    setSpinning([true, true, true]);
    timers.current.push(window.setInterval(() => setReels((cur) => cur.map((s, i) => (spinRef.current[i] ? pick() : s))), turbo ? 45 : 75));
    STOPS.forEach((ms, i) => {
      timers.current.push(window.setTimeout(() => {
        spinRef.current[i] = false;
        setSpinning([...spinRef.current]);
        setReels((cur) => cur.map((s, k) => (k === i ? r.reels[i] : s)));
        if (!quiet) sfx("reelStop");
      }, speed(ms, turbo)));
    });
    return new Promise((resolve) => {
      timers.current.push(window.setTimeout(() => {
        clearTimers();
        net.release();
        busyRef.current = false;
        setBusy(false);
        if (r.win > 0) {
          sfx(r.mult >= 50 ? "jackpot" : quiet && r.mult < 12 ? "coin" : "win");
          if (!quiet) sfx("coin");
          if (r.mult >= 50) say("JACKPOT!");
          else if (r.mult >= 12) say("BIG WIN!");
          else if (r.mult >= 1) say("WINNER!");
          else if (r.reels[0] === r.reels[1]) { sfx("nearMiss"); say("SO CLOSE!"); } // a pair that missed the third reel
          losses.current = 0;
          setMsg({ text: r.mult >= 50 ? `JACKPOT! +${r.win} beans` : `You win +${r.win} beans (×${r.mult})`, good: true });
        } else {
          if (!quiet) sfx("lose");
          if (++losses.current % 5 === 0) say("BETTER LUCK NEXT TIME!");
          setMsg({ text: "No luck this time.", good: false });
        }
        resolve({ win: r.win, mult: r.mult });
      }, speed(STOPS[2] + 250, turbo)));
    });
  }, [auto, bet, clearTimers, net, say, sfx]);

  /** Auto-Spin: spin again and again until the count runs out, a bonus / big win / jackpot lands, the beans run low, or Stop. */
  const startAuto = useCallback(async (count: number) => {
    if (busyRef.current || auto.isActive()) return;
    auto.start(count);
    while (alive.current && auto.isActive()) {
      const out = await spin();
      if (!alive.current) return;
      if (!out) { auto.stop("funds"); return; }
      const why = auto.record({ stake: bet, win: out.win, bestMult: out.mult, jackpot: out.mult >= 50 }, net.beans, bet);
      if (why) { setMsg({ text: `${out.win > 0 ? "Win! " : ""}Auto-spin stopped (${why}).`, good: out.win > 0 }); return; }
      await sleep(speed(350, auto.turboRef.current));
    }
  }, [auto, bet, net, spin]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "Enter" || e.key === " ") && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); if (!auto.isActive()) void spin(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [auto, spin]);

  return (
    <ArcadeFrame title="Pixel Slots" net={net} onClose={onClose} width="max-w-2xl">
      <div className="grid gap-4 sm:grid-cols-[1fr_14rem]">
        <div>
          <div className="mx-auto mb-4 flex w-fit gap-3 border-4 border-amber bg-bark p-3 shadow-[0_0_24px_#f2c36b55]">
            {reels.map((s, i) => (
              <div key={i} className={`grid h-28 w-24 place-items-center border-4 border-espresso bg-foam ${spinning[i] ? "animate-pulse" : ""}`} aria-label={`Reel ${i + 1}: ${SLOT_NAMES[s]}`}>
                <div className={spinning[i] ? "blur-[1px]" : ""}><SlotSprite symbol={s} scale={6} /></div>
              </div>
            ))}
          </div>
          <AutoHud auto={auto} label="AUTO-SPIN" />
          <div className="mb-3 flex justify-center"><BetPicker value={bet} onChange={setBet} balance={beans} disabled={busy || auto.view.active} /></div>
          <div className="flex flex-col items-center gap-2">
            <button className="px-btn !px-8 !py-4 !text-sm" disabled={busy || auto.view.active || beans < bet} onClick={() => void spin()}>
              {busy ? "Spinning…" : `Spin (${bet})`}
            </button>
            <AutoPanel auto={auto} counts={SLOT_AUTO} onStart={(n) => void startAuto(n)} disabled={busy || beans < bet} />
            <p className="min-h-7 text-xl" role="status">
              {msg && <span className={msg.good ? "text-mint" : "text-latte"}>{msg.text}</span>}
              {!msg && beans < bet && <span className="text-ember">Not enough beans for this bet.</span>}
            </p>
          </div>
        </div>
        <div className="bg-espresso/70 p-3">
          <h3 className="mb-2 font-pixel text-[0.6rem] text-amber">Payouts (× bet)</h3>
          <ul className="space-y-1.5">
            {[...SLOT_SYMBOLS].sort((a, b) => SLOT_PAYS[b] - SLOT_PAYS[a]).map((s) => (
              <li key={s} className="flex items-center justify-between gap-2">
                <span className="flex"><SlotSprite symbol={s} scale={2} /><SlotSprite symbol={s} scale={2} /><SlotSprite symbol={s} scale={2} /></span>
                <b className="text-cream">×{SLOT_PAYS[s]}</b>
              </li>
            ))}
            <li className="flex items-center justify-between border-t-4 border-bark pt-1.5 text-latte">
              <span>Any pair on reels 1 + 2</span><b className="text-cream">×{SLOT_PAIR}</b>
            </li>
          </ul>
        </div>
      </div>
    </ArcadeFrame>
  );
}
