"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { guides } from "@/lib/guides";
import { spyPlace } from "@/lib/spyPlace";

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

/** The little spy: walks to the thing being explained, points at it, and talks in a compact bubble. Renders nothing when no guide is on. */
export default function SpyGuide() {
  const cur = useSyncExternalStore((fn) => guides.subscribe(fn), () => guides.current, () => null);
  const target = cur ? cur.def.steps[cur.step].target : null;
  const [rect, setRect] = useState<{ left: number; top: number; right: number; bottom: number } | null>(null);
  const [vp, setVp] = useState({ w: 1000, h: 700 });
  const [frame, setFrame] = useState<0 | 1>(0);
  const [moving, setMoving] = useState(false);

  useEffect(() => { // a target out in the world: slide the camera over to it; when the guide ends the camera comes back to you
    if (!cur) { guides.focus(null); return; }
    guides.focus(target);
  }, [cur, target]);
  useEffect(() => { // keep the target's box current: it can appear late, move (the camera scrolls, a panel opens), or the window can resize
    if (!cur) return;
    let timer = 0, last = "";
    const tick = () => {
      const box = guides.locate(target);
      const sig = `${box ? [box.left, box.top, box.right, box.bottom].map(Math.round).join(",") : "-"}|${window.innerWidth}x${window.innerHeight}`;
      if (sig !== last) { last = sig; setRect(box); setVp({ w: window.innerWidth, h: window.innerHeight }); setMoving(true); }
      timer = window.setTimeout(tick, target?.startsWith("w:") ? 90 : 180);
    };
    const now = () => { window.clearTimeout(timer); tick(); };
    tick();
    window.addEventListener("resize", now); window.addEventListener("scroll", now, true);
    return () => { window.clearTimeout(timer); window.removeEventListener("resize", now); window.removeEventListener("scroll", now, true); };
  }, [cur, target]);
  useEffect(() => { if (!moving) return; const t = window.setTimeout(() => setMoving(false), 760); return () => window.clearTimeout(t); }, [moving, rect]);
  useEffect(() => { const t = window.setInterval(() => setFrame((f) => (f ? 0 : 1)), moving ? 130 : 520); return () => window.clearInterval(t); }, [moving]);

  if (!cur) return null;
  const step = cur.def.steps[cur.step], last = cur.step === cur.def.steps.length - 1;
  const place = spyPlace(rect, vp.w, vp.h);
  const bw = Math.min(250, vp.w - 16);
  const bx = Math.max(8, Math.min(vp.w - bw - 8, place.side === "right" ? place.x + 16 * PX + 8 : place.side === "left" ? place.x - bw - 8 : place.x - bw / 2 + 24));
  const bubbleBelow = place.y < 150 || place.side === "none" && false;
  const by = place.side === "left" || place.side === "right" ? Math.max(8, Math.min(vp.h - 190, place.y - 20)) : bubbleBelow ? place.y + 21 * PX + 8 : Math.max(8, place.y - 150);

  return (
    <div className="pointer-events-none fixed inset-0 z-[60]" data-testid="spy-guide" role="status" aria-live="polite">
      {rect && <div className="spy-ring absolute" style={{ left: rect.left - 4, top: rect.top - 4, width: rect.right - rect.left + 8, height: rect.bottom - rect.top + 8, border: "3px dashed #f2c36b", boxShadow: "0 0 14px #f2c36baa", animation: "spyPulse 1s steps(2) infinite" }} />}
      <div className="absolute" style={{ left: place.x, top: place.y, transition: "left 700ms steps(14), top 700ms steps(14)", animation: moving ? "spyBob 260ms steps(2) infinite" : "spyBob 1100ms steps(2) infinite" }} data-testid="spy-sprite">
        <SpySprite frame={frame} face={place.face} />
      </div>
      <div className="pointer-events-auto absolute border-2 border-amber bg-[#0a0716]/95 p-2 text-cream shadow-[0_0_0_2px_#05030c,4px_4px_0_#05030c]" style={{ left: bx, top: by, width: bw, transition: "left 700ms steps(14), top 700ms steps(14)" }}>
        <p className="text-lg leading-tight" data-testid="spy-text">{step.text}</p>
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-sm text-latte">{cur.step + 1}/{cur.def.steps.length}</span>
          <span className="flex gap-1">
            <button className="px-btn secondary !px-2 !py-0.5 text-sm" onClick={() => guides.finish()} data-testid="spy-skip" title="Skip this tip. Other floors and games still get theirs.">Skip</button>
            {cur.step > 0 && <button className="px-btn secondary !px-2 !py-0.5 text-sm" onClick={() => guides.back()}>Back</button>}
            <button className="px-btn !px-2 !py-0.5 text-sm" onClick={() => guides.next()} data-testid="spy-next">{last ? "Got It" : "Next"}</button>
          </span>
        </div>
      </div>
      <style>{"@keyframes spyBob{0%{transform:translateY(0)}50%{transform:translateY(-3px)}100%{transform:translateY(0)}}@keyframes spyPulse{0%{opacity:1}100%{opacity:.35}}"}</style>
    </div>
  );
}
