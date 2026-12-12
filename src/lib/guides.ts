// Spy-guided onboarding. A guide is a few short steps, each pointing at a piece of the UI (an element tagged data-guide="...", or nothing).
// The little spy (src/components/SpyGuide.tsx) walks next to that element and says the line. The store here is plain logic: which guide is
// showing, which step, and which guides this browser has already seen (one flag per feature, so nothing nags twice).

/**
 * What a step points at. A plain name is an element tagged data-guide="name"; "q:<css>" is any CSS selector (aria-labels, test ids);
 * "text:<words>" is the first visible button or tab whose label contains the words; "w:<thing>" is an object in the game world
 * (see CafeScene.guideTarget: elevator, tv, corkboard, jukebox, ring, telescope, dj, machine:mines, npc:mina ...); null = no target.
 */
export type GuideStep = { target: string | null; text: string };
export type GuideDef = { steps: GuideStep[] };
const S = (target: string | null, text: string): GuideStep => ({ target, text });

export const GUIDES = {
  // ---- first join
  intro: { steps: [
    S(null, "Psst, I'm Agent Bean, your cafe spy. Walk with [[W]][[A]][[S]][[D]] or the arrow keys, and press [[E]] to use what you're next to."),
    S("chat", "Chat with everyone here. Type in this bar and press [[Enter]]; your words float over your head."),
    S("q:[data-testid='phone-button']", "Your Pocket Phone! Press [[P]] for Pixelgram, Google, Stonks and Floor Map."),
    S("w:elevator", "The elevator. Stand close and press [[E]] to ride to the arcade, the party, the ring and more."),
    S("settings", "Settings: sound, your account, and Replay Tutorials if you want me back."),
  ] },
  elevator: { steps: [S("floor-picker", "Pick a floor and ride, or press [[1]]-[[7]]. I'll tag along the first time you visit each one.")] },
  // ---- floor by floor
  floor1: { steps: [
    S("w:npc:mina", "Mina the barista. Press [[E]] to order, make the drink, and serve it for Cafe Beans."),
    S("w:corkboard", "The corkboard: read anonymous notes or pin your own. Nobody will know it was you."),
    S("w:jukebox", "The jukebox. Press [[E]] to queue a song for the whole cafe."),
  ] },
  floor2: { steps: [
    S("w:machine:mines", "Cafe Mines: reveal safe tiles to grow your multiplier. One mine ends the round, so cash out in time!"),
    S("w:machine:moon", "To The Moon: the rocket climbs and so does your payout. Cash out before it crashes."),
    S("w:machine:penguin", "Penguin Cross: hop across the ice. Every safe step pays more."),
    S("w:machine:fighter", "Pixel Fighter II: pick a fighter and brawl the CPU ladder or another player."),
    S("w:machine:deco-d", "A space shooter cabinet, just for show. Watch the invaders march."),
    S("w:machine:kiosk", "Top Scores: the leaderboards for the whole arcade."),
    S("w:machine:sportsbook", "The Sportsbook: bet fictional Beans on four live pretend sports."),
    S("w:tv", "The big Arcade TV shows a live match with commentary. Watch from the couches."),
    S("tv-mute", "Too loud? This mutes only the TV commentary; music and effects stay on."),
    S("w:machine:bowl-0", "Bowling alley down south. Press [[E]] at a lane stand to rent a lane."),
  ] },
  floor3: { steps: [
    S("w:telescope", "The brass telescope: press [[E]] to stargaze and spot constellations."),
    S("w:firepit", "The fire pit: sit on a log with friends and just hang out."),
    S("w:photo", "The Polaroid stand: gather up to six people for a group photo."),
    S("w:polaroid", "Your photos get pinned on the Polaroid wall."),
  ] },
  floor4: { steps: [
    S("w:party", "Party tables: Spelling Bee, Uno, Sketch, Trivia and Pass the Bomb. Sit down and it starts when enough players join."),
    S("w:dj", "The DJ booth keeps the music going, and the dance floor lights up with it."),
  ] },
  floor5: { steps: [
    S("w:clerk", "Yes Frills & Beyond: decor, pets, snacks and drinks. Press [[E]] at a shelf or the register."),
    S("w:vendor", "Psst, the curtained alley hides Dr. Sketchy and his mystery bottles."),
  ] },
  floor7: { steps: [
    S("w:npc:tn_arthur", "Bean Street Exchange. These traders are live: click one to see their portfolio and mood."),
    S(null, "Press [[E]] at a terminal to trade, or use Stonks on your phone ([[P]]). All pretend Beans."),
  ] },
  floor8: { steps: [
    S("w:ring", "Fight Night! Press [[E]] at a corner to step in, or call in a practice bot if the ring is empty."),
  ] },
  // ---- My Room
  myroom: { steps: [
    S("room-decorate", "Welcome home! Turn on Decorate to open your furniture drawer."),
    S("q:[role=tablist][aria-label='Decorate sections']", "Inventory has everything you own. Pick an item, then click the floor to place it."),
    S("text:Surfaces", "Turntables, crates and soundbars snap onto tables. Drop them near a surface."),
    S("q:[aria-label='Room controls']", "Click a placed item to flip it or put it away. Music items play for every guest."),
    S("text:Guests", "Invite up to 10 guests, or send someone home with the kick button."),
  ] },
  // ---- Exchange
  exchange: { steps: [
    S("ex-list", "The live ticker board. Click a company to see it."),
    S("q:[aria-label='Candlestick and volume chart']", "Candles and volume. Green means up, red means down."),
    S("q:[data-testid='ex-qty']", "Enter the shares, then Buy or Sell (you can short too). All pretend Beans."),
    S("q:[data-testid='ex-portfolio']", "Your positions and profit. Watch the clock: the market closes."),
  ] },
  // ---- Dr. Sketchy
  vials: { steps: [
    S("vial-list", "Dr. Sketchy's mystery bottles. Scroll the list and pick one."),
    S("q:[data-testid='vial-list'] li", "Each bottle has a timed effect you can't cancel. Choose wisely."),
  ] },
  // ---- arcade machines
  mines: { steps: [
    S("q:[aria-label='Mines board']", "Click tiles to reveal them. Every safe tile raises your multiplier."),
    S("q:[aria-label='Number of hazards']", "More mines means a bigger multiplier per tile, and more risk."),
    S("text:Cash", "Cash out before you hit a mine, or the bet is gone."),
  ] },
  moon: { steps: [
    S("q:[aria-label='Rocket flight']", "The rocket climbs and the multiplier rises. It can crash at any moment."),
    S("text:Cash out", "Press Cash out before it crashes to keep your winnings."),
  ] },
  penguin: { steps: [
    S("q:[aria-label='The ice crossing']", "Guide the penguin across the ice. Some blocks crack, so pick your lane."),
    S("text:Step forward", "Step one block at a time. Each step pays more, but a crack ends the run."),
    S("text:Cash out", "Cash out whenever you like the payout."),
  ] },
  fighter: { steps: [
    S("q:[aria-label='Fighter']", "Pick your fighter. Each has their own look and moves."),
    S("text:CPU arcade ladder", "Climb the CPU ladder, or find a live 1v1 against another player."),
    S("q:canvas[aria-label]", "[[A]][[D]] move, [[W]] jumps, [[S]] crouches. [[J]] light, [[K]] heavy, [[L]] special, [[;]] blocks."),
  ] },
  board: { steps: [S("arcade-game", "Top Scores. The tabs show the leaders of each game.")] },
  sportsbook: { steps: [
    S("q:[aria-label='Sports']", "Pick one of four live pretend sports. The odds tick as the game goes."),
    S("q:[aria-label='Bet slip']", "Tap an odds price to add it to your slip, then place the bet."),
  ] },
  // ---- bowling
  bowling: { steps: [
    S("bowl-lane", "Drag across the lane to aim. The dotted arrow shows the path."),
    S("bowl-power", "Release with the marker in the green for a strong, accurate throw."),
    S("bowl-spin", "Add spin to curve the ball. More spin, more hook."),
    S("bowl-throw", "Press THROW! Ten pins down on the first ball is a strike."),
    S("bowl-score", "X is a strike, / is a spare. Ten frames, best score wins."),
  ] },
  // ---- boxing
  boxing: { steps: [
    S("boxing-hud", "[[A]][[D]] walk, [[J]] jab, [[K]] heavy punch, [[L]] or [[Shift]] block, [[Space]] dodge."),
    S("q:[data-testid='boxing-hud'] .grid", "Green is health, blue is stamina. Punching and dodging cost stamina."),
    S("box-bots", "No opponent? Call in a practice bot: Rookie, Pro Sparring or Champ."),
  ] },
} satisfies Record<string, GuideDef>;
export type GuideId = keyof typeof GUIDES;

