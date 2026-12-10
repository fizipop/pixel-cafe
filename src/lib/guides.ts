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
    S(null, "Psst, I'm Agent Bean, your cafe spy. Walk with WASD or the arrow keys, or click the floor to walk there. Press E to use whatever you are next to."),
    S("chat", "Chat with everyone here, or stay anonymous: your words just float over your head. Type in this bar and press Enter."),
    S("w:elevator", "This is the elevator. Stand close and press E to open the floor list and ride to the arcade, the party, the ring and more."),
    S("settings", "Settings live here: graphics quality, music and voice volume, your account, and Replay Tutorials if you want me back."),
  ] },
  elevator: { steps: [S("floor-picker", "Pick a floor and ride. Every floor has its own music, games and people. I'll tag along the first time you visit each one.")] },
  // ---- floor by floor
  floor1: { steps: [
    S("w:npc:mina", "This is Mina, the barista. Walk up and press E to order: pick a drink, make it, and serve it for Cafe Beans."),
    S("w:corkboard", "The corkboard: read anonymous sticky notes and pin your own. Nobody will know it was you."),
    S("w:jukebox", "The jukebox. Press E to queue a song for the whole cafe."),
  ] },
  floor2: { steps: [
    S("w:machine:mines", "Cafe Mines: reveal safe tiles to grow your multiplier, but one mine ends the round. Cash out in time!"),
    S("w:machine:moon", "To The Moon: a rocket climbs and your payout climbs with it. Cash out before it crashes."),
    S("w:machine:penguin", "Penguin Cross: time your hops across the ice blocks. Every safe step pays more."),
    S("w:machine:fighter", "Pixel Fighter II: pick a fighter and brawl the CPU ladder or another player."),
    S("w:machine:deco-d", "The space shooter cabinet: just for show, but watch its screen. Invaders march and the laser never stops."),
    S("w:machine:kiosk", "Top Scores: the leaderboards for the whole arcade."),
    S("w:machine:sportsbook", "The Sportsbook: put fictional Cafe Beans on four live pretend sports."),
    S("w:tv", "The big Arcade TV shows a live match with announcer commentary. Watch from the couches."),
    S("tv-mute", "Too loud? This button mutes or unmutes only the TV commentary. Your music and effects stay as they are."),
    S("w:machine:bowl-0", "And down south there is a bowling alley. Press E at a lane stand to rent a lane."),
  ] },
  floor3: { steps: [
    S("w:telescope", "The brass telescope: press E to stargaze and spot the constellations."),
    S("w:firepit", "The fire pit: sit on a log with friends. The rooftop is the best place to just hang out."),
    S("w:photo", "The Polaroid stand: gather up to six people and take a group photo."),
    S("w:polaroid", "Photos you take are pinned up on the Polaroid wall."),
  ] },
  floor4: { steps: [
    S("w:party", "The Party Room has table games: Spelling Bee, Uno, Sketch, Trivia and Pass the Bomb. Sit at a table and the game starts when enough players join."),
    S("w:dj", "The DJ booth keeps the music going, and the dance floor lights up with it."),
  ] },
  floor5: { steps: [
    S("w:clerk", "Yes Frills & Beyond: buy decor, pets, snacks and drinks here. Press E at a shelf or the register."),
    S("w:vendor", "Psst, the curtained alley hides Dr. Sketchy and his mystery bottles."),
  ] },
  floor7: { steps: [
    S("w:npc:tn_arthur", "Bean Street Stock Exchange. The traders here are live: click one to see their portfolio, how risky they are and how they react to the market."),
    S(null, "Walk up to a terminal and press E to trade. It is all fictional Cafe Beans."),
  ] },
  floor8: { steps: [
    S("w:ring", "Fight Night! Walk to a corner and press E to step in. Fight another player, or call in a practice bot if the ring is empty."),
  ] },
  // ---- My Room
  myroom: { steps: [
    S("room-decorate", "Welcome home! Turn on Decorate to open your furniture drawer."),
    S("q:[role=tablist][aria-label='Decorate sections']", "Inventory has everything you own. Pick an item, then click the floor to place it."),
    S("text:Surfaces", "Tabletop things like the turntable, vinyl crate and soundbar snap flush onto tables and consoles. Drop them near a surface."),
    S("q:[aria-label='Room controls']", "Click any placed item to select it: flip it or put it away. Music items play when placed, and every guest can hear them."),
    S("text:Guests", "Invite up to 10 guests to your room, or send someone home with the kick button."),
  ] },
  // ---- Exchange
  exchange: { steps: [
    S("ex-list", "The live ticker board. Every company moves in real time. Click one to see it."),
    S("q:[aria-label='Candlestick and volume chart']", "Candlestick chart and volume for the chosen ticker. Green means up, red means down."),
    S("q:[data-testid='ex-qty']", "Enter how many shares, then Buy or Sell. You can also short it. All fictional Cafe Beans."),
    S("q:[data-testid='ex-portfolio']", "Your positions and profit live here. Remember to watch the clock: the market closes."),
  ] },
  // ---- Dr. Sketchy
  vials: { steps: [
    S("vial-list", "Dr. Sketchy's mystery bottles. Scroll the whole list and pick one."),
    S("q:[data-testid='vial-list'] li", "Each bottle has a temporary effect. It lasts until its timer runs out: you can't cancel it early, so choose wisely."),
  ] },
  // ---- arcade machines
  mines: { steps: [
    S("q:[aria-label='Mines board']", "Click tiles to reveal them. Every safe tile raises your multiplier."),
    S("q:[aria-label='Number of hazards']", "More hidden mines means a bigger multiplier per safe tile, and more risk."),
    S("text:Cash", "Cash out before you click a mine, or you lose the bet."),
  ] },
  moon: { steps: [
    S("q:[aria-label='Rocket flight']", "The rocket climbs and the multiplier rises. It can crash at any moment."),
    S("text:Cash out", "Press Cash out before it crashes to keep your winnings."),
  ] },
  penguin: { steps: [
    S("q:[aria-label='The ice crossing']", "Guide the penguin across the ice. Some blocks crack, so choose your lane."),
    S("text:Step forward", "Step forward one block at a time. Each step pays more, but a crack ends the run."),
    S("text:Cash out", "Cash out whenever you are happy with the payout."),
  ] },
  fighter: { steps: [
    S("q:[aria-label='Fighter']", "Pick your fighter. Each one has their own look and moves."),
    S("text:CPU arcade ladder", "Fight the CPU ladder to climb the ranks, or find a live 1v1 against another player."),
    S("q:canvas[aria-label]", "In the fight: A/D move, W jumps, S crouches. J is a light attack, K heavy, L your special, and ; blocks. Chain hits into combos and watch the health bars."),
  ] },
  board: { steps: [S("arcade-game", "The Top Scores board. Tabs show the leaders of each game, so you can see who is on top.")] },
  sportsbook: { steps: [
    S("q:[aria-label='Sports']", "Choose one of the four live pretend sports. The odds tick as the game goes."),
    S("q:[aria-label='Bet slip']", "Tap an odds price to add it to your slip, then place the bet. Win, and it pays out in Cafe Beans."),
  ] },
  // ---- bowling
  bowling: { steps: [
    S("bowl-lane", "Drag across the lane to aim the angle. The dotted arrow shows the path the ball will roll."),
    S("bowl-power", "Time the power meter: release with the marker in the green for a strong, accurate throw."),
    S("bowl-spin", "Add spin to curve the ball. More spin means more hook."),
    S("bowl-throw", "Press THROW! Knock down all ten pins on the first ball for a strike."),
    S("bowl-score", "The scoreboard: a strike is X, a spare is /, and a split leaves pins far apart. Ten frames, best score wins."),
  ] },
  // ---- boxing
  boxing: { steps: [
    S("boxing-hud", "Fight Night! A and D walk, J throws a quick jab, K a slow heavy punch, L or Shift blocks and Space dodges."),
    S("q:[data-testid='boxing-hud'] .grid", "The green bar is your health and the blue bar your stamina. Punching and dodging cost stamina, so don't gas out."),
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
