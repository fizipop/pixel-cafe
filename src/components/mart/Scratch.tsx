"use client";
import { useEffect, useRef, useState } from "react";
import type { ScratchCard } from "@/shared/mart";

const COLS = 3, ROWS = 2, CW = 86, CH = 70, GAP = 8;
const W = COLS * CW + (COLS + 1) * GAP, H = ROWS * CH + (ROWS + 1) * GAP + 30;

/**
 * Lucky Bean Scratch-Off: drag across the silver squares to scratch them off (mouse, touch or pen). Match three amounts to
 * win. The server already rolled and paid the card when the ticket was used; this only reveals it.
 */
export default function Scratch({ card, onDone, onScratch }: { card: ScratchCard; onDone: () => void; onScratch?: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [revealed, setRevealed] = useState(false);
  const cleared = useRef<boolean[]>(new Array(COLS * ROWS).fill(false));
  const down = useRef(false);

  const cell = (i: number) => ({ x: GAP + (i % COLS) * (CW + GAP), y: 30 + GAP + Math.floor(i / COLS) * (CH + GAP) });

  useEffect(() => {
    const c = canvas.current?.getContext("2d");
    if (!c) return;
    c.fillStyle = "#1f140d"; c.fillRect(0, 0, W, H);
    c.fillStyle = "#f2c36b"; c.font = "bold 14px monospace"; c.textAlign = "center"; c.fillText("MATCH 3 TO WIN", W / 2, 20);
    for (let i = 0; i < COLS * ROWS; i++) {
      const { x, y } = cell(i);
      c.fillStyle = "#fff6e0"; c.fillRect(x, y, CW, CH);
      c.fillStyle = "#1f140d"; c.font = "bold 26px monospace"; c.textBaseline = "middle"; c.fillText(String(card.cells[i]), x + CW / 2, y + CH / 2);
    }
  }, [card]);

  // the silver foil is a second layer on top of the numbers: a separate canvas so scratching never redraws them
  const foil = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = foil.current?.getContext("2d");
    if (!c) return;
    c.clearRect(0, 0, W, H);
    for (let i = 0; i < COLS * ROWS; i++) {
      const { x, y } = cell(i);
      const g = c.createLinearGradient(x, y, x + CW, y + CH);
      g.addColorStop(0, "#c8cdd4"); g.addColorStop(0.5, "#eef0f4"); g.addColorStop(1, "#9aa2ae");
      c.fillStyle = g; c.fillRect(x, y, CW, CH);
      c.fillStyle = "#6a727e"; c.font = "bold 12px monospace"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("SCRATCH", x + CW / 2, y + CH / 2);
    }
  }, [card]);

  const checkCleared = () => {
    const c = foil.current?.getContext("2d");
    if (!c) return;
    let all = true;
    for (let i = 0; i < COLS * ROWS; i++) {
      if (cleared.current[i]) continue;
      const { x, y } = cell(i);
      const d = c.getImageData(x, y, CW, CH).data;
      let clear = 0;
      for (let k = 3; k < d.length; k += 16) if (d[k] === 0) clear++;
      if (clear / (d.length / 16) > 0.55) cleared.current[i] = true; else all = false;
    }
    if (all && !revealed) setRevealed(true);
  };
  const scratchAt = (e: React.PointerEvent) => {
    const el = foil.current!, r = el.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W, y = ((e.clientY - r.top) / r.height) * H;
    const c = el.getContext("2d")!;
    c.globalCompositeOperation = "destination-out";
    c.beginPath(); c.arc(x, y, 13, 0, Math.PI * 2); c.fill();
    c.globalCompositeOperation = "source-over";
    onScratch?.();
  };
  const revealAll = () => { foil.current?.getContext("2d")?.clearRect(0, 0, W, H); cleared.current.fill(true); setRevealed(true); };

  const win = card.prize > 0;
  useEffect(() => {
    if (!revealed || !win) return;
    const c = canvas.current?.getContext("2d");
    if (!c) return;
    c.strokeStyle = "#7fe0a9"; c.lineWidth = 5;
    card.cells.forEach((v, i) => { if (v === card.prize) { const { x, y } = cell(i); c.strokeRect(x + 2, y + 2, CW - 4, CH - 4); } });
  }, [revealed, win, card]);
  return (
    <div className="flex flex-col items-center gap-3" role="group" aria-label="Scratch-off ticket">
      <div className="relative border-4 border-amber bg-bark p-1" style={{ width: W + 8 }}>
        <canvas ref={canvas} width={W} height={H} className="block w-full" aria-hidden />
        <canvas
          ref={foil} width={W} height={H} className="absolute left-1 top-1 block cursor-crosshair" style={{ width: "calc(100% - 8px)", touchAction: "none" }}
          onPointerDown={(e) => { down.current = true; (e.target as Element).setPointerCapture(e.pointerId); scratchAt(e); }}
          onPointerMove={(e) => { if (down.current) scratchAt(e); }}
          onPointerUp={() => { down.current = false; checkCleared(); }} onPointerCancel={() => { down.current = false; }}
          aria-label="Silver scratch layer: drag to scratch"
        />
      </div>
      {revealed ? (
        <p className={`text-2xl ${win ? "text-mint" : "text-latte"}`} role="status">{win ? `🎉 Three ${card.prize}s! You win ${card.prize} Cafe Beans!` : "No match this time. Better luck on the next one!"}</p>
      ) : <p className="text-latte">Drag across the silver squares to scratch.</p>}
      <div className="flex gap-2">
        {!revealed && <button className="px-btn secondary" onClick={revealAll}>Reveal all</button>}
        <button className="px-btn" onClick={onDone}>{revealed ? "Done" : "Close"}</button>
      </div>
    </div>
  );
}
