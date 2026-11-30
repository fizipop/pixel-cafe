"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ARROW_GLYPH, type BombView } from "@/shared/party/bomb";
import { useRemaining, type GameProps } from "./ui";

const STAGE = ["Fuse: long", "Fuse: short", "Fuse: SHORT!", "ABOUT TO BLOW!"];
const STAGE_COLOR = ["text-mint", "text-amber", "text-ember", "text-ember animate-pulse"];
const KEYMAP: Record<string, string> = { ArrowUp: "U", ArrowDown: "D", ArrowLeft: "L", ArrowRight: "R", w: "U", s: "D", a: "L", d: "R", W: "U", S: "D", A: "L", D: "R" };

/** Pass the Bomb (Hot Potato): solve the prompt to pass it. The fuse time is secret; only how close it is. */
export default function BombGame({ view, game, net, sfx }: GameProps<BombView>) {
  const mine = view.mySeat === game.holder && game.phase === "play";
  const [text, setText] = useState("");
  const [keys, setKeys] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const prompt = game.prompt;
  const key = `${game.passes}:${game.holder}:${game.phase}`;
  const lockLeft = useRemaining(view, game.lockedUntil);

  const send = useCallback(async (answer: string) => {
    const r = await net.pty("pty:act", { answer });
    if (r.ok) { sfx("coin"); setErr(null); } else { sfx("lose"); setErr(r.reason); }
    setText(""); setKeys("");
  }, [net, sfx]);

  useEffect(() => { queueMicrotask(() => { setText(""); setKeys(""); setErr(null); if (mine) input.current?.focus(); }); }, [key, mine]);
  useEffect(() => { if (game.phase === "boom") sfx("boom"); }, [game.phase, game.boom, sfx]);
  // key sequences are typed with the arrow keys / WASD
  useEffect(() => {
    if (!mine || prompt?.kind !== "keys") return;
    const onKey = (e: KeyboardEvent) => {
      const k = KEYMAP[e.key]; if (!k) return;
      e.preventDefault();
      setKeys((cur) => {
        const next = cur + k;
        if (next.length >= prompt.text.split(" ").length) { queueMicrotask(() => void send(next)); return ""; }
        return next;
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mine, prompt, send]);

  const n = view.roster.length;
  return (
    <div>
      <p className={`mb-2 text-center font-pixel text-xs ${STAGE_COLOR[game.fuse]}`} role="status">{game.phase === "play" ? STAGE[game.fuse] : game.phase === "boom" ? "💥 BOOM! 💥" : "Game over"}</p>
      <div className="relative mx-auto mb-3 h-64 w-full max-w-md" aria-label="The circle">
        {view.roster.map((r, i) => {
          const a = (i / n) * Math.PI * 2 - Math.PI / 2;
          const x = 50 + Math.cos(a) * 38, y = 50 + Math.sin(a) * 38;
          const has = game.holder === i && game.phase !== "over";
          return (
            <div key={i} className={`absolute -translate-x-1/2 -translate-y-1/2 text-center ${game.alive[i] ? "" : "opacity-40"}`} style={{ left: `${x}%`, top: `${y}%` }}>
              <div className={`text-3xl ${has ? "animate-bounce" : ""}`}>{!game.alive[i] ? "💀" : has ? (game.phase === "boom" ? "💥" : "💣") : r.bot ? "🤖" : "🙂"}</div>
              <div className={`px-2 text-lg ${has ? "bg-amber text-espresso" : r.mine ? "bg-bark text-cream" : "bg-espresso/70 text-latte"}`}>{r.name}{r.mine ? " (you)" : ""}</div>
            </div>
          );
        })}
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-center text-latte"><div className="text-sm">passes</div><div className="font-pixel text-lg text-cream">{game.passes}</div></div>
      </div>
      <p className="mb-2 text-center text-xl text-cream" aria-live="polite">{game.msg}</p>
      {prompt && (
        <div className={`mx-auto max-w-md border-4 p-4 text-center ${mine ? "border-amber bg-bark" : "border-bark bg-espresso/70"}`}>
          <p className="mb-1 text-latte">{mine ? "You have the bomb! Solve it:" : `${view.roster[game.holder]?.name} is solving…`}</p>
          <p className="text-3xl text-cream" aria-label="Prompt">{prompt.text}</p>
          {mine && prompt.kind !== "keys" && (
            <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void send(text); }}>
              <input ref={input} className="px-input flex-1 !text-2xl" value={text} onChange={(e) => setText(e.target.value)} maxLength={24} autoComplete="off" aria-label="Your answer" inputMode={prompt.kind === "math" ? "numeric" : "text"} />
              <button className="px-btn" type="submit" disabled={!text.trim() || (lockLeft ?? 0) > 0}>Pass!</button>
            </form>
          )}
          {mine && prompt.kind === "keys" && (
            <div className="mt-3">
              <p className="mb-1 text-2xl text-amber" aria-label="Typed so far">{keys ? keys.split("").map((k) => ARROW_GLYPH[k]).join(" ") : "…"}</p>
              <div className="flex justify-center gap-2" role="group" aria-label="Arrow keys">
                {(["L", "U", "D", "R"] as const).map((k) => (
                  <button key={k} className="px-btn !px-4 !py-2 !text-xl" onClick={() => setKeys((cur) => { const nx = cur + k; if (nx.length >= prompt.text.split(" ").length) { queueMicrotask(() => void send(nx)); return ""; } return nx; })} aria-label={`Arrow ${ARROW_GLYPH[k]}`}>{ARROW_GLYPH[k]}</button>
                ))}
              </div>
              <p className="mt-1 text-sm text-latte">Type the arrows in order (arrow keys or WASD).</p>
            </div>
          )}
        </div>
      )}
      {err && <p className="mt-2 text-center text-ember" role="alert">{err}</p>}
    </div>
  );
}
