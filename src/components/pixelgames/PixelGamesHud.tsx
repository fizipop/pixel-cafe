"use client";
// The Vault Circuit arena: the full-screen view a runner gets once a Pixel Games tournament starts. It only DRAWS what the server sends
// (src/shared/pixelgames.ts PgmView) and sends button names; every score, timer and payout is decided on the server.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { NetClient } from "@/net/client";
import { PG_LORE, type PgmView } from "@/shared/pixelgames";

type P = Record<string, unknown>;
const fmt = (n: number) => n.toLocaleString("en-US");
const secs = (ms: number) => Math.max(0, Math.ceil(ms / 1000));
const ARROW: Record<string, string> = { u: "⬆", d: "⬇", l: "⬅", r: "➡" };
const KEYS: Record<string, string> = { ArrowUp: "u", ArrowDown: "d", ArrowLeft: "l", ArrowRight: "r", w: "u", s: "d", a: "l", d: "r", W: "u", S: "d", A: "l", D: "r" };

/** The live view, plus a clock that advances between server pushes so timers and needles move smoothly. */
function useLive(net: NetClient, fps = 12) {
  const view = useSyncExternalStore(net.subscribe, () => net.pgm, () => null);
  const rx = useRef(0);
  const [, setN] = useState(0);
  useEffect(() => { rx.current = performance.now(); }, [view]);
  useEffect(() => { const t = window.setInterval(() => setN((n) => n + 1), 1000 / fps); return () => window.clearInterval(t); }, [fps]);
  return { view, since: () => performance.now() - rx.current };
}

