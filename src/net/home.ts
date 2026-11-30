// The browser's picture of your home and the private room you are standing in: what you own, the room's layout and guests,
// an incoming invite, and the decorator's current tool. The server is the only authority: every action here is a request, and
// the answer (or the room:state event that follows) is what changes this store.
import type { BoxAck, FeedAck, HomeAck, HomeView, PetXpMsg, RoomView, UseAck } from "@/shared/protocol";
import { PET_BY_ID, STAGE_TITLE } from "../shared/pets.ts";
import type { Flip } from "@/shared/decor";

export type HomeActions = {
  refresh: () => Promise<HomeAck>;
  buy: (id: string, count: number) => Promise<HomeAck>;
  buyStyle: (kind: "wall" | "floor" | "scenery", id: string) => Promise<HomeAck>;
  buyWing: () => Promise<HomeAck>;
  buyPet: (id: string) => Promise<HomeAck>;
  setPet: (id: string, out: boolean) => Promise<HomeAck>;
  /** Choose the pet that walks around the cafe with you (null = none). */
  setCompanion: (id: string | null) => Promise<HomeAck>;
  openBox: () => Promise<BoxAck>;
  buySnack: (id: string, count: number) => Promise<HomeAck>;
  /** Toss a snack to one of your pets. */
  feed: (pet: string, snack: string) => Promise<FeedAck>;
  expand: (cx: number, cy: number) => Promise<HomeAck>;
  setStyle: (d: { wall?: string; floor?: string; scenery?: string }) => Promise<HomeAck>;
  place: (id: string, x: number, y: number, flip: Flip, wr?: number) => Promise<HomeAck>;
  move: (uid: string, x: number, y: number, flip: Flip, wr?: number) => Promise<HomeAck>;
  stow: (uid: string) => Promise<HomeAck>;
  use: (uid: string) => Promise<UseAck>;
  enter: (owner?: string) => Promise<{ ok: boolean; reason?: string }>;
  leave: () => Promise<{ ok: boolean; reason?: string }>;
  invite: (to: string) => Promise<{ ok: boolean; reason?: string }>;
  kick: (id: string) => Promise<{ ok: boolean; reason?: string }>;
  close: () => Promise<{ ok: boolean; reason?: string }>;
  who: () => Promise<{ ok: boolean; players: { id: string; name: string; here: boolean }[] }>;
};
/** `blueprint` shows where a new 9x9 wing could attach; `spot` is the one you picked. */
export type Decorate = { on: boolean; hold: string | null; sel: string | null; flip: Flip; blueprint: boolean; spot: { cx: number; cy: number } | null };
const IDLE: Decorate = { on: false, hold: null, sel: null, flip: 0, blueprint: false, spot: null };
type Ev = { "room:fx": { uid: string; by: string } & Record<string, unknown>; "room:item": { uid: string; st: number }; "pet:xp": PetXpMsg; "pet:react": { pet: string; kind: "yum" | "love" } };

export class HomeStore {
  home: HomeView | null = null;
  room: RoomView | null = null;
  invite: { from: string; name: string; until: number } | null = null;
  ended: string | null = null;
  /** A big moment to celebrate on screen (the Secret Pet unlocking). */
  celebration: { title: string; text: string } | null = null;
  decorate: Decorate = { ...IDLE };
  actions!: HomeActions;
  version = 0;
  private subs = new Set<() => void>();
  private ls = new Map<string, Set<(p: never) => void>>();
  private now: () => number;
  constructor(now: () => number = () => Date.now()) { this.now = now; }

  subscribe = (fn: () => void) => { this.subs.add(fn); return () => { this.subs.delete(fn); }; };
  getVersion = () => this.version;
  private changed() { this.version++; this.subs.forEach((f) => f()); }
  on<K extends keyof Ev>(event: K, fn: (p: Ev[K]) => void) {
    let set = this.ls.get(event);
    if (!set) this.ls.set(event, (set = new Set()));
    set.add(fn as (p: never) => void);
    return () => { set!.delete(fn as (p: never) => void); };
  }

  setHome(h: HomeView) { this.home = h; this.changed(); }
  /** Show a pet a good time (hearts and a happy hop) in the scene. */
  react(pet: string, kind: "yum" | "love") { (this.ls.get("pet:react") as Set<(p: Ev["pet:react"]) => void> | undefined)?.forEach((f) => f({ pet, kind })); }
  /** One of your pets gained XP: update it, and celebrate when it evolves. */
  private petXp(m: PetXpMsg) {
    if (this.home) this.home = { ...this.home, petXp: { ...(this.home.petXp ?? {}), [m.pet]: m.xp } };
    if (m.evolved) this.celebrate("EVOLUTION!", `${PET_BY_ID.get(m.pet)?.name ?? "Your pet"} evolved to Stage ${m.stage}: ${STAGE_TITLE[m.stage]}!`);
    else this.changed();
    (this.ls.get("pet:xp") as Set<(p: Ev["pet:xp"]) => void> | undefined)?.forEach((f) => f(m));
  }
  celebrate(title: string, text: string) { this.celebration = { title, text }; this.changed(); }
  clearCelebration() { this.celebration = null; this.changed(); }
  /** Pick the new decorating tool (what you are holding, what is selected, the turn). */
  setDecorate(p: Partial<Decorate>) { this.decorate = { ...this.decorate, ...p }; this.changed(); }
  dismissInvite() { this.invite = null; this.changed(); }
  clearEnded() { this.ended = null; this.changed(); }

  apply(event: string, p: unknown) {
    switch (event) {
      case "room:state": {
        this.room = p as RoomView;
        if (!this.room.mine) this.decorate = { ...IDLE };
        if (this.room.mine) this.home = { ...(this.home ?? { owned: {}, styles: [], credits: 0 }), wall: this.room.wall, floor: this.room.floor, scenery: this.room.scenery, wings: this.room.wings, placed: this.room.placed, petsOut: this.room.pets } as HomeView;
        this.changed(); break;
      }
      case "room:item": {
        const m = p as Ev["room:item"];
        if (this.room) this.room = { ...this.room, placed: this.room.placed.map((i) => (i.uid === m.uid ? { ...i, st: m.st } : i)) };
        this.changed(); (this.ls.get("room:item") as Set<(p: Ev["room:item"]) => void> | undefined)?.forEach((f) => f(m)); break;
      }
      case "pet:xp": this.petXp(p as PetXpMsg); break;
      case "room:fx": (this.ls.get("room:fx") as Set<(p: Ev["room:fx"]) => void> | undefined)?.forEach((f) => f(p as Ev["room:fx"])); break;
      case "room:invited": { const m = p as { from: string; name: string; ms: number }; this.invite = { from: m.from, name: m.name, until: this.now() + m.ms }; this.changed(); break; }
      case "room:ended": this.room = null; this.ended = (p as { reason: string }).reason; this.decorate = { ...IDLE }; this.changed(); break;
      case "floor": if ((p as number) !== 6 && this.room) { this.room = null; this.decorate = { ...IDLE }; this.changed(); } break;
    }
  }
}
