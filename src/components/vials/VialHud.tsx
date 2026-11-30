"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { LiveStore } from "@/net/live";
import { CLEARABLE, FX_LABEL, GOOFY, MIRAGE_BEANS, type VialFxKind } from "@/shared/vials";
import type { SfxName } from "@/lib/sfx";

const WORE_OFF: Record<VialFxKind, string> = {
  mirage: "HALLUCINATION WORE OFF", dizzy: "The room stopped melting.", pixel: "The neon faded.", double: "The lucky feeling wore off.", kaleido: "The colours calmed down.", tilt: "The world stopped tilting.",
  muffle: "Your ears popped.", invert: "Up is up again.", jitter: "The zoomies are over.", slowmo: "Back to normal speed.", giant: "You are your normal size.", tiny: "You are your normal size.", emotes: "You feel normal. Mostly.",
};
const ICON: Record<VialFxKind, string> = { dizzy: "🌀", mirage: "💸", pixel: "👾", double: "✖2", kaleido: "🌈", tilt: "🙃", muffle: "🔇", invert: "↔", jitter: "⚡", slowmo: "🐌", giant: "🔺", tiny: "🔹", emotes: "🤪" };

/** Is any of these effects running? (Re-renders when a vial starts or ends; the effect list itself is read from the store.) */
export function useVials(live: LiveStore | null) {
  useSyncExternalStore(live ? live.subscribe : (() => () => {}), live ? live.getVersion : () => 0, () => 0);
  const has = (k: VialFxKind) => !!live?.hasVial(k);
  return { dizzy: has("dizzy"), mirage: has("mirage"), pixel: has("pixel"), double: has("double"), kaleido: has("kaleido"), tilt: has("tilt"), muffle: has("muffle"), invert: has("invert"), jitter: has("jitter"), slowmo: has("slowmo"), giant: has("giant"), tiny: has("tiny"), emotes: has("emotes") };
}

/** The countdown badges: one pill per running vial with the seconds left, plus Clear for the visual ones. Also the "wore off" toasts. */
export function VialBadges({ live, flash, sfx }: { live: LiveStore; flash: (t: string, ms?: number) => void; sfx?: (n: SfxName) => void }) {
  useSyncExternalStore(live.subscribe, live.getVersion, () => 0);
  const [now, setNow] = useState(0);
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 250); queueMicrotask(() => setNow(Date.now())); return () => window.clearInterval(t); }, []);
  useEffect(() => live.on("vial:end", ({ k }) => flash(WORE_OFF[k], 4500)), [live, flash]);
  const goofy = live.hasVial("emotes");
  useEffect(() => { // the "goofy" effect: a random silly popup and sound every few seconds
    if (!goofy) return;
    let timer = 0;
    const next = () => { timer = window.setTimeout(() => { const g = GOOFY[Math.floor(Math.random() * GOOFY.length)]; flash(g.text, 1800); sfx?.(g.sfx); next(); }, 2500 + Math.random() * 3500); };
    next();
    return () => window.clearTimeout(timer);
  }, [goofy, flash, sfx]);
  const list = live.vialList();
  if (!list.length || now === 0) return null;
  return (
    <div className="absolute right-3 top-14 z-20 flex flex-col items-end gap-1" role="status" aria-label="Active vial effects" data-testid="vial-badges">
      {list.map(({ k, until }) => (
        <div key={k} className="flex items-center gap-2 border-2 border-[#b060ff] bg-espresso/90 px-2 py-0.5 text-cream shadow-[0_0_14px_#b060ff88]">
          <span aria-hidden>{ICON[k]}</span><b>{FX_LABEL[k]}</b>
          <span className="font-pixel text-[0.6rem] text-amber" aria-label="seconds left">{Math.max(0, Math.ceil((until - now) / 1000))}s</span>
          {CLEARABLE.includes(k) && <button className="px-btn secondary !px-2 !py-0 !text-base" onClick={() => void live.actions.vialClear()}>Clear</button>}
        </div>
      ))}
    </div>
  );
}

const FAKE = ["JACKPOT! +999,999,999", "BIG WIN!! ×5,000", "💰 7️⃣7️⃣7️⃣ 💰", "LOTTERY WINNER! 🫘🫘🫘", "MEGA JACKPOT!!!", "YOU WIN 999,999,999 🫘", "✨ INCREDIBLE ✨"];

/** The Billionaire Mirage: floating fake jackpot popups, fake win banners and rainbow sparkles. None of it is real. */
export function Hallucination() {
  const [items, setItems] = useState<{ id: number; text: string; x: number; big: boolean }[]>([]);
  useEffect(() => {
    let n = 0;
    const t = window.setInterval(() => {
      const id = ++n;
      setItems((cur) => [...cur.slice(-7), { id, text: FAKE[Math.floor(Math.random() * FAKE.length)], x: 6 + Math.random() * 78, big: Math.random() < 0.35 }]);
      window.setTimeout(() => setItems((cur) => cur.filter((i) => i.id !== id)), 2700);
    }, 750);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden" aria-hidden data-testid="hallucination">
      <div className="absolute inset-x-0 top-24 text-center"><span className="vial-rainbow font-pixel text-sm sm:text-lg">★ BILLIONAIRE ★</span></div>
      {items.map((i) => (
        <div key={i.id} className={`vial-float absolute bottom-16 whitespace-nowrap font-pixel ${i.big ? "vial-rainbow text-lg sm:text-2xl" : "text-xs text-amber sm:text-sm"}`} style={{ left: `${i.x}%`, textShadow: "0 0 8px #000" }}>{i.text}</div>
      ))}
      {Array.from({ length: 14 }, (_, k) => <span key={k} className="vial-float absolute text-2xl" style={{ left: `${(k * 7 + 3) % 96}%`, bottom: `${10 + ((k * 13) % 60)}%`, animationDelay: `${(k % 7) * 0.35}s`, animationIterationCount: "infinite" }}>✨</span>)}
    </div>
  );
}
export { MIRAGE_BEANS };