export type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;
const KEY = (id: string) => `pixelcafe.guide.v1.${id}`;

/** `replay` = reopened on request (the Tips button): it never changes what has been seen, so finishing it leaves the saved state exactly as it was. */
export type GuideState = { id: string; def: GuideDef; step: number; replay?: boolean } | null;

type Rect = { left: number; top: number; right: number; bottom: number };
type Pending = { id: GuideId; seenKey: string; valid?: () => boolean };
/** Tells the server what this player has finished, so it follows the account to any browser. */
export type GuideSync = { mark: (key: string) => void; reset: () => void };
/** The intro is remembered once per name on this device; the account keeps it as a single "intro" so a new or changed name does not bring it back. */
const accountKey = (seenKey: string) => (seenKey.startsWith("intro.") ? "intro" : seenKey);

export class Guides {
  private store: Storage | null;
  private seenMem = new Set<string>();
  private cur: GuideState = null;
  private queue: Pending[] = [];
  private subs = new Set<() => void>();
  private world: ((name: string) => Rect | null) | null = null;
  /** Bumped by reset(), so the game can start the intro and the current floor's guide again. */
  resets = 0;
  private sync: GuideSync | null = null;
  constructor(store: Storage | null) { this.store = store; }
  /** Report new "seen" marks (and Replay Tutorials) to the account; null when nobody is logged in. */
  setSync(s: GuideSync | null) { this.sync = s; }
  /** Take what the account has already finished (from the server) as seen here: only ever adds, never reports back, never opens a tip. */
  adopt(keys: readonly string[], username: string) {
    for (const k of keys) {
      if (k === "__all") { this.seenMem.add("__all"); try { this.store?.setItem(KEY("__all"), "1"); } catch { /* ignore */ } }
      else this.mark(k === "intro" ? `intro.${username}` : k, false);
    }
    for (const q of this.queue.filter((p) => this.seen(p.seenKey))) this.queue.splice(this.queue.indexOf(q), 1);
    this.emit();
  }

