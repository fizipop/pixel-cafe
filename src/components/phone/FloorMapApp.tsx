"use client";
import { useCallback, useEffect, useState } from "react";
import type { NetClient } from "@/net/client";
import { FLOORS_BOTTOM_UP, FLOOR_LABEL, FLOOR_NAMES, type Floor } from "@/shared/floors";
import type { FloorCount } from "@/shared/protocol";
import { FLOOR_BLURB, FLOOR_ICON, headcountLabel } from "@/lib/phoneApps";

/** The building directory: what each floor is, how many guests are on it (a number, never names or faces), and a one-tap warp. */
export default function FloorMapApp({ net, flash, onWarped }: { net: NetClient | null; flash: (t: string) => void; onWarped: () => void }) {
  const online = !!net && !net.closed;
  const [counts, setCounts] = useState<FloorCount[] | null>(null);
  const [here, setHere] = useState<Floor | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!net || net.closed) return;
    const r = await net.phoneCall<{ floors: FloorCount[]; here: Floor }>("phone:floors");
    if (r.ok) { setCounts(r.floors); setHere(r.here); }
  }, [net]);
  useEffect(() => { // fresh headcounts every few seconds while the map is open
    queueMicrotask(() => void load());
    const t = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(t);
  }, [load]);

  const warp = async (body: { floor?: Floor; room?: boolean }) => {
    if (!net || busy) return;
    setBusy(true);
    const r = await net.phoneCall("phone:warp", body);
    setBusy(false);
    if (!r.ok) { flash(r.reason); return; }
    onWarped();
  };
  if (!online) return <div className="grid h-full place-items-center bg-[#10202a] p-4 text-center text-latte">Floor Map needs the cafe server. Start it and rejoin.</div>;
  const countOf = (f: Floor) => counts?.find((c) => c.floor === f)?.count;
  return (
    <div className="flex h-full flex-col bg-[#10202a] text-cream" data-testid="floormap-app">
      <div className="border-b-2 border-[#05030c] px-3 py-2"><span className="font-pixel text-xs text-[#58e1ff]">Floor Map</span><p className="text-sm text-latte">Tap a floor to warp there. Headcounts are anonymous.</p></div>
      <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain" data-testid="floormap-list">
        {[...FLOORS_BOTTOM_UP].reverse().map((f) => {
          const n = countOf(f), mine = here === f;
          return (
            <li key={f} className="border-b border-[#1c3342]">
              <button className="flex w-full items-center gap-3 px-3 py-2 text-left disabled:opacity-60" disabled={busy || mine} onClick={() => void warp({ floor: f })} aria-label={`${FLOOR_NAMES[f]}. ${mine ? "You are here." : n === undefined ? "" : headcountLabel(n) + "."} Warp.`} data-testid={`warp-${f}`}>
                <span className="grid h-9 w-9 shrink-0 place-items-center border-2 border-[#05030c] bg-[#1c3342] font-pixel text-sm text-amber" aria-hidden>{FLOOR_LABEL[f]}</span>
                <span className="min-w-0 flex-1 leading-tight"><span className="block text-lg">{FLOOR_ICON[f]} {FLOOR_NAMES[f].replace(/^Floor \d · /, "")}</span><span className="block text-sm text-latte">{FLOOR_BLURB[f].replace(/^[^:]+: /, "")}</span></span>
                <span className={`shrink-0 text-right text-sm ${mine ? "text-amber" : n ? "text-[#58e18a]" : "text-latte"}`} data-testid={`count-${f}`}>{mine ? "You are here" : n === undefined ? "…" : headcountLabel(n)}</span>
              </button>
            </li>
          );
        })}
        <li>
          <button className="flex w-full items-center gap-3 px-3 py-2 text-left disabled:opacity-60" disabled={busy || here === 6} onClick={() => void warp({ room: true })} data-testid="warp-room" aria-label="My Room. Warp.">
            <span className="grid h-9 w-9 shrink-0 place-items-center border-2 border-[#05030c] bg-[#3a2d4d] text-lg" aria-hidden>🏠</span>
            <span className="min-w-0 flex-1 leading-tight"><span className="block text-lg">My Room</span><span className="block text-sm text-latte">{FLOOR_BLURB[6]} Decorate it and invite friends.</span></span>
            <span className="shrink-0 text-sm text-latte">{here === 6 ? "You are here" : "Private"}</span>
          </button>
        </li>
      </ul>
    </div>
  );
}
