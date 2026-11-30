"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { BRUSHES, CANVAS, PALETTE, type DrawOp, type SketchView, type Stroke } from "@/shared/party/sketch";
import type { PartyDraw } from "@/shared/protocol";
import { PlayerStrip, TimerBar, useRemaining, type GameProps } from "./ui";

const SCALE = 3;
const ERASER_BG = "#ffffff";

function paint(c: CanvasRenderingContext2D, ops: DrawOp[]) {
  c.fillStyle = ERASER_BG; c.fillRect(0, 0, CANVAS.w, CANVAS.h);
  c.lineCap = "round"; c.lineJoin = "round";
  for (const o of ops) {
    if (o.k === "clear") { c.fillStyle = ERASER_BG; c.fillRect(0, 0, CANVAS.w, CANVAS.h); continue; }
    drawStroke(c, o.s);
  }
}
function drawStroke(c: CanvasRenderingContext2D, s: Stroke) {
  c.strokeStyle = s.e ? ERASER_BG : PALETTE[s.c];
  c.fillStyle = c.strokeStyle;
  c.lineWidth = s.e ? BRUSHES[s.w] * 1.5 : BRUSHES[s.w];
  c.lineCap = "round"; c.lineJoin = "round";
  c.beginPath();
  c.moveTo(s.p[0], s.p[1]);
  if (s.p.length === 2) c.lineTo(s.p[0] + 0.01, s.p[1]);
  for (let i = 2; i < s.p.length; i += 2) c.lineTo(s.p[i], s.p[i + 1]);
  c.stroke();
}

