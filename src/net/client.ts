// Browser side of the Socket.IO connection. One NetClient per visit to /play.
//
//   const net = await NetClient.connect({ name, pixels });   // null if the server isn't running
//   net.on("chat", (m) => ...)                                // typed server events
//   net.sendMove(...) / net.chat("hi") / net.sit("t2-left")   // typed client events
import { io, type Socket } from "socket.io-client";
import type { DrinkKind } from "@/lib/drinks";
import { unescapeHtml } from "@/shared/text";
import { LiveStore } from "./live";
import { socketUrl } from "./url";
import { AUTH_LOST_EVENT, clearSession, loadSession } from "./auth";
import { shownBalance } from "@/shared/vials";
import { HomeStore } from "./home";
import type { PosterLatest, PosterTicket, PosterView } from "@/shared/posters";
import type { PgFeed } from "@/shared/pixelgram";
import type { BoxAck, FeedAck, HomeAck, HomeEvent, HomeView, PgEvent, PhoneEvent, PosterEvent, RoomEvent, UseAck } from "@/shared/protocol";
import type { BoxEvent, MartEvent, PgmEvent } from "@/shared/protocol";
import type { PgmView } from "@/shared/pixelgames";
import type { BoxView } from "@/shared/boxing";
import type { MartItem } from "@/shared/mart";
import type { Venue } from "@/shared/flash";
import type { WorldAction, WorldState } from "@/game/worldState";
import type { Floor } from "@/shared/floors";
import {
  playerOccupant,
  type Ack, type ArcadeEvent, type ExchangeEvent, type PartyEvent, type PartyView, type RooftopEvent, type BlackjackView, type CrashView, type FighterView, type FloorState, type GuestbookView, type InitPayload, type OutfitView,
  type PokerView, type PoolView, type Result, type RouletteView, type RumourView, type ServerToClient, type TableInfo, type WalletMsg,
} from "@/shared/protocol";

const CLIENT_ID_KEY = "pixelcafe.clientId";

