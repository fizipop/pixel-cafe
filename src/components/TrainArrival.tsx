"use client";
import { useEffect, useRef } from "react";
import { GRID } from "@/lib/editor";
import { ARRIVAL_MS, SCENE_H, SCENE_W, arrivalFrame } from "@/lib/arrival";
import { drawStation } from "@/game/trainStationArt";

/** A cutscene drawn over the cafe: the player's own sprite boards a train, rides, and steps off outside Pixel Cafe. Esc or Skip ends it early. */
export default function TrainArrival({ pixels, onDone }: { pixels: string[]; onDone: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef(onDone);
  useEffect(() => { doneRef.current = onDone; });

  useEffect(() => {
    const canvas = canvasRef.current, ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) { doneRef.current(); return; }
    // the player's actual character, rendered once and drawn at any size
    const sprite = document.createElement("canvas");
    sprite.width = sprite.height = GRID;
    const sctx = sprite.getContext("2d");
    pixels.forEach((c, i) => { if (c && sctx) { sctx.fillStyle = c; sctx.fillRect(i % GRID, Math.floor(i / GRID), 1, 1); } });

    let raf = 0, finished = false;
    const finish = () => { if (finished) return; finished = true; cancelAnimationFrame(raf); doneRef.current(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(); } };
    window.addEventListener("keydown", onKey, true);
    const t0 = performance.now();
    const loop = (now: number) => {
      const ms = now - t0;
      const f = arrivalFrame(ms);
      drawStation(ctx, sprite, f);
      if (rootRef.current) rootRef.current.style.opacity = String(f.opacity); // the whole scene lifts onto the real cafe
      if (ms >= ARRIVAL_MS) finish(); else raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { finished = true; cancelAnimationFrame(raf); window.removeEventListener("keydown", onKey, true); };
  }, [pixels]);

  return (
    <div ref={rootRef} className="fixed inset-0 z-[80] grid place-items-center bg-[#1b1530]" role="dialog" aria-label="Arriving at Pixel Cafe" data-testid="train-arrival">
      <canvas ref={canvasRef} width={SCENE_W} height={SCENE_H} className="pixelated h-full w-full object-contain" aria-hidden />
      <button className="px-btn secondary absolute right-[max(1rem,env(safe-area-inset-right))] top-[max(1rem,env(safe-area-inset-top))]" onClick={() => doneRef.current()} data-testid="arrival-skip" autoFocus>
        Skip <span className="text-sm text-latte">(Esc)</span>
      </button>
    </div>
  );
}
