"use client";
import { useEffect, useState } from "react";

const STEPS: { title: string; body: string }[] = [
  { title: "Welcome to Pixel Cafe ☕", body: "A cozy multiplayer pixel-art cafe. Walk around with WASD, press E to interact, chat with people nearby, make drinks, and meet the regulars. Everything runs on fictional Cafe Beans: nothing here costs real money." },
  { title: "Seven floors, one elevator", body: "Find the elevator on the left wall and press E to open it. Floor 1 is the Main Cafe, then the Arcade, Party Games, the Yes Frills & Beyond store and the Bean Street Exchange and the Fight Night Boxing Club. The Rooftop Lounge sits on top, under the stars. Press 1-7 in the elevator to jump to a floor." },
  { title: "🏠 My Room", body: "Press the My Room button in the top-left panel to step into a private room that is all yours. Buy decor and pets at Yes Frills & Beyond (Floor 4), then open My Room's storage to place them. Press Leave room to come back to the cafe." },
  { title: "Settings & account", body: "The big ⚙ button in the bottom-left corner holds graphics settings and your account. Create an account there to keep your progress. You are ready: enjoy the cafe!" },
];

const key = (name: string) => `pixelcafe.tutorial.v1.${name}`;
export const tutorialSeen = (name: string) => { try { return localStorage.getItem(key(name)) === "1"; } catch { return false; } };

/** Interactive welcome tour shown when a player joins (once per name); "Skip Tutorial" is always visible. */
export default function Tutorial({ name, onDone }: { name: string; onDone: () => void }) {
  const [i, setI] = useState(0);
  const finish = () => { try { localStorage.setItem(key(name), "1"); } catch { /* storage blocked */ } onDone(); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      else if (e.key === "Enter" || e.key === "ArrowRight") { e.preventDefault(); if (i >= STEPS.length - 1) finish(); else setI(i + 1); }
      else if (e.key === "ArrowLeft") setI(Math.max(0, i - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const s = STEPS[i], last = i === STEPS.length - 1;
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/70 p-3" role="dialog" aria-modal="true" aria-label="Welcome tutorial" data-testid="tutorial">
      <div className="px-panel w-full max-w-md p-5">
        <div className="mb-2 flex items-center justify-between gap-3">
          <span className="text-sm text-latte">Step {i + 1} of {STEPS.length}</span>
          <button className="px-btn secondary !py-1" onClick={finish} data-testid="tutorial-skip">Skip Tutorial</button>
        </div>
        <h2 className="mb-2 font-pixel text-xs leading-relaxed text-amber">{s.title}</h2>
        <p className="mb-4 text-xl text-cream">{s.body}</p>
        <div className="flex justify-between gap-2">
          <button className="px-btn secondary" disabled={i === 0} onClick={() => setI(i - 1)}>Back</button>
          <button className="px-btn" onClick={() => (last ? finish() : setI(i + 1))} data-testid="tutorial-next">{last ? "Start playing" : "Next"}</button>
        </div>
      </div>
    </div>
  );
}