function Btn({ children, onPress, cls = "", disabled, label, big }: { children: React.ReactNode; onPress: () => void; cls?: string; disabled?: boolean; label: string; big?: boolean }) {
  return (
    <button type="button" aria-label={label} disabled={disabled} onPointerDown={(e) => { e.preventDefault(); if (!disabled) onPress(); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") e.preventDefault(); }}
      className={`select-none touch-manipulation border-2 border-[#05030c] font-pixel text-cream shadow-[3px_3px_0_#05030c] active:translate-y-px active:shadow-none disabled:opacity-40 ${big ? "min-h-14 px-6 text-base [@media(max-height:480px)]:min-h-12" : "h-12 min-w-12 text-lg [@media(max-height:480px)]:h-10"} ${cls || "bg-[#3a2d4d]"}`}>{children}</button>
  );
}
const DPad = ({ send }: { send: (a: string) => void }) => (
  <div className="grid grid-cols-3 gap-1" role="group" aria-label="Direction pad">
    <span /><Btn label="Up" onPress={() => send("u")}>⬆</Btn><span />
    <Btn label="Left" onPress={() => send("l")}>⬅</Btn><Btn label="Down" onPress={() => send("d")}>⬇</Btn><Btn label="Right" onPress={() => send("r")}>➡</Btn>
  </div>
);

function Bars({ values, seats, you, max, unit = "" }: { values: number[]; seats: PgmView["seats"]; you: number; max: number; unit?: string }) {
  return (
    <ul className="flex min-h-0 flex-1 flex-col justify-center gap-0.5">
      {seats.map((s, i) => (
        <li key={i} className="flex items-center gap-1 text-xs leading-none">
          <span className={`w-14 shrink-0 truncate ${i === you ? "text-amber" : "text-latte"}`}>{s.cs}{i === you ? " ★" : ""}</span>
          <span className="relative h-3 flex-1 bg-[#05030c]"><span className="absolute inset-y-0 left-0" style={{ width: `${Math.max(0, Math.min(100, (values[i] / Math.max(1, max)) * 100))}%`, background: s.color }} /></span>
          <span className="w-12 shrink-0 text-right text-cream">{values[i]}{unit}</span>
        </li>
      ))}
    </ul>
  );
}

// ------------------------------------------------------------------------------------------------ one board per trial
function Board({ view, play, send, since }: { view: PgmView; play: P; send: (a: string) => void; since: () => number }) {
  const you = view.you ?? 0, seats = view.seats, id = play.id as string, t0 = play.t as number;
  const [guess, setGuess] = useState<number[]>([]);
  const nums = (k: string) => (play[k] as number[]) ?? [];
  const bools = (k: string) => (play[k] as boolean[]) ?? [];

  if (id === "freeze") {
    const go = play.go as boolean, dist = nums("dist"), stunned = (play.stunned as number) > 0;
    return (<div className="flex h-full flex-col gap-2"><div className={`grid h-16 place-items-center border-4 border-[#05030c] font-pixel text-2xl ${go ? "bg-[#1f9d55] text-white" : "bg-[#d9304a] text-white"} [@media(max-height:480px)]:h-12`} data-testid="signal">{go ? "GO" : "FREEZE"}{stunned ? " · STUNNED" : ""}</div><Bars values={dist} seats={seats} you={you} max={Math.max(40, ...dist)} unit=" m" /><div className="flex justify-center"><Btn big label="Advance" cls={go ? "bg-[#1f9d55]" : "bg-[#5a2330]"} onPress={() => send("tap")}>ADVANCE</Btn></div></div>);
  }
  if (id === "collapse") {
    const tiles = nums("tiles"), pos = nums("pos"), alive = bools("alive"), w = play.w as number;
    return (<div className="flex h-full items-center justify-center gap-4"><div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${w}, minmax(0, 1fr))` }} data-testid="collapse-grid">
      {tiles.map((s, k) => (<div key={k} className={`relative grid h-14 w-14 place-items-center border-2 border-[#05030c] [@media(max-height:480px)]:h-11 [@media(max-height:480px)]:w-11 ${s === 2 ? "bg-[#05030c]" : s === 1 ? "animate-pulse bg-[#ff8a4a]" : "bg-[#2a3a6a]"}`}>
        <span className="flex flex-wrap items-center justify-center gap-0.5">{pos.map((p, i) => (p === k && alive[i] ? <span key={i} title={seats[i].cs} className={`h-3.5 w-3.5 rounded-full border border-black ${i === you ? "ring-2 ring-white" : ""}`} style={{ background: seats[i].color }} /> : null))}</span></div>))}</div><DPad send={send} /></div>);
  }
  if (id === "hotcore") {
    const holder = play.holder as number, alive = bools("alive"), charge = play.charge as number, need = play.need as number, mine = holder === you;
    return (<div className="flex h-full flex-col gap-2"><div className="flex flex-wrap items-center justify-center gap-2">{seats.map((s, i) => (<span key={i} className={`border-2 px-2 py-1 text-sm ${!alive[i] ? "border-[#333] text-[#666] line-through" : holder === i ? "animate-pulse border-[#ff5a3a] bg-[#5a1a10] text-white" : "border-[#05030c] bg-[#2a2150] text-cream"}`}>{holder === i && alive[i] ? "☢️ " : ""}{s.cs}{i === you ? " ★" : ""}</span>))}</div>
      <p className="text-center text-lg text-cream" data-testid="hot-hint">{!alive[you] ? "You are out. Watch the blast." : mine ? "THE CORE IS ON YOU. MASH CHARGE!" : "Stay ready. The core may jump to you."}</p>
      <div className="mx-auto h-4 w-64 max-w-full bg-[#05030c]"><div className="h-full bg-[#ff5a3a]" style={{ width: `${mine ? (charge / need) * 100 : 0}%` }} /></div>
      <div className="flex justify-center"><Btn big label="Charge" disabled={!mine || !alive[you] || !!play.locked} cls="bg-[#b8321a]" onPress={() => send("tap")}>CHARGE</Btn></div></div>);
  }
  if (id === "overclock") {
    const pts = nums("pts"), per = play.period as number, from = play.from as number, to = play.to as number, ph = ((play.phase as number) + since()) % per, win = ph >= from && ph < to;
    return (<div className="flex h-full flex-col gap-2"><div className="relative mx-auto h-8 w-full max-w-md bg-[#05030c]" data-testid="pulse"><div className="absolute inset-y-0 bg-[#58e1ff]/50" style={{ left: `${(from / per) * 100}%`, width: `${((to - from) / per) * 100}%` }} /><div className="absolute inset-y-0 w-1.5 bg-white" style={{ left: `${(ph / per) * 100}%` }} /></div>
      <Bars values={pts} seats={seats} you={you} max={Math.max(30, ...pts)} /><div className="flex justify-center"><Btn big label="Tap" cls={win ? "bg-[#1b8fb0]" : "bg-[#3a2d4d]"} onPress={() => send("tap")}>⚡ OVERCLOCK</Btn></div></div>);
  }
  if (id === "lasers") {
    const rows = play.rows as { m: number; n: number }[], row = nums("row"), col = nums("col"), fin = bools("fin"), cols = play.cols as number, total = play.rowsTotal as number;
    return (<div className="flex h-full items-center justify-center gap-4"><div className="flex flex-col-reverse gap-px" data-testid="laser-grid">{rows.map((r, ri) => (<div key={ri} className="flex gap-px">{Array.from({ length: cols }, (_, c) => (<div key={c} className={`relative grid h-4 w-9 place-items-center ${ri === total ? "bg-[#1f9d55]/60" : ri === 0 ? "bg-[#2a3a6a]" : r.m & (1 << c) ? "bg-[#ff2a4a]" : "bg-[#1a1430]"}`}>{seats.map((s, i) => (row[i] === ri && col[i] === c && !(fin[i] && ri !== total) ? <span key={i} className={`absolute h-3 w-3 rounded-full border border-black ${i === you ? "ring-1 ring-white" : ""}`} style={{ background: s.color }} /> : null))}</div>))}</div>))}</div><DPad send={send} /></div>);
  }
  if (id === "heist") {
    const hist = (play.hist as { g: string; ex: number; mi: number }[]) ?? [], max = play.max as number, solved = bools("solved")[you], code = play.code as string | undefined;
    const SYM = ["◆", "●", "▲", "■", "★", "✚"], COL = ["#58e1ff", "#ff8a4a", "#7dff9b", "#c07aff", "#ffd23f", "#ff5a8a"];
    return (<div className="flex h-full gap-3"><ul className="flex w-40 shrink-0 flex-col justify-end gap-0.5 overflow-hidden text-sm" data-testid="heist-log">{hist.slice(-6).map((h, i) => (<li key={i} className="flex items-center gap-1 bg-[#05030c] px-1">{h.g.split("").map((d, k) => <span key={k} style={{ color: COL[+d] }}>{SYM[+d]}</span>)}<span className="ml-auto text-[#7dff9b]">{h.ex}✔</span><span className="text-amber">{h.mi}~</span></li>))}<li className="text-xs text-latte">{hist.length}/{max} tries</li></ul>
      <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-2">
        {solved ? <p className="font-pixel text-base text-[#7dff9b]">VAULT CRACKED!</p> : hist.length >= max ? <p className="text-lg text-latte">Out of tries.{code ? ` Code: ${code.split("").map((d) => SYM[+d]).join(" ")}` : ""}</p> : (<>
          <div className="flex gap-2">{[0, 1, 2, 3].map((k) => (<span key={k} className="grid h-11 w-11 place-items-center border-2 border-[#05030c] bg-[#05030c] text-2xl" style={{ color: guess[k] !== undefined ? COL[guess[k]] : "#333" }}>{guess[k] !== undefined ? SYM[guess[k]] : "·"}</span>))}</div>
          <div className="flex flex-wrap justify-center gap-1">{SYM.map((s, d) => (<Btn key={d} label={`Symbol ${s}`} disabled={guess.includes(d) || guess.length >= 4} onPress={() => setGuess((g) => (g.length < 4 && !g.includes(d) ? [...g, d] : g))}><span style={{ color: COL[d] }}>{s}</span></Btn>))}</div>
          <div className="flex gap-2"><Btn label="Clear" onPress={() => setGuess([])}>CLEAR</Btn><Btn label="Crack" disabled={guess.length !== 4} cls="bg-[#1b8fb0]" onPress={() => { send(`g${guess.join("")}`); setGuess([]); }}>CRACK</Btn></div></>)}
        <p className="text-xs text-latte">✔ right symbol, right place · ~ right symbol, wrong place</p></div></div>);
  }
  if (id === "mirror") {
    const level = play.level as number, show = play.show as string, prog = play.prog as number, lives = play.lives as number, readyIn = play.readyIn as number, sm = play.showMs as number, out = bools("out")[you];
    const cur = t0 + since(), showStart = t0 + readyIn - level * sm, idx = Math.floor((cur - showStart) / sm), showing = readyIn - since() > 0 && idx >= 0 && idx < level && !!show, waiting = readyIn - since() > 0;
    return (<div className="flex h-full items-center justify-center gap-4"><div className="flex flex-col items-center gap-2"><p className="text-lg text-cream" data-testid="mirror-hint">Level {level} · {"❤".repeat(lives) || "💀"}</p>
      <div className="grid h-20 w-20 place-items-center border-4 border-[#05030c] bg-[#2a2150] text-5xl text-white" data-testid="mirror-show">{out ? "✖" : showing ? ARROW[show[idx]] : waiting ? "…" : "?"}</div>
      <p className="text-sm text-latte">{out ? "You are out." : waiting ? "Watch…" : "Now enter it REVERSED (⬆↔⬇, ⬅↔➡)"}</p><div className="flex gap-1">{Array.from({ length: level }, (_, k) => <span key={k} className={`h-2 w-2 rounded-full ${k < prog ? "bg-[#7dff9b]" : "bg-[#444]"}`} />)}</div></div><DPad send={send} /></div>);
  }
  if (id === "surge") {
    const lit = nums("lit"), by = nums("by"), pts = nums("pts");
    return (<div className="flex h-full items-center justify-center gap-4"><div className="grid grid-cols-3 gap-1.5" data-testid="surge-grid">{lit.map((s, k) => (<Btn key={k} label={`Node ${k + 1}`} cls={s === 1 ? "bg-[#ffd23f] !text-black animate-pulse" : s === 2 ? "" : "bg-[#241c3d]"} onPress={() => send(`n${k}`)}><span className="grid h-14 w-16 place-items-center [@media(max-height:480px)]:h-11" style={s === 2 ? { background: seats[by[k]]?.color } : undefined}>{s === 1 ? "⚡" : s === 2 ? "✓" : k + 1}</span></Btn>))}</div><div className="w-44"><Bars values={pts} seats={seats} you={you} max={Math.max(20, ...pts)} /></div></div>);
  }
  if (id === "sabotage") {
    const dist = nums("dist"), charges = play.charges as number, st = bools("stunned"), me = play.me as number;
    return (<div className="flex h-full flex-col gap-2"><Bars values={dist} seats={seats} you={you} max={Math.max(40, ...dist)} unit=" m" /><p className="text-center text-sm text-latte">{st[you] || me - since() > 0 ? "🧊 You are frozen!" : `Sabotage charges: ${"🛠️".repeat(charges) || "none yet"}`}{st.some((x, i) => x && i !== you) ? " · someone is frozen" : ""}</p>
      <div className="flex justify-center gap-3"><Btn big label="Run" cls="bg-[#1f9d55]" onPress={() => send("run")}>RUN</Btn><Btn big label="Sabotage" disabled={charges <= 0} cls="bg-[#b8321a]" onPress={() => send("sab")}>SABOTAGE</Btn></div></div>);
  }
  if (id === "core") {
    const infl = nums("infl"), owner = play.owner as number, hold = nums("hold");
    return (<div className="flex h-full flex-col gap-2"><div className="mx-auto grid h-16 w-16 place-items-center rounded-full border-4 border-[#05030c] text-2xl [@media(max-height:480px)]:h-12 [@media(max-height:480px)]:w-12" style={{ background: owner >= 0 ? seats[owner].color : "#2a2150", boxShadow: owner >= 0 ? `0 0 24px ${seats[owner].color}` : "none" }}>🔆</div>
      <p className="text-center text-sm text-latte" data-testid="core-owner">{owner < 0 ? "The core is unclaimed" : owner === you ? "YOU hold the core!" : `${seats[owner].cs} holds the core`}</p>
      <Bars values={infl} seats={seats} you={you} max={Math.max(40, ...infl)} /><p className="text-center text-xs text-latte">Held: {hold[you]?.toFixed(1)} s</p><div className="flex justify-center"><Btn big label="Charge" cls="bg-[#b8860b]" onPress={() => send("tap")}>CHARGE</Btn></div></div>);
  }
  return null;
}

