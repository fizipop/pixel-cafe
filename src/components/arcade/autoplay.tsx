"use client";
// Shared auto-play UI for Pixel Slots, Huff & Xtra Puff, Plinko and the Big Prize Wheel: the Auto panel (counts + Turbo),
// the compact HUD pill (remaining, net, Stop) and the hook that owns the run, the AFK badge and the announcer throttle.
// The rules live in src/shared/autoplay.ts (unit-tested); every payout is still settled by the server.
import { useCallback, useEffect, useRef, useState } from "react";
import type { NetClient } from "@/net/client";
import type { AnnounceLine } from "@/lib/announcer";
import { AutoRun, STOP_TEXT, allowAnnounce, type AutoStopReason, type RoundSummary } from "@/shared/autoplay";

export type AutoView = { active: boolean; remaining: number; net: number; done: number; reason: AutoStopReason | null };
const IDLE: AutoView = { active: false, remaining: 0, net: 0, done: 0, reason: null };

/** Owns one auto-play run for a game window. Closing the window (unmount) stops it and clears the AFK badge. */
export function useAutoPlay(net: NetClient, announce: (l: AnnounceLine) => void) {
  const run = useRef<AutoRun | null>(null);
  const [view, setView] = useState<AutoView>(IDLE);
  const [turbo, setTurbo] = useState(false);
  const turboRef = useRef(false);
  useEffect(() => { turboRef.current = turbo; }, [turbo]);

  const sync = useCallback(() => {
    const r = run.current;
    setView(r ? { active: r.active, remaining: r.remaining, net: r.net, done: r.done, reason: r.reason } : IDLE);
  }, []);

  /** The announcer for this window: during auto-play only jackpots, big wins and bonus rounds get a voice line. */
  const say = useCallback((line: AnnounceLine) => { if (allowAnnounce(line, !!run.current?.active)) announce(line); }, [announce]);

  const start = useCallback((total: number) => {
    run.current = new AutoRun(total);
    net.sendAfk(true);
    sync();
    return run.current;
  }, [net, sync]);

  /** Record a finished round; returns the reason to stop (and stops), or null to keep going. */
  const record = useCallback((s: RoundSummary, balanceAfter: number, nextStake: number) => {
    const r = run.current;
    if (!r) return "manual" as const;
    const why = r.record(s, balanceAfter, nextStake);
    if (why) net.sendAfk(false);
    sync();
    return why;
  }, [net, sync]);

  const stop = useCallback((why: AutoStopReason = "manual") => {
    const r = run.current;
    if (!r?.active) return;
    r.stop(why);
    net.sendAfk(false);
    sync();
  }, [net, sync]);

  useEffect(() => () => { run.current?.stop(); net.sendAfk(false); }, [net]);

  return {
    view, turbo, turboRef, setTurbo, start, record, stop, say,
    /** Live check for async loops: true while the run is still going. */
    isActive: () => !!run.current?.active,
    runNet: () => run.current?.net ?? 0,
  };
}
export type AutoPlay = ReturnType<typeof useAutoPlay>;

/** Resolves after `ms` (a loop helper that gives up early if the window closed). */
export const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/** The compact Auto-Play HUD pill: what's left, the running net, and an instant Stop. */
export function AutoHud({ auto, label = "AUTO" }: { auto: AutoPlay; label?: string }) {
  const v = auto.view;
  if (!v.active) return null;
  return (
    <div className="mx-auto mb-2 flex w-fit items-center gap-3 rounded-full border-2 border-amber bg-black/70 px-3 py-1 text-cream" role="status" aria-label="Auto-play status" data-testid="auto-hud">
      <span className="animate-pulse font-pixel text-[0.55rem] text-amber">{label}</span>
      <span>{v.remaining === Infinity ? "∞ left" : `${v.remaining} left`}</span>
      <span className={v.net >= 0 ? "text-mint" : "text-ember"} aria-label="Net Cafe Beans">{v.net >= 0 ? "+" : ""}{v.net} 🫘</span>
      <button className="px-btn !px-3 !py-0.5 !text-base" onClick={() => auto.stop("manual")} data-testid="auto-stop">■ Stop</button>
    </div>
  );
}

/** The Auto panel: pick how many rounds to auto-play (0 = until stopped) and toggle Turbo. */
export function AutoPanel({
  auto, counts, onStart, disabled, unit = "spins", turboLabel = true,
}: { auto: AutoPlay; counts: readonly number[]; onStart: (n: number) => void; disabled?: boolean; unit?: string; turboLabel?: boolean }) {
  const v = auto.view;
  return (
    <div className="flex flex-wrap items-center gap-2 bg-espresso/60 p-2" role="group" aria-label="Auto-play">
      <span className="text-latte">Auto {unit}:</span>
      {counts.map((n) => (
        <button key={n} className="px-btn secondary !px-2 !py-1" disabled={disabled || v.active} onClick={() => onStart(n)} aria-label={n === 0 ? "Auto until stopped" : `Auto ${n} ${unit}`}>
          {n === 0 ? "∞" : n}
        </button>
      ))}
      {v.active && <button className="px-btn !px-3 !py-1" onClick={() => auto.stop("manual")}>■ Stop</button>}
      {turboLabel && (
        <button className={`px-btn !px-3 !py-1 ${auto.turbo ? "active" : "secondary"}`} aria-pressed={auto.turbo} onClick={() => auto.setTurbo(!auto.turbo)}>⚡ Turbo</button>
      )}
      {!v.active && v.reason && v.done > 0 && (
        <span className="basis-full text-sm text-latte" role="status">{STOP_TEXT[v.reason]} {v.done} played, net {v.net >= 0 ? "+" : ""}{v.net} beans.</span>
      )}
    </div>
  );
}