/** Pixel Sketch: a shared canvas. The drawer picks a word and draws; everybody else guesses in the box below. */
export default function SketchGame({ view, game, net, sfx }: GameProps<SketchView>) {
  const left = useRemaining(view, game.deadline);
  const canvas = useRef<HTMLCanvasElement>(null);
  const ops = useRef<DrawOp[]>([]);
  const imDrawer = view.mySeat === game.drawer;
  const [color, setColor] = useState(0);
  const [brush, setBrush] = useState(1);
  const [eraser, setEraser] = useState(false);
  const [guess, setGuess] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const cur = useRef<{ pts: number[]; sent: number; timer: number } | null>(null);
  const feedEnd = useRef<HTMLLIElement>(null);

  const redraw = useCallback(() => { const c = canvas.current?.getContext("2d"); if (c) paint(c, ops.current); }, []);
  const resync = useCallback(async () => {
    const r = await net.pty<{ ops: DrawOp[] }>("pty:canvas");
    if (r.ok) { ops.current = r.ops; redraw(); }
  }, [net, redraw]);

  // strokes from the server (everyone but the drawer)
  useEffect(() => net.on("pty:draw", (d: PartyDraw) => {
    if (d.from === 0) ops.current = [...d.ops];
    else if (d.from === ops.current.length) ops.current = [...ops.current, ...d.ops];
    else { void resync(); return; }
    redraw();
  }), [net, redraw, resync]);
  // a new round starts a clean canvas; a late joiner (or a gap) fetches the picture
  const roundKey = `${game.round}`;
  useEffect(() => { ops.current = [{ k: "clear" }]; queueMicrotask(redraw); }, [roundKey, redraw]);
  useEffect(() => { if (game.phase === "draw" && !imDrawer && ops.current.length !== game.drawN) queueMicrotask(() => void resync()); }, [game.phase, game.drawN, imDrawer, resync]);
  useEffect(() => { feedEnd.current?.scrollIntoView({ block: "nearest" }); }, [game.feed.length]);
  const lastCorrect = useRef(false);
  const meCorrect = game.correct[view.mySeat];
  useEffect(() => { if (meCorrect && !lastCorrect.current) sfx("win"); lastCorrect.current = !!meCorrect; }, [meCorrect, sfx]);
  useEffect(() => { if (game.phase === "reveal") sfx("drawReveal"); }, [game.phase, sfx]);

  const sendChunk = useCallback(async (final: boolean) => {
    const s = cur.current; if (!s) return;
    const from = Math.max(0, s.sent - 2); // overlap one point so chunks join up
    const p = s.pts.slice(from);
    if (p.length >= 2 && s.pts.length > s.sent) {
      s.sent = s.pts.length;
      const stroke = { c: color, w: brush, e: eraser, p };
      const r = await net.pty("pty:act", { type: "stroke", stroke });
      if (!r.ok) setErr(r.reason);
    }
    if (final) { window.clearInterval(s.timer); cur.current = null; }
  }, [brush, color, eraser, net]);

  const at = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * CANVAS.w), Math.round(((e.clientY - r.top) / r.height) * CANVAS.h)];
  };
  const down = (e: React.PointerEvent) => {
    if (!imDrawer || game.phase !== "draw") return;
    (e.target as Element).setPointerCapture(e.pointerId);
    const [x, y] = at(e);
    cur.current = { pts: [x, y], sent: 0, timer: window.setInterval(() => void sendChunk(false), 140) };
  };
  const move = (e: React.PointerEvent) => {
    const s = cur.current; if (!s) return;
    const [x, y] = at(e);
    if (Math.abs(x - s.pts[s.pts.length - 2]) + Math.abs(y - s.pts[s.pts.length - 1]) < 1) return;
    if (s.pts.length < 400) s.pts.push(x, y);
    const c = canvas.current?.getContext("2d");
    if (c) { const n = s.pts.length; drawStroke(c, { c: color, w: brush, e: eraser, p: n >= 4 ? s.pts.slice(n - 4) : [x, y] }); }
  };
  const up = () => {
    const s = cur.current; if (!s) return;
    if (s.pts.length === 2) s.pts.push(s.pts[0], s.pts[1]); // a dot
    const strokeOp: Stroke = { c: color, w: brush, e: eraser, p: s.pts };
    ops.current = [...ops.current, { k: "stroke", s: strokeOp }];
    void sendChunk(true).then(() => redraw());
  };
  useEffect(() => () => { if (cur.current) window.clearInterval(cur.current.timer); }, []);

  const clear = async () => { ops.current = [...ops.current, { k: "clear" }]; redraw(); const r = await net.pty("pty:act", { type: "clear" }); if (!r.ok) setErr(r.reason); };
  const submit = async () => {
    const t = guess.trim(); if (!t) return;
    setGuess("");
    const r = await net.pty("pty:act", { type: "guess", text: t });
    if (!r.ok) setErr(r.reason); else setErr(null);
  };
  const drawerName = view.roster[game.drawer]?.name ?? "";

  return (
    <div>
      <PlayerStrip view={view} highlight={game.drawer} extra={(i) => <span><b>{game.scores[i]}</b>{game.correct[i] ? " ✔" : ""}{game.gain && game.gain[i] > 0 ? <span className="text-mint"> +{game.gain[i]}</span> : ""}{i === game.drawer ? " ✏️" : ""}</span>} />
      <div className="mb-2 flex flex-wrap items-center justify-between text-latte">
        <span>Round {game.round} / {game.rounds}</span>
        <span className="font-pixel text-sm tracking-widest text-cream" aria-label="The word">{game.phase === "pick" ? "…" : game.word}</span>
        <span>{game.phase === "over" ? "" : `${Math.ceil((left ?? 0) / 1000)}s`}</span>
      </div>
      {game.phase !== "over" && <TimerBar left={left} total={game.totalMs} />}
      <div className="mt-3 grid gap-3 md:grid-cols-[auto_1fr]">
        <div>
          <div className="relative border-4 border-bark bg-white" style={{ width: CANVAS.w * SCALE + 8 }}>
            <canvas ref={canvas} width={CANVAS.w} height={CANVAS.h} style={{ width: CANVAS.w * SCALE, height: CANVAS.h * SCALE, imageRendering: "pixelated", touchAction: "none", cursor: imDrawer && game.phase === "draw" ? "crosshair" : "default" }}
              onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-label="Drawing canvas" />
            {game.phase === "pick" && (
              <div className="absolute inset-0 grid place-items-center bg-black/70 p-3 text-center">
                {game.choices ? (
                  <div><p className="mb-2 text-xl text-cream">Pick a word to draw:</p>
                    <div className="flex flex-wrap justify-center gap-2">{game.choices.map((w, i) => <button key={w} className="px-btn" onClick={() => { sfx("select"); void net.pty("pty:act", { type: "pick", i }); }}>{w}</button>)}</div></div>
                ) : <p className="text-xl text-cream">{drawerName} is choosing a word…</p>}
              </div>
            )}
            {game.phase === "reveal" && <div className="absolute inset-x-0 bottom-0 bg-black/75 p-2 text-center text-xl text-cream">The word was <b className="text-amber">{game.word}</b></div>}
          </div>
          {imDrawer && game.phase === "draw" && (
            <div className="mt-2 flex flex-wrap items-center gap-1" role="group" aria-label="Drawing tools">
              {PALETTE.map((c, i) => <button key={c} className={`h-6 w-6 border-2 ${!eraser && color === i ? "border-amber" : "border-bark"}`} style={{ background: c }} aria-label={`Colour ${i + 1}`} aria-pressed={!eraser && color === i} onClick={() => { setColor(i); setEraser(false); }} />)}
              {BRUSHES.map((b, i) => <button key={b} className={`px-btn !px-2 !py-0 ${brush === i ? "active" : "secondary"}`} aria-label={`Brush size ${b}`} aria-pressed={brush === i} onClick={() => setBrush(i)}>{"●".repeat(1)}<small>{b}</small></button>)}
              <button className={`px-btn !px-2 !py-0 ${eraser ? "active" : "secondary"}`} aria-pressed={eraser} onClick={() => setEraser(!eraser)}>Eraser</button>
              <button className="px-btn secondary !px-2 !py-0" onClick={() => void clear()}>Clear</button>
            </div>
          )}
        </div>
        <div className="flex min-h-48 flex-col">
          <ul className="mb-2 max-h-56 flex-1 overflow-y-auto bg-espresso/70 p-2 text-lg" aria-label="Guesses" aria-live="polite">
            {game.feed.map((f, i) => (
              <li key={i} className={f.kind === "correct" ? "text-mint" : f.kind === "close" ? "text-amber" : f.kind === "sys" ? "text-latte" : "text-cream"}>
                {f.kind === "guess" || f.kind === "close" ? <b>{view.roster[f.who]?.name}: </b> : null}{f.kind === "close" ? `${f.text} — so close!` : f.text}
              </li>
            ))}
            <li ref={feedEnd} />
          </ul>
          {!imDrawer && game.phase === "draw" && !game.correct[view.mySeat] && view.mySeat >= 0 ? (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
              <input className="px-input flex-1 !text-xl" value={guess} onChange={(e) => setGuess(e.target.value)} maxLength={30} autoComplete="off" aria-label="Your guess" placeholder="type your guess…" />
              <button className="px-btn" type="submit" disabled={!guess.trim()}>Guess</button>
            </form>
          ) : <p className="text-latte">{imDrawer ? (game.phase === "draw" ? "You're drawing! Don't write the word." : "") : meCorrect ? "You got it! Wait for the others." : ""}</p>}
          {err && <p className="text-ember" role="alert">{err}</p>}
        </div>
      </div>
    </div>
  );
}
