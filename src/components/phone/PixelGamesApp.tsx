"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { NetClient } from "@/net/client";
import { PG_GAMES, PG_LORE, type PgmView } from "@/shared/pixelgames";

const fmt = (n: number) => n.toLocaleString("en-US");
const noopSub = () => () => {};

/** The phone's Pixel Games app: the Vault Circuit lobby. The arena itself takes over the screen once the tournament starts (see PixelGamesHud). */
export default function PixelGamesApp({ net, flash }: { net: NetClient | null; flash: (t: string) => void }) {
  const online = !!net && !net.closed;
  const view: PgmView | null = useSyncExternalStore(net ? net.subscribe : noopSub, () => (net && !net.closed ? net.pgm : null), () => null);
  const beans = useSyncExternalStore(net ? net.subscribe : noopSub, () => (net && !net.closed ? net.beans : 0), () => 0);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"lobby" | "games">("lobby");
  const [startsIn, setStartsIn] = useState<number | null>(null); // seconds until the lobby starts, counted down locally between server pushes
  useEffect(() => {
    const ms = view?.lobby.startsInMs, got = performance.now();
    const calc = () => setStartsIn(ms == null ? null : Math.max(0, Math.ceil((ms - (performance.now() - got)) / 1000)));
    queueMicrotask(calc);
    const t = window.setInterval(calc, 500);
    return () => window.clearInterval(t);
  }, [view]);
  useEffect(() => { // open the app: the server starts sending the lobby; close it again on the way out
    if (!net || net.closed) return;
    void net.pgmCall("pgm:open");
    return () => { void net.pgmCall("pgm:close"); };
  }, [net]);

  if (!online) return <div className="grid h-full place-items-center bg-[#0d0820] p-4 text-center text-latte">Pixel Games needs the cafe server. Start it and rejoin.</div>;
  const act = async (event: "pgm:join" | "pgm:leave") => {
    if (!net || busy) return;
    setBusy(true);
    const r = await net.pgmCall(event);
    setBusy(false);
    if (!r.ok) flash(r.reason);
  };
  const fee = view?.fee ?? 100, payout = view?.payout ?? 10_000;
  return (
    <div className="flex h-full flex-col bg-[#0d0820] text-cream" data-testid="pixelgames-app">
      <div className="border-b-2 border-[#05030c] px-3 py-2"><span className="font-pixel text-xs text-[#c07aff]">PIXEL GAMES</span><p className="text-sm text-latte">{PG_LORE.place}: 10 trials, up to 10 runners, one champion.</p></div>
      <div className="flex border-b border-[#2a2150] text-sm">{(["lobby", "games"] as const).map((k) => <button key={k} className={`flex-1 py-1 ${tab === k ? "bg-[#2a2150] text-amber" : "text-latte"}`} onClick={() => setTab(k)} data-testid={`pg-tab-${k}`}>{k === "lobby" ? "Lobby" : "The 10 trials"}</button>)}</div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
        {tab === "games" ? (
          <ol className="space-y-2" data-testid="pgm-games">{PG_GAMES.map((g, i) => <li key={g.id} className="text-sm leading-tight"><b className="text-amber">{i + 1}. {g.icon} {g.name}</b> <span className="text-latte">({g.ms / 1000}s)</span><br />{g.rule}</li>)}</ol>
        ) : (
          <div className="space-y-2 text-sm leading-snug">
            <p className="text-latte">{PG_LORE.intro}</p>
            <ul className="space-y-0.5"><li>Entry: <b className="text-amber">{fmt(fee)} Beans</b> (refunded if the lobby cancels)</li><li>Each round shares <b>{view?.roundPoints ?? 500}</b> points by rank: {fmt(view?.totalPoints ?? 5000)} in all</li><li>Vault Champion takes <b className="text-amber">{fmt(payout)} Beans</b></li><li>Your Beans: <b>{fmt(beans)}</b></li></ul>
            {view?.note && <p className="border-2 border-amber bg-[#1b1530] p-2">{view.note}</p>}
            {view && view.phase !== "lobby" ? (
              <div className="space-y-2 border-2 border-[#3a2d4d] p-2 text-latte" data-testid="pgm-live">
                <p>{view.you !== null ? "Your tournament is live. Jump back into the arena." : view.lobby.queued ? "You're queued for the next lobby. Your entry is paid and you'll be seated the moment it opens." : view.phase === "final" ? "The finale is wrapping up. Enter now to queue for the next lobby." : `A tournament is underway (round ${view.round} of ${view.rounds}). The next lobby opens when it ends.`}</p>
                {view.you === null && (view.lobby.queued ? <button className="px-btn secondary !px-3 !py-1" disabled={busy} onClick={() => void act("pgm:leave")} data-testid="pgm-leave-queue">Leave the queue and get {fmt(fee)} back</button> : view.phase === "final" ? <button className="px-btn !px-3 !py-1" disabled={busy || beans < fee} onClick={() => void act("pgm:join")} data-testid="pgm-queue">{beans < fee ? `Need ${fmt(fee)} Beans` : `Queue for the next lobby (${fmt(fee)} Beans)`}</button> : null)}
              </div>
            ) : (
              <div className="border-2 border-[#3a2d4d] p-2" data-testid="pgm-lobby">
                <p>Runners in the lobby: <b className="text-amber" data-testid="pgm-count">{view?.lobby.count ?? 0}</b> / {view?.max ?? 10}</p>
                <p className="text-latte" data-testid="pgm-timer-text">{view?.lobby.count ? (startsIn !== null ? `Starts in ${startsIn}s (or sooner when full).` : `Waiting for ${Math.max(1, (view?.min ?? 2) - (view?.lobby.count ?? 0))} more runner(s). It starts ${30}s after the second one enters.`) : "Be the first to enter."}</p>
                {view?.seats.length ? <p className="mt-1 flex flex-wrap gap-1">{view.seats.map((s, i) => <span key={i} className="border px-1 text-xs" style={{ borderColor: s.color, color: s.color }}>{s.cs}{s.you ? " ★" : ""}</span>)}</p> : null}
                <div className="mt-2">{view?.lobby.youIn
                  ? <button className="px-btn secondary !px-3 !py-1" disabled={busy} onClick={() => void act("pgm:leave")} data-testid="pgm-leave-lobby">Leave and get {fmt(fee)} back</button>
                  : <button className="px-btn !px-3 !py-1" disabled={busy || beans < fee} onClick={() => void act("pgm:join")} data-testid="pgm-join">{beans < fee ? `Need ${fmt(fee)} Beans` : `Enter the Vault (${fmt(fee)} Beans)`}</button>}</div>
              </div>
            )}
            <p className="text-xs text-latte">Runners appear only as callsigns. Beans are pretend: they can&apos;t be bought or cashed out.</p>
          </div>
        )}
      </div>
    </div>
  );
}