// ------------------------------------------------------------------------------------------------ the arena
export default function PixelGamesHud({ net }: { net: NetClient }) {
  const { view, since } = useLive(net);
  const send = useCallback((a: string) => net.sendPgmAct(a), [net]);
  const id = (view?.play as P | null)?.id as string | undefined;
  const playing = view?.phase === "play" && view.you !== null && !!view.play;

  useEffect(() => { // keyboard: arrows / WASD, Space or Enter to tap, Q / Shift to sabotage, 1-9 for the surge pads
    if (!playing || !id) return;
    const k = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      let a: string | undefined;
      if (e.key === " " || e.key === "Enter") a = id === "sabotage" ? "run" : "tap";
      else if (e.key === "q" || e.key === "Q" || e.key === "Shift") a = id === "sabotage" ? "sab" : undefined;
      else if (/^[1-9]$/.test(e.key) && id === "surge") a = `n${+e.key - 1}`;
      else if (id === "collapse" || id === "lasers" || id === "mirror") a = KEYS[e.key];
      else if (id === "sabotage" && (e.key === "ArrowRight" || e.key === "d")) a = "run";
      if (a) { e.preventDefault(); e.stopPropagation(); send(a); }
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [playing, id, send]);

  if (!view || view.you === null || view.phase === "lobby") return null;
  const you = view.you, g = view.game, left = Math.max(0, view.left - since());
  const sorted = view.seats.map((s, i) => ({ ...s, i })).sort((a, b) => b.pts - a.pts || a.i - b.i);
  const leave = () => { if (view.phase === "final" || window.confirm("Leave the Vault Circuit? You forfeit your entry and can't win the purse.")) void net.pgmCall("pgm:leave"); };
  const res = view.phase === "result" ? (view.play as { rank: number[]; label: string[]; gain: number[]; code?: string } | null) : null;

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-[#07040f] text-cream [background-image:radial-gradient(circle_at_50%_0%,#2a1a5a,transparent_60%)]" role="dialog" aria-label="Pixel Games: the Vault Circuit" data-testid="pgm-arena">
      <header className="flex items-center gap-3 border-b-2 border-[#3a2d4d] bg-[#05030c] px-3 py-1 pt-[max(0.25rem,env(safe-area-inset-top))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]">
        <span className="font-pixel text-xs text-[#58e1ff]">{PG_LORE.place.toUpperCase()}</span>
        <span className="text-sm text-latte" data-testid="pgm-round">{view.phase === "final" ? "Final standings" : `Round ${view.round}/${view.rounds}${g ? ` · ${g.icon} ${g.name}` : ""}`}</span>
        <span className="ml-auto font-pixel text-sm text-amber" data-testid="pgm-timer">{view.phase === "play" || view.phase === "intro" ? `${secs(left)}s` : ""}</span>
        <span className="text-sm text-cream">You: <b className="text-amber">{view.seats[you].pts}</b> pts</span>
        <button className="px-btn secondary !px-2 !py-0.5 text-sm" onClick={leave} data-testid="pgm-leave">{view.phase === "final" ? "Close" : "Leave"}</button>
      </header>
      <div className="flex min-h-0 flex-1 gap-2 p-2 pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain border-2 border-[#3a2d4d] bg-[#0d0820]/80 p-2">
          {view.phase === "intro" && g && (
            <div className="grid h-full place-content-center gap-2 text-center" data-testid="pgm-intro"><div className="text-5xl">{g.icon}</div><h2 className="font-pixel text-lg text-amber">{g.name}</h2><p className="mx-auto max-w-md text-lg text-cream">{g.rule}</p><p className="text-sm text-latte">Round {view.round} of {view.rounds} · {g.ms / 1000}s · {view.roundPoints} points shared by rank. Starting in {secs(left)}…</p></div>
          )}
          {view.phase === "play" && view.play && <Board key={`${view.round}`} view={view} play={view.play as P} send={send} since={since} />}
          {view.phase === "play" && !view.play && <p className="grid h-full place-content-center text-latte">You forfeited this tournament.</p>}
          {view.phase === "result" && res && (
            <div className="flex h-full flex-col gap-1" data-testid="pgm-result"><h2 className="font-pixel text-sm text-amber">Round {view.round} results</h2>
              <ul className="space-y-0.5 text-sm">{view.seats.map((s, i) => ({ s, i })).sort((a, b) => res.rank[a.i] - res.rank[b.i] || a.i - b.i).map(({ s, i }) => (<li key={i} className={`flex items-center gap-2 px-1 ${i === you ? "bg-[#3a2d4d]" : ""}`}><span className="w-6 text-latte">#{res.rank[i]}</span><span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} /><span className="w-16 truncate">{s.cs}{i === you ? " ★" : ""}</span><span className="flex-1 truncate text-latte">{res.label[i]}</span><span className="text-[#7dff9b]">+{res.gain[i]}</span></li>))}</ul>
              {res.code && <p className="text-xs text-latte">The vault code was {res.code}.</p>}<p className="mt-auto text-xs text-latte">Next round in {secs(left)}s</p></div>
          )}
          {view.phase === "final" && (
            <div className="grid h-full place-content-center gap-2 text-center" data-testid="pgm-final">
              {view.champion ? (<><div className="text-5xl">🏆</div><h2 className="font-pixel text-lg text-amber">Vault Champion: {view.champion.cs}{view.champion.you ? " (YOU!)" : ""}</h2><p className="text-lg text-cream">{view.champion.you ? `The Vault opens: +${fmt(view.champion.payout)} Beans!` : `${view.champion.cs} takes the ${fmt(view.champion.payout)}-Bean purse.`}</p></>) : <p className="text-lg text-cream">{view.note ?? "The Vault Circuit is closed."}</p>}
              <p className="text-sm text-latte">{PG_LORE.host} thanks you for playing. Returning to the lobby in {secs(left)}s.</p></div>
          )}
        </main>
        <aside className="hidden w-44 shrink-0 flex-col border-2 border-[#3a2d4d] bg-[#0d0820]/80 p-2 text-sm min-[560px]:flex" aria-label="Scoreboard" data-testid="pgm-board">
          <h3 className="font-pixel text-[10px] text-[#58e1ff]">CIRCUIT POINTS</h3>
          <ol className="mt-1 min-h-0 flex-1 space-y-0.5 overflow-y-auto">{sorted.map((s, r) => (<li key={s.i} className={`flex items-center gap-1 px-1 ${s.i === you ? "bg-[#3a2d4d]" : ""} ${s.out ? "opacity-50" : ""}`}><span className="w-4 text-latte">{r + 1}</span><span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} /><span className="min-w-0 flex-1 truncate">{s.cs}</span><span className="text-amber">{s.pts}</span></li>))}</ol>
          <p className="mt-1 text-[11px] text-latte">Purse {fmt(view.payout)} Beans</p>
        </aside>
      </div>
    </div>
  );
}
