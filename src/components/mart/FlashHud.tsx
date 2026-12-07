"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { LiveStore } from "@/net/live";
import { VENUES, VENUE_LABEL, type Venue } from "@/shared/flash";

const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;

/** Banners for the room-wide events (bean rain countdown, Happy Hour) and the crown holder. */
export function FlashBanners({ live, floor }: { live: LiveStore; floor: number }) {
  useSyncExternalStore(live.subscribe, live.getVersion, () => 0);
  const [now, setNow] = useState(0);
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 250); queueMicrotask(() => setNow(Date.now())); return () => window.clearInterval(t); }, []);
  const rain = live.rain, happy = live.happy, king = live.king;
  const rainLeft = rain ? Math.max(0, rain.at - now) : 0;
  return (
    <div className="pointer-events-none absolute left-1/2 top-[6rem] z-10 flex w-[min(52rem,calc(100vw-34rem))] min-w-[18rem] -translate-x-1/2 flex-col items-center gap-1 text-center" aria-live="polite">
      {rain && now > 0 && (
        <div className="border-4 border-amber bg-espresso/90 px-4 py-1 text-xl text-cream shadow-[0_0_24px_#f2c36b88]">
          {rain.phase === "countdown" ? <>🌧 GOLDEN BEAN RAIN in <b className="text-amber">{Math.ceil(rainLeft / 1000)}</b>… get to Floor 1!</>
            : <>✨ <b className="text-amber">GOLDEN BEAN RAIN!</b> {floor === 1 ? "Grab the beans!" : "Take the elevator to Floor 1!"} · {rain.beans.length} left · {Math.ceil(rainLeft / 1000)}s</>}
        </div>
      )}
      {happy && now > 0 && now < happy.until && (
        <div className="border-4 border-[#ff5fa8] bg-espresso/90 px-4 py-1 text-xl text-cream shadow-[0_0_24px_#ff5fa888]">
          ⭐ <b className="text-[#ff9bd0]">HAPPY HOUR</b> at {VENUE_LABEL[happy.venue]}: your profit there pays double · {mmss(happy.until - now)} left
        </div>
      )}
      {king && (
        <div className="bg-espresso/80 px-3 py-0.5 text-lg text-[#ffe9a0]" aria-label="King of the Cafe">👑 King of the Cafe: <b>{king.name}</b> <span className="text-latte">(+{king.gain} beans this session)</span></div>
      )}
    </div>
  );
}

/** A small test / host panel: start a Golden Bean Rain or a Happy Hour right now (works with friends in the room, or solo). */
export function EventsButton({ live, flash }: { live: LiveStore; flash: (t: string) => void }) {
  const [open, setOpen] = useState(false);
  const go = async (kind: "rain" | "happy", venue?: Venue) => {
    const r = await live.actions.trigger(kind, venue);
    flash(r.ok ? (kind === "rain" ? "Golden Bean Rain starting…" : `Happy Hour at ${VENUE_LABEL[venue!]}!`) : r.reason);
    if (r.ok) setOpen(false);
  };
  return (
    <div className="absolute bottom-14 right-3 z-10 flex flex-col items-end gap-1">
      {open && (
        <div className="px-panel flex flex-col gap-1 p-2" role="menu" aria-label="Flash events">
          <button className="px-btn !py-1" role="menuitem" onClick={() => void go("rain")}>🌧 Golden Bean Rain</button>
          {VENUES.map((v) => <button key={v} className="px-btn secondary !py-1" role="menuitem" onClick={() => void go("happy", v)}>⭐ Happy Hour: {VENUE_LABEL[v]}</button>)}
          <p className="max-w-56 text-sm text-latte">Test buttons: events also start by themselves (bean rain every 10-12 min).</p>
        </div>
      )}
      <button className="px-btn secondary !py-1" aria-expanded={open} onClick={() => setOpen((o) => !o)}>🎉 Events</button>
    </div>
  );
}
