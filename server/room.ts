// The cafe room: ALL authoritative state and rules, with no sockets in sight.
// `index.ts` plugs Socket.IO into it; tests plug in fake connections.
//
// Players are addressed by socket id. In seat/table state they appear as the occupant id
// "player:<socket id>" (NPCs are "npc:<name>"), the same ids the client uses.
import { isSafeProfileId } from "./security.ts";
import { saveAccountPixels } from "./accounts.ts";
import { SeatState, type SeatSnapshot } from "../src/game/seats.ts";
import { arcadeSeatInfo } from "../src/game/arcadeLayout.ts";
import { isFireSeat } from "../src/game/rooftopLayout.ts";
import { partySeatInfo } from "../src/shared/party/common.ts";
import { ALL_NPC_SEATS } from "../src/game/crowd.ts";
import { GAME_NPC, GAME_SEAT_PREFIX, NPC_SEATS, PRIVATE_CAPACITY, PRIVATE_TABLES, buildSeats, privateTableOf } from "../src/game/layout.ts";
import { WorldStore, newWorld, type WorldAction } from "../src/game/worldState.ts";
import { chooseMove, type Side } from "../src/game/tictactoe.ts";
import { MOODS, WEATHERS } from "../src/lib/moods.ts";
import { DRINKS, type DrinkKind } from "../src/lib/drinks.ts";
import { SPAWN } from "../src/game/constants.ts";
import { cleanLine, escapeHtml } from "../src/shared/text.ts";
import {
  CHAT_COOLDOWN_MS, CHAT_MAX, CHAT_RADIUS, NAME_MAX, SIT_REACH, playerOccupant,
  type ChatMessage, type InitPayload, type JoinPayload, type MoveUpdate, type OutfitView, type PlayerState, type Result, type TableInfo,
} from "../src/shared/protocol.ts";
import { FLOORS, FLOOR_NAMES, STAIRS, STAIRS_REACH, STORE_DOOR_1, STORE_DOOR_5, STORE_FLOOR, ROOM_FLOOR, clampToFloor, floorOfSeat, isFloor, type Floor } from "../src/shared/floors.ts";
import { DOOR, INVITE_MS, MAX_GUESTS, decorSeats, parseRoomSeat, type Placed } from "../src/shared/decor.ts";
import { Homes } from "./home.ts";
import { Exchange } from "./exchange.ts";
import { aliasOf } from "./alias.ts";

const PHONE_WARP_COOLDOWN_MS = 3000; // the Pocket Phone's fast warp: one jump every few seconds (the server's own check, whatever the budget says)
import type { ExchangeEvent } from "../src/shared/protocol.ts";
import type { HomeEvent, PetXpMsg, PgEvent, PhoneEvent, PosterEvent, RoomView } from "../src/shared/protocol.ts";
import { Posters, MediaStore } from "./posters.ts";
import { Pixelgram } from "./pixelgram.ts";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { ARCADE_XP_COOLDOWN_MS, BIG_WIN_BEANS, HANGOUT_MS, XP_ARCADE_BIG_WIN, XP_ARCADE_WIN, XP_HANGOUT, stageOf } from "../src/shared/pets.ts";
import type { ArcadeEvent, BoxEvent, PartyEvent, PgmEvent, RooftopEvent } from "../src/shared/protocol.ts";
import { Arcade } from "./arcade.ts";
import { Rooftop } from "./rooftop.ts";
import { Boxing } from "./boxing.ts";
import { PixelGames, type PgTiming } from "./pixelgames.ts";
import { Party } from "./party.ts";
import { BEANS_MAX, mulberry32 } from "../src/shared/arcade.ts";
import { parseBeanAmount } from "../src/shared/betInput.ts";
import { Mart } from "./mart.ts";
import { Flash } from "./flash.ts";
import { Vials } from "./vials.ts";
import { floor1Solids } from "../src/game/martLayout.ts";
import type { MartEvent } from "../src/shared/protocol.ts";
import { Guestbook, RumourBoard } from "./boards.ts";
import { OutfitBoard } from "./outfits.ts";
import { MemoryRepository, type Repository } from "./repository.ts";

/** What the room needs from a connection. Socket.IO provides it in index.ts. */
export interface Conn {
  id: string;
  emit(event: string, payload?: unknown): void;
  /** Like emit, but fine to drop if the client is busy (used for position updates). */
  emitVolatile(event: string, payload?: unknown): void;
}

type Player = {
  conn: Conn;
  clientId: string;
  admin: boolean;
  state: PlayerState;
  seat: string | null;
  lastChat: number;
  lastEmote: number;
  lastProfile: number;
  dirty: boolean;
  tableKey: string; // last private-table info sent to this player (to avoid repeats)
  floor: Floor;
  /** When on Floor 6: whose private room you are in (the owner's device id: never sent to other players). */
  room: string | null;
  /** Where to put you when you leave a private room. */
  back: { floor: Floor; x: number; y: number } | null;
};

export type RoomOptions = {
  now?: () => number;
  schedule?: (fn: () => void, ms: number) => void; // for the NPC's thinking delay
  maxPlayers?: number;
  /** Where the Poster Wall keeps its picture and video files (default: a fresh temporary folder). */
  mediaDir?: string;
  repo?: Repository; // where rumours, guestbook, outfit votes, wallets and arcade scores are stored (default: in memory)
  rng?: () => number; // randomness for the arcade games (tests pass a seeded one)
  /** Test chat commands (/givebeans, /setbeans, /triggerflash). On by default so friends can test; set PIXEL_CAFE_DEV_COMMANDS=off to disable. */
  devCommands?: boolean;
  exchangeRng?: () => number; // the exchange market's randomness (tests seed it)
  traders?: boolean; // run the twelve live-trading NPCs on Bean Street Exchange (server/index.ts turns it on)
  sports?: { matchMs?: number; breakMs?: number; mcRuns?: number; rng?: () => number }; // the sportsbook's pacing and randomness (tests run short, seeded matches)
  startBeans?: number; // the balance of a brand-new wallet (default START_BEANS = 1,000; tests that count exact Beans pass a small one)
  pixelGames?: Partial<PgTiming>; // Pixel Games lobby and round pacing (tests run it fast)
};