  seen(seenKey: string) {
    if (this.seenMem.has(seenKey) || this.seenMem.has("__all")) return true;
    try { return this.store?.getItem(KEY(seenKey)) === "1" || this.store?.getItem(KEY("__all")) === "1"; } catch { return false; }
  }
  private index(): string[] { try { const v = JSON.parse(this.store?.getItem(KEY("__index")) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } }
  private mark(seenKey: string, report = true) {
    this.seenMem.add(seenKey);
    if (report) { try { this.sync?.mark(accountKey(seenKey)); } catch { /* the server is optional */ } }
    try { this.store?.setItem(KEY(seenKey), "1"); const ix = this.index(); if (!ix.includes(seenKey)) this.store?.setItem(KEY("__index"), JSON.stringify([...ix, seenKey])); } catch { /* storage blocked */ }
  }
  /** Everything this browser has finished, in the account's terms ("intro" for any name's intro), for handing to the account. */
  exportSeen(): string[] {
    const out = new Set<string>();
    let all = this.seenMem.has("__all");
    try { all ||= this.store?.getItem(KEY("__all")) === "1"; } catch { /* ignore */ }
    if (all) out.add("__all");
    else for (const k of [...Object.keys(GUIDES), ...this.index(), ...this.seenMem]) if (this.seen(k)) out.add(accountKey(k));
    return [...out];
  }
  /** Forget everything (Settings > Replay Tutorials). */
  reset() {
    this.seenMem.clear(); this.queue = []; this.cur = null; this.resets++;
    try { this.sync?.reset(); } catch { /* the server is optional */ }
    try { for (const id of [...Object.keys(GUIDES), ...this.index(), "__all"]) this.store?.removeItem(KEY(id)); this.store?.removeItem(KEY("__index")); } catch { /* ignore */ }
    this.emit();
  }

  /**
   * Ask for a guide. Does nothing if this one was seen. If another is on screen it never interrupts: with `queue` the request waits its turn
   * (and is dropped if `valid` says it no longer applies, e.g. you left the floor), otherwise it is simply not shown. Returns whether it started now.
   */
  request(id: GuideId, seenKey: string = id, opts: { queue?: boolean; valid?: () => boolean } = {}): boolean {
    if (this.seen(seenKey)) return false;
    if (this.cur) {
      if (opts.queue && this.cur.id !== seenKey && !this.queue.some((q) => q.seenKey === seenKey)) this.queue.push({ id, seenKey, valid: opts.valid });
      return false;
    }
    if (opts.valid && !opts.valid()) return false;
    this.cur = { id: seenKey, def: GUIDES[id], step: 0 };
    this.emit(); return true;
  }
  /**
   * Reopen a guide on demand (the Tips button). Works even if it was seen or Skip All was used, and never touches the seen flags either way.
   * It replaces whatever tip is on screen (the player asked for this one) but leaves the waiting queue alone.
   */
  replay(id: GuideId): boolean {
    this.cur = { id, def: GUIDES[id], step: 0, replay: true };
    this.emit(); return true;
  }
  get current(): GuideState { return this.cur; }
  next() { const c = this.cur; if (!c) return; if (c.step >= c.def.steps.length - 1) { this.finish(); return; } this.cur = { ...c, step: c.step + 1 }; this.emit(); }
  back() { const c = this.cur; if (!c || c.step === 0) return; this.cur = { ...c, step: c.step - 1 }; this.emit(); }
  /** Done: not shown again; the next waiting guide (if still relevant) steps up. */
  finish() {
    const c = this.cur; if (!c) return;
    if (!c.replay) this.mark(c.id);
    this.cur = null;
    while (this.queue.length) { const q = this.queue.shift()!; if (this.seen(q.seenKey) || (q.valid && !q.valid())) continue; this.cur = { id: q.seenKey, def: GUIDES[q.id], step: 0 }; break; }
    this.emit();
  }
  /** "Skip All": this guide and every other one, for good (until Replay Tutorials). */
  skipAll() {
    this.seenMem.add("__all"); this.queue = []; this.cur = null;
    try { this.sync?.mark("__all"); } catch { /* the server is optional */ }
    try { this.store?.setItem(KEY("__all"), "1"); } catch { /* ignore */ }
    this.emit();
  }
  subscribe(fn: () => void) { this.subs.add(fn); return () => { this.subs.delete(fn); }; }
  private emit() { for (const f of this.subs) f(); }

  /** The game tells us where its world objects are on screen. */
  setWorld(fn: ((name: string) => Rect | null) | null, focus: ((name: string | null) => void) | null = null) { this.world = fn; this.focusFn = focus; }
  private focusFn: ((name: string | null) => void) | null = null;
  /** Ask the game to bring a world target into view (null releases the camera). */
  focus(target: string | null) { this.focusFn?.(target && target.startsWith("w:") ? target.slice(2) : null); }
  /** Where the current step's target is on screen right now (client pixels), or null if it has none or it is not showing. */
  locate(target: string | null, doc: Document | null = typeof document !== "undefined" ? document : null): Rect | null {
    if (!target) return null;
    if (target.startsWith("w:")) return this.world?.(target.slice(2)) ?? null;
    if (!doc) return null;
    let el: Element | null = null;
    try {
      if (target.startsWith("q:")) el = doc.querySelector(target.slice(2));
      else if (target.startsWith("text:")) {
        const want = target.slice(5).toLowerCase();
        el = [...doc.querySelectorAll("button, [role=tab]")].find((b) => (b.textContent ?? "").toLowerCase().includes(want) && (b as HTMLElement).getBoundingClientRect().width > 0) ?? null;
      } else el = doc.querySelector(`[data-guide="${target}"]`);
    } catch { el = null; }
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null;
  }
}

/** The one the app uses (browser storage when there is one). */
export const guides = new Guides(typeof window !== "undefined" ? window.localStorage : null);
