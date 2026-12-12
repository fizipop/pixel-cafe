"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { guides } from "@/lib/guides";
import { chooseDock, guideParts, type Dock } from "@/lib/guideText";

const PX = 3; // one art pixel is 3 CSS pixels
// A 16 x 21 pixel spy seen from the front: fedora, shades, trench coat and one pointing arm (two walk frames).
const ART = (frame: 0 | 1) => {
  const o: [number, number, number, number, string][] = [
    [4, 0, 8, 1, "#241a30"], [2, 2, 12, 1, "#241a30"], [4, 1, 8, 2, "#3a2d4d"], [4, 2, 8, 1, "#d9304a"], // hat and band
    [4, 3, 8, 4, "#e8b27a"], [4, 4, 8, 2, "#0a0716"], [5, 4, 2, 1, "#58e1ff"], [9, 4, 2, 1, "#58e1ff"], [6, 6, 4, 1, "#8a4a3a"], // face with shades
    [3, 7, 10, 8, "#8a7a5a"], [3, 7, 2, 8, "#6a5a3c"], [11, 7, 2, 8, "#a8966c"], [7, 7, 2, 8, "#d8d0bc"], [4, 7, 8, 1, "#f2c36b"], // coat, collar, tie
    [13, 8, 3, 2, "#8a7a5a"], [15, 8, 1, 2, "#e8b27a"], // the pointing arm and hand
    [1, 8, 2, 5, "#8a7a5a"], [1, 12, 2, 2, "#e8b27a"], // other arm
    ...(frame === 0 ? [[4, 15, 3, 5, "#2a2a44"], [9, 15, 3, 3, "#2a2a44"], [3, 19, 4, 2, "#0a0716"], [9, 17, 4, 2, "#0a0716"]] : [[4, 15, 3, 3, "#2a2a44"], [9, 15, 3, 5, "#2a2a44"], [3, 17, 4, 2, "#0a0716"], [9, 19, 4, 2, "#0a0716"]]) as [number, number, number, number, string][],
  ];
  return o;
};

function SpySprite({ frame, face }: { frame: 0 | 1; face: 1 | -1 }) {
  return (
    <svg width={16 * PX} height={21 * PX} viewBox="0 0 16 21" shapeRendering="crispEdges" style={{ transform: `scaleX(${face})`, display: "block", filter: "drop-shadow(0 3px 0 #0006)" }} aria-hidden>
      {ART(frame).map(([x, y, w, h, c], i) => <rect key={i} x={x} y={y} width={w} height={h} fill={c} />)}
    </svg>
  );
}

/**
 * The little spy. He STAYS PUT: he and his speech box are pinned to a fixed spot on the screen (the bottom, or the top for a step that points at
 * something down there), so the text never slides, jitters or follows the world while you read it. What a step is about is marked by a static
 * pulsing ring around it. Controls in the text show as keycaps.
 */
