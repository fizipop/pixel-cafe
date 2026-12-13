"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { NetClient } from "@/net/client";
import { hasNewPosts } from "@/lib/pixelgramMedia";
import { type PhoneApp } from "@/lib/phoneApps";
import Pixelgram from "./Pixelgram";
import GoogleApp from "./GoogleApp";
import StonksApp from "./StonksApp";
import FloorMapApp from "./FloorMapApp";
import PixelGamesApp from "./PixelGamesApp";
import { FloorMapIcon, GoogleIcon, PixelGamesIcon, StonksIcon } from "./PhoneIcons";

const SEEN_KEY = "pixelcafe.pg.lastOpen.v1";
const noopSub = () => () => {};
const readSeen = () => { try { return Number(localStorage.getItem(SEEN_KEY)) || 0; } catch { return 0; } };

/** The phone's "new posts" badge: something went up since the app was last open. Used by the HUD button too. */
export function usePixelgramBadge(net: NetClient | null): boolean {
  const newest = useSyncExternalStore(net ? net.subscribe : noopSub, () => (net && !net.closed ? net.pgNewest : 0), () => 0);
  const seen = useSyncExternalStore((fn) => { window.addEventListener("pixelcafe:pg-seen", fn); return () => window.removeEventListener("pixelcafe:pg-seen", fn); }, readSeen, () => 0);
  return hasNewPosts(newest, seen);
}
const markOpened = (net: NetClient | null) => {
  try { localStorage.setItem(SEEN_KEY, String(Math.max(net?.pgNewest ?? 0, readSeen()))); } catch { /* ignore */ }
  window.dispatchEvent(new Event("pixelcafe:pg-seen"));
};

/**
 * The handheld Pocket Phone: a home screen with a clock and five apps (Pixelgram, Google, Stonks, Floor Map, Pixel Games). It sits at the right on wide screens and fills the width
 * of a phone-sized window, below the audio bar at the top. P, Esc or the Home / Close buttons work it (the game wires the P key).
 */
export default function PocketPhone({ net, floor, snapshot, flash, onClose }: { net: NetClient | null; floor: number; snapshot: () => Promise<HTMLCanvasElement | null>; flash: (t: string) => void; onClose: () => void }) {
  const [app, setApp] = useState<PhoneApp>("home");
  const [time, setTime] = useState(() => new Date());
  const badge = usePixelgramBadge(net);
  const back = useRef<(() => boolean) | null>(null);
  const registerBack = useCallback((fn: (() => boolean) | null) => { back.current = fn; }, []);

  useEffect(() => { const t = window.setInterval(() => setTime(new Date()), 15_000); return () => window.clearInterval(t); }, []);
  useEffect(() => { // Esc: close a story or the composer, then go home, then put the phone away
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault(); e.stopPropagation();
      if (app === "home") onClose(); else if (!(app === "pixelgram" && back.current?.())) setApp("home");
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [app, onClose]);
  useEffect(() => { if (app === "pixelgram") markOpened(net); }, [app, net]);
  useEffect(() => () => markOpened(net), [net]); // leaving the app (or the phone) counts as having seen everything so far

  const warp = async () => { // the Stonks shortcut: straight to the exchange floor (the same fast warp the Floor Map uses)
    if (!net || net.closed) return;
    const r = await net.phoneCall("phone:warp", { floor: 7 });
    if (r.ok) onClose(); else flash(r.reason);
  };

  const hh = time.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return (
    <div className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 top-[calc(6.5rem+env(safe-area-inset-top))] z-50 flex w-[min(21rem,calc(100vw-1rem-env(safe-area-inset-left)-env(safe-area-inset-right)))] max-h-[46rem] -translate-x-1/2 [@media(max-height:480px)]:top-[calc(3.25rem+env(safe-area-inset-top))] flex-col border-4 border-[#05030c] bg-[#05030c] shadow-[0_0_0_2px_#3a2d4d,6px_6px_0_#000a] sm:left-auto sm:right-[max(0.75rem,env(safe-area-inset-right))] sm:translate-x-0" role="dialog" aria-label="Pocket Phone" data-testid="pocket-phone">
      <div className="flex items-center justify-between bg-[#05030c] px-3 py-1 text-sm text-cream" aria-hidden>
        <span>{hh}</span><span className="h-2 w-10 rounded-sm bg-[#1a1426]" /><span>▂▄▆ 🔋</span>
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden bg-[#120c1f]">
        {app === "home" ? (
          <div className="flex h-full flex-col bg-gradient-to-b from-[#2a2150] via-[#3b2a63] to-[#5a3a6a] p-4 text-cream" data-testid="phone-home">
            <div className="mt-6 text-center"><div className="font-pixel text-2xl">{hh}</div><div className="mt-1 text-lg text-latte">{time.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" })}</div></div>
            <div className="mt-10 grid grid-cols-4 gap-3">
              <button className="relative flex flex-col items-center gap-1" onClick={() => setApp("pixelgram")} aria-label={badge ? "Pixelgram, new posts" : "Pixelgram"} data-testid="app-pixelgram">
                <span className="grid h-14 w-14 place-items-center border-2 border-[#05030c] bg-gradient-to-tr from-[#f2c36b] via-[#d9304a] to-[#c07aff] text-3xl shadow-[3px_3px_0_#05030c]" aria-hidden>📷</span>
                <span className="text-sm">Pixelgram</span>
                {badge && <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full border-2 border-[#05030c] bg-[#d9304a] px-1 text-xs text-white" data-testid="pg-badge">new</span>}
              </button>
              <button className="flex flex-col items-center gap-1" onClick={() => setApp("google")} aria-label="Google" data-testid="app-google"><GoogleIcon /><span className="text-sm">Google</span></button>
              <button className="flex flex-col items-center gap-1" onClick={() => setApp("stonks")} aria-label="Stonks" data-testid="app-stonks"><StonksIcon /><span className="text-sm">Stonks</span></button>
              <button className="flex flex-col items-center gap-1" onClick={() => setApp("floors")} aria-label="Floor Map" data-testid="app-floors"><FloorMapIcon /><span className="text-sm">Floor Map</span></button>
              <button className="flex flex-col items-center gap-1" onClick={() => setApp("pixelgames")} aria-label="Pixel Games" data-testid="app-pixelgames"><PixelGamesIcon /><span className="text-sm">Games</span></button>
            </div>
            <p className="mt-auto text-center text-sm text-latte">Press P to put the phone away.</p>
          </div>
        ) : app === "pixelgram" ? <Pixelgram net={net} snapshot={snapshot} flash={flash} registerBack={registerBack} />
          : app === "google" ? <GoogleApp />
          : app === "stonks" ? <StonksApp net={net} floor={floor} flash={flash} onWarp={() => void warp()} />
          : app === "pixelgames" ? <PixelGamesApp net={net} flash={flash} />
          : <FloorMapApp net={net} flash={flash} onWarped={onClose} />}
      </div>
      <div className="flex items-center justify-around bg-[#05030c] py-1">
        <button className="px-btn secondary !px-4 !py-0.5" onClick={() => setApp("home")} aria-label="Home" data-testid="phone-home-btn">⌂ Home</button>
        <button className="px-btn secondary !px-4 !py-0.5" onClick={onClose} aria-label="Close phone" data-testid="phone-close">✕ Close</button>
      </div>
    </div>
  );
}
