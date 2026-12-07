"use client";
import { useSyncExternalStore } from "react";
import { GOALS, firstGoals } from "@/lib/firstGoals";

/** The little "first goals" checklist in the left column: three easy things to try, ticked off as you do them. */
export default function FirstGoals() {
  const s = useSyncExternalStore(firstGoals.subscribe.bind(firstGoals), () => firstGoals.state, () => firstGoals.state);
  if (!firstGoals.visible) return null;
  const next = GOALS.find((g) => !s.done.includes(g.id));
  return (
    <aside className="px-panel flex min-w-0 flex-col gap-1 p-2 text-base" aria-label="First goals" data-testid="first-goals" data-guide="first-goals">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-pixel text-[0.55rem] text-amber">FIRST GOALS {s.done.length}/{GOALS.length}</h2>
        <button className="px-btn secondary !px-1.5 !py-0 text-sm" onClick={() => firstGoals.hide()} aria-label="Hide first goals" title="Hide this list">×</button>
      </div>
      <ul className="space-y-0.5">
        {GOALS.map((g) => {
          const done = s.done.includes(g.id);
          return <li key={g.id} className={done ? "text-mint line-through opacity-70" : "text-cream"}>{done ? "✔" : "○"} {g.label}</li>;
        })}
      </ul>
      {next && <p className="text-sm leading-tight text-latte">{next.hint}</p>}
    </aside>
  );
}
