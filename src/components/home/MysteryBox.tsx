"use client";
import { useEffect, useRef, useState } from "react";
import type { HomeStore } from "@/net/home";
import type { SfxName } from "@/lib/sfx";
import type { BoxAck } from "@/shared/protocol";
import { BOX_COLOR, BOX_PRICE, BOX_TIERS, boxChance, type BoxTier } from "@/shared/mysterybox";

type Phase = "idle" | "shake" | "burst" | "reveal";
type Won = Extract<BoxAck, { ok: true }>;
/** "70.07%", "0.0000010%": enough digits that the tiny tiers do not round to zero. */
const pct = (t: BoxTier) => { const p = boxChance(t) * 100; return p >= 1 ? `${p.toFixed(2)}%` : p >= 0.01 ? `${p.toFixed(2)}%` : `${p.toFixed(7)}%`; };

/** The Mystery Box: pay Cafe Beans (play currency only), the server rolls a weighted tier and a prize, and the box opens with a reveal. */
export default function MysteryBox({ home, beans, sfx }: { home: HomeStore; beans: number; sfx: (n: SfxName) => void }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [won, setWon] = useState<Won | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);
  const later = (fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)); };

  const open = async () => {
    setErr(null); setWon(null); setPhase("shake"); sfx("drumroll");
    const started = Date.now();
    const r = await home.actions.openBox();
    if (!r.ok) { setPhase("idle"); setErr(r.reason); sfx("lose"); return; }
    const wait = Math.max(0, 1900 - (Date.now() - started)); // the shake always lasts a moment, however fast the server answers
    later(() => { setWon(r); setPhase("burst"); sfx(r.prize.tier === "Basic" ? "bonus" : r.prize.tier === "Rare" ? "fanfare" : "jackpot"); }, wait);
    later(() => setPhase("reveal"), wait + 650);
  };
  const close = () => { setPhase("idle"); setWon(null); };
  const color = won ? BOX_COLOR[won.prize.tier] : "#ffd23a";

  return (
    <section aria-label="Mystery Box">
      <h3 className="mb-1 font-pixel text-[0.6rem] text-amber">Mystery Box</h3>
      <div className="flex flex-wrap items-center gap-4 bg-espresso/70 p-3">
        <span className="text-5xl" aria-hidden>🎁</span>
        <div className="min-w-56 flex-1">
          <p className="text-latte">A random item or pet from the shop, rolled by the server. Duplicates turn into a Cafe Bean bonus. Cafe Beans are play currency only.</p>
          <ul className="mt-1 grid grid-cols-2 gap-x-4 text-sm sm:grid-cols-5" aria-label="Drop chances">
            {BOX_TIERS.map((t) => <li key={t}><b style={{ color: BOX_COLOR[t] }}>{t}</b> <span className="text-latte">{pct(t)}</span></li>)}
          </ul>
        </div>
        <button className="px-btn !px-4" disabled={phase !== "idle" || beans < BOX_PRICE} onClick={() => void open()}>Open · {BOX_PRICE} 🫘</button>
      </div>
      {err && <p className="mt-1 text-ember" role="alert">{err}</p>}
      {phase !== "idle" && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-black/85 p-4" role="dialog" aria-modal="true" aria-label="Opening the Mystery Box" onClick={phase === "reveal" ? close : undefined}>
          {phase === "shake" && <div className="box-shake text-[8rem]" aria-label="The box is shaking">🎁</div>}
          {phase === "burst" && <div className="box-burst" style={{ ["--c" as string]: color }} aria-hidden />}
          {phase === "reveal" && won && (
            <div className="box-reveal w-full max-w-sm border-4 bg-[#150b22] p-6 text-center" style={{ borderColor: color, boxShadow: `0 0 60px ${color}aa` }}>
              <p className="font-pixel text-xs" style={{ color }}>{won.prize.tier.toUpperCase()}</p>
              <p className="my-2 text-6xl" aria-hidden>{won.prize.kind === "pet" ? "🐾" : "📦"}</p>
              <h4 className="text-3xl text-cream" data-testid="box-prize">{won.prize.name}</h4>
              <p className="text-latte">{won.prize.kind === "pet" ? "A new pet" : "A new item"}</p>
              {won.unlocked && <p className="mt-2 animate-pulse text-xl text-[#ff5fe0]">★ SECRET PET UNLOCKED ★</p>}
              {won.duplicate && <p className="mt-2 text-xl text-mint">Duplicate! +{won.refund.toLocaleString()} 🫘 Cafe Bean bonus</p>}
              <button className="px-btn mt-4" onClick={close}>Nice!</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
