"use client";
// The Vault Circuit arena: the full-screen view a runner gets once a Pixel Games tournament starts. It only DRAWS what the server sends
// (src/shared/pixelgames.ts PgmView) and sends button names; every score, timer, cutscene phase and payout is decided on the server.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { NetClient } from "@/net/client";
import { PG_LORE, PG_ROUNDS, pgGame, type PgmView } from "@/shared/pixelgames";
import { beatsFor, type PgFacts } from "@/shared/pgLore";
import { Board, Btn, type P } from "./Boards";
import { Dialogue } from "./Cast";

const fmt = (n: number) => n.toLocaleString("en-US");
const secs = (ms: number) => Math.max(0, Math.ceil(ms / 1000));
const MOVE: Record<string, string> = { ArrowUp: "u", ArrowDown: "d", ArrowLeft: "l", ArrowRight: "r", w: "u", s: "d", a: "l", d: "r", W: "u", S: "d", A: "l", D: "r" };

/** The live view, plus a clock that advances between server pushes so timers and needles move smoothly. */
function useLive(net: NetClient, fps = 12) {
  const view = useSyncExternalStore(net.subscribe, () => net.pgm, () => null);
  const rx = useRef(0);
  const [, setN] = useState(0);
  useEffect(() => { rx.current = performance.now(); }, [view]);
  useEffect(() => { const t = window.setInterval(() => setN((n) => n + 1), 1000 / fps); return () => window.clearInterval(t); }, [fps]);
  return { view, since: () => performance.now() - rx.current };
}

/** The key a runner pressed -> the button name for this trial (undefined when it means nothing here). */
export function keyAction(id: string, e: { key: string; shiftKey: boolean }): string | undefined {
  const k = e.key, space = k === " " || k === "Enter", dir = MOVE[k], alt = e.shiftKey || k === "x" || k === "X";
  switch (id) {
    case "freeze": return space ? "tap" : alt || k === "Shift" ? "dash" : dir === "u" ? "u" : dir === "d" ? "d" : undefined;
    case "collapse": return dir ? (e.shiftKey ? "d" + dir : dir) : undefined;
    case "hotcore": return space ? "tap" : alt || k === "Shift" ? "dash" : k === "q" || k === "Q" || k === "c" || k === "C" ? "par" : undefined;
    case "overclock": return space ? "tap" : alt || k === "Shift" || k === "q" || k === "Q" ? "zap" : undefined;
    case "lasers": return dir ?? (space || alt || k === "Shift" ? "p" : undefined);
    case "heist": case "mirror": return dir;
    case "surge": return dir ?? (space || alt || k === "Shift" ? "j" : undefined);
    case "sabotage": return space || (dir === "r" && k !== "d" && k !== "D") ? "run" : dir === "u" || dir === "d" ? dir : k === "d" || k === "D" ? "run" : undefined;
    case "core": return space ? "tap" : dir;
    default: return undefined;
  }
}

// ------------------------------------------------------------------------------------------------ cutscene stages
function Descent({ view }: { view: PgmView }) {
  return (
    <div className="relative h-full overflow-hidden bg-[#05030c]" data-testid="stage-prologue">
      {[0, 1, 2, 3, 4].map((k) => <div key={k} className="absolute left-1/2 top-1/2 h-40 w-40 -translate-x-1/2 -translate-y-1/2 border-2 border-[#58e1ff]" style={{ animation: "pgm-descend 4s linear infinite", animationDelay: `${k * 0.8}s` }} />)}
      {Array.from({ length: 14 }, (_, k) => <span key={k} className="absolute top-0 w-px bg-gradient-to-b from-transparent to-[#c07aff]" style={{ left: `${(k * 37 + 11) % 100}%`, height: "35%", animation: "pgm-fall 2.2s linear infinite", animationDelay: `${(k % 7) * 0.3}s` }} />)}
      <div className="absolute inset-x-0 top-2 text-center"><div className="font-pixel text-sm text-[#58e1ff]">DESCENDING…</div><div className="text-sm text-cream">Entry <b className="text-amber">{fmt(view.fee)}</b> Beans · Champion purse <b className="text-amber">{fmt(view.payout)}</b> · {view.rounds} rounds · {fmt(view.totalPoints)} points</div></div>
      <div className="absolute inset-x-1 bottom-1 flex flex-wrap justify-center gap-1" data-testid="lockin">{view.seats.map((s, i) => <span key={i} className="border-2 bg-[#0d0820] px-1.5 py-0.5 text-xs" style={{ borderColor: s.color, color: s.color, animation: "pgm-pop .5s both", animationDelay: `${0.4 + i * 0.35}s` }}>🔒 {s.cs}{s.you ? " ★" : ""}</span>)}</div>
    </div>
  );
}

