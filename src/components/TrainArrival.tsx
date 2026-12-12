"use client";
import { useEffect, useRef } from "react";
import { GRID } from "@/lib/editor";
import {
  ARRIVAL_MS, CAFE_LEFT, SCENE_H, SCENE_W, TRAIN_W, TRAIN_X, arrivalFrame, type ArrivalFrame,
} from "@/lib/arrival";

const TRACK_Y = 88; // top of the rails
const GROUND_Y = 84; // the platform the character walks on (feet)
const TRAIN_TOP = 50;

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
      draw(ctx, sprite, arrivalFrame(ms));
      if (rootRef.current) rootRef.current.style.opacity = String(arrivalFrame(ms).opacity); // the whole scene lifts onto the real cafe
      if (ms >= ARRIVAL_MS) finish(); else raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { finished = true; cancelAnimationFrame(raf); window.removeEventListener("keydown", onKey, true); };
  }, [pixels]);

  return (
    <div ref={rootRef} className="fixed inset-0 z-[80] grid place-items-center bg-[#1b1530]" role="dialog" aria-label="Arriving at Pixel Cafe" data-testid="train-arrival">
      <canvas ref={canvasRef} width={SCENE_W} height={SCENE_H} className="pixelated h-full w-full object-contain" aria-hidden />
      <button className="px-btn secondary absolute right-4 top-4" onClick={() => doneRef.current()} data-testid="arrival-skip" autoFocus>
        Skip <span className="text-sm text-latte">(Esc)</span>
      </button>
    </div>
  );
}

const rect = (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string) => { c.fillStyle = fill; c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };

function draw(c: CanvasRenderingContext2D, sprite: HTMLCanvasElement, f: ArrivalFrame) {
  c.imageSmoothingEnabled = false;
  // sky and far hills (slow parallax)
  rect(c, 0, 0, SCENE_W, SCENE_H, "#3b2f63");
  rect(c, 0, 0, SCENE_W, 30, "#2a2149");
  rect(c, 0, 62, SCENE_W, 26, "#4a3b78");
  for (let i = 0; i < 6; i++) {
    const x = ((i * 70 - f.scroll * 0.25) % 420 + 420) % 420 - 60;
    rect(c, x, 52, 60, 14, "#4a3b78"); rect(c, x + 12, 44, 36, 10, "#4a3b78");
  }
  for (let i = 0; i < 14; i++) rect(c, (i * 37) % SCENE_W, (i * 17) % 28 + 3, 1, 1, "#f2e8cf"); // stars
  // ground, ballast and rails
  rect(c, 0, GROUND_Y + 2, SCENE_W, SCENE_H - GROUND_Y, "#2b2236");
  rect(c, 0, TRACK_Y, SCENE_W, 2, "#8a8a9a");
  for (let i = 0; i < 20; i++) rect(c, ((i * 14 - f.scroll) % 280 + 280) % 280 - 20, TRACK_Y + 3, 8, 2, "#5a4636"); // sleepers rush past
  // lamp posts roll by with the scenery
  for (let i = 0; i < 4; i++) {
    const x = ((i * 90 - f.scroll) % 360 + 360) % 360 - 30;
    if (x > -4 && x < SCENE_W) { rect(c, x, 58, 2, 28, "#241a30"); rect(c, x - 2, 56, 6, 3, "#f2c36b"); }
  }
  // the station you leave from (scrolls away to the left)
  const stationX = 4 - f.scroll;
  if (stationX > -80) { rect(c, stationX, 44, 70, 4, "#6a4a3a"); rect(c, stationX + 2, 48, 3, 38, "#6a4a3a"); rect(c, stationX + 6, 36, 40, 8, "#f2c36b"); rect(c, stationX + 9, 39, 34, 2, "#241a30"); }

  // Pixel Cafe, arriving from the right
  const cx = f.cafeLeft;
  if (cx < SCENE_W + 10) {
    const w = 68;
    rect(c, cx, 38, w, 48, "#8a5a44"); rect(c, cx - 2, 34, w + 4, 6, "#d9304a"); // walls and awning
    for (let i = 0; i < w + 4; i += 8) rect(c, cx - 2 + i, 34, 4, 6, "#f2e8cf");
    rect(c, cx + 4, 48, 18, 14, "#58e1ff"); rect(c, cx + 5, 49, 16, 12, "#2a4a6a"); // window
    rect(c, cx + 8, 20, 52, 11, "#241a30"); rect(c, cx + 10, 22, 48, 7, "#f2c36b"); // sign
    rect(c, cx + 13, 24, 6, 3, "#241a30"); rect(c, cx + 22, 24, 30, 3, "#241a30");
    const doorX = cx + (150 - CAFE_LEFT) - 8;
    rect(c, doorX, 56, 16, 30, "#241a30"); rect(c, doorX + 2, 58, 12, 28, "#f2c36b"); // lit doorway
    rect(c, doorX + 12, 72, 2, 2, "#241a30");
  }

  // character on the platform (boarding / stepping off)
  const drawChar = (x: number, bob: number) => c.drawImage(sprite, 0, 0, GRID, GRID, Math.round(x - GRID / 2), Math.round(GROUND_Y + 2 - GRID - bob), GRID, GRID);

  // the train, standing still on screen while the world slides past
  const moving = f.phase === "riding" || f.phase === "arriving";
  const jitter = moving ? f.tick % 2 : 0;
  const ty = TRAIN_TOP + jitter;
  rect(c, TRAIN_X, ty, TRAIN_W, 34, "#2f7f8f"); rect(c, TRAIN_X, ty, TRAIN_W, 4, "#58e1ff"); rect(c, TRAIN_X, ty + 26, TRAIN_W, 3, "#f2c36b");
  rect(c, TRAIN_X + TRAIN_W - 6, ty + 6, 6, 22, "#f2e8cf"); // headlight nose
  for (const wx of [TRAIN_X + 8, TRAIN_X + 62]) { // windows
    rect(c, wx, ty + 8, 22, 14, "#241a30"); rect(c, wx + 1, ty + 9, 20, 12, "#f2e8cf");
  }
  // the player seated in the left window (their real sprite, half size)
  if (f.char.mode === "seated" && f.phase !== "stepping-off") c.drawImage(sprite, 0, 0, GRID, GRID, TRAIN_X + 7, ty + 6, 24, 24);
  // door between the windows: slides open to show the platform
  const dx = TRAIN_X + 40, dw = 16;
  rect(c, dx, ty + 4, dw, 30, "#241a30");
  rect(c, dx + 1, ty + 5, Math.round((dw - 2) * (1 - f.doors) / 2), 28, "#58e1ff"); // two leaves sliding apart
  rect(c, dx + dw - 1 - Math.round((dw - 2) * (1 - f.doors) / 2), ty + 5, Math.round((dw - 2) * (1 - f.doors) / 2), 28, "#58e1ff");
  if (f.char.mode === "walking") drawChar(f.char.x, f.tick % 2); // on the platform, in front of the train
  // wheels
  for (let i = 0; i < 6; i++) { const wx = TRAIN_X + 6 + i * 16; rect(c, wx, ty + 34, 8, 4, "#241a30"); rect(c, wx + 3 + (moving ? f.tick % 3 : 0) % 3 - 1, ty + 35, 2, 2, "#8a8a9a"); }
  if (moving) for (let i = 0; i < 3; i++) rect(c, TRAIN_X - 4 - ((f.tick + i * 4) % 10) * 2, ty - 6 - i * 3, 4, 4, "#f2e8cf66"); // little puffs
}
