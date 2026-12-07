"use client";
import { guides } from "@/lib/guides";
import { useEffect, useState } from "react";
import type { LiveStore } from "@/net/live";
import type { SfxName } from "@/lib/sfx";
import { VIALS, VIAL_IDS, type VialId } from "@/shared/vials";

const PALETTE = ["#9a5cff", "#ff5fa8", "#58e1ff", "#7cff3a", "#ffd23a", "#ff8a3a", "#ff3a3a"];
const colorOf = (id: VialId) => PALETTE[VIAL_IDS.indexOf(id) % PALETTE.length];

/** Dr. Sketchy's back room: thirteen mystery bottles for Cafe Beans (fictional play currency only). The cards show a name, a price and a shrug: what each one does is a surprise. */
export default function VialShop({ live, beans, onClose, sfx }: { live: LiveStore; beans: number; onClose: () => void; sfx: (n: SfxName) => void }) {
  useEffect(() => { guides.request("vials"); }, []);
  const [msg, setMsg] = useState<{ text: string; kind: "good" | "bad" | "info" } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const buy = async (id: VialId) => {
    setBusy(true);
    const r = await live.actions.vialBuy(id);
    setBusy(false);
    if (!r.ok) { sfx("lose"); setMsg({ text: r.reason, kind: "info" }); return; }
    if (r.vial === "adrenaline" && r.outcome === "bad") { sfx("boom"); setMsg({ text: `Your wallet feels lighter... (-${r.lost.toLocaleString()})`, kind: "bad" }); }
    else if (r.vial === "adrenaline") { sfx("jackpot"); setMsg({ text: "Whoa. Everything feels lucky.", kind: "good" }); }
    else if (r.swing) { sfx(r.swing.won ? "jackpot" : "boom"); setMsg({ text: r.swing.won ? `Your pockets jingle! (+${r.swing.delta.toLocaleString()})` : `Your wallet feels lighter... (${r.swing.delta.toLocaleString()})`, kind: r.swing.won ? "good" : "bad" }); }
    else { sfx("bonus"); setMsg({ text: `${VIALS[r.vial].name}: glug glug. Uh oh.`, kind: "good" }); }
  };

  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-black/80 p-3" role="dialog" aria-modal="true" aria-label="Dr. Sketchy" onWheel={(e) => e.stopPropagation()} onTouchMove={(e) => e.stopPropagation()}>
      <div className="w-full max-w-2xl border-4 border-[#5a2a8a] bg-[#150b22] p-4 shadow-[0_0_40px_#b060ff66]">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-pixel text-xs text-[#d8b0ff] sm:text-sm">🧪 DR. SKETCHY <span className="text-latte">· the back room</span></h2>
          <div className="flex items-center gap-3">
            <span className="bg-espresso px-3 py-1 text-xl text-cream" aria-label="Cafe Beans balance">🫘 <b data-testid="beans">{beans}</b></span>
            <button className="px-btn secondary" onClick={onClose}>Leave (Esc)</button>
          </div>
        </div>
        <p className="mb-3 text-lg text-latte">&ldquo;Psst. Thirteen bottles, no labels worth reading. Pretend play-money only. No refunds. See what happens.&rdquo;</p>
        <div
          className="pr-1"
          style={{ maxHeight: "55vh", overflowY: "auto", overscrollBehavior: "contain", touchAction: "pan-y" }}
          onWheel={(e) => e.stopPropagation()} onTouchMove={(e) => e.stopPropagation()} onPointerMove={(e) => e.stopPropagation()}
          data-testid="vial-list" data-guide="vial-list"
        >
        <ul className="grid gap-2 sm:grid-cols-2" aria-label="Mystery bottles">
          {VIAL_IDS.map((id) => {
            const v = VIALS[id];
            return (
              <li key={id} className="flex gap-3 border-2 bg-black/40 p-3" style={{ borderColor: colorOf(id) }}>
                <div className="grid w-9 shrink-0 place-items-center text-4xl" style={{ filter: `drop-shadow(0 0 6px ${colorOf(id)})` }} aria-hidden>🧪</div>
                <div className="flex-1">
                  <div className="flex items-baseline justify-between gap-2"><b className="text-cream">{v.name}</b><span className="text-amber">{v.price} 🫘</span></div>
                  <p className="text-sm italic text-latte">{v.mystery}</p>
                  <button className="px-btn mt-1 !px-3 !py-0.5" disabled={busy || beans < v.price} onClick={() => void buy(id)}>Drink it</button>
                </div>
              </li>
            );
          })}
        </ul>
        </div>
        <p className={`mt-3 min-h-8 text-2xl ${msg?.kind === "bad" ? "animate-pulse font-bold text-ember" : msg?.kind === "good" ? "text-mint" : "text-latte"}`} role="alert">{msg?.text}</p>
        <p className="text-sm text-latte">Whatever happens wears off by itself. Cafe Beans are a fictional play currency: they can&apos;t be bought, cashed out or traded.</p>
      </div>
    </div>
  );
}