export const MAX_PLAYERS = 40;
export const occupantOf = playerOccupant;
const isDrink = (k: unknown): k is DrinkKind => DRINKS.some((d) => d.id === k);
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** A 32x32 sprite: 1024 entries, each "" or a hex colour. Anything else is blanked. */
export function sanitizePixels(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length !== 1024) return null;
  return raw.map((c) => (typeof c === "string" && /^#[0-9a-fA-F]{3,8}$/.test(c) ? c : ""));
}

export class Room {
  readonly players = new Map<string, Player>();
  readonly seats = new SeatState();
  readonly world: WorldStore;
  readonly rumours: RumourBoard;
  readonly posters: Posters;
  readonly pixelgram: Pixelgram;
  private warpAt = new Map<string, number>(); // Pocket Phone fast-warp cooldowns, by socket
  private pgWatchers = new Set<string>(); // sockets that have Pixelgram open
  private posterWatchers = new Set<string>(); // sockets that have the Poster Wall open
  readonly guestbook: Guestbook;
  readonly outfits: OutfitBoard;
  readonly repo: Repository;
  readonly arcade: Arcade;
  readonly rooftop: Rooftop;
  readonly boxing: Boxing;
  readonly pixelgames: PixelGames;
  readonly party: Party;
  readonly mart: Mart;
  readonly flash: Flash;
  readonly exchange: Exchange;
  readonly homes: Homes;
  readonly vials: Vials;
  /** Private room invites: owner device id -> (guest device id -> expiry time). */
  private invites = new Map<string, Map<string, number>>();
  /** Locked private tables -> socket ids allowed to (re)take a seat (those seated when it was locked). */
  readonly locked = new Map<string, Set<string>>();

  private devCommands: boolean;
  private now: () => number;
  private schedule: (fn: () => void, ms: number) => void;
  private maxPlayers: number;
  private seatMap = new Map(buildSeats().map((s) => [s.id, s]));
  private msgSeq = 0;
  private aiPending = false;
  private crownKey = "";

  constructor(opts: RoomOptions = {}) {
    this.now = opts.now ?? Date.now;
    this.schedule = opts.schedule ?? ((fn, ms) => void setTimeout(fn, ms));
    this.maxPlayers = opts.maxPlayers ?? MAX_PLAYERS;
    this.devCommands = opts.devCommands ?? (typeof process !== "undefined" ? process.env.PIXEL_CAFE_DEV_COMMANDS !== "off" : true);
    this.repo = opts.repo ?? new MemoryRepository();
    this.rumours = new RumourBoard(this.repo, this.now);
    this.pixelgram = new Pixelgram(this.repo, () => this.now());
    this.posters = new Posters(this.repo, new MediaStore(opts.mediaDir ?? join(tmpdir(), `pixel-cafe-media-${randomBytes(4).toString("hex")}`)), () => this.now());
    this.guestbook = new Guestbook(this.repo, this.now);
    this.outfits = new OutfitBoard(this.repo, this.now);
    this.arcade = new Arcade(this.repo, {
      now: () => this.now(),
      startBeans: opts.startBeans,
      rng: opts.rng ?? Math.random,
      emitTo: (id, event, payload) => this.players.get(id)?.conn.emit(event, payload),
      socketsOf: (clientId) => [...this.players.values()].filter((q) => q.clientId === clientId).map((q) => q.conn.id),
      who: (id) => { const q = this.players.get(id); return q ? { sockId: id, clientId: q.clientId, name: q.state.name } : undefined; },
      floorOf: (id) => this.players.get(id)?.floor,
      floorSockets: (floor) => [...this.players.values()].filter((q) => q.floor === floor).map((q) => q.conn.id),
      sports: opts.sports,
      onWallet: () => this.flash?.refreshKing(),
      happy: (venue, profit) => this.flash?.bonus(venue, profit) ?? 0,
      boost: (id, win, stake) => this.vials?.boost(id, win, stake) ?? win,
      onWin: (id, delta) => this.arcadeWinXp(id, delta),
    });
    this.rooftop = new Rooftop(this.repo, {
      now: () => this.now(),
      rng: opts.rng ?? Math.random,
      emitTo: (id, event, payload) => this.players.get(id)?.conn.emit(event, payload),
      who: (id) => this.roofWho(id),
      onRooftop: () => [...this.players.keys()].filter((id) => this.players.get(id)?.floor === 3).map((id) => this.roofWho(id)!),
      announce: (text) => this.floorAll(3, "system", { text }),
      wallets: this.arcade.wallets,
      pushWallet: (clientId) => this.arcade.pushWallet(clientId),
    });
    this.boxing = new Boxing({
      now: () => this.now(),
      emitTo: (id, event, payload) => this.players.get(id)?.conn.emit(event, payload),
      who: (id) => this.roofWho(id),
      onFloor: () => [...this.players.values()].filter((q) => q.floor === 8).map((q) => q.conn.id),
      announce: (text) => this.floorAll(8, "system", { text }),
      wallets: this.arcade.wallets,
      pushWallet: (clientId) => this.arcade.pushWallet(clientId),
    });
    this.pixelgames = new PixelGames({
      now: () => this.now(),
      rng: opts.rng ?? Math.random,
      emitTo: (id, event, payload) => this.players.get(id)?.conn.emit(event, payload),
      who: (id) => { const q = this.players.get(id); return q ? { clientId: q.clientId } : undefined; },
      socketsOf: (clientId) => [...this.players.values()].filter((q) => q.clientId === clientId).map((q) => q.conn.id),
      wallets: this.arcade.wallets,
      repo: this.repo,
      pushWallet: (clientId) => this.arcade.pushWallet(clientId),
    }, opts.pixelGames);
    this.party = new Party({
      now: () => this.now(),
      rng: opts.rng ?? Math.random,
      emitTo: (id, event, payload) => this.players.get(id)?.conn.emit(event, payload),
      floorOf: (id) => this.players.get(id)?.floor,
      who: (id) => { const q = this.players.get(id); return q ? { sockId: id, clientId: q.clientId, name: q.state.name } : undefined; },
      wallets: this.arcade.wallets,
      pushWallet: (clientId) => this.arcade.pushWallet(clientId),
      announce: (text) => this.floorAll(4, "system", { text }),
      bonus: (venue, profit) => this.flash.bonus(venue, profit),
    });
    const money = this.arcade.wallets;
    // the shop and the flash events draw from their own generator, so they never shift the games' seeded sequences
    const sideRng = opts.rng ? mulberry32(0x5eed1) : Math.random;
    const byClient = (clientId: string) => [...this.players.values()].find((q) => q.clientId === clientId);
    this.mart = new Mart({
      now: () => this.now(), rng: sideRng, money,
      store: { get: (id) => this.repo.getInventory(id), set: (id, inv) => this.repo.setInventory(id, inv) },
      pos: (id) => { const q = byClient(id); return q ? { x: q.state.x, y: q.state.y, floor: q.floor, flip: q.state.flip } : undefined; },
      inv: (id, inv) => { for (const q of this.players.values()) if (q.clientId === id) q.conn.emit("mart:inv", inv); },
      fx: (id, fx) => {
        for (const q of this.players.values()) if (q.clientId === id) { q.state.fx = fx; this.all("player:fx", { id: q.conn.id, fx }); }
      },
      toy: (ev) => { const q = byClient(ev.id); if (q) this.near(q, "toy", { ...ev, id: q.conn.id }); },
      touch: (id) => this.arcade.pushWallet(id),
      spent: (id, n) => this.flash.spent(id, n),
    });
    this.vials = new Vials({
      now: () => this.now(), rng: sideRng, money,
      pos: (id) => { const q = byClient(id); return q ? { x: q.state.x, y: q.state.y, floor: q.floor, flip: q.state.flip } : undefined; },
      fx: (id, fx) => { for (const q of this.players.values()) if (q.clientId === id) q.conn.emit("vial:fx", { fx }); },
      ended: (id, k) => { for (const q of this.players.values()) if (q.clientId === id) q.conn.emit("vial:end", { k }); },
      touch: (id) => this.arcade.pushWallet(id),
    });
    this.homes = new Homes({
      now: () => this.now(), rng: sideRng, money,
      store: { get: (id) => this.repo.getHome(id), set: (id, h) => this.repo.setHome(id, h) },
      touch: (id) => this.arcade.pushWallet(id),
      spent: (id, n) => this.flash.spent(id, n),
    });
    this.flash = new Flash({
      now: () => this.now(), rng: sideRng, money,
      online: () => [...this.players.values()].map((q) => ({ clientId: q.clientId, sock: q.conn.id, name: q.state.name })),
      pos: (id) => { const q = byClient(id); return q ? { x: q.state.x, y: q.state.y, floor: q.floor, flip: q.state.flip } : undefined; },
      all: (event, payload, floor) => (floor ? this.floorAll(floor as Floor, event, payload) : this.all(event, payload)),
      touch: (id) => this.arcade.pushWallet(id),
      solids: () => floor1Solids(),
    });
    // Bean Street Exchange (Floor 7): one market for the whole server, on the in-game 24-hour clock
    this.exchange = new Exchange({
      now: () => this.now(), rng: opts.exchangeRng ?? Math.random, wallets: this.arcade.wallets,
      touch: (id) => this.arcade.pushWallet(id),
      emitTo: (id, event, payload) => this.players.get(id)?.conn.emit(event, payload),
      all: (event, payload) => this.all(event, payload),
      socketsOf: (clientId) => [...this.players.values()].filter((q) => q.clientId === clientId).map((q) => q.conn.id),
      floorSockets: (floor) => [...this.players.values()].filter((q) => q.floor === floor).map((q) => q.conn.id),
      floorOf: (id) => this.players.get(id)?.floor,
      traders: opts.traders === true,
    }, this.repo);
    for (const [seatId, who] of Object.entries(ALL_NPC_SEATS)) this.seats.sit(who, seatId); // NPCs' chairs are taken (cafe, crew, arcade crowd)
    this.world = new WorldStore(newWorld());
    this.world.dispatch({ type: "ttt", action: { type: "join", side: "O", by: GAME_NPC } }); // Theo plays "O"
    this.world.subscribe((state) => {
      this.all("world", state);
      this.thinkNpc();
    });
  }

  // ------------------------------------------------------------ helpers

  private all(event: string, payload?: unknown, exceptId?: string) {
    for (const p of this.players.values()) if (p.conn.id !== exceptId) p.conn.emit(event, payload);
  }

  /** Send to everyone on one floor (players only see and hear people on their own floor). */
  private floorAll(floor: Floor, event: string, payload?: unknown, exceptId?: string) {
    for (const p of this.players.values()) if (p.floor === floor && p.conn.id !== exceptId) p.conn.emit(event, payload);
  }

  /** Are these two players in the same place? Same floor, and (inside a private room) the same room. */
  private sameScope(a: { floor: Floor; room: string | null }, b: { floor: Floor; room: string | null }) {
    return a.floor === b.floor && (a.floor !== ROOM_FLOOR || a.room === b.room);
  }
  /** Send to everyone in the same place as `p` (their floor, or their private room). */
  private near(p: { floor: Floor; room: string | null }, event: string, payload?: unknown, exceptId?: string) {
    for (const q of this.players.values()) if (this.sameScope(p, q) && q.conn.id !== exceptId) q.conn.emit(event, payload);
  }
  /** The socket id of the person who owns (and is standing in) a private room: the public name of the room. */
  private ownerSock(room: string | null): string | undefined {
    return room ? [...this.players.values()].find((q) => q.floor === ROOM_FLOOR && q.room === room && q.clientId === room)?.conn.id : undefined;
  }
  private seatsOfScope(p: { floor: Floor; room: string | null }): SeatSnapshot {
    if (p.floor !== ROOM_FLOOR) return this.seatsFor(p.floor);
    const sock = this.ownerSock(p.room);
    return Object.fromEntries(Object.entries(this.seats.snapshot()).filter(([seatId]) => !!sock && seatId.startsWith(`f6|${sock}|`)));
  }
  private pushSeatsOf(p: { floor: Floor; room: string | null }) { this.near(p, "seats", this.seatsOfScope(p)); }
  /** A seat by id: the cafe's fixed seats, or a seat on furniture in a private room (resolved from that room's layout). */
  private seatById(seatId: string) {
    const fixed = this.seatMap.get(seatId);
    if (fixed) return fixed;
    const r = parseRoomSeat(seatId);
    const owner = r && this.players.get(r.owner);
    if (!r || !owner || owner.floor !== ROOM_FLOOR || owner.room !== owner.clientId) return undefined;
    const home = this.repo.getHome(owner.clientId);
    return decorSeats(r.owner, home.placed, home.wings).find((s) => s.id === seatId);
  }

  /** Seat occupancy of one floor (seat ids are unique across floors, so we just filter). */
  private seatsFor(floor: Floor): SeatSnapshot {
    return Object.fromEntries(Object.entries(this.seats.snapshot()).filter(([seatId]) => floorOfSeat(seatId) === floor));
  }

  private pushSeats(floor: Floor) {
    this.floorAll(floor, "seats", this.seatsFor(floor));
  }

  private get(id: string) {
    return this.players.get(id);
  }

  private roofWho(id: string) {
    const q = this.players.get(id);
    return q ? { sockId: id, clientId: q.clientId, name: q.state.name, pixels: q.state.pixels, x: q.state.x, y: q.state.y, floor: q.floor, seat: q.seat } : undefined;
  }

  private system(text: string) {
    this.all("system", { text });
  }

  get online() {
    return this.players.size;
  }

  // ---------------------------------------------------------- join/leave

  /** `auth` is who the server's login system says this is: it wins over anything the client sent about itself. */
  join(conn: Conn, payload: JoinPayload, auth?: { accountId: string; admin: boolean }): { ok: true; init: InitPayload } | { ok: false; reason: string } {
    if (this.players.has(conn.id)) this.leave(conn.id); // re-join on the same socket
    if (this.players.size >= this.maxPlayers) return { ok: false, reason: "The cafe is full right now. Try again soon." };
    const pixels = sanitizePixels(payload?.pixels);
    if (!pixels) return { ok: false, reason: "Bad character data." };
    const clientId = auth ? auth.accountId : typeof payload?.clientId === "string" ? payload.clientId.slice(0, 64) : "";
    if (!clientId) return { ok: false, reason: "Missing client id." };
    if (!isSafeProfileId(clientId)) return { ok: false, reason: "Bad client id." };
    const name = auth ? aliasOf(clientId) : escapeHtml(cleanLine(typeof payload.name === "string" ? payload.name : "").slice(0, NAME_MAX)) || "Guest"; // (a logged-in player is always their alias, whatever the page sends)

    const state: PlayerState = { id: conn.id, name, pixels, x: SPAWN.x, y: SPAWN.y, flip: false, moving: false, drink: null, floor: 1, pet: this.homes.home(clientId).companion, petStage: stageOf(this.homes.home(clientId).petXp[this.homes.home(clientId).companion ?? ""] ?? 0) };
    const others = [...this.players.values()].filter((p) => p.floor === 1).map((p) => p.state); // everyone starts on Floor 1
    this.players.set(conn.id, { conn, clientId, admin: !!auth?.admin, state, seat: null, lastChat: 0, lastEmote: 0, lastProfile: 0, dirty: false, tableKey: "", floor: 1, room: null, back: null });
    if (auth) saveAccountPixels(this.repo, clientId, pixels); // the account keeps the character it last played as, so any browser can load it
    this.arcade.wallets.ensure(clientId, name, !auth && typeof payload.beans === "number" ? payload.beans : 0); // (a logged-in player's own claim about their balance is never used)
    const topup = this.arcade.wallets.topup(clientId);
    this.flash.join(clientId);
    this.outfits.seen(clientId, name, pixels);

    this.floorAll(1, "player:joined", state, conn.id);
    this.all("online", { count: this.online });
    this.system(`${name} entered the cafe`);
    this.pushCrowns();
    return {
      ok: true,
      init: {
        selfId: conn.id,
        players: others,
        seats: this.seatsFor(1),
        world: this.world.getState(),
        rumours: this.rumours.view(clientId),
        posterLatest: this.posters.latest(),
        pixelgramNewest: this.pixelgram.newest(),
        guestbook: this.guestbook.view(clientId),
        online: this.online,
        locks: [...this.locked.keys()],
        table: null,
        crowns: this.crownedSockets(),
        floor: 1,
        beans: this.arcade.wallets.balance(clientId),
        ...(topup ? { topup } : {}),
        live: { ...this.flash.snapshot(), inv: this.mart.inventory(clientId), fx: this.mart.active(clientId), vials: this.vials.list(clientId) },
      },
    };
  }

  leave(id: string) {
    const p = this.get(id);
    if (!p) return;
    const hadSeat = this.releaseSeat(id);
    this.arcade.leftFloor(id);
    this.rooftop.leftFloor(id);
    this.boxing.leftFloor(id);
    this.pixelgames.dropped(id); // (before the player is removed: it asks who this socket belongs to)
    this.party.leftFloor(id);
    this.exchange.leave(id);
    this.players.delete(id);
    if (![...this.players.values()].some((q) => q.clientId === p.clientId)) { this.mart.leave(p.clientId); this.flash.leave(p.clientId); this.vials.leave(p.clientId); }
    this.posterWatchers.delete(id);
    this.pgWatchers.delete(id);
    this.warpAt.delete(id);
    this.near(p, "player:left", { id });
    if (hadSeat) this.pushSeatsOf(p);
    if (p.floor === ROOM_FLOOR) {
      if (p.room === p.clientId && ![...this.players.values()].some((q) => q.clientId === p.clientId && q.room === p.room)) this.ejectGuests(p.room, "The owner left, so the room closed.");
      else this.pushRoom(p.room);
    }
    this.pushTables();
    this.pushCrowns();
    this.all("online", { count: this.online });
    this.system(`${p.state.name} left the cafe`);
  }

  // ------------------------------------------------------------ movement

  move(id: string, d: { x: number; y: number; flip: boolean; moving: boolean }) {
    const p = this.get(id);
    if (!p || p.seat || !finite(d?.x) || !finite(d?.y)) return; // seated players don't walk
    const at = clampToFloor(p.floor, d.x, d.y);
    p.state.x = at.x;
    p.state.y = at.y;
    p.state.flip = !!d.flip;
    p.state.moving = !!d.moving;
    p.dirty = true;
  }

  /** Called ~30 times a second: the real-time fights (Pixel Fighter II). */
  fastTick() {
    this.arcade.tickFast(this.now());
    this.boxing.tick(this.now());
    this.pixelgames.tick(this.now());
  }

  /** Called ~15 times a second: one batched, droppable packet with everybody who moved. */
  tick() {
    const moved: MoveUpdate[] = [];
    for (const p of this.players.values()) {
      if (!p.dirty) continue;
      p.dirty = false;
      moved.push({ id: p.state.id, x: p.state.x, y: p.state.y, flip: p.state.flip, moving: p.state.moving });
    }
    this.arcade.tick(this.now());
    this.party.tick(this.now());
    this.mart.tick(this.now());
    this.vials.tick(this.now());
    this.hangoutXp(this.now());
    this.flash.tick(this.now());
    this.exchange.tick(this.now());
    if (moved.length === 0) return;
    for (const p of this.players.values()) {
      // you only see movement on your own floor
      const others = moved.filter((m) => m.id !== p.state.id && (() => { const q = this.players.get(m.id); return !!q && this.sameScope(p, q); })());
      if (others.length) p.conn.emitVolatile("moves", others);
    }
  }

  // ---------------------------------------------------- look & feel

  profile(id: string, d: { pixels: unknown }) {
    const p = this.get(id);
    const pixels = sanitizePixels(d?.pixels);
    if (!p || !pixels) return;
    const t = this.now();
    if (t - p.lastProfile < 200) return;
    p.lastProfile = t;
    p.state.pixels = pixels;
    saveAccountPixels(this.repo, p.clientId, pixels);
    this.outfits.seen(p.clientId, p.state.name, pixels);
    this.near(p, "player:profile", { id, pixels }, id);
  }

  // ------------------------------------------------------------- pets growing up

  /** Tell the owner (every open tab) that a pet gained XP, and show everyone nearby the new stage if it evolved. */
  private afterPetXp(clientId: string, msg: PetXpMsg) {
    for (const q of this.players.values()) {
      if (q.clientId !== clientId) continue;
      q.conn.emit("pet:xp", msg);
      if (msg.evolved && q.state.pet === msg.pet) { q.state.petStage = msg.stage; this.near(q, "player:pet", { id: q.conn.id, pet: msg.pet, stage: msg.stage }); }
    }
  }
  private award(clientId: string, petIds: string[], n: number, source: PetXpMsg["source"]) {
    for (const id of petIds) { const r = this.homes.addPetXp(clientId, id, n); if (r) this.afterPetXp(clientId, { ...r, source }); }
  }
  private lastArcadeXp = new Map<string, number>();
  /** A winning payout on Floor 2: the pet walking with you earns a little XP (rate-limited, so mashing a button earns no more). */
  private arcadeWinXp(clientId: string, delta: number) {
    const t = this.now();
    if (t - (this.lastArcadeXp.get(clientId) ?? -Infinity) < ARCADE_XP_COOLDOWN_MS) return;
    const pet = this.homes.home(clientId).companion;
    if (!pet) return;
    this.lastArcadeXp.set(clientId, t);
    this.award(clientId, [pet], delta >= BIG_WIN_BEANS ? XP_ARCADE_BIG_WIN : XP_ARCADE_WIN, "arcade");
  }
  private lastHangout = 0;
  /** Every half minute, pets earn a little XP just for keeping their person company: your companion anywhere, and the pets let out in your own room. */
  private hangoutXp(now: number) {
    if (this.lastHangout === 0) this.lastHangout = now;
    if (now - this.lastHangout < HANGOUT_MS) return;
    this.lastHangout = now;
    const done = new Set<string>();
    for (const q of this.players.values()) {
      if (done.has(q.clientId)) continue; done.add(q.clientId);
      const h = this.homes.home(q.clientId);
      const pets = new Set<string>(h.companion ? [h.companion] : []);
      if (this.inOwnRoom(q)) for (const id of h.petsOut) pets.add(id);
      if (pets.size) this.award(q.clientId, [...pets], XP_HANGOUT, "hangout");
    }
  }

  drink(id: string, d: { kind: unknown }) {
    const p = this.get(id);
    if (!p) return;
    const kind = d?.kind === null ? null : isDrink(d?.kind) ? d.kind : undefined;
    if (kind === undefined) return;
    p.state.drink = kind;
    this.near(p, "player:drink", { id, kind }, id);
  }

  /** Auto-play on/off: everyone on the floor sees the "AFK / Auto-Spinning" badge over this player. */
  afk(id: string, d: { on: unknown }) {
    const p = this.get(id);
    if (!p || typeof d?.on !== "boolean") return;
    if (!!p.state.afk === d.on) return;
    p.state.afk = d.on;
    this.near(p, "player:afk", { id, on: d.on }, id);
  }

  emote(id: string, d: { n: unknown }) {
    const p = this.get(id);
    if (!p || !Number.isInteger(d?.n) || (d.n as number) < 0 || (d.n as number) > 3) return;
    const t = this.now();
    if (t - p.lastEmote < 400) return;
    p.lastEmote = t;
    this.near(p, "emote", { id, n: d.n }, id);
  }

  // -------------------------------------------------------------- seats

  private isGameSeat(seatId: string) {
    return seatId.startsWith(GAME_SEAT_PREFIX) && !(seatId in NPC_SEATS);
  }

  sit(id: string, d: { seatId: unknown }): Result {
    const p = this.get(id);
    if (!p) return { ok: false, reason: "Not in the cafe." };
    const seat = typeof d?.seatId === "string" ? this.seatById(d.seatId) : undefined;
    if (!seat) return { ok: false, reason: "No such seat." };
    if (p.floor === ROOM_FLOOR && parseRoomSeat(seat.id)?.owner !== this.ownerSock(p.room)) return { ok: false, reason: "That seat is in someone else's room." };
    if (floorOfSeat(seat.id) !== p.floor) return { ok: false, reason: "That seat is on another floor." };
    if (Math.hypot(p.state.x - seat.exit.x, p.state.y - seat.exit.y) > SIT_REACH && p.seat !== seat.id) {
      return { ok: false, reason: "That seat is too far away." };
    }
    const who = occupantOf(id);
    const before = p.seat;
    const tid = privateTableOf(seat.id);
    if (tid && privateTableOf(before) !== tid) {
      const allowed = this.locked.get(tid);
      if (allowed && !allowed.has(id)) return { ok: false, reason: "That table is locked by the people sitting there." };
    }
    if (!this.seats.sit(who, seat.id)) return { ok: false, reason: "Someone just took that seat." };
    if (before && before !== seat.id && this.isGameSeat(before) && !this.isGameSeat(seat.id)) this.leaveTable(who);
    if (before && before !== seat.id && arcadeSeatInfo(before)) this.arcade.stoodUp(id, before);
    if (before && before !== seat.id && isFireSeat(before)) this.rooftop.stoodUp(id);
    if (before && before !== seat.id && partySeatInfo(before)) this.party.stoodUp(id);
    p.seat = seat.id;
    p.state.x = seat.x;
    p.state.y = seat.y;
    p.state.moving = false;
    p.dirty = true;
    this.pushSeatsOf(p);
    if (this.isGameSeat(seat.id)) this.joinTable(who);
    if (arcadeSeatInfo(seat.id)) this.arcade.seated(id, seat.id);
    if (partySeatInfo(seat.id)) this.party.seated(id, seat.id);
    this.pushTables();
    return { ok: true };
  }

  stand(id: string) {
    const p = this.get(id);
    if (!p) return;
    const seatId = p.seat;
    if (!this.releaseSeat(id)) return;
    const seat = seatId ? this.seatById(seatId) : undefined;
    if (seat) { p.state.x = seat.exit.x; p.state.y = seat.exit.y; p.dirty = true; }
    else if (p.floor === ROOM_FLOOR) { p.state.x = DOOR.arrive.x; p.state.y = DOOR.arrive.y; p.dirty = true; } // their furniture is gone: back to the door
    this.pushSeatsOf(p);
    this.pushTables();
  }

  // ------------------------------------------------------ private tables

  private seatedAt(tableId: string): Player[] {
    return [...this.players.values()].filter((q) => privateTableOf(q.seat) === tableId);
  }

  private tableInfo(tableId: string): TableInfo {
    const def = PRIVATE_TABLES.find((t) => t.id === tableId);
    return { id: tableId, name: def?.name ?? "Private Table", locked: this.locked.has(tableId), seated: this.seatedAt(tableId).length, capacity: PRIVATE_CAPACITY };
  }

  private lastLocks = "";

  /** After any seat change: unlock empty tables, tell everyone which tables are locked, tell each player about their own table. */
  private pushTables() {
    for (const tid of [...this.locked.keys()]) if (this.seatedAt(tid).length === 0) this.locked.delete(tid);
    const locks = [...this.locked.keys()].sort();
    const lk = locks.join(",");
    if (lk !== this.lastLocks) { this.lastLocks = lk; this.all("locks", locks); }
    for (const q of this.players.values()) {
      const tid = privateTableOf(q.seat);
      const info = tid ? this.tableInfo(tid) : null;
      const key = info ? JSON.stringify(info) : "";
      if (key === q.tableKey) continue;
      q.tableKey = key;
      q.conn.emit("table:info", info);
    }
  }

  /** Open or lock the private table you are sitting at. Locking keeps everyone not already seated out. */
  tableLock(id: string, d: { locked: unknown }): Result {
    const p = this.get(id);
    const tid = privateTableOf(p?.seat);
    if (!p || !tid) return { ok: false, reason: "Sit at a private table first." };
    if (typeof d?.locked !== "boolean") return { ok: false, reason: "Bad request." };
    if (d.locked) this.locked.set(tid, new Set(this.seatedAt(tid).map((q) => q.conn.id)));
    else this.locked.delete(tid);
    this.pushTables();
    return { ok: true };
  }

  /** Frees the player's seat (and their place at the game table). True if they had one. */
  private releaseSeat(id: string): boolean {
    const p = this.get(id);
    const who = occupantOf(id);
    const seatId = this.seats.stand(who);
    if (p) p.seat = null;
    if (seatId === undefined) return false;
    if (this.isGameSeat(seatId)) this.leaveTable(who);
    else if (arcadeSeatInfo(seatId)) this.arcade.stoodUp(id, seatId);
    else if (isFireSeat(seatId)) this.rooftop.stoodUp(id);
    else if (partySeatInfo(seatId)) this.party.stoodUp(id);
    return true;
  }

  // --------------------------------------------------------- table game

  /** First free side, otherwise take over from the NPC. */
  private joinTable(who: string) {
    const t = this.world.getState().table;
    const sides: Side[] = ["X", "O"];
    const side = sides.find((s) => !t.players[s]) ?? sides.find((s) => t.players[s]?.startsWith("npc:"));
    if (side) this.world.dispatch({ type: "ttt", action: { type: "join", side, by: who } });
  }

  /** Leave the table; if that leaves a seat empty, Theo sits down to keep the game going. */
  private leaveTable(who: string) {
    this.world.dispatch({ type: "ttt", action: { type: "leave", by: who } });
    const t = this.world.getState().table;
    const empty: Side | undefined = !t.players.X && !t.players.O ? "O" : !t.players.X ? "X" : !t.players.O ? "O" : undefined;
    if (empty) this.world.dispatch({ type: "ttt", action: { type: "join", side: empty, by: GAME_NPC } });
  }

  /** Theo thinks for a moment, then plays, whenever it is his turn. */
  private thinkNpc() {
    const t = this.world.getState().table;
    if (t.winner || !t.players.X || !t.players.O || this.aiPending) return;
    const who = t.players[t.turn];
    if (!who || !who.startsWith("npc:")) return;
    this.aiPending = true;
    this.schedule(() => {
      this.aiPending = false;
      const cur = this.world.getState().table;
      if (cur.winner || cur.players[cur.turn] !== who) return;
      const idx = chooseMove(cur.board, cur.turn);
      if (idx >= 0) this.world.dispatch({ type: "ttt", action: { type: "move", idx, by: who } });
    }, 750 + Math.random() * 650);
  }

  /** Shared-state actions from a player: jukebox mood, window weather, table moves. */
  worldAction(id: string, raw: { action: WorldAction }): Result {
    const p = this.get(id);
    const a = raw?.action as WorldAction | undefined;
    if (!p || !a || typeof a !== "object") return { ok: false, reason: "Bad action." };
    const before = this.world.getState();
    let ok = false;
    if (a.type === "setMood") {
      ok = this.world.dispatch({ type: "setMood", mood: a.mood, by: id });
      const now = this.world.getState();
      if (ok && now.mood !== before.mood) {
        this.system(`${p.state.name} switched the jukebox to ${MOODS.find((m) => m.id === now.mood)?.name}`);
      }
    } else if (a.type === "setWeather") {
      ok = this.world.dispatch({ type: "setWeather", weather: a.weather, by: id });
      const now = this.world.getState();
      if (ok && now.weather !== before.weather) {
        this.system(`${p.state.name} changed the window to ${WEATHERS.find((w) => w.id === now.weather)?.name}`);
      }
    } else if (a.type === "ttt" && a.action && (a.action.type === "move" || a.action.type === "reset")) {
      // joining and leaving the table only happens by sitting down / standing up
      ok = this.world.dispatch({ type: "ttt", action: { ...a.action, by: occupantOf(id) } });
    }
    return ok ? { ok: true } : { ok: false, reason: "Not allowed." };
  }

  // --------------------------------------------------------------- chat

  /** The test commands. The result is a private system line for the sender only: nobody else sees it or the command. */
  private command(p: Player, line: string): Result {
    const say = (text: string) => p.conn.emit("system", { text: `🧪 ${text}` });
    const [cmd, ...args] = line.slice(1).trim().split(" ").filter(Boolean);
    const name = (cmd ?? "").toLowerCase();
    if (!["givebeans", "setbeans", "triggerflash", "help"].includes(name)) { say(`Unknown command "/${cmd}". Try /givebeans <amount>, /setbeans <amount> or /triggerflash.`); return { ok: true }; }
    if (!this.devCommands && !p.admin) { say("Test commands are turned off on this server."); return { ok: true }; }
    const fmt = (n: number) => n.toLocaleString("en-US");
    if (name === "help") { say("/givebeans <amount> · /setbeans <amount> · /triggerflash (amounts accept 50k or 2m)"); return { ok: true }; }
    if (name === "triggerflash") {
      const r = this.flash.trigger("rain", undefined, this.now(), true);
      const venues = ["plinko", "party", "sports"] as const;
      this.flash.trigger("happy", venues[Math.floor(Math.random() * venues.length)], this.now(), true);
      say(r.ok ? "Flash events started: Golden Bean Rain is on its way to Floor 1, and a Happy Hour just began." : `Golden Bean Rain: ${r.reason} (Happy Hour was started if it wasn't already on).`);
      return { ok: true };
    }
    const n = parseBeanAmount(args[0] ?? "");
    if (n === null || n < 0 || (name === "givebeans" && n < 1)) { say(`Usage: /${name} <amount>, a whole number${name === "givebeans" ? " of at least 1" : ""} (up to ${fmt(BEANS_MAX)}).`); return { ok: true }; }
    const w = this.arcade.wallets;
    const before = w.balance(p.clientId);
    const target = name === "givebeans" ? before + n : n;
    const after = w.set(p.clientId, target);
    if (after === null) { say("No wallet to change."); return { ok: true }; }
    this.arcade.pushBalance(p.clientId);
    say(name === "givebeans"
      ? `+${fmt(after - before)} Cafe Beans${target > BEANS_MAX ? ` (capped at ${fmt(BEANS_MAX)})` : ""}. Balance: ${fmt(after)}.`
      : `Balance set to ${fmt(after)} Cafe Beans${n > BEANS_MAX ? ` (capped at ${fmt(BEANS_MAX)})` : ""}.`);
    return { ok: true };
  }

  chat(id: string, d: { text: unknown }): Result {
    const p = this.get(id);
    if (!p) return { ok: false, reason: "Not in the cafe." };
    const raw = typeof d?.text === "string" ? cleanLine(d.text) : "";
    if (raw.startsWith("/")) return this.command(p, raw); // test commands skip the chat cooldown (and are never shown to anyone else)
    const t = this.now();
    if (t - p.lastChat < CHAT_COOLDOWN_MS) return { ok: false, reason: "Slow down a little (1 message per second)." };
    const clean = typeof d?.text === "string" ? cleanLine(d.text) : "";
    if (!clean) return { ok: false, reason: "Type something first." };
    if (Array.from(clean).length > CHAT_MAX) return { ok: false, reason: `Keep it under ${CHAT_MAX} characters.` };
    p.lastChat = t;
    const msg: ChatMessage = { id: `m${(this.msgSeq++).toString(36)}`, from: id, name: p.state.name, text: escapeHtml(clean), ts: t };
    const tid = privateTableOf(p.seat);
    if (tid) {
      // a private table is its own room: only the people seated there hear it
      msg.scope = "table";
      for (const q of this.seatedAt(tid)) q.conn.emit("chat", msg);
    } else {
      for (const q of this.players.values()) {
        if (!this.sameScope(p, q)) continue; // floors (and private rooms) are separate places
        if (privateTableOf(q.seat)) continue; // people at a private table only hear their table
        if (q === p || Math.hypot(q.state.x - p.state.x, q.state.y - p.state.y) <= CHAT_RADIUS) q.conn.emit("chat", msg);
      }
    }
    return { ok: true };
  }

  // ------------------------------------------------------------- floors

  /** Move a player to another floor (or into / out of a private room), telling the people they leave and the people they join. */
  private moveTo(p: Player, floor: Floor, x: number, y: number, room: string | null) {
    const id = p.conn.id;
    const wasOwner = p.floor === ROOM_FLOOR && p.room === p.clientId ? p.room : null;
    this.near(p, "player:left", { id }, id);
    this.arcade.leftFloor(id);
    this.rooftop.leftFloor(id);
    this.boxing.leftFloor(id);
    this.party.leftFloor(id);
    if (p.state.afk) { p.state.afk = false; }
    p.floor = floor;
    p.state.floor = floor;
    p.room = room;
    p.state.x = x;
    p.state.y = y;
    p.state.moving = false;
    p.dirty = false;
    const others = [...this.players.values()].filter((q) => this.sameScope(p, q) && q.conn.id !== id);
    this.near(p, "player:joined", p.state, id);
    p.conn.emit("floor:state", { floor, x, y, players: others.map((q) => q.state), seats: this.seatsOfScope(p) });
    if (wasOwner && !([...this.players.values()].some((q) => q.clientId === wasOwner && q.room === wasOwner))) this.ejectGuests(wasOwner, "The owner left, so the room closed.");
    if (floor === ROOM_FLOOR) this.pushRoom(room);
    if (floor === 2) p.conn.emit("bowl:lanes", this.arcade.bowling.view()); // the bowling lanes show who is bowling right now
    if (floor === 8) p.conn.emit("box:state", this.boxing.view()); // the ring: who is in it and the live bout
  }

  /** Take the elevator to any floor (you must be standing at it, not seated). Everything on the other floors is scoped away. */
  goFloor(id: string, d: { floor: unknown }): Result {
    const p = this.get(id);
    if (!p) return { ok: false, reason: "Not in the cafe." };
    const to = d?.floor;
    if (!isFloor(to)) return { ok: false, reason: "No such floor." };
    if (p.floor === ROOM_FLOOR) return { ok: false, reason: "Use the door to leave your room." };
    if (to === p.floor) return { ok: false, reason: "You are already on that floor." };
    if (p.seat) return { ok: false, reason: "Stand up first." };
    // the elevator, or the superstore's glass doors (Floor 1 <-> Floor 5)
    const viaDoor = p.floor === 1 && to === STORE_FLOOR ? STORE_DOOR_1 : p.floor === STORE_FLOOR && to === 1 ? STORE_DOOR_5 : null;
    const near = (spot: { x: number; y: number }) => Math.hypot(p.state.x - spot.x, p.state.y - spot.y) <= STAIRS_REACH;
    if (!near(STAIRS[p.floor].spot) && !(viaDoor && near(viaDoor.spot))) return { ok: false, reason: "Walk up to the elevator first." };
    const arrive = viaDoor && !near(STAIRS[p.floor].spot) ? (p.floor === 1 ? STORE_DOOR_5.arrive : STORE_DOOR_1.arrive) : STAIRS[to].arrive;
    this.moveTo(p, to, arrive.x, arrive.y, null);
    return { ok: true };
  }

  // ------------------------------------------------------------- private rooms

  private inOwnRoom(p: Player) { return p.floor === ROOM_FLOOR && p.room === p.clientId; }
  private roomMembers(owner: string) { return [...this.players.values()].filter((q) => q.floor === ROOM_FLOOR && q.room === owner); }

  /** Everyone inside a private room is told its layout, who is in it and (the owner only) who has been invited. */
  private pushRoom(owner: string | null) {
    if (!owner) return;
    const members = this.roomMembers(owner);
    const host = members.find((q) => q.clientId === owner);
    if (!host) return;
    const home = this.homes.home(owner);
    const guests = members.filter((q) => q.clientId !== owner).map((q) => ({ id: q.conn.id, name: q.state.name }));
    const inv = this.invites.get(owner);
    const t = this.now();
    const invited = inv ? [...inv.entries()].filter(([, exp]) => exp > t).map(([cid]) => [...this.players.values()].find((q) => q.clientId === cid)).filter((q): q is Player => !!q && !guests.some((g) => g.id === q.conn.id)).map((q) => ({ id: q.conn.id, name: q.state.name })) : [];
    for (const q of members) {
      const view: RoomView = { owner: host.conn.id, ownerName: host.state.name, mine: q.clientId === owner, wall: home.wall, floor: home.floor, scenery: home.scenery, wings: home.wings, placed: home.placed, pets: home.petsOut, petStages: Object.fromEntries(home.petsOut.map((id) => [id, stageOf(home.petXp[id] ?? 0)])), guests, invited: q.clientId === owner ? invited : [] };
      q.conn.emit("room:state", view);
    }
  }

  /** Enter your own private room, or a friend's (only if they invited you and they are inside it). */
  roomEnter(id: string, d: { owner?: unknown }): Result {
    const p = this.get(id);
    if (!p) return { ok: false, reason: "Not in the cafe." };
    if (p.seat) return { ok: false, reason: "Stand up first." };
    const want = typeof d?.owner === "string" ? d.owner : undefined;
    let owner = p.clientId;
    if (want && want !== id) {
      const host = this.get(want);
      if (!host || !this.inOwnRoom(host) || host.clientId === p.clientId) return { ok: false, reason: "That room isn't open right now." };
      const exp = this.invites.get(host.clientId)?.get(p.clientId) ?? 0;
      if (exp <= this.now()) return { ok: false, reason: "That room is invite-only, and you haven't been invited." };
      if (this.roomMembers(host.clientId).length - 1 >= MAX_GUESTS) return { ok: false, reason: "That room is full." };
      owner = host.clientId;
    }
    if (p.floor === ROOM_FLOOR && p.room === owner) return { ok: false, reason: "You are already there." };
    if (p.floor !== ROOM_FLOOR) p.back = { floor: p.floor, x: p.state.x, y: p.state.y };
    this.moveTo(p, ROOM_FLOOR, DOOR.arrive.x, DOOR.arrive.y, owner);
    return { ok: true };
  }

  /** Leave a private room by the door: back where you came from. */
  roomLeave(id: string): Result {
    const p = this.get(id);
    if (!p || p.floor !== ROOM_FLOOR) return { ok: false, reason: "You're not in a private room." };
    if (p.seat) this.stand(id);
    const b = p.back ?? { floor: 1 as Floor, x: STAIRS[1].arrive.x, y: STAIRS[1].arrive.y };
    const was = p.room;
    this.moveTo(p, b.floor, b.x, b.y, null);
    p.back = null;
    if (was) this.pushRoom(was);
    return { ok: true };
  }

  /** Everyone online (for the invite list): their public socket id and name, and whether they are already in your room. */
  roomWho(id: string) {
    const p = this.get(id);
    const players = [...this.players.values()].filter((q) => q.conn.id !== id && (!p || q.clientId !== p.clientId))
      .map((q) => ({ id: q.conn.id, name: q.state.name, here: !!p && q.floor === ROOM_FLOOR && q.room === p.clientId }));
    return { ok: true as const, players };
  }

  private ejectGuests(owner: string, reason: string, only?: string) {
    for (const q of this.roomMembers(owner)) {
      if (q.clientId === owner || (only && q.conn.id !== only)) continue;
      if (q.seat) this.stand(q.conn.id);
      const b = q.back ?? { floor: 1 as Floor, x: STAIRS[1].arrive.x, y: STAIRS[1].arrive.y };
      this.moveTo(q, b.floor, b.x, b.y, null);
      q.back = null;
      q.conn.emit("room:ended", { reason });
    }
    if (only) { const inv = this.invites.get(owner); const g = this.get(only); if (g) inv?.delete(g.clientId); }
    else this.invites.delete(owner);
    this.pushRoom(owner);
  }

  /** The owner invites an online friend: they get a prompt and can walk in until it expires. */
  roomInvite(id: string, d: { to?: unknown }): Result {
    const p = this.get(id);
    if (!p || !this.inOwnRoom(p)) return { ok: false, reason: "Go into your own room to invite people." };
    const to = typeof d?.to === "string" ? this.get(d.to) : undefined;
    if (!to || to.conn.id === id || to.clientId === p.clientId) return { ok: false, reason: "Pick a friend who is online." };
    let inv = this.invites.get(p.clientId);
    if (!inv) this.invites.set(p.clientId, (inv = new Map()));
    for (const [cid, exp] of inv) if (exp <= this.now()) inv.delete(cid);
    if (inv.size >= 12) return { ok: false, reason: "That's a lot of pending invites." };
    inv.set(to.clientId, this.now() + INVITE_MS);
    to.conn.emit("room:invited", { from: id, name: p.state.name, ms: INVITE_MS });
    this.pushRoom(p.clientId);
    return { ok: true };
  }

  roomKick(id: string, d: { id?: unknown }): Result {
    const p = this.get(id);
    if (!p || !this.inOwnRoom(p)) return { ok: false, reason: "Only the owner can do that." };
    const g = typeof d?.id === "string" ? this.get(d.id) : undefined;
    if (!g || g.floor !== ROOM_FLOOR || g.room !== p.clientId || g.clientId === p.clientId) return { ok: false, reason: "They aren't in your room." };
    this.ejectGuests(p.clientId, "The owner asked you to leave.", g.conn.id);
    return { ok: true };
  }

  /** Close the room: everyone else is sent out and every invite is cancelled. */
  roomClose(id: string): Result {
    const p = this.get(id);
    if (!p || !this.inOwnRoom(p)) return { ok: false, reason: "Only the owner can do that." };
    this.ejectGuests(p.clientId, "The owner closed the room.");
    return { ok: true };
  }

  /** Buying, decorating and using home decor. Authorisation lives here: only the owner decorates, only in their room; buying needs the store. */
  homeEvent(id: string, event: HomeEvent, d: unknown): unknown {
    const p = this.get(id);
    if (!p) return { ok: false, reason: "Not in the cafe." };
    const x = (d ?? {}) as Record<string, unknown>;
    if (event === "home:state" && this.inOwnRoom(p) && this.homes.grantStarter(p.clientId)) { this.homes.furnishStarter(p.clientId); this.pushRoom(p.clientId); } // a brand-new room opens with a free starter pack, already set out
    const mine = this.homes.view(p.clientId);
    const ownerOnly = () => (this.inOwnRoom(p) ? null : { ok: false as const, reason: "Do that inside your own room." });
    switch (event) {
      case "home:state": return { ok: true, home: mine };
      case "home:buy": {
        if (p.floor !== STORE_FLOOR) return { ok: false, reason: "Shop at Yes Frills & Beyond (Floor 4)." };
        const r = this.homes.buy(p.clientId, x.id, x.count);
        return r.ok ? { ...r, home: this.homes.view(p.clientId) } : r;
      }
      case "home:buyStyle": {
        if (p.floor !== STORE_FLOOR) return { ok: false, reason: "Shop at Yes Frills & Beyond (Floor 4)." };
        const r = this.homes.buyStyle(p.clientId, x.kind, x.id);
        return r.ok ? { ...r, home: this.homes.view(p.clientId) } : r;
      }
      case "home:buyPet": {
        if (p.floor !== STORE_FLOOR) return { ok: false, reason: "Shop at Yes Frills & Beyond (Floor 4)." };
        const r = this.homes.buyPet(p.clientId, x.id);
        return r.ok ? { ok: true, home: this.homes.view(p.clientId), unlocked: r.unlocked } : r;
      }
      case "home:pet": {
        const bad = ownerOnly(); if (bad) return bad;
        const r = this.homes.setPet(p.clientId, x.id, x.out);
        if (r.ok) this.pushRoom(p.clientId);
        return r.ok ? { ...r, home: this.homes.view(p.clientId) } : r;
      }
      case "home:buySnack": {
        if (p.floor !== STORE_FLOOR) return { ok: false, reason: "Shop at Yes Frills & Beyond (Floor 4)." };
        const r = this.homes.buySnack(p.clientId, x.id, x.count);
        return r.ok ? { ...r, home: this.homes.view(p.clientId) } : r;
      }
      case "home:feed": {
        const r = this.homes.feed(p.clientId, x.pet, x.snack);
        if (!r.ok) return r;
        const msg: PetXpMsg = { ...r.xp, source: "snack" };
        this.afterPetXp(p.clientId, msg);
        return { ok: true, home: this.homes.view(p.clientId), xp: msg };
      }
      case "home:companion": {
        const r = this.homes.setCompanion(p.clientId, x.id);
        if (!r.ok) return r;
        p.state.pet = r.companion;
        p.state.petStage = r.companion ? stageOf(this.homes.home(p.clientId).petXp[r.companion] ?? 0) : 1;
        this.near(p, "player:pet", { id: p.conn.id, pet: r.companion, stage: p.state.petStage });
        return { ok: true, home: this.homes.view(p.clientId) };
      }
      case "home:box": {
        if (p.floor !== STORE_FLOOR) return { ok: false, reason: "Shop at Yes Frills & Beyond (Floor 4)." };
        const r = this.homes.openBox(p.clientId);
        return r.ok ? { ...r, home: this.homes.view(p.clientId) } : r;
      }
      case "home:buyWing": {
        if (p.floor !== STORE_FLOOR) return { ok: false, reason: "Shop at Yes Frills & Beyond (Floor 4)." };
        const r = this.homes.buyWing(p.clientId);
        return r.ok ? { ...r, home: this.homes.view(p.clientId) } : r;
      }
      case "home:expand": {
        const bad = ownerOnly(); if (bad) return bad;
        const r = this.homes.expand(p.clientId, x);
        if (r.ok) this.pushRoom(p.clientId);
        return r.ok ? { ...r, home: this.homes.view(p.clientId) } : r;
      }
      case "home:style": {
        const bad = ownerOnly(); if (bad) return bad;
        const r = this.homes.setStyle(p.clientId, x);
        if (r.ok) this.pushRoom(p.clientId);
        return r.ok ? { ...r, home: this.homes.view(p.clientId) } : r;
      }
      case "home:place": case "home:move": case "home:stow": {
        const bad = ownerOnly(); if (bad) return bad;
        const sock = this.ownerSock(p.room)!;
        const hr = this.homes.home(p.clientId);
        const before = decorSeats(sock, hr.placed, hr.wings);
        // people sitting on the item being moved are not "in the way": they stand up when it goes
        const inRoom = this.roomMembers(p.clientId);
        const crowd = inRoom.filter((q) => !(q.seat && before.some((s) => s.id === q.seat && s.uid === x.uid))).map((q) => ({ x: q.state.x, y: q.state.y }));
        const r = event === "home:place" ? this.homes.place(p.clientId, x, crowd) : event === "home:move" ? this.homes.move(p.clientId, x, crowd) : this.homes.stow(p.clientId, x.uid);
        if (!r.ok) return r;
        if (event !== "home:place") this.evictSitters(r.item, before); // furniture that moved takes its seats with it
        this.pushRoom(p.clientId);
        return { ...r, home: this.homes.view(p.clientId) };
      }
      case "home:use": {
        if (p.floor !== ROOM_FLOOR || !p.room) return { ok: false, reason: "Use things inside a private room." };
        const r = this.homes.use(p.room, p.clientId, x.uid);
        if (!r.ok) return r;
        if (r.act === "cycle") this.near(p, "room:item", { uid: x.uid, st: r.st });
        else if (r.act === "drink") { p.state.drink = r.drink; this.near(p, "player:drink", { id, kind: r.drink }); }
        if (r.act === "shoot" || r.act === "feed" || r.act === "play" || r.act === "drink") this.near(p, "room:fx", { uid: x.uid, by: id, ...r });
        return r;
      }
      default: return { ok: false, reason: "Unknown request." };
    }
  }

  /** An item that moved or was stowed: whoever sat on it stands up. */
  private evictSitters(item: Placed, before: { id: string; uid: string }[]) {
    const ids = new Set(before.filter((s) => s.uid === item.uid).map((s) => s.id));
    for (const [seatId, who] of Object.entries(this.seats.snapshot())) if (ids.has(seatId) && who.startsWith("player:")) this.stand(who.slice("player:".length));
  }

  // ------------------------------------------------------- Cafe Beans & arcade

  /** Beans from a drink you made or a drink you gifted (capped and rate limited, see wallet.ts). */
  earn(id: string, d: { amount: unknown }) {
    const p = this.get(id);
    if (p && this.arcade.wallets.earn(p.clientId, d?.amount) > 0) this.arcade.pushWallet(p.clientId);
  }

  /** Every Floor 2 mini-game request comes through here (see server/arcade.ts). */
  arcadeEvent(id: string, event: ArcadeEvent, d: unknown): unknown {
    return this.arcade.handle(id, event, d, this.get(id)?.seat ?? null);
  }

  /** Bean Street Exchange requests (see server/exchange.ts). */
  exchangeEvent(id: string, event: ExchangeEvent, d: unknown): unknown {
    const p = this.get(id);
    if (!p) return { ok: false, reason: "Not in the cafe." };
    const w = { sockId: id, clientId: p.clientId, name: p.state.name };
    const x = (d ?? {}) as Record<string, unknown>;
    switch (event) {
      case "ex:join": return this.exchange.join(w);
      case "ex:leave": this.exchange.leave(id); return { ok: true };
      case "ex:order": return this.exchange.order(w, x);
      case "ex:stop": return this.exchange.stop(w, x);
      case "ex:optbuy": return this.exchange.optBuy(w, x);
      case "ex:optsell": return this.exchange.optSell(w, x);
      case "ex:tip": return this.exchange.tipBuy(w, x);
      case "ex:gazette": return this.exchange.gazette(x);
      case "ex:npc": return this.exchange.npcInspect(x);
      default: return { ok: false, reason: "Unknown request." };
    }
  }

  /** The Pixel Mart (buy, use, backpack), golden bean pickups and the manual event trigger (see server/mart.ts and server/flash.ts). */
  martEvent(id: string, event: MartEvent, d: unknown): unknown {
    const p = this.get(id);
    if (!p) return { ok: false, reason: "Not in the cafe." };
    const x = (d ?? {}) as Record<string, unknown>;
    switch (event) {
      case "mart:state": return { ok: true, inv: this.mart.inventory(p.clientId), fx: this.mart.active(p.clientId) };
      case "mart:buy": return this.mart.buy(p.clientId, x.item, x.count);
      case "mart:use": return this.mart.use(p.clientId, x.item);
      case "bean:grab": return this.flash.grab(p.clientId, x.id);
      case "flash:trigger": return this.flash.trigger(x.kind, x.venue);
      case "vial:buy": return this.vials.buy(p.clientId, x.id);
      case "vial:clear": return { ok: false, reason: "Effects can't be cleared: they wear off by themselves." }; // no early outs: a consumable runs its full time
      default: return { ok: false, reason: "Unknown request." };
    }
  }

  /** Every Floor 4 party-table request (lobby, start, moves, the sketch canvas) comes through here (see server/party.ts). */
  partyEvent(id: string, event: PartyEvent, d: unknown): unknown {
    return this.party.handle(id, event, d, this.get(id)?.seat ?? null);
  }

  /** Every Floor 3 request (roasting, star wishes, Polaroids) comes through here (see server/rooftop.ts). */
  /** Every Floor 8 request (stepping into a corner, your buttons, leaving the ring) comes through here (see server/boxing.ts). */
  boxEvent(id: string, event: BoxEvent, d: unknown): unknown {
    switch (event) {
      case "box:state": return this.boxing.state(id);
      case "box:corner": return this.boxing.corner(id, ((d ?? {}) as Record<string, unknown>).side, ((d ?? {}) as Record<string, unknown>).bot);
      case "box:leave": this.boxing.leave(id); return { ok: true };
      default: this.boxing.input(id, ((d ?? {}) as Record<string, unknown>).bits); return { ok: true };
    }
  }

  /** Every Pixel Games request (open the app, enter, leave, a button press) comes through here (see server/pixelgames.ts). */
  pgmEvent(id: string, event: PgmEvent, d: unknown): unknown {
    switch (event) {
      case "pgm:open": return this.pixelgames.open(id);
      case "pgm:close": this.pixelgames.close(id); return { ok: true };
      case "pgm:join": return this.pixelgames.join(id);
      case "pgm:leave": return this.pixelgames.leave(id);
      case "pgm:skip": return this.pixelgames.skip(id);
      case "pgm:return": return this.pixelgames.returnToLobby(id);
      default: this.pixelgames.act(id, ((d ?? {}) as Record<string, unknown>).a); return { ok: true };
    }
  }

  rooftopEvent(id: string, event: RooftopEvent, d: unknown): unknown {
    return this.rooftop.handle(id, event, d);
  }

  // ------------------------------------------------- rumours & guestbook

  private pushRumours() {
    for (const p of this.players.values()) p.conn.emit("rumours", this.rumours.view(p.clientId));
  }

  private pushGuestbook() {
    for (const p of this.players.values()) p.conn.emit("guestbook", this.guestbook.view(p.clientId));
  }

  rumourPost(id: string, d: { text: unknown }): Result {
    const p = this.get(id);
    if (!p) return { ok: false, reason: "Not in the cafe." };
    const r = this.rumours.post(p.clientId, typeof d?.text === "string" ? d.text : "");
    if (r.ok) this.pushRumours();
    return r;
  }

  rumourLike(id: string, d: { id: unknown }) {
    const p = this.get(id);
    if (p && typeof d?.id === "string" && this.rumours.like(p.clientId, d.id)) this.pushRumours();
  }

  // ------------------------------------------------- the Poster Wall

  private pushPosters() { for (const sid of this.posterWatchers) { const q = this.players.get(sid); if (q) q.conn.emit("posters", this.posters.view(q.clientId)); } }
  private pushLatest(to?: Player) { const l = this.posters.latest(); for (const q of to ? [to] : this.players.values()) q.conn.emit("posters:latest", l); }

  posterEvent(id: string, event: PosterEvent, d: unknown): unknown {
    const p = this.get(id);
    if (!p) return { ok: false, reason: "Not in the cafe." };
    const x = (d ?? {}) as Record<string, unknown>;
    switch (event) {
      case "poster:join": this.posterWatchers.add(id); return { ok: true, posters: this.posters.view(p.clientId) };
      case "poster:leave": this.posterWatchers.delete(id); return { ok: true };
      case "poster:ticket": return this.posters.ticket(p.clientId, p.state.name, x);
      case "poster:like": { if (!this.posters.like(p.clientId, x.id)) return { ok: false, reason: "That poster is gone." }; this.pushPosters(); return { ok: true }; }
      case "poster:comment": { const r = this.posters.comment(p.clientId, p.state.name, x.id, x.text); if (r.ok) this.pushPosters(); return r; }
      case "poster:delete": { const r = this.posters.remove(p.clientId, x.id); if (r.ok) { this.pushPosters(); this.pushLatest(); } return r; }
    }
  }

  // ------------------------------------------------- Pixelgram (the Pocket Phone's anonymous photo app)

  private pushPixelgram() { for (const sid of this.pgWatchers) { const q = this.players.get(sid); if (q) q.conn.emit("pg:feed", this.pixelgram.view(q.clientId, q.admin)); } }
  private pushPgNewest() { const n = this.pixelgram.newest(); for (const q of this.players.values()) q.conn.emit("pg:newest", n); }

  // ------------------------------------------------- Pocket Phone: Floor Map

  /** Headcounts per floor (numbers only) and the fast warp. The warp keeps the elevator's rules (not seated, not inside a room, a real floor) and adds a short cooldown. */
  phoneEvent(id: string, event: PhoneEvent, d: unknown): unknown {
    const p = this.get(id);
    if (!p) return { ok: false, reason: "Not in the cafe." };
    const x = (d ?? {}) as Record<string, unknown>;
    switch (event) {
      case "phone:floors": return { ok: true, here: p.floor, floors: FLOORS.map((floor) => ({ floor, count: [...this.players.values()].filter((q) => q.floor === floor).length })) };
      case "phone:warp": {
        const t = this.now();
        if (t - (this.warpAt.get(id) ?? -Infinity) < PHONE_WARP_COOLDOWN_MS) return { ok: false, reason: "Hold on a second before warping again." };
        if (p.seat) return { ok: false, reason: "Stand up first." };
        let r: Result;
        if (x.room === true) r = this.roomEnter(id, {});
        else {
          const to = x.floor;
          if (!isFloor(to)) return { ok: false, reason: "No such floor." };
          if (p.floor === ROOM_FLOOR) return { ok: false, reason: "Use the door to leave your room." };
          if (to === p.floor) return { ok: false, reason: "You are already on that floor." };
          this.moveTo(p, to, STAIRS[to].arrive.x, STAIRS[to].arrive.y, null);
          r = { ok: true };
        }
        if (r.ok) this.warpAt.set(id, t);
        return r;
      }
      default: return { ok: false, reason: "Unknown request." };
    }
  }

  pixelgramEvent(id: string, event: PgEvent, d: unknown): unknown {
    const p = this.get(id);
    if (!p) return { ok: false, reason: "Not in the cafe." };
    const x = (d ?? {}) as Record<string, unknown>;
    switch (event) {
      case "pg:join": this.pgWatchers.add(id); return { ok: true, feed: this.pixelgram.view(p.clientId, p.admin) };
      case "pg:leave": this.pgWatchers.delete(id); return { ok: true };
      case "pg:post": { const r = this.pixelgram.submit(p.clientId, x, FLOOR_NAMES[p.floor]); if (r.ok) { this.pushPixelgram(); this.pushPgNewest(); } return r.ok ? { ok: true } : r; }
      case "pg:like": { const r = this.pixelgram.like(p.clientId, x.id); if (r.ok) this.pushPixelgram(); return r; }
      case "pg:comment": { const r = this.pixelgram.comment(p.clientId, x.id, x.text); if (r.ok) this.pushPixelgram(); return r; }
      case "pg:react": { const r = this.pixelgram.react(p.clientId, x.id, x.emoji); if (r.ok) this.pushPixelgram(); return r; }
      case "pg:report": { const r = this.pixelgram.report(p.clientId, x.id, x); if (r.ok) this.pushPixelgram(); return r; }
      case "pg:queue": return p.admin ? { ok: true, items: this.pixelgram.queue() } : { ok: false, reason: "Only an admin can review reports." };
      case "pg:dismiss": { const r = this.pixelgram.dismiss(p.admin, x.id); if (r.ok) this.pushPixelgram(); return r; }
      case "pg:delete": { const r = this.pixelgram.remove(p.clientId, p.admin, x.id); if (r.ok) { this.pushPixelgram(); this.pushPgNewest(); } return r; }
    }
  }

  /** The upload endpoint hands over the bytes it received for a ticket (see app.ts). */
  posterUpload(token: string, bytes: Uint8Array) {
    const r = this.posters.upload(token, bytes);
    if (r.ok) { this.pushPosters(); this.pushLatest(); }
    return r;
  }

  guestbookSign(id: string, d: { text: unknown }): Result {
    const p = this.get(id);
    if (!p) return { ok: false, reason: "Not in the cafe." };
    const r = this.guestbook.sign(p.clientId, p.state.name, typeof d?.text === "string" ? d.text : "");
    if (r.ok) this.pushGuestbook();
    return r;
  }

  // ------------------------------------------------------------ outfits

  private crownedSockets(): string[] {
    const crown = this.outfits.crowned();
    return [...this.players.values()].filter((q) => crown.has(q.clientId)).map((q) => q.conn.id).sort();
  }

  /** Tell everyone who wears the crown, if that changed. */
  private pushCrowns() {
    const list = this.crownedSockets();
    const key = list.join(",");
    if (key === this.crownKey) return;
    this.crownKey = key;
    this.all("crowns", list);
  }

  outfitList(id: string): { ok: true; view: OutfitView } | { ok: false; reason: string } {
    const p = this.get(id);
    if (!p) return { ok: false, reason: "Not in the cafe." };
    const online = new Set([...this.players.values()].map((q) => q.clientId));
    return { ok: true, view: this.outfits.view(p.clientId, online) };
  }

  outfitVote(id: string, d: { id: unknown }): Result {
    const p = this.get(id);
    if (!p) return { ok: false, reason: "Not in the cafe." };
    if (typeof d?.id !== "string") return { ok: false, reason: "Bad request." };
    const r = this.outfits.vote(p.clientId, d.id);
    if (r.ok) this.pushCrowns();
    return r;
  }

  /** Housekeeping, run once a minute: expire old rumours and stale outfits, roll the daily crown over at midnight. */
  sweep() {
    if (this.rumours.prune()) this.pushRumours();
    if (this.pixelgram.prune()) { this.pushPixelgram(); this.pushPgNewest(); } // stories that turned 24 hours old
    this.outfits.prune();
    this.pushCrowns();
  }
}
