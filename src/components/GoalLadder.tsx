"use client";
import { useState, useSyncExternalStore } from "react";
import type { NetClient } from "@/net/client";
import { MILESTONES, ladder, type Goal } from "@/lib/goalLadder";
import { FLOOR_LABEL, STORE_FLOOR } from "@/shared/floors";

const KEY = "pixelcafe.goalLadder.collapsed";
const where = (g: Goal) => (g.kind === "wing" ? "Build it in My Room > Decorate" : `Buy it at Yes Frills & Beyond (Floor ${FLOOR_LABEL[STORE_FLOOR]})`);
const fmt = (n: number) => n.toLocaleString("en-US");

/** The goal ladder in the left column: what you can buy right now, what you are saving toward, and how far along the milestones you are. Read-only. */
export default function GoalLadder({ net, beans }: { net: NetClient; beans: number }) {
  const home = net.home;
  useSyncExternalStore(home.subscribe, home.getVersion, () => 0);
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } });
  const h = home.home;
  if (!h) return null;
  const l = ladder(beans, { owned: h.owned, pets: h.pets, styles: h.styles, wings: h.wings.length + h.credits });
  if (!l.next && !l.affordable) return null;
  const toggle = () => setCollapsed((c) => { try { localStorage.setItem(KEY, c ? "0" : "1"); } catch { /* storage blocked */ } return !c; });
  const pct = Math.round(l.progress * 100);
  return (
    <aside className="px-panel flex min-w-0 flex-col gap-1 p-2 text-base" aria-label="Goal ladder" data-testid="goal-ladder">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-pixel text-[0.55rem] text-amber">{l.next ? "NEXT GOAL" : "READY TO SHOP"}</h2>
        <button className="px-btn secondary !px-1.5 !py-0 text-sm" onClick={toggle} aria-expanded={!collapsed} aria-label={collapsed ? "Show goal ladder" : "Hide goal ladder details"} title={collapsed ? "Show details" : "Hide details"}>{collapsed ? "▼" : "▲"}</button>
      </div>
      {l.next && (
        <>
          <p className="min-w-0 break-words leading-tight text-cream" data-testid="goal-next">{l.next.name} <span className="text-latte">· {fmt(l.next.price)}</span></p>
          <div className="h-2 w-full border border-bark bg-espresso" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`${pct}% of the way to ${l.next.name}`}>
            <div className="h-full bg-amber" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-sm leading-tight text-latte" data-testid="goal-missing">{fmt(l.missing)} more Cafe Beans to go</p>
        </>
      )}
      {!collapsed && (
        <>
          {l.affordable && <p className="text-sm leading-tight text-mint" data-testid="goal-affordable">✔ You can afford: {l.affordable.name} ({fmt(l.affordable.price)}). {where(l.affordable)}.</p>}
          <ol className="flex items-center gap-1" aria-label="Milestones">
            {MILESTONES.map((m, i) => (
              <li key={m.at} className={`flex-1 text-center text-[0.65rem] leading-tight ${i < l.reached ? "text-mint" : "text-latte"}`} title={`${m.label}: ${fmt(m.at)} beans`}>
                <span aria-hidden>{i < l.reached ? "●" : "○"}</span><span className="block">{m.at >= 1000 ? `${m.at / 1000}k` : m.at}</span>
              </li>
            ))}
          </ol>
          {l.nextMilestone && <p className="text-sm leading-tight text-latte">Next milestone: {l.nextMilestone.label} ({fmt(l.nextMilestone.at)})</p>}
        </>
      )}
    </aside>
  );
}