/** A random id that stays the same on this device (used for per-person limits like "1 guestbook note a day"). */
export function clientId(): string {
  try {
    let id = localStorage.getItem(CLIENT_ID_KEY);
    if (!id) {
      id = `c${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
      localStorage.setItem(CLIENT_ID_KEY, id);
    }
    return id;
  } catch {
    return `c${Math.random().toString(36).slice(2)}`;
  }
}

export { socketUrl };

type Listener = () => void;

export class NetClient {
  readonly socket: Socket;
  readonly selfId: string;
  readonly occupant: string; // how we appear in seat/table state
  readonly init: InitPayload;
  online: number;
  rumours: RumourView[];
  guestbook: GuestbookView;
  /** The private table you are sitting at (null when you are not at one). Replaced, never mutated. */
  table: TableInfo | null;
  /** Ids of locked private tables (for the padlock drawn on the table). */
  locks: string[];
  /** Socket ids wearing today's #1 outfit crown. */
  crowns: string[];
  closed = false;
  /** The Poster Wall: the newest few posters (for the display in the cafe) and the full wall while you have it open. */
  posterLatest: PosterLatest[] = [];
  posterList: PosterView[] = [];
  /** Pixelgram (the Pocket Phone's photo app): the feed while the app is open, and when the newest post went up (drives the badge). */
  pgFeed: PgFeed = { posts: [], stories: [] };
  pgNewest = 0;
  /** Which floor you are on (replaced by the server's `floor:state`). */
  floor: Floor;
  /** Your Cafe Beans (fictional currency); the server is the source of truth. */
  beans: number;
  /** Set when a daily starter top-up lands; `id` changes every time so the HUD can show it once. */
  topupNote: { id: number; amount: number } | null = null;
  /** Live views of the shared Floor 2 tables; null when you aren't taking part. Replaced, never mutated. */
  crash: CrashView | null = null;
  roulette: RouletteView | null = null;
  bj: BlackjackView | null = null;
  poker: PokerView | null = null;
  pool: PoolView | null = null;
  fighter: FighterView | null = null;
  /** Pixel Games (the phone's Vault Circuit tournament): the lobby / round as the server last described it to you. Replaced, never mutated. */
  pgm: PgmView | null = null;
  /** Floor 8: the boxing ring as the server last described it (who is in it, the live bout). Replaced, never mutated. */
  box: BoxView | null = null;
  /** Listeners for the hits, knockdowns and bell in each ring snapshot (sounds and callouts). */
  private boxListeners = new Set<(v: BoxView) => void>();
  /** The Floor 4 party table you are sitting at (lobby, game, result); null when you are not at one. */
  party: PartyView | null = null;
  /** The Pixel Mart backpack, snack effects, crown, Happy Hour and bean rain (see ./live.ts). */
  readonly live: LiveStore;
  /** Your home (what you own from Yes Frills & Beyond) and the private room you are in (see ./home.ts). */
  readonly home: HomeStore;
  private topupSeq = 0;
  private held: number | null = null;
  /** socket id -> display name, for everyone we've seen (used by the table game UI). */
  private names = new Map<string, string>();

  private subs = new Set<Listener>();
  private closeSubs = new Set<() => void>();

  private constructor(socket: Socket, init: InitPayload) {
    this.socket = socket;
    this.init = init;
    this.selfId = init.selfId;
    this.occupant = playerOccupant(init.selfId);
    this.online = init.online;
    this.rumours = init.rumours;
    this.posterLatest = init.posterLatest ?? [];
    this.pgNewest = init.pixelgramNewest ?? 0;
    this.guestbook = init.guestbook;
    this.table = init.table;
    this.locks = init.locks;
    this.crowns = init.crowns;
    this.floor = init.floor;
    this.beans = init.beans;
    if (init.topup) this.topupNote = { id: ++this.topupSeq, amount: init.topup };
    for (const p of init.players) this.names.set(p.id, unescapeHtml(p.name));
    this.home = new HomeStore();
    for (const ev of ["room:state", "room:item", "room:fx", "room:invited", "room:ended", "pet:xp"]) socket.on(ev, (p: unknown) => this.home.apply(ev, p));
    socket.on("floor:state", (p: FloorState) => this.home.apply("floor", p.floor));
    const hc = <T,>(event: HomeEvent, payload?: unknown) => this.request<object>(event, payload, "The store didn't answer. Try again.") as unknown as Promise<T>;
    const rc = (event: RoomEvent, payload?: unknown) => this.request<object>(event, payload, "The room didn't answer. Try again.") as unknown as Promise<{ ok: boolean; reason?: string }>;
    const withHome = async <T extends { ok: boolean; home?: HomeView; unlocked?: boolean }>(p: Promise<T>) => {
      const r = await p;
      if (r.ok && r.home) this.home.setHome(r.home);
      if (r.ok && r.unlocked) this.home.celebrate("SECRET PET UNLOCKED!", "You adopted every pet in the shop. The Grandmaster Bean Wyvern has chosen you.");
      return r;
    };
    this.home.actions = {
      refresh: () => withHome(hc<HomeAck>("home:state")),
      buy: (id, count) => withHome(hc<HomeAck>("home:buy", { id, count })),
      buyStyle: (kind, id) => withHome(hc<HomeAck>("home:buyStyle", { kind, id })),
      buyWing: () => withHome(hc<HomeAck>("home:buyWing")),
      buyPet: (id) => withHome(hc<HomeAck>("home:buyPet", { id })),
      setCompanion: (id) => withHome(hc<HomeAck>("home:companion", { id })),
      openBox: () => withHome(hc<BoxAck>("home:box")),
      buySnack: (id, count) => withHome(hc<HomeAck>("home:buySnack", { id, count })),
      feed: (pet, snack) => withHome(hc<FeedAck>("home:feed", { pet, snack })),
      setPet: (id, out) => withHome(hc<HomeAck>("home:pet", { id, out })),
      expand: (cx, cy) => withHome(hc<HomeAck>("home:expand", { cx, cy })),
      setStyle: (d) => withHome(hc<HomeAck>("home:style", d)),
      place: (id, x, y, flip, wr) => withHome(hc<HomeAck>("home:place", { id, x, y, fx: !!(flip & 1), fy: !!(flip & 2), wr })),
      move: (uid, x, y, flip, wr) => withHome(hc<HomeAck>("home:move", { uid, x, y, fx: !!(flip & 1), fy: !!(flip & 2), wr })),
      stow: (uid) => withHome(hc<HomeAck>("home:stow", { uid })),
      use: (uid) => hc<UseAck>("home:use", { uid }),
      enter: (owner) => rc("room:enter", { owner }),
      leave: () => rc("room:leave"),
      invite: (to) => rc("room:invite", { to }),
      kick: (id) => rc("room:kick", { id }),
      close: () => rc("room:close"),
      who: () => this.request<object>("room:who", undefined, "No answer.") as unknown as Promise<{ ok: boolean; players: { id: string; name: string; here: boolean }[] }>,
    };
    void this.home.actions.refresh(); // (so the scene knows your companion pet right away)
    this.live = new LiveStore(init.selfId);
    this.live.load(init.live);
    this.live.subscribe(() => this.emit()); // a vial starting or wearing off re-renders everything that shows your balance
    this.live.loadOthers(init.players);
    for (const ev of ["mart:inv", "player:fx", "toy", "flash:rain", "beans:taken", "flash:happy", "flash:king", "vial:fx", "vial:end", "bowl:lanes", "bowl:callout"]) socket.on(ev, (p: unknown) => this.live.apply(ev, p));
    socket.on("player:left", (p: { id: string }) => this.live.forgetPlayer(p.id));
    socket.on("floor:state", (p: FloorState) => this.live.loadOthers(p.players));
    this.live.actions = {
      buy: (item: MartItem, count: number) => this.martCall("mart:buy", { item, count }),
      use: (item: MartItem) => this.martCall("mart:use", { item }),
      grab: (id: number) => this.martCall("bean:grab", { id }),
      trigger: (kind: "rain" | "happy", venue?: Venue) => this.martCall("flash:trigger", { kind, venue }),
      vialBuy: (id: string) => this.martCall("vial:buy", { id }),
      vialClear: () => this.martCall("vial:clear"),
    } as LiveStore["actions"];

    socket.on("player:joined", (p: { id: string; name: string }) => this.names.set(p.id, unescapeHtml(p.name)));
    socket.on("online", (p: { count: number }) => { this.online = p.count; this.emit(); });
    socket.on("rumours", (p: RumourView[]) => { this.rumours = p; this.emit(); });
    socket.on("posters", (p: PosterView[]) => { this.posterList = p; this.emit(); });
    socket.on("posters:latest", (p: PosterLatest[]) => { this.posterLatest = p; this.emit(); });
    socket.on("pg:feed", (p: PgFeed) => { this.pgFeed = p; this.emit(); });
    socket.on("pg:newest", (n: number) => { this.pgNewest = n; this.emit(); });
    socket.on("guestbook", (p: GuestbookView) => { this.guestbook = p; this.emit(); });
    socket.on("table:info", (p: TableInfo | null) => { this.table = p; this.emit(); });
    socket.on("locks", (p: string[]) => { this.locks = p; this.emit(); });
    socket.on("crowns", (p: string[]) => { this.crowns = p; this.emit(); });
    socket.on("floor:state", (p: FloorState) => {
      this.floor = p.floor;
      for (const q of p.players) this.names.set(q.id, unescapeHtml(q.name));
      if (p.floor !== 2) { this.crash = null; this.roulette = null; this.bj = null; this.poker = null; this.pool = null; this.fighter = null; }
      if (p.floor !== 4) this.party = null;
      this.emit();
    });
    socket.on("wallet", (p: WalletMsg) => {
      this.beans = p.beans;
      if (p.topup) this.topupNote = { id: ++this.topupSeq, amount: p.topup };
      this.emit();
    });
    socket.on("crash:state", (p: CrashView | null) => { this.crash = p; this.emit(); });
    socket.on("roulette:state", (p: RouletteView | null) => { this.roulette = p; this.emit(); });
    socket.on("bj:state", (p: BlackjackView | null) => { this.bj = p; this.emit(); });
    socket.on("pk:state", (p: PokerView | null) => { this.poker = p; this.emit(); });
    socket.on("pl:state", (p: PoolView | null) => { this.pool = p; this.emit(); });
    socket.on("fg:state", (p: FighterView | null) => { this.fighter = p; this.emit(); });
    socket.on("box:state", (p: BoxView) => { this.box = p; this.boxListeners.forEach((fn) => fn(p)); this.emit(); });
    socket.on("pgm:state", (p: PgmView) => { this.pgm = p; this.emit(); });
    socket.on("pty:state", (p: PartyView | null) => { this.party = p; this.emit(); });
    socket.on("disconnect", () => {
      this.closed = true;
      this.emit();
      this.closeSubs.forEach((f) => f());
    });
  }

  /** Connect and join. Resolves null (never throws) if the server can't be reached in time. */
  static connect(opts: { name: string; pixels: string[]; beans?: number; timeoutMs?: number; url?: string }): Promise<NetClient | null> {
    return new Promise((resolve) => {
      const socket = io(opts.url ?? socketUrl(), {
        transports: ["websocket"],
        reconnection: false,
        timeout: opts.timeoutMs ?? 2500,
      });
      let done = false;
      const finish = (c: NetClient | null) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (!c) socket.close();
        resolve(c);
      };
      const timer = setTimeout(() => finish(null), (opts.timeoutMs ?? 2500) + 500);
      socket.on("connect_error", () => finish(null));
      socket.on("connect", () => {
        const token = loadSession()?.token;
        // logged in: the server decides who you are from the session (a page can't claim an id or a balance); no session: the old device id
        const hello = token ? { token, name: opts.name, pixels: opts.pixels } : { clientId: clientId(), name: opts.name, pixels: opts.pixels, beans: opts.beans };
        socket.timeout(3000).emit(
          "join",
          hello,
          (err: Error | null, res?: { ok: true; init: InitPayload } | { ok: false; reason: string }) => {
            if (res && !res.ok && /log in/i.test(res.reason)) { clearSession(); if (typeof window !== "undefined") window.dispatchEvent(new Event(AUTH_LOST_EVENT)); }
            if (err || !res || !res.ok) return finish(null);
            finish(new NetClient(socket, res.init));
          },
        );
      });
    });
  }

  /** The balance to SHOW: frozen at a game's pre-result value while a reel/wheel/card animation plays, so the HUD never spoils it. */
  get shownBeans() { return shownBalance(this.beans, this.held, this.live.hasVial("mirage")); } // (a Billionaire Mirage fakes the number on screen: the real balance is untouched)
  hold(value: number) { this.held = value; this.emit(); }
  release() { if (this.held !== null) { this.held = null; this.emit(); } }

  /** Display name for an occupant id ("player:<id>" or "npc:<name>"). */
  nameOf(occupant: string | null): string {
    if (!occupant) return "nobody yet";
    if (occupant === this.occupant) return "you";
    if (occupant.startsWith("npc:")) return occupant.slice(4).replace(/^./, (c) => c.toUpperCase());
    return this.names.get(occupant.slice("player:".length)) ?? "another player";
  }

  // ---- subscriptions (React useSyncExternalStore friendly)
  subscribe = (fn: Listener) => {
    this.subs.add(fn);
    return () => { this.subs.delete(fn); };
  };
  private emit() {
    this.subs.forEach((f) => f());
  }
  onClose(fn: () => void) {
    this.closeSubs.add(fn);
    return () => { this.closeSubs.delete(fn); };
  }

  /** Listen to one typed server event. Returns the unsubscribe function. */
  on<K extends keyof ServerToClient>(event: K, fn: ServerToClient[K]): () => void {
    this.socket.on(event as string, fn as (...a: unknown[]) => void);
    return () => { this.socket.off(event as string, fn as (...a: unknown[]) => void); };
  }

  // ---- fire and forget
  sendMove(x: number, y: number, flip: boolean, moving: boolean) { this.socket.emit("move", { x, y, flip, moving }); }
  sendProfile(pixels: string[]) { this.socket.emit("profile", { pixels }); }
  sendDrink(kind: DrinkKind | null) { this.socket.emit("drink", { kind }); }
  sendEmote(n: number) { this.socket.emit("emote", { n }); }
  /** True while one of your games is auto-playing (drives the "AFK / Auto-Spinning" badge above your character). */
  selfAfk = false;
  sendAfk(on: boolean) { if (this.selfAfk === on) return; this.selfAfk = on; if (!this.closed) this.socket.emit("afk", { on }); this.emit(); }
  stand() { this.socket.emit("stand"); }
  rumourLike(id: string) { this.socket.emit("rumour:like", { id }); }
  /** Returns true when the action was handed to the server; the answer arrives as a `world` event. */
  worldAction(action: WorldAction): boolean {
    if (this.closed) return false;
    this.socket.emit("world:action", { action });
    return true;
  }

  // ---- with an answer
  private ask(event: string, payload: unknown): Promise<Result> {
    return new Promise((resolve) => {
      if (this.closed) return resolve({ ok: false, reason: "Disconnected from the cafe." });
      this.socket.timeout(3000).emit(event, payload, (err: Error | null, res?: Result) => {
        resolve(err || !res ? { ok: false, reason: "The cafe didn't answer. Try again." } : res);
      });
    });
  }
  sit(seatId: string) { return this.ask("sit", { seatId }); }
  goFloor(floor: Floor) { return this.ask("floor:go", { floor }); }
  /** Beans from a drink you made or gave away (the server caps and rate limits these). */
  earn(amount: number) { if (!this.closed) this.socket.emit("beans:earn", { amount }); }
  /** Fire-and-forget buttons for Pixel Fighter II (no answer expected; only sent when your buttons change). */
  sendFightInput(bits: number) { if (!this.closed) this.socket.emit("fg:input", { bits }); }
  /** A Floor 2 mini-game request. Resolves with the server's answer (never throws). */
  call<T = object>(event: ArcadeEvent, payload?: unknown): Promise<Ack<T>> {
    return this.request<T>(event, payload, "The arcade didn't answer. Try again.");
  }
  /** A Pixel Mart / bean pickup / event trigger request. Resolves with the server's answer (never throws). */
  martCall(event: MartEvent, payload?: unknown): Promise<never> {
    return this.request<object>(event, payload, "The store didn't answer. Try again.") as Promise<never>;
  }
  /** A Floor 4 party-table request (lobby settings, start, a move). Resolves with the server's answer (never throws). */
  pty<T = object>(event: PartyEvent, payload?: unknown): Promise<Ack<T>> {
    return this.request<T>(event, payload, "The party table didn't answer. Try again.");
  }
  /** A Bean Street Exchange request (join, order, stop, options). Resolves with the server's answer (never throws). */
  ex<T = object>(event: ExchangeEvent, payload?: unknown): Promise<Ack<T>> {
    return this.request<T>(event, payload, "The exchange didn't answer. Try again.");
  }
  /** Floor 8: step into a corner, ask for the ring, leave it. Resolves with the server's answer (never throws). */
  boxCall<T = object>(event: BoxEvent, payload?: unknown): Promise<Ack<T>> {
    return this.request<T>(event, payload, "The ring didn't answer. Try again.");
  }
  /** A Pixel Games request (open the app, enter the lobby, leave). Resolves with the server's answer (never throws). */
  pgmCall<T = object>(event: PgmEvent, payload?: unknown): Promise<Ack<T>> {
    return this.request<T>(event, payload, "The Vault Circuit didn't answer. Try again.");
  }
  /** Press Return to Lobby after the finale: the server drops your seat, and the answer (the lobby as you now see it) replaces the local state so no overlay can stay up. */
  async pgmReturn() { const r = await this.pgmCall<{ view: PgmView }>("pgm:return"); if (r.ok && r.view) { this.pgm = r.view; this.emit(); } return r; }
  /** Ask the server for the real tournament state (a safety net if a push was missed). */
  async pgmResync() { const r = await this.pgmCall<{ view: PgmView }>("pgm:open"); if (r.ok && r.view) { this.pgm = r.view; this.emit(); } return r; }
  /** A button press in a Pixel Games round (fire-and-forget: the server decides what it does). */
  sendPgmAct(a: string) { if (!this.closed) this.socket.emit("pgm:act", { a }); }
  /** Your held buttons in the ring (fire-and-forget; only sent when they change). */
  sendBoxInput(bits: number) { if (!this.closed) this.socket.emit("box:input", { bits }); }
  onBox(fn: (v: BoxView) => void) { this.boxListeners.add(fn); return () => { this.boxListeners.delete(fn); }; }
  /** A Floor 3 request (roasting, star wishes, Polaroids). Resolves with the server's answer (never throws). */
  roof<T = object>(event: RooftopEvent, payload?: unknown): Promise<Ack<T>> {
    return this.request<T>(event, payload, "The rooftop didn't answer. Try again.");
  }
  // ------------------------------------------------------------ the Poster Wall
  /** Where the cafe server serves a poster's picture or video from. */
  mediaUrl(file: string) { return `${this.serverBase()}/media/${file}`; }
  private serverBase() { return ((this.socket as unknown as { io?: { uri?: string } }).io?.uri ?? socketUrl()).replace(/\/+$/, ""); }
  posterCall<T = object>(event: PosterEvent, payload?: unknown): Promise<Ack<T>> { return this.request<T>(event, payload, "The poster wall didn't answer. Try again."); }
  /** Open the wall (and start receiving live updates), or close it. */
  async posterOpen() { const r = await this.posterCall<{ posters: PosterView[] }>("poster:join"); if (r.ok) { this.posterList = r.posters; this.emit(); } return r; }
  posterClose() { if (!this.closed) this.socket.emit("poster:leave"); }
  /** Pin a picture or video: get a ticket, then send the bytes over HTTP. `onProgress` gets 0..1. */
  async posterUpload(file: File, caption: string, onProgress?: (f: number) => void): Promise<{ ok: true } | { ok: false; reason: string }> {
    const t = await this.posterCall<PosterTicket>("poster:ticket", { mime: file.type, size: file.size, caption });
    if (!t.ok) return t;
    return new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${this.serverBase()}/posters/upload/${t.token}`);
      xhr.setRequestHeader("content-type", file.type);
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
      xhr.onerror = () => resolve({ ok: false, reason: "The upload did not go through. Check your connection." });
      xhr.onload = () => { try { const r = JSON.parse(xhr.responseText) as { ok: boolean; reason?: string }; resolve(r.ok ? { ok: true } : { ok: false, reason: r.reason ?? "The upload was refused." }); } catch { resolve({ ok: false, reason: "The upload was refused." }); } };
      xhr.send(file);
    });
  }

  // ------------------------------------------------------------ Pocket Phone
  /** The Floor Map's requests: anonymous headcounts and the fast warp (the scene changes floor when the server's `floor:state` arrives, as it does for the elevator). */
  phoneCall<T = object>(event: PhoneEvent, payload?: unknown): Promise<Ack<T>> { return this.request<T>(event, payload, "The phone didn't get an answer. Try again."); }

  // ------------------------------------------------------------ Pixelgram
  /** Where a Pixelgram picture is served from (by its random id; nothing in the address says who posted it). */
  pgImageUrl(id: string) { return `${this.serverBase()}/pixelgram/${id}`; }
  pgCall<T = object>(event: PgEvent, payload?: unknown): Promise<Ack<T>> { return this.request<T>(event, payload, "Pixelgram didn't answer. Try again."); }
  async pgOpen() { const r = await this.pgCall<{ feed: PgFeed }>("pg:join"); if (r.ok) { this.pgFeed = r.feed; this.emit(); } return r; }
  pgClose() { if (!this.closed) this.socket.emit("pg:leave"); }

  private request<T>(event: string, payload: unknown, timeoutMsg: string): Promise<Ack<T>> {
    return new Promise((resolve) => {
      if (this.closed) return resolve({ ok: false, reason: "Disconnected from the cafe." });
      const done = (err: Error | null, res?: Ack<T>) => resolve(err || !res ? { ok: false, reason: timeoutMsg } : res);
      const t = this.socket.timeout(4000);
      if (payload === undefined) t.emit(event, done);
      else t.emit(event, payload, done);
    });
  }
  /** Tell the server you closed the telescope window (so you stop getting live wishes). */
  leaveStars() { if (!this.closed) this.socket.emit("stars:leave"); }
  chat(text: string) { return this.ask("chat", { text }); }
  rumourPost(text: string) { return this.ask("rumour:post", { text }); }
  guestbookSign(text: string) { return this.ask("guestbook:sign", { text }); }
  /** Lock or open the private table you are sitting at. */
  tableLock(locked: boolean) { return this.ask("table:lock", { locked }); }
  outfitVote(id: string) { return this.ask("outfit:vote", { id }); }
  /** Current Fashion Stand: everyone seen in the last 48 hours with today's votes. */
  outfitList(): Promise<{ ok: true; view: OutfitView } | { ok: false; reason: string }> {
    return new Promise((resolve) => {
      if (this.closed) return resolve({ ok: false, reason: "Disconnected from the cafe." });
      this.socket.timeout(3000).emit("outfit:list", (err: Error | null, res?: { ok: true; view: OutfitView } | { ok: false; reason: string }) => {
        resolve(err || !res ? { ok: false, reason: "The cafe didn't answer. Try again." } : res);
      });
    });
  }

  close() {
    this.closed = true;
    this.subs.clear();
    this.closeSubs.clear();
    this.socket.close();
  }
}

export type { WorldState };