export default function SpyGuide() {
  const cur = useSyncExternalStore((fn) => guides.subscribe(fn), () => guides.current, () => null);
  const target = cur ? cur.def.steps[cur.step].target : null;
  const [rect, setRect] = useState<{ left: number; top: number; right: number; bottom: number } | null>(null);
  const [frame, setFrame] = useState<0 | 1>(0);
  const [dock, setDock] = useState<Dock>("bottom");
  const stepKey = cur ? `${cur.id}:${cur.step}` : "";
  const latched = useRef("");

  useEffect(() => { // a target out in the world: slide the camera over to it; when the guide ends the camera comes back to you
    if (!cur) { guides.focus(null); return; }
    guides.focus(target);
  }, [cur, target]);
  useEffect(() => { // keep the ring on its target (it can appear late or the camera can still be settling); the spy and text never move with it
    if (!cur) return;
    let timer = 0, last = "";
    const tick = () => {
      const box = guides.locate(target);
      const sig = `${box ? [box.left, box.top, box.right, box.bottom].map((n) => Math.round(n / 2) * 2).join(",") : "-"}|${window.innerWidth}x${window.innerHeight}`;
      if (sig !== last) {
        last = sig; setRect(box);
        if (box && latched.current !== stepKey) { latched.current = stepKey; setDock(chooseDock(box, window.innerWidth, window.innerHeight)); } // chosen once per step, so the box never hops while you read
      }
      timer = window.setTimeout(tick, target?.startsWith("w:") ? 120 : 220);
    };
    const now = () => { window.clearTimeout(timer); tick(); };
    tick();
    window.addEventListener("resize", now); window.addEventListener("scroll", now, true);
    return () => { window.clearTimeout(timer); window.removeEventListener("resize", now); window.removeEventListener("scroll", now, true); };
  }, [cur, target, stepKey]);
  useEffect(() => { if (!cur) { latched.current = ""; return; } if (!target) { latched.current = stepKey; queueMicrotask(() => setDock("bottom")); } }, [cur, target, stepKey]);
  useEffect(() => { const t = window.setInterval(() => setFrame((f) => (f ? 0 : 1)), 700); return () => window.clearInterval(t); }, []); // a slow idle shuffle, in place

  if (!cur) return null;
  const step = cur.def.steps[cur.step], last = cur.step === cur.def.steps.length - 1;

  return (
    <div className="pointer-events-none fixed inset-0 z-[60]" data-testid="spy-guide" role="status" aria-live="polite">
      {rect && <div className="spy-ring absolute" style={{ left: rect.left - 4, top: rect.top - 4, width: rect.right - rect.left + 8, height: rect.bottom - rect.top + 8, border: "3px dashed #f2c36b", boxShadow: "0 0 14px #f2c36baa", animation: "spyPulse 1s steps(2) infinite" }} data-testid="spy-ring" />}
      <div className={`absolute inset-x-0 flex justify-center ${dock === "bottom" ? "bottom-[calc(5.5rem+env(safe-area-inset-bottom))] [@media(max-height:480px)]:bottom-[calc(1rem+env(safe-area-inset-bottom))]" : "top-[calc(6.5rem+env(safe-area-inset-top))] [@media(max-height:480px)]:top-[calc(3.25rem+env(safe-area-inset-top))]"}`}
      style={{ paddingLeft: "max(0.5rem, env(safe-area-inset-left))", paddingRight: "max(0.5rem, env(safe-area-inset-right))" }} data-testid="spy-dock" data-dock={dock}>
        <div className="flex w-full max-w-[26rem] flex-col items-start gap-1 sm:flex-row sm:items-end sm:gap-2">
          <div data-testid="spy-sprite" className="shrink-0"><SpySprite frame={frame} face={1} /></div>
          <div className="pointer-events-auto w-full min-w-0 border-2 border-amber bg-[#0a0716]/95 p-2 text-cream shadow-[0_0_0_2px_#05030c,4px_4px_0_#05030c]" data-testid="spy-box">
            <p className="text-lg leading-snug" data-testid="spy-text">
              {guideParts(step.text).map((p, i) => p.kind === "key"
                ? <kbd key={i} className="mx-px inline-block min-w-[1.4em] border-2 border-b-4 border-[#05030c] bg-[#e9dfc9] px-1 text-center font-pixel text-[0.62em] leading-[1.7] text-[#1a1426] align-middle">{p.text}</kbd>
                : <span key={i}>{p.text}</span>)}
            </p>
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-sm text-latte">{cur.step + 1}/{cur.def.steps.length}</span>
              <span className="flex gap-1">
                <button className="px-btn secondary !px-2 !py-0.5 text-sm" onClick={() => guides.finish()} data-testid="spy-skip" title="Skip this tip. Other floors and games still get theirs.">Skip</button>
                {cur.step > 0 && <button className="px-btn secondary !px-2 !py-0.5 text-sm" onClick={() => guides.back()}>Back</button>}
                <button className="px-btn !px-2 !py-0.5 text-sm" onClick={() => guides.next()} data-testid="spy-next">{last ? "Got It" : "Next"}</button>
              </span>
            </div>
          </div>
        </div>
      </div>
      <style>{"@keyframes spyPulse{0%{opacity:1}100%{opacity:.35}}"}</style>
    </div>
  );
}
