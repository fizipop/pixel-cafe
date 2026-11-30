"use client";
import { useEffect, useRef, useState } from "react";
import type { NetClient } from "@/net/client";
import type { SfxName } from "@/lib/sfx";
import { exchangeFeed } from "@/net/exchangeFeed";
import { clockLabel } from "@/shared/exchange";
import { TIPS, TIPSTER_GREET, TIPSTER_LINES, TIP_MAX_PENDING, type TipDef, type TipMine, type TipPending, type TipStats } from "@/shared/tipster";
import { useExchange } from "./NewsWire";

// Honest Eddie's alcove: pay Cafe Beans for a "guaranteed insider leak". Almost every leak is bait for bag-holders (insider selling,
// dilution, a liquidity sweep, a rug pull or nothing at all) and once in a while he is accidentally right and the ticker goes ballistic.
// The server rolls everything; this window only shows the tiers, his patter and the Burn Count / Lucky Hits tallies.
// Cafe Beans are a fictional play currency: never bought with real money, cashed out or traded.
type Bought = { whisper: string; sym: string; fireAt: number; tier: string; price: number; beans: number; mine: TipMine; tip: TipStats; tips: TipPending[] };

export default function TipsterShop({ net, onClose, sfx, flash }: { net: NetClient; onClose: () => void; sfx: (n: SfxName) => void; flash: (t: string, ms?: number) => void }) {
  const f = useExchange();
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState(() => TIPSTER_GREET[Math.floor(Math.random() * TIPSTER_GREET.length)]);
  const chatter = useRef(0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const buy = async (t: TipDef) => {
    if (busy) return;
    setBusy(true);
    const r = await net.ex<Bought>("ex:tip", { tier: t.id });
    setBusy(false);
    if (!r.ok) { setLine(r.reason); sfx("lose"); return; }
    exchangeFeed.applyTip(r);
    setLine(r.whisper);
    sfx("register");
    flash(`🕶️ Leak bought: $${r.sym}. "Buyout" due at ${clockLabel(r.fireAt)}. No refunds.`, 5000);
  };
  const talk = () => { chatter.current = (chatter.current + 1) % TIPSTER_LINES.length; setLine(TIPSTER_LINES[chatter.current]); sfx("click"); };
  const left = (fireAt: number) => Math.max(0, fireAt - f.nowGm());
  const total = f.tip.burns + f.tip.hits;
  const burnRate = total ? Math.round((f.tip.burns / total) * 100) : 0;
  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-black/70 p-2" role="dialog" aria-modal="true" aria-label="The Leaked Tipster" data-testid="tipster">
      <div className="px-panel flex max-h-[96vh] w-[min(46rem,98vw)] flex-col gap-3 overflow-y-auto p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-pixel text-xs text-amber">🕶️ HONEST EDDIE · LEAKED TIPSTER</h2>
          <button className="px-btn secondary !py-1" onClick={onClose}>Close (Esc)</button>
        </div>
        <p className="border-l-4 border-amber bg-espresso/70 px-3 py-2 text-xl leading-snug text-cream" data-testid="tipster-line">&ldquo;{line}&rdquo;</p>
        <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4" data-testid="tipster-stats">
          <div className="bg-espresso/70 p-2"><div className="text-sm text-latte">Tipster Burn Count</div><div className="font-pixel text-sm text-[#ff6a6a]" data-testid="burns">{f.tip.burns}</div></div>
          <div className="bg-espresso/70 p-2"><div className="text-sm text-latte">Lucky Hits</div><div className="font-pixel text-sm text-mint" data-testid="hits">{f.tip.hits}</div></div>
          <div className="bg-espresso/70 p-2"><div className="text-sm text-latte">Your burns / hits</div><div className="font-pixel text-sm text-cream">{f.mine.burns} / {f.mine.hits}</div></div>
          <div className="bg-espresso/70 p-2"><div className="text-sm text-latte">You&apos;ve spent</div><div className="font-pixel text-sm text-cream">{f.mine.spent.toLocaleString("en-US")}</div></div>
        </div>
        <ul className="flex flex-col gap-2">
          {TIPS.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-3 bg-espresso/70 px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="font-pixel text-xs text-cream">{t.name}</div>
                <div className="text-lg text-latte">{t.pitch}</div>
              </div>
              <button className="px-btn !px-4" disabled={busy || f.beans < t.price || f.tips.length >= TIP_MAX_PENDING} onClick={() => buy(t)} data-testid={`tip-${t.id}`}>
                {t.price.toLocaleString("en-US")} 🫘
              </button>
            </li>
          ))}
        </ul>
        {f.tips.length > 0 && (
          <div className="bg-espresso/70 px-3 py-2" data-testid="tipster-pending">
            <div className="text-sm text-latte">Cooking right now (&ldquo;buyout in thirty seconds&rdquo;):</div>
            <ul className="mt-1 flex flex-wrap gap-2">
              {f.tips.map((p) => <li key={p.id} className="bg-black/40 px-2 py-1 text-lg text-cream">${p.sym} <span className="text-latte">· {left(p.fireAt)}s</span></li>)}
            </ul>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button className="px-btn secondary !py-1" onClick={talk}>Ask him something</button>
          <span className="text-sm text-latte">{burnRate}% of leaks have burned someone. Not financial advice. Not even advice.</span>
        </div>
        <p className="text-sm text-latte">Play money only: Cafe Beans can&apos;t be bought with real money, cashed out or traded. No refunds.</p>
      </div>
    </div>
  );
}
