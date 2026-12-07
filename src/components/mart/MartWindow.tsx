"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { LiveStore } from "@/net/live";
import type { SfxName } from "@/lib/sfx";
import { ITEMS_BY_AISLE, MART, STACK_MAX, type Aisle, type MartItem, type ScratchCard } from "@/shared/mart";
import { MartIcon } from "./icons";
import Catalog from "../home/Catalog";
import type { HomeStore } from "@/net/home";
import { consumeItem } from "./consumeItem";

type Tab = Aisle | "pack";
const TABS: { id: Tab; label: string }[] = [
  { id: "cooler", label: "🥤 Drinks" }, { id: "rack", label: "🍪 Snacks" }, { id: "slushie", label: "🧊 Slushie" }, { id: "register", label: "🧾 Register" }, { id: "home", label: "🏠 Home & Electronics" }, { id: "pack", label: "🎒 Backpack" },
];

/** The Pixel Mart window: the cooler, the snack rack, the slushie machine, the register counter and your backpack. Cafe Beans only. */
export default function MartWindow({ live, home, beans, aisle, onClose, sfx, onScratch }: {
  live: LiveStore; home: HomeStore | null; beans: number; aisle: Aisle; onClose: () => void; sfx: (n: SfxName) => void; onScratch: (c: ScratchCard) => void;
}) {
  useSyncExternalStore(live.subscribe, live.getVersion, () => 0);
  const [tab, setTab] = useState<Tab>(aisle);
  const [msg, setMsg] = useState<{ text: string; good: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  // Scrolling the item list must never reach the map behind it (which zooms on wheel / pinch): stop wheel and touch moves at the window.
  useEffect(() => {
    const el = rootRef.current; if (!el) return;
    const stop = (e: Event) => e.stopPropagation();
    el.addEventListener("wheel", stop, { passive: true }); el.addEventListener("touchmove", stop, { passive: true });
    return () => { el.removeEventListener("wheel", stop); el.removeEventListener("touchmove", stop); };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const buy = async (item: MartItem, n: number) => {
    setBusy(true);
    const r = await live.actions.buy(item, n);
    setBusy(false);
    if (r.ok) { sfx("register"); setMsg({ text: `Bought ${n}× ${MART[item].name} for ${r.cost} beans.`, good: true }); }
    else { sfx("lose"); setMsg({ text: r.reason, good: false }); }
  };
  const use = async (item: MartItem) => {
    setBusy(true);
    await consumeItem(live, item, { sfx, toast: (t) => setMsg({ text: t, good: true }), scratch: onScratch });
    setBusy(false);
  };

  const items = tab === "home" ? [] : tab === "pack" ? (Object.keys(live.inv) as MartItem[]).filter((i) => (live.inv[i] ?? 0) > 0) : ITEMS_BY_AISLE(tab);
  return (
    <div ref={rootRef} className="fixed inset-0 z-30 grid place-items-center bg-black/65 p-3" role="dialog" aria-modal="true" aria-label="Pixel Mart">
      <div className="px-panel flex max-h-[94vh] w-full max-w-3xl flex-col p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-pixel text-xs text-[#7fe0a9] sm:text-sm">YES FRILLS &amp; BEYOND <span className="text-latte">· open 24 hours</span></h2>
          <div className="flex items-center gap-3">
            <span className="bg-espresso px-3 py-1 text-xl text-cream" aria-label="Cafe Beans balance">🫘 <b data-testid="beans">{beans}</b></span>
            <button className="px-btn secondary" onClick={onClose}>Close (Esc)</button>
          </div>
        </div>
        <div className="mb-3 flex flex-wrap gap-1" role="tablist">
          {TABS.map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} className={`px-btn !px-3 !py-1 ${tab === t.id ? "active" : "secondary"}`} onClick={() => { setTab(t.id); setMsg(null); }}>{t.label}</button>)}
        </div>
        {tab === "home" ? (home ? <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1"><Catalog home={home} beans={beans} sfx={sfx} /></div> : <p className="text-latte">The home catalogue needs the cafe server (npm run dev:all): your private room lives there.</p>) : (
        <ul className="grid min-h-0 flex-1 gap-2 overflow-y-auto overscroll-contain pr-1 sm:grid-cols-2" style={{ overflowY: "auto" }} aria-label="Items">
          {items.length === 0 && <li className="text-latte">Your backpack is empty. Buy something!</li>}
          {items.map((item) => {
            const def = MART[item], have = live.inv[item] ?? 0;
            return (
              <li key={item} className="flex gap-3 bg-espresso/70 p-3">
                <div className="grid w-12 shrink-0 place-items-center"><MartIcon item={item} size={40} /></div>
                <div className="flex-1">
                  <div className="flex items-baseline justify-between gap-2"><b className="text-cream">{def.name}</b><span className="text-amber">{def.price} 🫘</span></div>
                  <p className="text-sm text-latte">{def.blurb}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    {tab !== "pack" && <>
                      <button className="px-btn !px-3 !py-0.5" disabled={busy || beans < def.price || have >= STACK_MAX} onClick={() => void buy(item, 1)}>Buy</button>
                      <button className="px-btn secondary !px-3 !py-0.5" disabled={busy || beans < def.price * 3 || have + 3 > STACK_MAX} onClick={() => void buy(item, 3)}>Buy 3</button>
                    </>}
                    {have > 0 && <button className="px-btn secondary !px-3 !py-0.5" disabled={busy} onClick={() => void use(item)}>{def.use === "scratch" ? "Scratch" : def.use === "bag" ? "Open" : "Use"}</button>}
                    <span className="text-sm text-latte">in pack: <b className="text-cream">{have}</b>/{STACK_MAX}</span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>)}
        <p className="mt-2 min-h-7 text-xl" role="status">{msg && <span className={msg.good ? "text-mint" : "text-ember"}>{msg.text}</span>}</p>
        <p className="mt-1 text-sm text-latte">Cafe Beans are a fictional play currency: they can&apos;t be bought, cashed out or traded for anything. Snacks give short-lived trails and a little speed. They are never clothes or cosmetics. Scratch tickets are played at the register. Home decor is for your own private room.</p>
      </div>
    </div>
  );
}
