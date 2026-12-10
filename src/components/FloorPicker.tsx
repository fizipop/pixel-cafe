"use client";
import { useEffect } from "react";
import { guides } from "@/lib/guides";
import { FLOORS_BOTTOM_UP, FLOOR_LABEL, FLOOR_NAMES, floorFromLabel, type Floor } from "@/shared/floors";

const BLURB: Record<Floor, string> = {
  1: "Coffee, the jukebox, tic-tac-toe, the cat and the Rumour Board.",
  2: "Neon arcade: poker, pool, fighting, racing, rhythm, slots, mines and more.",
  3: "Fairy lights, a campfire, a telescope and a Polaroid Wall under the stars.",
  4: "Party games: Spelling Bee, UNO, Sketch, Trivia and Pass the Bomb. NPCs join if you are solo.",
  5: "Yes Frills & Beyond: groceries, energy drinks, scratchers, and home decor for your own room.",
  6: "Your private room.",
  7: "Bean Street Exchange: a trading pit, 24 tickers (stocks, ETFs, crypto) and options, all in pretend Cafe Beans.",
  8: "Fight Night Boxing Club: step into the ring for a real-time bout (jab, haymaker, block, dodge) or cheer from ringside.",
};
const ICON: Record<Floor, string> = { 1: "☕", 2: "🕹️", 3: "🌙", 4: "🎉", 5: "🛒", 6: "🏠", 7: "📈", 8: "🥊" };

/** The elevator's buttons: pick a floor (or press 1-7). Esc closes. */
export default function FloorPicker({ current, onPick, onClose }: { current: Floor; onPick: (f: Floor) => void; onClose: () => void }) {
  useEffect(() => { guides.request("elevator"); }, []); // the first time the list opens, the spy says how it works
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.key === "Escape") { onClose(); return; }
      const f = floorFromLabel(Number(e.key));
      if (f && f !== current) onPick(f);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, onPick, onClose]);

  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-black/65 p-3" role="dialog" aria-modal="true" aria-label="Elevator" data-guide="floor-picker" onWheel={(e) => e.stopPropagation()} onTouchMove={(e) => e.stopPropagation()}>
      <div className="px-panel w-full max-w-md p-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="font-pixel text-xs text-amber">Elevator</h2>
          <button className="px-btn secondary" onClick={onClose}>Close (Esc)</button>
        </div>
        <ul
          className="flex flex-col gap-2 pr-1"
          style={{ maxHeight: "60vh", overflowY: "auto", overscrollBehavior: "contain", touchAction: "pan-y" }}
          onWheel={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
        >
          {[...FLOORS_BOTTOM_UP].reverse().map((f) => (
            <li key={f}>
              <button
                className={`px-btn flex w-full items-center gap-3 !text-left ${f === current ? "secondary" : ""}`}
                disabled={f === current}
                onClick={() => onPick(f)}
                data-testid={`floor-${f}`}
                aria-label={`${FLOOR_NAMES[f]}${f === current ? " (you are here)" : ""}`}
              >
                <span className="font-pixel text-lg" aria-hidden>{FLOOR_LABEL[f]}</span>
                <span className="flex-1">
                  <span className="block text-xl">{ICON[f]} {FLOOR_NAMES[f].replace(/^Floor \d · /, "")}</span>
                  <span className="block text-base opacity-80">{f === current ? "You are here" : BLURB[f]}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-latte">Press 1-{FLOORS_BOTTOM_UP.length} to go straight to a floor.</p>
      </div>
    </div>
  );
}
