// Coming back to the tab. iOS Safari freezes a backgrounded page: its socket is dropped and its audio is "interrupted". These are the small,
// tested rules for getting going again, plus the two helpers that apply them.

/** Audio that is not running needs a nudge ("suspended", or "interrupted" on iOS after a call or switching apps). */
export const audioNeedsResume = (state: string) => state !== "running" && state !== "closed";

export type RecoverInput = { visible: boolean; hadConnection: boolean; closed: boolean; now: number; lastRecoverAt: number; minGapMs?: number };
/** Reload to re-join when the tab is visible again and the game's connection died while it was away, but never more than once per `minGapMs` (so a server that is really down can't cause a reload loop). */
export function shouldRecover(i: RecoverInput): boolean {
  return i.visible && i.hadConnection && i.closed && i.now - i.lastRecoverAt >= (i.minGapMs ?? 30_000);
}
const KEY = "pixelcafe.recoveredAt.v1";
export const lastRecoverAt = (store: Pick<Storage, "getItem"> = sessionStorage): number => { try { return Number(store.getItem(KEY)) || 0; } catch { return 0; } };
export const markRecovered = (now: number, store: Pick<Storage, "setItem"> = sessionStorage) => { try { store.setItem(KEY, String(now)); } catch { /* private mode: the gap rule just can't remember */ } };

/** Keep an AudioContext alive across backgrounding: resume when the page returns, and on the first touch / key after an interruption (iOS only allows resuming from a gesture). Returns the stop function. */
export function keepAudioAlive(ctx: { state: string; resume: () => Promise<void> }): () => void {
  const wake = () => { if (audioNeedsResume(ctx.state)) ctx.resume().catch(() => {}); };
  const onVis = () => { if (!document.hidden) wake(); };
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("pageshow", wake);
  for (const ev of ["touchend", "pointerdown", "keydown"]) window.addEventListener(ev, wake, { passive: true, capture: true });
  return () => {
    document.removeEventListener("visibilitychange", onVis);
    window.removeEventListener("pageshow", wake);
    for (const ev of ["touchend", "pointerdown", "keydown"]) window.removeEventListener(ev, wake, { capture: true });
  };
}

/** The device pixel ratio the game and its canvases may use: never more than 2 (a 3x iPhone would draw 2.25x the pixels for no visible gain), never below 1. */
export const capDpr = (dpr: number | undefined, max = 2) => (Number.isFinite(dpr) && (dpr as number) > 0 ? Math.min(max, Math.max(1, dpr as number)) : 1);

/** Is this a touch-first device (iPhone, iPad, Android)? iPadOS reports itself as a Mac, so touch points are checked too. */
export function isTouchDevice(nav: { userAgent?: string; platform?: string; maxTouchPoints?: number }): boolean {
  const ua = nav.userAgent ?? "";
  if (/iPhone|iPad|iPod|Android/i.test(ua)) return true;
  return (nav.platform === "MacIntel" || /Macintosh/.test(ua)) && (nav.maxTouchPoints ?? 0) > 1;
}
