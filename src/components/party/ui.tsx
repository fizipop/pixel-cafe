"use client";
// Shared pieces of the Floor 4 party windows: the frame, the lobby (entry fee, NPC bots, start), the result banner and a
// server-clock countdown. Every game window reads the live PartyView from the NetClient.
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { NetClient } from "@/net/client";
import type { SfxName } from "@/lib/sfx";
import type { AnnounceLine } from "@/lib/announcer";
import type { PartyView } from "@/shared/protocol";
import { PARTY_INFO, STAKES, type PartyKind } from "@/shared/party/common";

export type PartyProps = {
  net: NetClient;
  sfx: (n: SfxName) => void;
  announce: (l: AnnounceLine) => void;
};
export type GameProps<G> = PartyProps & { view: PartyView; game: G };

export const usePartyView = (net: NetClient) => useSyncExternalStore(net.subscribe, () => net.party, () => null);
export const useBeansLive = (net: NetClient) => useSyncExternalStore(net.subscribe, () => net.shownBeans, () => 0);

/** Milliseconds left until `deadline` (a server timestamp), ticking every 100ms. null when there is no deadline. */
export function useRemaining(view: PartyView | null, deadline: number | null | undefined): number | null {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!view || deadline == null) { queueMicrotask(() => setLeft(null)); return; }
    const offset = view.now - Date.now(); // server clock minus ours, as of this message
    const calc = () => Math.max(0, deadline - (Date.now() + offset));
    queueMicrotask(() => setLeft(calc()));
    const t = window.setInterval(() => setLeft(calc()), 100);
    return () => window.clearInterval(t);
  }, [view, deadline]);
  return left;
}

export function TimerBar({ left, total, danger = 0.25 }: { left: number | null; total: number; danger?: number }) {
  if (left === null) return null;
  const f = Math.max(0, Math.min(1, left / total));
  return (
    <div className="h-3 w-full bg-espresso" role="progressbar" aria-valuemin={0} aria-valuemax={Math.round(total / 1000)} aria-valuenow={Math.ceil(left / 1000)} aria-label="Time left">
      <div className={`h-full transition-[width] duration-100 ${f < danger ? "bg-ember" : "bg-amber"}`} style={{ width: `${f * 100}%` }} />
    </div>
  );
}

export function PartyFrame({ kind, net, onHide, onStand, children }: { kind: PartyKind; net: NetClient; onHide: () => void; onStand: () => void; children: ReactNode }) {
  const info = PARTY_INFO[kind];
  const beans = useBeansLive(net);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onHide(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onHide]);
  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-black/65 p-3" role="dialog" aria-modal="true" aria-label={info.name}>
      <div className="px-panel flex max-h-[94vh] w-full max-w-4xl flex-col p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-pixel text-xs sm:text-sm" style={{ color: info.color }}>{info.name} <span className="text-latte">· {info.short}</span></h2>
          <div className="flex items-center gap-2">
            <span className="bg-espresso px-3 py-1 text-xl text-cream" aria-label="Cafe Beans balance">🫘 <b data-testid="beans">{beans}</b></span>
            <button className="px-btn secondary" onClick={onStand}>Leave table</button>
            <button className="px-btn secondary" onClick={onHide}>Hide (Esc)</button>
          </div>
        </div>
        <div className="overflow-y-auto pr-1">{children}</div>
        <p className="mt-3 text-sm text-latte">Cafe Beans are a fictional play currency: they can&apos;t be bought, cashed out or traded for anything. Free tables never touch your beans. Press E at the table to bring this window back.</p>
      </div>
    </div>
  );
}

const chip = (on: boolean) => `px-btn !px-3 !py-1 ${on ? "active" : "secondary"}`;

