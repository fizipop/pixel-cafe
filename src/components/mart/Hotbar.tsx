"use client";
import { useEffect, useSyncExternalStore } from "react";
import type { LiveStore } from "@/net/live";
import type { SfxName } from "@/lib/sfx";
import { MART, hotbar, type ScratchCard } from "@/shared/mart";
import { MartIcon } from "./icons";
import { consumeItem } from "./consumeItem";

const KEYS = ["5", "6", "7", "8", "9"];

/** The compact backpack / hotbar: what you carry, one tap (or keys 5-9) to use it. Hidden when the pack is empty. */
export default function Hotbar({ live, enabled, sfx, toast, onScratch }: { live: LiveStore; enabled: boolean; sfx: (n: SfxName) => void; toast: (t: string) => void; onScratch: (c: ScratchCard) => void }) {
  useSyncExternalStore(live.subscribe, live.getVersion, () => 0);
  const bar = hotbar(live.inv);
  const run = (i: number) => { const s = bar[i]; if (s) void consumeItem(live, s.item, { sfx, toast, scratch: onScratch }); };
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      const i = KEYS.indexOf(e.key);
      if (i >= 0) run(i);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  if (!bar.length) return null;
  return (
    <div className="absolute bottom-14 left-3 z-10 flex max-w-[60vw] flex-wrap gap-1 bg-espresso/80 p-1" role="toolbar" aria-label="Backpack">
      {bar.map((s, i) => (
        <button key={s.item} className="relative grid h-14 w-12 place-items-center border-2 border-bark bg-black/40 hover:border-amber disabled:opacity-50" disabled={!enabled}
          onClick={() => run(i)} title={`${MART[s.item].name}${i < KEYS.length ? ` (press ${KEYS[i]})` : ""}`} aria-label={`Use ${MART[s.item].name} (${s.n} left)`}>
          <MartIcon item={s.item} size={26} />
          <span className="absolute bottom-0 right-0.5 text-sm text-cream">{s.n}</span>
          {i < KEYS.length && <span className="absolute left-0.5 top-0 text-[0.65rem] text-amber">{KEYS[i]}</span>}
        </button>
      ))}
    </div>
  );
}
