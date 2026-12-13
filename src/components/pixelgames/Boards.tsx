"use client";
// One board (the picture and its touch controls) for each of the ten trials. It only DRAWS what the server sent and sends button names.
import { useState } from "react";
import { freezePad, HEIST_PADS } from "@/shared/pgSims";
import type { PgmView } from "@/shared/pixelgames";

export type P = Record<string, unknown>;
export type BoardProps = { view: PgmView; play: P; send: (a: string) => void; since: () => number };
const ARROW: Record<string, string> = { u: "⬆", d: "⬇", l: "⬅", r: "➡", U: "⬆", D: "⬇", L: "⬅", R: "➡" };
const num = (p: P, k: string) => (p[k] as number) ?? 0;
const arr = <T,>(p: P, k: string) => ((p[k] as T[]) ?? []);

export function Btn({ children, onPress, cls = "", disabled, label, big, wide }: { children: React.ReactNode; onPress: () => void; cls?: string; disabled?: boolean; label: string; big?: boolean; wide?: boolean }) {
  return (
    <button type="button" aria-label={label} disabled={disabled} onPointerDown={(e) => { e.preventDefault(); if (!disabled) onPress(); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") e.preventDefault(); }}
      className={`select-none touch-manipulation border-2 border-[#05030c] font-pixel text-cream shadow-[3px_3px_0_#05030c] active:translate-y-px active:shadow-none disabled:opacity-40 ${big ? `min-h-12 ${wide ? "px-6" : "px-4"} text-sm [@media(max-height:480px)]:min-h-11` : "h-11 min-w-11 text-lg [@media(max-height:480px)]:h-10 [@media(max-height:480px)]:min-w-10"} ${cls || "bg-[#3a2d4d]"}`}>{children}</button>
  );
}
export const DPad = ({ send, prefix = "" }: { send: (a: string) => void; prefix?: string }) => (
  <div className="grid grid-cols-3 gap-1" role="group" aria-label="Direction pad">
    <span /><Btn label="Up" onPress={() => send(prefix + "u")}>⬆</Btn><span />
    <Btn label="Left" onPress={() => send(prefix + "l")}>⬅</Btn><Btn label="Down" onPress={() => send(prefix + "d")}>⬇</Btn><Btn label="Right" onPress={() => send(prefix + "r")}>➡</Btn>
  </div>
);
const cd = (ms: number, since: () => number) => Math.max(0, ms - since());
const Bar = ({ f, color, h = "h-2.5" }: { f: number; color: string; h?: string }) => <div className={`w-full bg-[#05030c] ${h}`}><div className="h-full" style={{ width: `${Math.max(0, Math.min(1, f)) * 100}%`, background: color }} /></div>;

export function Bars({ values, seats, you, max, unit = "" }: { values: number[]; seats: PgmView["seats"]; you: number; max: number; unit?: string }) {
  return (
    <ul className="flex min-h-0 flex-col justify-center gap-0.5">
      {seats.map((s, i) => (
        <li key={i} className="flex items-center gap-1 text-xs leading-none">
          <span className={`w-14 shrink-0 truncate ${i === you ? "text-amber" : "text-latte"}`}>{s.cs}{i === you ? " ★" : ""}</span>
          <span className="relative h-2.5 flex-1 bg-[#05030c]"><span className="absolute inset-y-0 left-0" style={{ width: `${Math.max(0, Math.min(100, ((values[i] ?? 0) / Math.max(1, max)) * 100))}%`, background: s.color }} /></span>
          <span className="w-12 shrink-0 text-right text-cream">{values[i] ?? 0}{unit}</span>
        </li>
      ))}
    </ul>
  );
}

/** A grid of tiles; `cell(k)` gives the extra classes and the contents of tile k. */
function Tiles({ w, h = w, size = "h-11 w-11", cell }: { w: number; h?: number; size?: string; cell: (k: number) => { cls: string; body?: React.ReactNode } }) {
  return (
    <div className="grid gap-0.5" style={{ gridTemplateColumns: `repeat(${w}, minmax(0, 1fr))` }}>
      {Array.from({ length: w * h }, (_, k) => { const c = cell(k); return <div key={k} className={`relative grid place-items-center border border-[#05030c] ${size} [@media(max-height:480px)]:h-8 [@media(max-height:480px)]:w-8 ${c.cls}`}>{c.body}</div>; })}
    </div>
  );
}
const Dots = ({ at, seats, you, alive, carry }: { at: number[]; seats: PgmView["seats"]; you: number; alive?: boolean[]; carry?: number[] }) => (
  <span className="flex flex-wrap items-center justify-center gap-px">{at.map((_, i) => (alive && !alive[i] ? null : <span key={i} title={seats[i].cs} className={`grid h-3 w-3 place-items-center rounded-full border border-black text-[8px] leading-none text-black ${i === you ? "ring-2 ring-white" : ""}`} style={{ background: seats[i].color }}>{carry?.[i] ? carry[i] : ""}</span>))}</span>
);

export function Board({ view, play, send, since }: BoardProps) {
  const you = view.you ?? 0, seats = view.seats, id = play.id as string, t0 = num(play, "t");
  const [armed, setArmed] = useState(false); // Grid Collapse: the next direction is a dash
  const stun = num(play, "stunned") - since() > 0 || num(play, "me") - since() > 0;

  if (id === "freeze") {
    const go = play.go as boolean, scan = play.scan as boolean, dist = arr<number>(play, "dist"), lane = arr<number>(play, "lane"), stam = num(play, "stamina"), lanes = num(play, "lanes"), cost = num(play, "dashCost");
    const me = dist[you] ?? 0;
    return (<div className="flex h-full flex-col gap-1.5">
      <div className={`grid h-12 place-items-center border-4 border-[#05030c] font-pixel text-xl text-white ${scan ? "animate-pulse bg-[#c28a00]" : go ? "bg-[#1f9d55]" : "bg-[#d9304a]"} [@media(max-height:480px)]:h-9`} data-testid="signal">{scan ? "SCAN…" : go ? "GO" : "FREEZE"}{stun ? " · STUNNED" : ""}</div>
      <div className="flex flex-col gap-0.5" data-testid="freeze-lanes">{Array.from({ length: lanes }, (_, l) => (
        <div key={l} className={`flex gap-px border ${lane[you] === l ? "border-[#58e1ff]" : "border-transparent"}`}>{Array.from({ length: 12 }, (_, k) => { const pos = me + k, v = freezePad(l, pos); return <span key={k} className={`grid h-5 flex-1 place-items-center text-[10px] ${v > 0 ? "bg-[#1f6d4a] text-[#aaffcc]" : v < 0 ? "bg-[#7a1f2f] text-[#ffb0b8]" : "bg-[#14102a] text-[#444]"}`}>{k === 0 && lane[you] === l ? "★" : v ? (v > 0 ? `+${v}` : v) : ""}</span>; })}</div>))}</div>
      <Bars values={dist} seats={seats} you={you} max={Math.max(40, ...dist)} unit=" m" />
      <div className="flex items-center justify-center gap-2"><div className="w-24"><Bar f={stam / 100} color="#58e1ff" /><span className="text-[10px] text-latte">stamina</span></div>
        <Btn label="Lane up" onPress={() => send("u")}>▲</Btn><Btn label="Lane down" onPress={() => send("d")}>▼</Btn>
        <Btn big label="Dash" disabled={stam < cost} cls="bg-[#1b6fb0]" onPress={() => send("dash")}>DASH</Btn>
        <Btn big wide label="Advance" cls={go ? "bg-[#1f9d55]" : "bg-[#5a2330]"} onPress={() => send("tap")}>ADVANCE</Btn></div></div>);
  }
  if (id === "collapse") {
    const tiles = arr<number>(play, "tiles"), pos = arr<number>(play, "pos"), alive = arr<boolean>(play, "alive"), w = num(play, "w"), ring = play.ringIn as number | null, dashIn = cd(num(play, "dashIn"), since);
    const go = (d: string) => { send(armed ? "d" + d : d); setArmed(false); };
    return (<div className="flex h-full items-center justify-center gap-3"><div className="flex flex-col items-center gap-1"><div data-testid="collapse-grid"><Tiles w={w} cell={(k) => ({ cls: ["bg-[#2a3a6a]", "animate-pulse bg-[#ff8a4a]", "bg-[#05030c]", "bg-[#05030c] opacity-30", "bg-[#4a5a8a] [background-image:linear-gradient(135deg,transparent_45%,#05030c_46%,#05030c_54%,transparent_55%)]"][tiles[k]], body: <Dots at={pos.map((p) => p)} seats={seats} you={you} alive={alive.map((a, i) => a && pos[i] === k)} /> })} /></div>
        {ring !== null && <p className="animate-pulse text-xs text-[#ff8a4a]">Outer ring falls in {Math.ceil((ring - since()) / 1000)}s</p>}</div>
      <div className="flex flex-col items-center gap-1"><DPadArm go={go} /><Btn big label="Dash" disabled={dashIn > 0} cls={armed ? "bg-[#1b8fb0]" : "bg-[#3a2d4d]"} onPress={() => setArmed((a) => !a)}>{armed ? "DASH ✔" : dashIn > 0 ? `DASH ${Math.ceil(dashIn / 1000)}s` : "DASH"}</Btn></div></div>);
  }
  if (id === "hotcore") {
    const holder = num(play, "holder"), alive = arr<boolean>(play, "alive"), charge = num(play, "charge"), need = num(play, "need"), mine = holder === you, fuse = num(play, "fuse"), ot = play.overtime as boolean;
    const steal = cd(num(play, "stealIn"), since), par = cd(num(play, "parryIn"), since), parrying = play.parrying as boolean, dead = !alive[you];
    const R = 40, C = Math.PI * R;
    return (<div className="flex h-full flex-col items-center gap-1">
      <svg viewBox="0 0 100 56" className="h-20 w-40 [@media(max-height:480px)]:h-14" aria-label="Fuse"><path d="M10 50 A40 40 0 0 1 90 50" fill="none" stroke="#1a1430" strokeWidth="8" /><path d="M10 50 A40 40 0 0 1 90 50" fill="none" stroke={ot ? "#ff2a4a" : "#ff8a4a"} strokeWidth="8" strokeDasharray={`${C * fuse} ${C}`} data-testid="fuse-arc" /><text x="50" y="46" textAnchor="middle" fontSize="14" fill="#fff">{ot ? "OVERTIME" : "☢️"}</text></svg>
      <div className="flex flex-wrap items-center justify-center gap-1">{seats.map((s, i) => (<span key={i} className={`border-2 px-1.5 py-0.5 text-xs ${!alive[i] ? "border-[#333] text-[#666] line-through" : holder === i ? "animate-pulse border-[#ff5a3a] bg-[#5a1a10] text-white" : "border-[#05030c] bg-[#2a2150] text-cream"}`}>{holder === i && alive[i] ? "☢️ " : ""}{s.cs}{i === you ? " ★" : ""}</span>))}</div>
      <p className="text-center text-sm text-cream" data-testid="hot-hint">{dead ? "You are out. Watch the blast." : stun ? "Stunned by a parry!" : mine ? "THE CORE IS ON YOU: charge or parry!" : "Steal it, or stay ready."}</p>
      <div className="h-3 w-56 max-w-full bg-[#05030c]"><div className="h-full bg-[#ff5a3a]" style={{ width: `${mine ? (charge / need) * 100 : 0}%` }} /></div>
      <div className="flex justify-center gap-2"><Btn big label="Charge" disabled={!mine || dead || !!play.locked} cls="bg-[#b8321a]" onPress={() => send("tap")}>CHARGE</Btn>
        <Btn big label="Steal" disabled={mine || dead} cls="bg-[#1b6fb0]" onPress={() => send("dash")}>{steal > 0 ? `STEAL ${Math.ceil(steal / 1000)}s` : "STEAL"}</Btn>
        <Btn big label="Parry" disabled={dead} cls={parrying ? "bg-[#1b8fb0]" : "bg-[#3a6a2d]"} onPress={() => send("par")}>{par > 0 ? `PARRY ${Math.ceil(par / 1000)}s` : "PARRY"}</Btn></div></div>);
  }
  if (id === "overclock") {
    const pts = arr<number>(play, "pts"), pos = num(play, "pos"), green = num(play, "green"), gold = num(play, "gold"), mult = num(play, "mult"), streak = num(play, "streak"), zap = cd(num(play, "zapIn"), since), jit = play.jittered as boolean;
    return (<div className="flex h-full flex-col gap-1.5">
      <div className="relative mx-auto h-9 w-full max-w-md bg-[#05030c]" data-testid="pulse"><div className="absolute inset-y-0 bg-[#1f9d55]/60" style={{ left: `${(0.5 - green) * 100}%`, width: `${green * 200}%` }} /><div className="absolute inset-y-0 bg-[#ffd23f]" style={{ left: `${(0.5 - gold) * 100}%`, width: `${gold * 200}%` }} /><div className={`absolute inset-y-0 w-1.5 bg-white ${jit ? "animate-pulse" : ""}`} style={{ left: `${pos * 100}%` }} /></div>
      <p className="text-center text-sm text-cream">Streak {streak} · multiplier <b className="text-amber">x{mult}</b>{jit ? " · your needle is jittering!" : ""}</p>
      <Bars values={pts} seats={seats} you={you} max={Math.max(30, ...pts)} />
      <div className="flex justify-center gap-2"><Btn big wide label="Lock" cls="bg-[#1b8fb0]" onPress={() => send("tap")}>⚡ LOCK</Btn><Btn big label="Zap" disabled={zap > 0} cls="bg-[#b8321a]" onPress={() => send("zap")}>{zap > 0 ? `ZAP ${Math.ceil(zap / 1000)}s` : "ZAP LEADER"}</Btn></div></div>);
  }
  if (id === "lasers") {
    const rows = arr<{ m: number; n: number }>(play, "rows"), row = arr<number>(play, "row"), col = arr<number>(play, "col"), fin = arr<boolean>(play, "fin"), cols = num(play, "cols"), total = num(play, "rowsTotal"), shard = arr<number>(play, "shard"), phasing = play.phasing as boolean, phase = cd(num(play, "phaseIn"), since);
    return (<div className="flex h-full items-center justify-center gap-3"><div className="flex flex-col-reverse gap-px" data-testid="laser-grid">{rows.map((r, ri) => (<div key={ri} className="flex gap-px">{Array.from({ length: cols }, (_, c) => (<div key={c} className={`relative grid h-4 w-9 place-items-center text-[10px] ${ri === total ? "bg-[#1f9d55]/60" : ri === 0 ? "bg-[#2a3a6a]" : r.m & (1 << c) ? "bg-[#ff2a4a]" : "bg-[#1a1430]"}`}>{shard[ri] === c ? <span className="text-[#ffd23f]">◆</span> : null}{seats.map((s, i) => (row[i] === ri && col[i] === c && !(fin[i] && ri !== total) ? <span key={i} className={`absolute h-3 w-3 rounded-full border border-black ${i === you ? "ring-1 ring-white" : ""} ${i === you && phasing ? "opacity-50" : ""}`} style={{ background: s.color }} /> : null))}</div>))}</div>))}</div>
      <div className="flex flex-col items-center gap-1"><DPad send={send} /><Btn big label="Phase" disabled={phase > 0} cls="bg-[#6a2db0]" onPress={() => send("p")}>{phase > 0 ? `PHASE ${Math.ceil(phase / 1000)}s` : "PHASE"}</Btn></div></div>);
  }
  if (id === "heist") {
    const w = num(play, "w"), h = num(play, "h"), cores = arr<{ x: number; y: number }>(play, "cores"), px = arr<number>(play, "px"), py = arr<number>(play, "py"), carry = arr<number>(play, "carry"), pts = arr<number>(play, "pts"), immune = arr<boolean>(play, "immune");
    return (<div className="flex h-full items-center justify-center gap-3"><div data-testid="heist-grid"><Tiles w={w} h={h} size="h-10 w-10" cell={(k) => { const x = k % w, y = Math.floor(k / w), pad = HEIST_PADS.some(([a, b]) => a === x && b === y), at = px.map((_, i) => (px[i] === x && py[i] === y ? i : -1)).filter((i) => i >= 0);
        return { cls: pad ? "bg-[#1f6d4a] shadow-[inset_0_0_8px_#7dff9b]" : "bg-[#1a1838]", body: (<>{cores.some((c) => c.x === x && c.y === y) && <span className="absolute text-lg text-[#58e1ff]">◆</span>}{pad && <span className="absolute text-[9px] text-[#aaffcc]">BANK</span>}{at.map((i) => <span key={i} title={seats[i].cs} className={`z-10 grid h-4 w-4 place-items-center rounded-full border border-black text-[10px] font-bold text-black ${i === you ? "ring-2 ring-white" : ""} ${immune[i] ? "opacity-60" : ""}`} style={{ background: seats[i].color }}>{carry[i] || ""}</span>)}</>) }; }} /></div>
      <div className="flex flex-col items-center gap-1"><p className="text-sm text-cream" data-testid="heist-hint">Carrying <b className="text-amber">{carry[you] ?? 0}</b>/{num(play, "max")}{(carry[you] ?? 0) > 0 ? " · slowed" : ""}</p><div className="w-40"><Bars values={pts} seats={seats} you={you} max={Math.max(300, ...pts)} /></div><DPad send={send} /></div></div>);
  }
  if (id === "mirror") {
    const level = num(play, "level"), show = (play.show as string) ?? "", prog = num(play, "prog"), lives = num(play, "lives"), readyIn = num(play, "readyIn"), sm = num(play, "showMs"), need = num(play, "need"), out = arr<boolean>(play, "out")[you], pts = arr<number>(play, "pts");
    const left = readyIn - since(), cur = t0 + since(), showStart = t0 + readyIn - level * sm, idx = Math.floor((cur - showStart) / sm);
    const waiting = left > 0, ch = idx >= 0 && idx < level ? show[idx] : "", decoy = ch !== "" && ch === ch.toUpperCase();
    return (<div className="flex h-full items-center justify-center gap-4"><div className="flex flex-col items-center gap-1.5"><p className="text-base text-cream" data-testid="mirror-hint">Wave {level} · {"❤".repeat(lives) || "💀"} · {pts[you] ?? 0} pts</p>
      <div className={`grid h-20 w-20 place-items-center border-4 text-5xl [@media(max-height:480px)]:h-16 [@media(max-height:480px)]:w-16 ${decoy ? "border-[#ff2a4a] bg-[#4a1020] text-[#ff6a7a]" : "border-[#05030c] bg-[#2a2150] text-white"}`} data-testid="mirror-show">{out ? "✖" : waiting && ch ? ARROW[ch] : waiting ? "…" : "?"}</div>
      <p className="text-center text-xs text-latte">{out ? "You are out." : waiting ? (decoy ? "Decoy! Do not enter this one." : "Watch…") : "Enter it REVERSED, skipping decoys"}</p>
      <div className="flex gap-1">{Array.from({ length: need }, (_, k) => <span key={k} className={`h-2 w-2 rounded-full ${k < prog ? "bg-[#7dff9b]" : "bg-[#444]"}`} />)}</div></div><DPad send={send} /></div>);
  }
  if (id === "surge") {
    const w = num(play, "w"), warn = arr<number>(play, "warn"), cells = arr<number>(play, "cells"), pos = arr<number>(play, "pos"), pts = arr<number>(play, "pts"), air = arr<boolean>(play, "air"), jump = cd(num(play, "jumpIn"), since);
    return (<div className="flex h-full items-center justify-center gap-3"><div data-testid="surge-grid"><Tiles w={w} size="h-12 w-12" cell={(k) => ({ cls: warn[k] ? "animate-pulse bg-[#ff6a1a]" : "bg-[#1a1838]", body: (<>{cells.includes(k) && <span className="absolute text-lg text-[#ffd23f]">⚡</span>}{warn[k] ? <span className="absolute text-[10px] text-white">⚠</span> : null}<Dots at={pos} seats={seats} you={you} alive={pos.map((p, i) => p === k && !air[i])} /></>) })} /></div>
      <div className="flex flex-col items-center gap-1"><div className="w-36"><Bars values={pts} seats={seats} you={you} max={Math.max(40, ...pts)} /></div>{stun && <p className="text-xs text-[#ff8a4a]">Stunned!</p>}<DPad send={send} /><Btn big label="Jump" disabled={jump > 0} cls="bg-[#b8860b]" onPress={() => send("j")}>{jump > 0 ? `JUMP ${Math.ceil(jump / 1000)}s` : "JUMP"}</Btn></div></div>);
  }
  if (id === "sabotage") {
    const dist = arr<number>(play, "dist"), lane = arr<number>(play, "lane"), obstacles = arr<{ at: number; m: number }>(play, "obstacles"), switches = arr<{ at: number; lane: number }>(play, "switches"), barriers = arr<{ lane: number; at: number; mine: boolean }>(play, "barriers"), lanes = num(play, "lanes"), p = dist[you] ?? 0;
    return (<div className="flex h-full flex-col gap-1"><div className="flex flex-col gap-0.5" data-testid="sab-lanes">{Array.from({ length: lanes }, (_, l) => (
      <div key={l} className={`flex gap-px border ${lane[you] === l ? "border-[#58e1ff]" : "border-transparent"}`}>{Array.from({ length: 18 }, (_, k) => { const pos = p - 2 + k, ob = obstacles.some((o) => o.at === pos && o.m & (1 << l)), sw = switches.some((s) => s.at === pos && s.lane === l), ba = barriers.find((b) => b.at === pos && b.lane === l);
        const here = seats.map((_, i) => (dist[i] === pos && lane[i] === l ? i : -1)).filter((i) => i >= 0);
        return <span key={k} className={`relative grid h-6 flex-1 place-items-center text-[11px] ${ob ? "bg-[#7a3a1f]" : ba ? "bg-[#7a1f6f]" : "bg-[#14102a]"}`}>{ob ? "🚧" : ba ? "⛔" : sw ? "🔘" : ""}{here.map((i) => <span key={i} className={`absolute h-3 w-3 rounded-full border border-black ${i === you ? "ring-1 ring-white" : ""}`} style={{ background: seats[i].color }} />)}</span>; })}</div>))}</div>
      <p className="text-center text-xs text-latte">{stun ? "🧊 You are stunned!" : "🔘 switches drop barriers on rivals · 🚧 obstacles · ⛔ barriers"}</p>
      <Bars values={dist} seats={seats} you={you} max={Math.max(60, ...dist)} unit=" m" />
      <div className="flex justify-center gap-2"><Btn label="Lane up" onPress={() => send("u")}>▲</Btn><Btn label="Lane down" onPress={() => send("d")}>▼</Btn><Btn big wide label="Run" cls="bg-[#1f9d55]" onPress={() => send("run")}>RUN</Btn></div></div>);
  }
  if (id === "core") {
    const w = num(play, "w"), pos = arr<number>(play, "pos"), alive = arr<boolean>(play, "alive"), infl = arr<number>(play, "infl"), owner = num(play, "owner"), hold = arr<number>(play, "hold"), warn = arr<number>(play, "warn"), voids = arr<boolean>(play, "void"), near = play.near as boolean, ot = play.overtime as boolean, ring = play.ringIn as number | null;
    return (<div className="flex h-full items-center justify-center gap-3"><div className="flex flex-col items-center gap-1"><div data-testid="core-grid"><Tiles w={w} size="h-10 w-10" cell={(k) => ({ cls: voids[k] ? "bg-[#05030c] opacity-30" : warn[k] ? "animate-pulse bg-[#ff2a4a]" : k === 12 ? "bg-[#3a2d6a] shadow-[inset_0_0_10px_#ffd23f]" : [6, 7, 8, 11, 13, 16, 17, 18].includes(k) ? "bg-[#2a2150]" : "bg-[#1a1838]", body: (<>{k === 12 && <span className="absolute text-lg">🔆</span>}<Dots at={pos} seats={seats} you={you} alive={alive.map((a, i) => a && pos[i] === k)} /></>) })} /></div>
      {ring !== null && <p className="animate-pulse text-xs text-[#ff8a4a]">The arena shrinks in {Math.ceil((ring - since()) / 1000)}s</p>}</div>
      <div className="flex w-40 flex-col items-center gap-1"><p className="text-center text-xs text-latte" data-testid="core-owner">{ot ? "OVERTIME x2 · " : ""}{owner < 0 ? "Core unclaimed" : owner === you ? "YOU hold the core!" : `${seats[owner].cs} holds it`}</p><Bars values={infl} seats={seats} you={you} max={Math.max(40, ...infl)} /><p className="text-xs text-latte">Held {(hold[you] ?? 0).toFixed(1)} s{stun ? " · stunned" : ""}</p><DPad send={send} /><Btn big label="Charge" disabled={!near || !alive[you]} cls="bg-[#b8860b]" onPress={() => send("tap")}>{near ? "CHARGE" : "GET CLOSER"}</Btn></div></div>);
  }
  return null;
}

function DPadArm({ go }: { go: (d: string) => void }) {
  return (
    <div className="grid grid-cols-3 gap-1" role="group" aria-label="Direction pad">
      <span /><Btn label="Up" onPress={() => go("u")}>⬆</Btn><span />
      <Btn label="Left" onPress={() => go("l")}>⬅</Btn><Btn label="Down" onPress={() => go("d")}>⬇</Btn><Btn label="Right" onPress={() => go("r")}>➡</Btn>
    </div>
  );
}
