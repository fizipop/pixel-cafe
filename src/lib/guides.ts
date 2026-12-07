// Spy-guided onboarding. A guide is a few short steps, each pointing at a piece of the UI (an element tagged data-guide="...", or nothing).
// The little spy (src/components/SpyGuide.tsx) walks next to that element and says the line. The store here is plain logic: which guide is
// showing, which step, and which guides this browser has already seen (one flag per feature, so nothing nags twice).

export type GuideStep = { target: string | null; text: string };
export type GuideDef = { steps: GuideStep[] };

export const GUIDES = {
  intro: { steps: [
    { target: null, text: "Psst, I'm Agent Bean, your cafe spy. Walk with WASD or the arrow keys, and press E to use whatever you are standing next to." },
    { target: "chat", text: "Chat with everyone here, or whisper to a friend. Type in this box and press Enter." },
    { target: "floors", text: "The cafe has many floors. Find the elevator on the left wall and press E to ride it to the arcade, the store, the ring and more." },
    { target: "myroom", text: "This button takes you to My Room, a private space that is all yours. Decorate it, add pets, invite friends." },
  ] },
  myroom: { steps: [
    { target: "room-decorate", text: "Welcome home! Switch on Decorate to place furniture. Click an item you have placed to flip it or put it away." },
    { target: "room-panel", text: "Guests, invites and your decor shelf live here. Tabletop things like the turntable sit right on tables and consoles." },
  ] },
  exchange: { steps: [
    { target: "ex-list", text: "This is the Stock Exchange. Pick a company from the list to see its live price, then buy or sell. It is all fictional Cafe Beans, so relax." },
  ] },
  vials: { steps: [
    { target: "vial-list", text: "Dr. Sketchy sells mystery bottles. Scroll the list, pick one, and see what it does. Each effect wears off by itself." },
  ] },
  bowling: { steps: [
    { target: "bowl-lane", text: "Drag across the lane to aim. The dotted arrow shows where your ball will go." },
    { target: "bowl-spin", text: "Add spin to curve the ball toward the pocket. More spin, more hook." },
    { target: "bowl-throw", text: "Happy with your aim? Hit THROW! Knock down all ten pins for a strike." },
  ] },
  boxing: { steps: [
    { target: "boxing-hud", text: "Fight Night! A and D walk, J jabs, K throws a heavy punch, L blocks and Space dodges. Watch your stamina bar." },
    { target: "box-bots", text: "Nobody to fight? Call in a practice bot. Rookie is gentle, Champ is not." },
  ] },
} satisfies Record<string, GuideDef>;
export type GuideId = keyof typeof GUIDES;

export type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;
const KEY = (id: string) => `pixelcafe.guide.v1.${id}`;

export type GuideState = { id: string; def: GuideDef; step: number } | null;

export class Guides {
  private store: Storage | null;
  private seenMem = new Set<string>();
  private cur: GuideState = null;
  private subs = new Set<() => void>();
  constructor(store: Storage | null) { this.store = store; }

  seen(seenKey: string) { if (this.seenMem.has(seenKey)) return true; try { return this.store?.getItem(KEY(seenKey)) === "1"; } catch { return false; } }
  private index(): string[] { try { const v = JSON.parse(this.store?.getItem(KEY("__index")) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } }
  private mark(seenKey: string) {
    this.seenMem.add(seenKey);
    try { this.store?.setItem(KEY(seenKey), "1"); const ix = this.index(); if (!ix.includes(seenKey)) this.store?.setItem(KEY("__index"), JSON.stringify([...ix, seenKey])); } catch { /* storage blocked */ }
  }
  /** Forget everything (Settings > replay the tutorials). */
  reset() { this.seenMem.clear(); try { for (const id of [...Object.keys(GUIDES), ...this.index()]) this.store?.removeItem(KEY(id)); this.store?.removeItem(KEY("__index")); } catch { /* ignore */ } this.emit(); }

  /** Ask for a guide. Does nothing if this one was seen, or another is on screen (it never interrupts and never repeats). Returns whether it started. */
  request(id: GuideId, seenKey: string = id): boolean {
    if (this.cur || this.seen(seenKey)) return false;
    this.cur = { id: seenKey, def: GUIDES[id], step: 0 };
    this.emit(); return true;
  }
  get current(): GuideState { return this.cur; }
  next() { const c = this.cur; if (!c) return; if (c.step >= c.def.steps.length - 1) { this.finish(); return; } this.cur = { ...c, step: c.step + 1 }; this.emit(); }
  back() { const c = this.cur; if (!c || c.step === 0) return; this.cur = { ...c, step: c.step - 1 }; this.emit(); }
  /** Done or skipped: either way it is not shown again. */
  finish() { const c = this.cur; if (!c) return; this.mark(c.id); this.cur = null; this.emit(); }
  subscribe(fn: () => void) { this.subs.add(fn); return () => { this.subs.delete(fn); }; }
  private emit() { for (const f of this.subs) f(); }
}

/** The one the app uses (browser storage when there is one). */
export const guides = new Guides(typeof window !== "undefined" ? window.localStorage : null);
