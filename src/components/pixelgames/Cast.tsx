"use client";
// The Vault Circuit's cast on screen: animated pixel portraits (one rect per art pixel) and a typewriter dialogue box with optional SFX blips.
import { useCallback, useEffect, useRef, useState } from "react";
import { PG_CAST, type Beat, type PgChar, type PgMood } from "@/shared/pgLore";
import { portraitRects } from "@/shared/pgPortraits";

export function Portrait({ who, mood, talking, size = 72 }: { who: PgChar; mood: PgMood; talking: boolean; size?: number }) {
  const [tick, setTick] = useState(0);
  useEffect(() => { const t = window.setInterval(() => setTick((n) => n + 1), 140); return () => window.clearInterval(t); }, []);
  const blink = tick % 23 === 0, open = talking && tick % 2 === 0;
  const c = PG_CAST[who];
  return (
    <div className={`relative shrink-0 border-2 bg-[#05030c] ${who === "vex" ? "pgm-glitch" : who === "architect" ? "pgm-scan" : ""} ${mood === "glitch" ? "pgm-glitch" : ""}`} style={{ width: size, height: size, borderColor: c.color, boxShadow: `0 0 14px ${c.color}55` }} data-testid={`portrait-${who}`} data-mood={mood} aria-label={`${c.name}, ${mood}`} role="img">
      <svg width="100%" height="100%" viewBox="0 0 16 16" shapeRendering="crispEdges">{portraitRects(who, mood, open, blink).map(([x, y, w, h, f], i) => <rect key={i} x={x} y={y} width={w} height={h} fill={f} />)}</svg>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ typewriter + blips
const BLIP_KEY = "pixelcafe.pgm.blips.v1";
const readBlips = () => { try { return localStorage.getItem(BLIP_KEY) !== "off"; } catch { return true; } };
let actx: AudioContext | null = null;
function blip(who: PgChar) {
  try {
    const A = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!A) return;
    actx ??= new A();
    const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime;
    o.type = who === "architect" ? "sine" : who === "vex" ? "sawtooth" : "square";
    o.frequency.value = who === "architect" ? 330 : who === "vex" ? 520 + Math.random() * 120 : 210;
    g.gain.setValueAtTime(0.02, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    o.connect(g).connect(actx.destination); o.start(t); o.stop(t + 0.06);
  } catch { /* no audio: the text still plays */ }
}

/** Reveal text one letter at a time. `full` is true once every letter shows; `finish` jumps to the end. */
export function useTypewriter(text: string, cps = 42) {
  const [n, setN] = useState(0);
  useEffect(() => {
    queueMicrotask(() => setN(0));
    const t = window.setInterval(() => setN((k) => { if (k >= text.length) { window.clearInterval(t); return k; } return k + 1; }), 1000 / cps);
    return () => window.clearInterval(t);
  }, [text, cps]);
  const finish = useCallback(() => setN(text.length), [text]);
  return { shown: text.slice(0, n), full: n >= text.length, finish };
}

/**
 * The dialogue box: portrait on the left, typewriter text on the right. NEXT completes the line, then moves on; after the last line it calls
 * `onEnd` once (the parent decides what that means: the server's phase timer still rules). `resetKey` restarts the script.
 */
export function Dialogue({ beats, resetKey, onEnd, endLabel = "Skip scene", compact }: { beats: Beat[]; resetKey: string; onEnd?: () => void; endLabel?: string; compact?: boolean }) {
  const [idx, setIdx] = useState(0);
  const [sound, setSound] = useState(true);
  useEffect(() => { queueMicrotask(() => { setIdx(0); setSound(readBlips()); }); }, [resetKey]);
  const beat = beats[Math.min(idx, beats.length - 1)];
  const { shown, full, finish } = useTypewriter(beat?.text ?? "");
  const lastLen = useRef(0);
  useEffect(() => { if (beat && sound && shown.length > lastLen.current && shown.length % 3 === 1) blip(beat.who); lastLen.current = shown.length; }, [shown, sound, beat]);
  const last = idx >= beats.length - 1;
  const next = useCallback(() => { if (!full) finish(); else if (!last) setIdx((i) => i + 1); else onEnd?.(); }, [full, finish, last, onEnd]);
  useEffect(() => { // Enter / Space advance the text (the arena's own key handler is off during cutscenes)
    const k = (e: KeyboardEvent) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) { e.preventDefault(); e.stopPropagation(); next(); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [next]);
  if (!beat) return null;
  const c = PG_CAST[beat.who];
  return (
    <div className="flex items-stretch gap-2 border-2 bg-[#07040f]/95 p-2" style={{ borderColor: c.color }} data-testid="dialogue" onPointerDown={(e) => { if ((e.target as HTMLElement).closest("button")) return; next(); }}>
      <Portrait who={beat.who} mood={beat.mood} talking={!full} size={compact ? 56 : 72} />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-baseline gap-2"><span className="font-pixel text-[10px]" style={{ color: c.color }}>{c.name}</span><span className="hidden text-xs text-latte min-[480px]:inline">{c.role}</span>
          <button className="ml-auto text-xs text-latte underline" onClick={() => { const v = !sound; setSound(v); try { localStorage.setItem(BLIP_KEY, v ? "on" : "off"); } catch { /* ignore */ } }} aria-pressed={sound} aria-label="Dialogue sound" data-testid="blip-toggle">{sound ? "🔊" : "🔇"}</button></div>
        <p className="min-h-[2.6em] flex-1 text-base leading-snug text-cream [@media(max-height:480px)]:text-sm" data-testid="dialogue-text" aria-live="polite">{shown}<span className="animate-pulse">{full ? "" : "▌"}</span></p>
        <div className="flex items-center justify-end gap-2">
          <span className="text-[10px] text-latte">{idx + 1}/{beats.length}</span>
          <button className="px-btn !px-3 !py-0.5 text-sm" onClick={next} data-testid="dialogue-next">{!full ? "Next ▶" : last ? `${endLabel} ⏭` : "Next ▶"}</button>
        </div>
      </div>
    </div>
  );
}
