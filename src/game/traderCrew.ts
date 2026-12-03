// The twelve live traders as walking NPCs. They live on Floor 7, wander between the desk pods, the door and the lobby, and every few
// minutes each one takes a trip down to the Cafe (Floor 1) or the Arcade (Floor 2) and back. Where they are is a pure function of the
// server clock, so every player sees the same people in the same place at the same time. Pure data (no Phaser): the scene and the
// tests share it.
import { DESKS, DOOR_SPOT } from "./exchangeLayout.ts";
import type { NpcSpec, Waypoint } from "./npcs.ts";
import type { NavGrid, Point } from "./pathing.ts";
import { TRADERS, type NpcTier } from "../shared/traderNpcs.ts";

const IDLE: Record<NpcTier, NonNullable<NpcSpec["idle"]>> = { safe: "look", balanced: "gesture", aggressive: "hype", degen: "hype" };
const GREET: Record<NpcTier, string[]> = {
  safe: ["Good day. Mind the chairs, they're older than I am.", "Hello there. Press E if you'd like to see my books."],
  balanced: ["Hey! Press E and I'll show you the portfolio.", "Oh, hi. Give me one second, rebalancing."],
  aggressive: ["Quick, press E, I've got a setup in two minutes.", "Hey. Talk fast, the tape's moving."],
  degen: ["PRESS E! LOOK AT MY BAG!", "psst. wanna see my positions? press E."],
};

/** Where they walk on the trading floor: the walk-up spot in front of every desk pod, and the office door. */
export const FLOOR7_WAYPOINTS: Waypoint[] = [...DESKS.map((d, i): Waypoint => ({ x: d.spot.x, y: d.spot.y, face: i % 2 ? -1 : 1 })), { ...DOOR_SPOT, face: 1 }];

export function traderCrew(): NpcSpec[] {
  return TRADERS.map((p): NpcSpec => ({
    id: p.npc, name: p.name, tag: p.tag, behavior: "wanderer", floor: 7,
    home: { x: DESKS[p.desk].spot.x, y: DESKS[p.desk].spot.y },
    waypoints: FLOOR7_WAYPOINTS, idle: IDLE[p.tier], greet: GREET[p.tier],
    lines: ["Press E to see my portfolio."], // (the real reply comes from the server: server/traderNpcs.ts)
    ambientSay: p.tier === "degen" ? ["LFG.", "Number go up.", "I can feel it."] : p.tier === "aggressive" ? ["Breakout?", "Tight stops.", "Where's the volume?"] : p.tier === "balanced" ? ["Rebalancing.", "Watching the band.", "Trim the winners."] : ["Patience.", "Steady as she goes.", "Read the filings."],
  }));
}

/** A trip lasts VISIT_MS and each trader starts one every CYCLE_MS, staggered so about two of the twelve are away at a time. */
export const VISIT_CYCLE_MS = 480_000;
export const VISIT_MS = 100_000;
/** Which floor trader `index` is on at server time `nowMs`: home on 7, or visiting the Cafe (1) or, every third trip, the Arcade (2). */
export function traderFloor(index: number, nowMs: number): 1 | 2 | 7 {
  const t = nowMs + index * (VISIT_CYCLE_MS / TRADERS.length); // stagger
  const phase = ((t % VISIT_CYCLE_MS) + VISIT_CYCLE_MS) % VISIT_CYCLE_MS;
  if (phase >= VISIT_MS) return 7;
  const cycle = Math.floor(t / VISIT_CYCLE_MS);
  return (cycle + index) % 3 === 0 ? 2 : 1;
}

/** Open floor to wander on: walkable spots on a grid across a floor's rectangle, from its own nav grid. */
export function openSpots(nav: NavGrid, x0: number, y0: number, w: number, h: number, step = 72, max = 10): Waypoint[] {
  const out: Point[] = [];
  for (let y = y0 + 40; y < y0 + h - 30; y += step) for (let x = x0 + 60; x < x0 + w - 40; x += step) if (nav.isFree(x, y)) out.push({ x, y });
  if (out.length <= max) return out;
  const pick: Point[] = [];
  for (let i = 0; i < max; i++) pick.push(out[Math.floor((i * out.length) / max)]);
  return pick;
}
