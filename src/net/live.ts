// The browser's picture of the "live" systems: your Pixel Mart backpack, everyone's snack effects, the King of the Cafe,
// Happy Hour and Golden Bean Rain. The same store is fed by Socket.IO events online, and by an in-process copy of the
// server rules (src/net/localLive.ts) in offline solo mode, so the scene and the windows never care which one it is.
import type { ActiveFx, Bean, KingMsg, LiveSnapshot, MartAck, RainEvent, ToyEvent, BuyResult, UseResult } from "../shared/live.ts";
import type { Venue } from "../shared/flash.ts";
import { EFFECTS, type EffectKind, type Inventory, type MartItem } from "../shared/mart.ts";
import type { VialAck } from "../shared/protocol.ts";
import type { VialFx, VialFxKind } from "../shared/vials.ts";
import { ALL_PINS, LANES, type BowlCallout, type LaneView } from "../shared/bowling.ts";

export type LiveActions = {
  buy: (item: MartItem, count: number) => Promise<MartAck<BuyResult>>;
  use: (item: MartItem) => Promise<MartAck<UseResult>>;
  grab: (id: number) => Promise<MartAck<{ v: number; beans: number }>>;
  trigger: (kind: "rain" | "happy", venue?: Venue) => Promise<{ ok: true } | { ok: false; reason: string }>;
  vialBuy: (id: string) => Promise<VialAck>;
  vialClear: () => Promise<{ ok: boolean; cleared?: string[]; reason?: string }>;
};
type Fx = { k: EffectKind; until: number };
export type RainState = { phase: "countdown" | "go"; at: number; beans: Bean[] } | null;

/** Transient events a listener can subscribe to (the scene animates them, the HUD announces them). */
export type LiveEvents = {
  toy: ToyEvent;
  "flash:rain": RainEvent;
  "beans:taken": { id: number; by: string; v: number };
  "flash:happy": { venue: Venue; ms: number } | null;
  "flash:king": KingMsg;
  "player:fx": { id: string; fx: ActiveFx[] };
  "mart:inv": Inventory;
  "vial:fx": { fx: VialFx[] };
  "vial:end": { k: VialFxKind };
  "bowl:lanes": LaneView[];
  "bowl:callout": BowlCallout;
};

export class LiveStore {
  inv: Inventory = {};
  king: KingMsg | null = null;
  happy: { venue: Venue; until: number } | null = null;
  rain: RainState = null;
  fx = new Map<string, Fx[]>();
  /** Dr. Sketchy's vial effects on you: kind -> when it runs out (private to you). */
  vials = new Map<VialFxKind, number>();
  /** The bowling alley: how each of the six lanes stands (shared by everyone on Floor 2). */
  lanes: LaneView[] = Array.from({ length: LANES }, (_, lane) => ({ lane, bowler: null, frame: 0, ball: 0, standing: ALL_PINS, total: 0, done: false, seq: 0, roll: null }));
  actions!: LiveActions;
  readonly selfId: string;
  private subs = new Set<() => void>();
  private listeners = new Map<string, Set<(p: never) => void>>();
  private now: () => number;

  constructor(selfId: string, now: () => number = () => Date.now()) { this.selfId = selfId; this.now = now; }

  subscribe = (fn: () => void) => { this.subs.add(fn); return () => { this.subs.delete(fn); }; };
  private emit() { this.subs.forEach((f) => f()); }
  /** Bumped on every change, so `useSyncExternalStore` can tell. */
  version = 0;
  getVersion = () => this.version;
  private changed() { this.version++; this.emit(); }