function Preview({ view }: { view: PgmView }) {
  const g = view.game ?? pgGame(view.round);
  return (
    <div className="grid h-full place-content-center gap-2 text-center" data-testid="stage-preview">
      <div className="text-5xl [@media(max-height:480px)]:text-4xl" style={{ animation: "pgm-pop .6s both" }}>{g.icon}</div>
      <h2 className="font-pixel text-base text-amber">{g.name}</h2>
      <p className="text-xs text-latte">Round {view.round} of {view.rounds} · {g.ms / 1000}s · {view.roundPoints} points by rank</p>
      <ul className="mx-auto flex max-w-xl flex-wrap justify-center gap-1.5">{g.tips.map((t, i) => <li key={i} className="border-2 border-[#3a2d4d] bg-[#0d0820] px-2 py-1 text-sm text-cream" style={{ animation: "pgm-slide .5s both", animationDelay: `${0.3 + i * 0.4}s` }}><b className="text-[#58e1ff]">{i + 1}</b> {t}</li>)}</ul>
    </div>
  );
}

/** Between rounds: rows glide from the old order to the new one while the round's points count up. */
function Tally({ view, res }: { view: PgmView; res: { before: number[]; after: number[]; gain: number[]; tot: number[]; label: string[]; rank: number[] } }) {
  const [moved, setMoved] = useState(false);
  const [k, setK] = useState(0);
  useEffect(() => {
    const a = window.setTimeout(() => setMoved(true), 1200);
    const b = window.setInterval(() => setK((x) => Math.min(1, x + 0.05)), 60);
    return () => { window.clearTimeout(a); window.clearInterval(b); };
  }, []);
  const rowH = view.seats.length > 7 ? 20 : 24, order = moved ? res.after : res.before;
  const sum = res.gain.reduce((a, b) => a + b, 0);
  return (
    <div className="flex h-full flex-col gap-1 p-1" data-testid="stage-tally">
      <div className="flex items-baseline gap-2"><h2 className="font-pixel text-xs text-amber">Round {view.round} tally</h2><span className="text-xs text-latte">{sum} of {view.roundPoints} points paid out</span></div>
      <div className="relative min-h-0 flex-1 overflow-hidden" style={{ minHeight: view.seats.length * rowH }}>
        {view.seats.map((s, i) => (
          <div key={i} className={`absolute inset-x-0 flex items-center gap-2 px-1 text-sm transition-[top] duration-1000 ease-in-out ${s.you ? "bg-[#3a2d4d]" : ""}`} style={{ top: (order[i] - 1) * rowH, height: rowH - 2 }}>
            <span className="w-5 text-latte">{order[i]}</span><span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} /><span className="w-16 truncate">{s.cs}{s.you ? " ★" : ""}</span>
            <span className="min-w-0 flex-1 truncate text-xs text-latte">#{res.rank[i]} · {res.label[i]}</span>
            <span className="w-12 text-right text-[#7dff9b]" data-testid={`gain-${i}`}>+{Math.round(res.gain[i] * k)}</span><span className="w-12 text-right text-amber">{res.tot[i] - Math.round(res.gain[i] * (1 - k))}</span>
            {moved && res.before[i] !== res.after[i] ? <span className={`w-6 text-xs ${res.after[i] < res.before[i] ? "text-[#7dff9b]" : "text-[#ff6a7a]"}`}>{res.after[i] < res.before[i] ? "▲" : "▼"}{Math.abs(res.before[i] - res.after[i])}</span> : <span className="w-6" />}
          </div>
        ))}
      </div>
    </div>
  );
}

