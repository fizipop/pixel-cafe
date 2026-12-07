// A tiny "first goals" checklist for brand-new players: three easy things to do in the first minutes (say hi, peek at the Rumour Board,
// ride the elevator). Plain logic with an injectable storage so it is unit-testable; one record per player name, kept in this browser.

export type GoalId = "say" | "board" | "ride";
export const GOALS: { id: GoalId; label: string; hint: string }[] = [
  { id: "say", label: "Say hi in chat", hint: "Press Enter, type, press Enter" },
  { id: "board", label: "Read the Rumour Board", hint: "Walk to the corkboard and press E" },
  { id: "ride", label: "Ride the elevator", hint: "Stand at the lift on the left and press E" },
];

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;
type Rec = { done: GoalId[]; hidden: boolean };
const KEY = (name: string) => `pixelcafe.goals.v1.${name}`;

export class FirstGoals {
  private rec: Rec = { done: [], hidden: false };
  private name = "";
  private subs = new Set<() => void>();
  private snap: { done: GoalId[]; hidden: boolean; all: boolean } = { done: [], hidden: false, all: false };
  private store: Storage | null;
  constructor(store: Storage | null) { this.store = store; }

  /** Start tracking this player (call on join). */
  load(name: string) {
    this.name = name;
    let rec: Rec = { done: [], hidden: false };
    try {
      const v = JSON.parse(this.store?.getItem(KEY(name)) ?? "null");
      if (v && typeof v === "object") rec = { done: Array.isArray(v.done) ? v.done.filter((g: unknown): g is GoalId => GOALS.some((x) => x.id === g)) : [], hidden: v.hidden === true };
    } catch { /* fresh start */ }
    this.rec = rec;
    this.update();
  }
  /** Tick a goal off (once). Returns true when this was the last one. */
  complete(id: GoalId): boolean {
    if (!this.name || this.rec.done.includes(id)) return false;
    this.rec = { ...this.rec, done: [...this.rec.done, id] };
    this.save();
    this.update();
    return this.snap.all;
  }
  hide() { if (!this.name) return; this.rec = { ...this.rec, hidden: true }; this.save(); this.update(); }
  /** What the checklist shows now (a stable object until something changes, so it can feed useSyncExternalStore). */
  get state() { return this.snap; }
  /** True while the checklist should be on screen. */
  get visible() { return !!this.name && !this.snap.hidden && !this.snap.all; }
  subscribe(fn: () => void) { this.subs.add(fn); return () => { this.subs.delete(fn); }; }
  private update() {
    this.snap = { done: this.rec.done, hidden: this.rec.hidden, all: GOALS.every((g) => this.rec.done.includes(g.id)) };
    for (const f of this.subs) f();
  }
  private save() { try { this.store?.setItem(KEY(this.name), JSON.stringify(this.rec)); } catch { /* storage blocked */ } }
}

export const firstGoals = new FirstGoals(typeof window !== "undefined" ? window.localStorage : null);