/** The lobby: who is seated, the entry fee (Free or 10 / 25 / 50 beans), how many NPC bots join, and Start (host only). */
export function Lobby({ view, net, sfx }: { view: PartyView; net: NetClient; sfx: PartyProps["sfx"] }) {
  const info = PARTY_INFO[view.kind];
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ask = async (fn: () => Promise<{ ok: boolean; reason?: string }>) => { setBusy(true); const r = await fn(); setBusy(false); setErr(r.ok ? null : (r as { reason: string }).reason); if (r.ok) sfx("select"); };
  const botOptions: ("auto" | number)[] = ["auto", ...Array.from({ length: info.max }, (_, i) => i).filter((n) => n <= info.max - 1)];
  const canAfford = net.beans >= view.stake;
  return (
    <div className="grid gap-4 md:grid-cols-[1fr_16rem]">
      <div>
        <p className="mb-3 text-lg text-cream">{info.blurb}</p>
        <h3 className="mb-1 font-pixel text-[0.6rem] text-amber">At the table ({view.roster.length}/{info.max})</h3>
        <ul className="mb-3 grid gap-1 sm:grid-cols-2" aria-label="Players">
          {view.roster.map((r, i) => (
            <li key={i} className={`flex items-center justify-between px-3 py-1 ${r.mine ? "bg-bark text-cream" : "bg-espresso/70 text-latte"}`}>
              <span>{r.bot ? "🤖" : "🙂"} {r.name}{r.mine ? " (you)" : ""}</span>
              <span className="text-sm">{r.bot ? "NPC bot" : r.host ? "host" : ""}</span>
            </li>
          ))}
        </ul>
        {view.roster.length < view.min && <p className="text-ember">Needs {view.min} players: add a friend or a bot.</p>}
        {view.botCount > 0 && <p className="text-sm text-latte">NPC bots join so you&apos;re never playing alone. Friends who sit down later take their place.</p>}
      </div>
      <div className="flex flex-col gap-3 bg-espresso/70 p-3">
        <div role="group" aria-label="Entry fee">
          <h3 className="mb-1 font-pixel text-[0.6rem] text-amber">Entry fee</h3>
          <div className="flex flex-wrap gap-1">
            {STAKES.map((s) => (
              <button key={s} className={chip(view.stake === s)} disabled={!view.host || busy} aria-pressed={view.stake === s} onClick={() => void ask(() => net.pty("pty:cfg", { stake: s }))}>{s === 0 ? "Free" : `${s} 🫘`}</button>
            ))}
          </div>
          <p className="mt-1 text-sm text-latte">{view.stake === 0 ? "Free play: no beans move. Perfect for friends with empty wallets." : `Prize pot ${view.pot} 🫘 (bots' entries are on the house, 10% rake). Winner takes it.`}</p>
        </div>
        <div role="group" aria-label="NPC bots">
          <h3 className="mb-1 font-pixel text-[0.6rem] text-amber">NPC bots</h3>
          <div className="flex flex-wrap gap-1">
            {botOptions.map((b) => (
              <button key={String(b)} className={chip(view.bots === b)} disabled={!view.host || busy} aria-pressed={view.bots === b} onClick={() => void ask(() => net.pty("pty:cfg", { bots: b }))}>{b === "auto" ? "Auto" : b}</button>
            ))}
          </div>
          <p className="mt-1 text-sm text-latte">Auto fills the table when you&apos;re solo.</p>
        </div>
        {view.host ? (
          <button className="px-btn !py-3" disabled={busy || !view.canStart || !canAfford} onClick={() => void ask(() => net.pty("pty:start"))}>Start game</button>
        ) : <p className="text-latte">Waiting for the host to start…</p>}
        {!canAfford && view.stake > 0 && <p className="text-sm text-ember">You need {view.stake} beans for this table. The host can switch to Free.</p>}
        {err && <p className="text-ember" role="alert">{err}</p>}
      </div>
    </div>
  );
}

/** Winner banner at the end of a game, with the prize and Play again (host). */
export function ResultBar({ view, net, sfx }: { view: PartyView; net: NetClient; sfx: PartyProps["sfx"] }) {
  const r = view.result;
  const [err, setErr] = useState<string | null>(null);
  if (!r) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-4 border-amber bg-espresso p-3" role="status">
      <div>
        <p className="font-pixel text-[0.65rem] text-amber">{r.won ? "★ YOU WIN! ★" : "GAME OVER"}</p>
        <p className="text-xl text-cream">Winner{r.winners.length > 1 ? "s" : ""}: {r.winners.join(" & ") || "nobody"}{r.pot > 0 && ` · pot ${r.pot} 🫘`}{r.mine > 0 && <b className="text-mint"> · you got +{r.mine} 🫘</b>}</p>
        {err && <p className="text-ember">{err}</p>}
      </div>
      {view.host
        ? <button className="px-btn" onClick={() => void net.pty("pty:again").then((x) => { if (!x.ok) setErr(x.reason); else sfx("select"); })}>Play again</button>
        : <span className="text-latte">Waiting for the host…</span>}
    </div>
  );
}

/** Scores / hearts row for every player at the table. */
export function PlayerStrip({ view, extra, highlight }: { view: PartyView; extra?: (i: number) => ReactNode; highlight?: number }) {
  return (
    <ul className="mb-3 flex flex-wrap gap-2" aria-label="Players">
      {view.roster.map((r, i) => (
        <li key={i} className={`px-3 py-1 ${highlight === i ? "bg-amber text-espresso" : r.mine ? "bg-bark text-cream" : "bg-espresso/70 text-latte"}`}>
          {r.bot ? "🤖" : "🙂"} {r.name}{r.mine ? " (you)" : ""} {extra?.(i)}
        </li>
      ))}
    </ul>
  );
}
