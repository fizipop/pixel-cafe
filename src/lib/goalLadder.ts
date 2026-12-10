// The goal ladder: a small client-side guide to "what can I buy next?". It only READS your balance and what you already own; it never
// moves beans, sets a price or changes a rule (the server still decides every purchase). Pure, so it is unit-tested.
import { DECOR, FLOORS_STYLE, MAX_WINGS, SCENERIES, STARTER_PACK, WALLS, wingPrice } from "../shared/decor.ts";
import { PETS } from "../shared/pets.ts";

export type GoalKind = "decor" | "pet" | "style" | "wing";
export type Goal = { id: string; name: string; price: number; kind: GoalKind };
/** What you own, as the home view reports it. `wings` = wings built plus free wing credits. */
export type Owned = { owned: Readonly<Record<string, number>>; pets: readonly string[]; styles: readonly string[]; wings: number };

/** Rough bean milestones that line up with what the store sells, so the ladder reads as a path rather than a single number. */
export const MILESTONES: readonly { at: number; label: string }[] = [
  { at: 100, label: "First finds" }, { at: 500, label: "Cozy corner" }, { at: 1_500, label: "Mystery Box" }, { at: 3_000, label: "First wing" }, { at: 9_000, label: "Showpiece" },
];

/** Every lasting purchase you do not have yet (consumables, the Mystery Box and the free starter pack are not goals). Cheapest first. */
export function goalCandidates(o: Owned): Goal[] {
  const out: Goal[] = [];
  const free = new Set<string>(STARTER_PACK);
  for (const d of DECOR) if (!free.has(d.id) && !(o.owned[d.id] > 0)) out.push({ id: d.id, name: d.name, price: d.price, kind: "decor" });
  for (const p of PETS) if (!o.pets.includes(p.id)) out.push({ id: p.id, name: p.name, price: p.price, kind: "pet" });
  for (const s of [...WALLS, ...FLOORS_STYLE, ...SCENERIES]) if (s.price > 0 && !o.styles.includes(s.id)) out.push({ id: s.id, name: s.name, price: s.price, kind: "style" });
  if (o.wings < MAX_WINGS) out.push({ id: "wing", name: `Room wing #${o.wings + 1}`, price: wingPrice(o.wings), kind: "wing" });
  return out.filter((g) => g.price > 0).sort((a, b) => a.price - b.price || a.name.localeCompare(b.name));
}

export type Ladder = {
  /** The priciest goal you can already afford (what you could go buy right now), or null. */
  affordable: Goal | null;
  /** The cheapest goal you cannot afford yet: what you are saving toward. Null when you can afford everything left. */
  next: Goal | null;
  /** 0..1 progress toward `next`. */
  progress: number;
  /** Beans still needed for `next`. */
  missing: number;
  /** How many milestones your balance has reached, and the next one (null at the top). */
  reached: number;
  nextMilestone: { at: number; label: string } | null;
};

export function ladder(beans: number, o: Owned): Ladder {
  const b = Number.isFinite(beans) ? Math.max(0, Math.floor(beans)) : 0;
  const goals = goalCandidates(o);
  const can = goals.filter((g) => g.price <= b), cant = goals.filter((g) => g.price > b);
  const next = cant[0] ?? null;
  const reached = MILESTONES.filter((m) => b >= m.at).length;
  return {
    affordable: can.length ? can[can.length - 1] : null,
    next,
    progress: next ? Math.min(1, b / next.price) : 1,
    missing: next ? next.price - b : 0,
    reached,
    nextMilestone: MILESTONES[reached] ?? null,
  };
}