function Finale({ view, onReturn }: { view: PgmView; onReturn: () => void }) {
  const [k, setK] = useState(0);
  useEffect(() => { const b = window.setInterval(() => setK((x) => Math.min(1, x + 0.03)), 50); return () => window.clearInterval(b); }, []);
  const ch = view.champion, top = Math.max(0, ...view.seats.map((s) => s.pts)), sorted = view.seats.map((s, i) => ({ ...s, i })).sort((a, b) => b.pts - a.pts || a.i - b.i);
  return (
    <div className="relative flex h-full flex-col items-center gap-1 overflow-hidden p-1 text-center" data-testid="stage-final">
      {ch && Array.from({ length: 22 }, (_, c) => <span key={c} className="absolute top-0 h-2 w-1.5" style={{ left: `${(c * 53 + 7) % 100}%`, background: ["#58e1ff", "#ffd23f", "#ff5a8a", "#7dff9b"][c % 4], animation: "pgm-confetti 3s linear infinite", animationDelay: `${(c % 8) * 0.35}s` }} />)}
      {ch ? (<><div className="text-4xl" style={{ animation: "pgm-pop .8s both" }}>🏆</div><h2 className="font-pixel text-sm text-amber">Vault Champion: {ch.cs}{ch.you ? " (YOU!)" : ""}</h2>
        <p className="text-sm text-cream"><b className="text-[#58e1ff]">{fmt(Math.round(top * k))}</b> / {fmt(view.totalPoints)} points · <b className="text-amber" data-testid="payout">{ch.you ? "+" : ""}{fmt(Math.round(ch.payout * k))}</b> Beans{ch.you ? " are yours!" : " purse"}</p></>)
        : <p className="mt-6 text-lg text-cream">{view.note ?? "The Vault Circuit is closed."}</p>}
      <ol className="mt-1 grid w-full max-w-md gap-px text-xs">{sorted.map((s, r) => <li key={s.i} className={`flex items-center gap-2 px-1 ${s.you ? "bg-[#3a2d4d]" : ""}`}><span className="w-4 text-latte">{r + 1}</span><span className="h-2 w-2 rounded-full" style={{ background: s.color }} /><span className="flex-1 truncate text-left">{s.cs}</span><span className="text-amber">{s.pts}</span></li>)}</ol>
      <Btn big label="Return to lobby" cls="bg-[#1b8fb0]" onPress={onReturn}>↩ RETURN TO LOBBY</Btn>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ the arena
export default function PixelGamesHud({ net }: { net: NetClient }) {
  const { view, since } = useLive(net);
  const send = useCallback((a: string) => net.sendPgmAct(a), [net]);
  const id = (view?.play as P | null)?.id as string | undefined;
  const playing = view?.phase === "play" && view.you !== null && !!view.play;

  useEffect(() => { // keyboard (see keyAction): arrows / WASD, Space or Enter, Shift or X, Q or C
    if (!playing || !id) return;
    const k = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const a = keyAction(id, e);
      if (!a) return;
      e.preventDefault(); e.stopPropagation();
      if (!e.repeat || /^d?[udlr]$/.test(a) || a === "run") send(a);
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [playing, id, send]);

  // Safety net: if the finale's countdown is long over and the server's reset never reached us, ask for the real state instead of staying stuck.
  const stale = view?.phase === "final" && view.left - since() < -2500;
  useEffect(() => { if (stale) void net.pgmResync(); }, [stale, net]);

  if (!view || view.you === null || view.phase === "lobby") return null;
  const you = view.you, g = view.game, left = Math.max(0, view.left - since());
  const sorted = view.seats.map((s, i) => ({ ...s, i })).sort((a, b) => b.pts - a.pts || a.i - b.i);
  const leave = () => { if (window.confirm("Leave the Vault Circuit? You forfeit your entry and can't win the purse.")) void net.pgmCall("pgm:leave"); };
  const doReturn = () => { void net.pgmReturn(); };
  const res = view.phase === "result" ? (view.play as unknown as { before: number[]; after: number[]; gain: number[]; tot: number[]; label: string[]; rank: number[]; facts: PgFacts; code?: string } | null) : null;
  const beats = beatsFor(view, res?.facts ?? null);
  const cutscene = view.phase !== "play";
  const skipLabel = view.skip.need > 1 ? `Skip scene (${view.skip.have}/${view.skip.need})` : "Skip scene";

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-[#07040f] text-cream [background-image:radial-gradient(circle_at_50%_0%,#2a1a5a,transparent_60%)]" role="dialog" aria-label="Pixel Games: the Vault Circuit" data-testid="pgm-arena" data-phase={view.phase}>
      <header className="flex items-center gap-3 border-b-2 border-[#3a2d4d] bg-[#05030c] px-3 py-1 pt-[max(0.25rem,env(safe-area-inset-top))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]">
        <span className="font-pixel text-xs text-[#58e1ff]">{PG_LORE.place.toUpperCase()}</span>
        <span className="text-sm text-latte" data-testid="pgm-round">{view.phase === "final" ? "Finale" : view.phase === "prologue" ? "Lock-in" : `Round ${view.round}/${view.rounds}${g ? ` · ${g.icon} ${g.name}` : ""}`}</span>
        <span className="ml-auto font-pixel text-sm text-amber" data-testid="pgm-timer">{view.phase === "play" || view.phase === "intro" || view.phase === "prologue" ? `${secs(left)}s` : ""}</span>
        <span className="text-sm text-cream">You: <b className="text-amber">{view.seats[you].pts}</b> pts</span>
        {view.phase === "final" ? <button className="px-btn !px-2 !py-0.5 text-sm" onClick={doReturn} data-testid="pgm-return-top">Return to Lobby</button> : <button className="px-btn secondary !px-2 !py-0.5 text-sm" onClick={leave} data-testid="pgm-leave">Leave</button>}
      </header>
      {cutscene && view.phaseMs > 0 && <div className="h-1 bg-[#05030c]"><div className="h-full bg-[#58e1ff]" style={{ width: `${Math.max(0, Math.min(1, left / view.phaseMs)) * 100}%` }} data-testid="phase-bar" /></div>}
      <div className="flex min-h-0 flex-1 gap-2 p-2 pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-1.5">
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-2 border-[#3a2d4d] bg-[#0d0820]/80 p-2">
            {view.phase === "prologue" && <Descent view={view} />}
            {view.phase === "intro" && <Preview view={view} />}
            {view.phase === "play" && view.play && <Board key={`${view.round}`} view={view} play={view.play as P} send={send} since={since} />}
            {view.phase === "play" && !view.play && <p className="grid h-full place-content-center text-latte">You forfeited this tournament.</p>}
            {view.phase === "result" && res && <Tally key={view.round} view={view} res={res} />}
            {view.phase === "result" && res?.code && <p className="text-xs text-latte">The vault code was {res.code}.</p>}
            {view.phase === "final" && <Finale view={view} onReturn={doReturn} />}
          </div>
          {cutscene && beats.length > 0 && (
            <div className="shrink-0"><Dialogue beats={beats} resetKey={`${view.phase}-${view.round}`} compact onEnd={() => void net.pgmCall("pgm:skip")} endLabel={view.phase === "final" ? "Done" : skipLabel} /></div>
          )}
          {cutscene && view.phase !== "final" && view.skip.you && <p className="text-center text-xs text-latte" data-testid="skip-wait">Waiting for the others… ({view.skip.have}/{view.skip.need})</p>}
        </main>
        {view.phase === "play" && (
          <aside className="hidden w-40 shrink-0 flex-col border-2 border-[#3a2d4d] bg-[#0d0820]/80 p-2 text-sm min-[640px]:flex" aria-label="Scoreboard" data-testid="pgm-board">
            <h3 className="font-pixel text-[10px] text-[#58e1ff]">CIRCUIT POINTS</h3>
            <ol className="mt-1 min-h-0 flex-1 space-y-0.5 overflow-y-auto">{sorted.map((s, r) => (<li key={s.i} className={`flex items-center gap-1 px-1 ${s.i === you ? "bg-[#3a2d4d]" : ""} ${s.out ? "opacity-50" : ""}`}><span className="w-4 text-latte">{r + 1}</span><span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} /><span className="min-w-0 flex-1 truncate">{s.cs}</span><span className="text-amber">{s.pts}</span></li>))}</ol>
            <p className="mt-1 text-[11px] text-latte">Purse {fmt(view.payout)} Beans · round {view.round}/{PG_ROUNDS}</p>
          </aside>
        )}
      </div>
    </div>
  );
}