  on<K extends keyof LiveEvents>(event: K, fn: (p: LiveEvents[K]) => void): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    set.add(fn as (p: never) => void);
    return () => { set!.delete(fn as (p: never) => void); };
  }
  private fire<K extends keyof LiveEvents>(event: K, p: LiveEvents[K]) { this.listeners.get(event)?.forEach((f) => (f as (p: LiveEvents[K]) => void)(p)); }

  /** The first state on joining (or reconnecting). */
  load(s: LiveSnapshot | undefined) {
    if (!s) return;
    this.inv = s.inv;
    this.king = s.king;
    this.happy = s.happy ? { venue: s.happy.venue, until: this.now() + s.happy.ms } : null;
    this.rain = s.rain ? { phase: s.rain.phase, at: this.now() + s.rain.ms, beans: s.rain.beans } : null;
    this.fx.set(this.selfId, s.fx.map((f) => ({ k: f.k, until: this.now() + f.ms })));
    this.vials = new Map((s.vials ?? []).map((f) => [f.k, this.now() + f.ms]));
    this.changed();
  }
  loadOthers(players: { id: string; fx?: ActiveFx[] }[]) {
    for (const p of players) if (p.fx?.length) this.fx.set(p.id, p.fx.map((f) => ({ k: f.k, until: this.now() + f.ms })));
    this.changed();
  }
  forgetPlayer(id: string) { if (this.fx.delete(id)) this.changed(); }

  /** One server event. */
  apply(event: string, p: unknown) {
    switch (event) {
      case "mart:inv": this.inv = p as Inventory; this.changed(); this.fire("mart:inv", this.inv); break;
      case "player:fx": {
        const m = p as { id: string; fx: ActiveFx[] };
        this.fx.set(m.id, m.fx.map((f) => ({ k: f.k, until: this.now() + f.ms })));
        this.changed(); this.fire("player:fx", m); break;
      }
      case "toy": this.fire("toy", p as ToyEvent); break;
      case "vial:fx": this.vials = new Map((p as { fx: VialFx[] }).fx.map((f) => [f.k, this.now() + f.ms])); this.changed(); this.fire("vial:fx", p as { fx: VialFx[] }); break;
      case "vial:end": this.fire("vial:end", p as { k: VialFxKind }); break;
      case "bowl:lanes": this.lanes = p as LaneView[]; this.changed(); this.fire("bowl:lanes", this.lanes); break;
      case "bowl:callout": this.fire("bowl:callout", p as BowlCallout); break;
      case "flash:king": this.king = (p as KingMsg).sock ? (p as KingMsg) : null; this.changed(); this.fire("flash:king", p as KingMsg); break;
      case "flash:happy": {
        const h = p as { venue: Venue; ms: number } | null;
        this.happy = h ? { venue: h.venue, until: this.now() + h.ms } : null;
        this.changed(); this.fire("flash:happy", h); break;
      }
      case "flash:rain": {
        const r = p as RainEvent;
        if (r.phase === "end") this.rain = null;
        else if (r.phase === "countdown") this.rain = { phase: "countdown", at: this.now() + r.ms, beans: [] };
        else this.rain = { phase: "go", at: this.now() + r.ms, beans: r.beans };
        this.changed(); this.fire("flash:rain", r); break;
      }
      case "beans:taken": {
        const t = p as { id: number; by: string; v: number };
        if (this.rain) this.rain = { ...this.rain, beans: this.rain.beans.filter((b) => b.id !== t.id) };
        this.changed(); this.fire("beans:taken", t); break;
      }
    }
  }

  /** Live effects of one player (expired ones dropped). */
  activeFx(id: string): Fx[] { const n = this.now(); return (this.fx.get(id) ?? []).filter((f) => f.until > n); }
  /** Walk-speed multiplier for you right now: the best of your active snacks. */
  speedMult(): number { return this.activeFx(this.selfId).reduce((m, f) => Math.max(m, EFFECTS[f.k].speed), 1); }
  /** Is this vial effect running on you right now? */
  hasVial(k: VialFxKind): boolean { return (this.vials.get(k) ?? 0) > this.now(); }
  /** Your running vial effects with their end times, soonest first. */
  vialList(): { k: VialFxKind; until: number }[] { const n = this.now(); return [...this.vials].filter(([, u]) => u > n).map(([k, until]) => ({ k, until })).sort((a, b) => a.until - b.until); }
  /** Is this player the crowned King of the Cafe? */
  isKing(id: string) { return !!this.king && this.king.sock === id; }
}
