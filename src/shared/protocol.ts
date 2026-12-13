// The Socket.IO contract between the browser and the server. Types only (plus a few limits),
// so both sides import the same file and can't drift apart.
import type { DrinkKind } from "../lib/drinks.ts";
import type { SeatSnapshot } from "../game/seats.ts";
import type { WorldAction, WorldState } from "../game/worldState.ts";
import type { Entry } from "../lib/guestbook.ts";
import type { Floor } from "./floors.ts";
import type { BjResult, Card, PenguinLane, RouletteBet, SlotSymbol } from "./arcade.ts";
import type { FightMatch } from "./fighter.ts";
import type { BoxView } from "./boxing.ts";
import type { PgmView } from "./pixelgames.ts";
import type { HuffMachine, HuffResult, PlinkoGate } from "./casino.ts";
import type { PoolGroup } from "./pool.ts";
import type { PackedSprite, RoastGrade } from "./rooftop.ts";
import type { Sport } from "./sports.ts";
import type { PartyKind } from "./party/common.ts";
import type { ActiveFx, BuyResult, KingMsg, LiveSnapshot, MartAck, RainEvent, ToyEvent, UseResult as MartUse } from "./live.ts";
import type { Venue } from "./flash.ts";
import type { MartItem } from "./mart.ts";
import type { Placed, Wing } from "./decor.ts";
import type { VialFx, VialFxKind, VialId } from "./vials.ts";
import type { BoxPrize } from "./mysterybox.ts";
import type { PosterLatest, PosterTicket, PosterView } from "./posters.ts";
import type { PgFeed, PgKind, PgQueueItem, PgReportReason, PgSource } from "./pixelgram.ts";
import type { BowlCallout, BowlResultMsg, BowlStateMsg, LaneView } from "./bowling.ts";
import type { SpellView } from "./party/spelling.ts";
import type { UnoView } from "./party/uno.ts";
import type { SketchView, DrawOp } from "./party/sketch.ts";
import type { TriviaView } from "./party/trivia.ts";
import type { BombView } from "./party/bomb.ts";
import type { SbMatchView, SbScreen } from "./sportsLeague.ts";
import type { Account, ExAlert, ExNote, ExTick, ExView, NewsItem, OptionLot, OrderSide } from "./exchange.ts";
import type { NpcSnap } from "./traderNpcs.ts";
import type { GazettePage } from "./gazette.ts";
import type { TipMine, TipPending, TipStats } from "./tipster.ts";
export type { SbMatchView, SbScreen } from "./sportsLeague.ts";

// ------------------------------------------------------------------ limits
export const CHAT_MAX = 150; // characters
export const CHAT_COOLDOWN_MS = 1000; // max 1 message per second per player
export const CHAT_RADIUS = 280; // world pixels: roughly one screen
export const NAME_MAX = 24;
export const MOVE_HZ = 15; // position updates per second (client send rate and server broadcast rate)
export const SIT_REACH = 130; // how close (px) you must be to a seat to claim it

/** How a socket id appears in seat and table-game state ("npc:<name>" is used for NPCs). */
export const playerOccupant = (socketId: string) => `player:${socketId}`;

// ------------------------------------------------------------------ data
export type PlayerState = {
  id: string; // socket id
  name: string; // anonymous username (already escaped)
  pixels: string[]; // 32x32 sprite, "" = transparent
  x: number;
  y: number;
  flip: boolean; // facing left
  moving: boolean;
  drink: DrinkKind | null; // held drink badge
  floor: Floor;
  afk?: boolean; // auto-playing (AFK badge over the character)
  fx?: ActiveFx[]; // active Pixel Mart snack effects (trails and auras)
  pet?: string | null; // the companion pet walking around with this player
  petStage?: 1 | 2 | 3; // how far it has evolved (other players see its look and aura)
};

export type MoveUpdate = { id: string; x: number; y: number; flip: boolean; moving: boolean };

export type RumourView = {
  id: string;
  text: string;
  createdAt: number;
  likes: number; // total, includes your own like
  likedByMe: boolean;
  mine: boolean;
  sample?: boolean;
};

/** Your private table, as the server sees it (null when you are not seated at one). */
export type TableInfo = { id: string; name: string; locked: boolean; seated: number; capacity: number };

/** One outfit on the Fashion Stand. `id` is a public hash, never the device's client id. */
export type OutfitEntry = {
  id: string;
  name: string; // anonymous username (escaped)
  pixels: string[];
  votes: number; // upvotes received today
  inCafe: boolean;
  mine: boolean;
  votedByMe: boolean;
  crowned: boolean; // currently a #1 outfit today
};
export type OutfitView = { day: string; entries: OutfitEntry[]; votedToday: boolean };

export type GuestbookView = { entries: (Entry & { mine?: boolean })[]; signedToday: boolean };

/** `token` is the login session (see server/accounts.ts): when it is given, the server decides who you are and ignores `clientId` and `beans`. */
export type JoinPayload = { clientId?: string; token?: string; name: string; pixels: string[]; beans?: number /* (no-login test mode only) drink-making beans on this device, seeds a brand-new wallet */ };

export type InitPayload = {
  selfId: string;
  players: PlayerState[]; // everyone else already in the cafe
  seats: SeatSnapshot;
  world: WorldState;
  rumours: RumourView[];
  /** the newest few posters, for the Poster Wall display in the cafe */
  posterLatest?: PosterLatest[];
  /** when the newest visible Pixelgram post or story went up (0 = none): the phone's "new posts" badge */
  pixelgramNewest?: number;
  guestbook: GuestbookView;
  online: number;
  locks: string[]; // ids of locked private tables
  table: TableInfo | null;
  crowns: string[]; // socket ids of players wearing a #1 outfit today
  floor: Floor;
  beans: number; // your Cafe Beans balance (fictional currency)
  topup?: number; // a daily starter top-up was just added
  live?: LiveSnapshot; // your backpack, active effects, the crown, Happy Hour and any bean rain in progress
};

/** Sent to you alone when you take the stairs: your new floor, who is on it, and where you landed. */
export type FloorState = { floor: Floor; x: number; y: number; players: PlayerState[]; seats: SeatSnapshot };

// ------------------------------------------------------------------ Floor 2: arcade views
export type WalletMsg = { beans: number; topup?: number };
export type BoardRow = { name: string; value: number; mine: boolean };
/** Leaderboard kiosk: biggest Penguin Cross and To the Moon multipliers, fastest Neon Drift laps (ms), Beat Battle scores, Pixel Fighter win streaks, richest wallets. */
export type BoardView = { penguin: BoardRow[]; moon: BoardRow[]; drift: BoardRow[]; beat: BoardRow[]; fighter: BoardRow[]; rich: BoardRow[] };

export type SlotsResult = { reels: SlotSymbol[]; mult: number; win: number; beans: number };
/** Plinko: the seed the server rolled (replaying plinkoRun(seed, gate) gives exactly this path), where it landed and the payout. */
export type PlinkoResult = { seed: number; gate: PlinkoGate; path: (-1 | 1)[]; slot: number; mult: number; win: number; beans: number; bonus?: number };
/** Plinko multi-drop: `count` balls settled in ONE request (stake taken once, every ball's payout credited once). */
export type PlinkoBatchResult = { gate: PlinkoGate; bet: number; balls: Omit<PlinkoResult, "beans" | "gate">[]; totalWin: number; beans: number; bonus?: number /* Happy Hour top-up */ };
/** The Big Prize Wheel: one entry per paid spin. `steps` are every wedge it stopped on (free respins chain), `wedge` the final one. */
export type WheelSpinMsg = { steps: number[]; wedge: number; mult: number; win: number };
export type WheelResultMsg = { bet: number; spins: WheelSpinMsg[]; totalWin: number; beans: number };
export type HuffResultMsg = HuffResult & { machine: HuffMachine; bet: number; beans: number };
export type LotteryResult = { ticket: number; pick: number; draw: number; won: boolean; win: number; beans: number };
/** The hourly draw: when the next one runs (server clock), your tickets waiting for it, the last draw and your results. */
/** A Pixel Sportsbook ticket as its owner sees it. */
export type SbTicketView = {
  id: string; stake: number; odds: number; potential: number; status: "open" | "won" | "lost" | "void"; payout: number; placedAt: number; settledAt: number;
  legs: { label: string; match: string; sport: Sport; odds: number; result: "won" | "lost" | "open" | "void" }[];
};
/** The Sportsbook window: all four channels' scoreboards, the markets for the sport you're looking at, your tickets. */
export type SbView = {
  now: number;
  channel: Sport; // what the lounge's big screen is showing
  sport: Sport; // the sport whose markets are included
  board: Record<Sport, { live: SbMatchView; next: SbMatchView }>;
  form: Record<string, number[]>; // player id -> last 5 games of their key stat
  standings: Record<string, { w: number; l: number; d: number }>;
  tickets: SbTicketView[]; // open, newest first
  history: SbTicketView[]; // settled, newest first
  limits: { min: number; max: number; maxLegs: number; maxOdds: number; liveClose: number };
};
export type SbBetLeg = { m: string; k: string; s: string; o: number }; // match, market, selection, the odds you saw

export type HourlyLotteryView = {
  now: number; nextDrawAt: number; maxTickets: number;
  mine: { id: string; pick: number; drawAt: number }[];
  last: { at: number; number: number; tickets: number; winners: string[] } | null;
  results: { at: number; number: number; pick: number; won: boolean }[];
};

export type MinesView = {
  active: boolean;
  bet: number;
  mines: number; // hazards on the board
  revealed: number[]; // safe tiles opened so far (0..24, row-major)
  mult: number; // current multiplier
  next: number; // multiplier if the next tile is safe
  over?: "hit" | "cashed" | "cleared";
  payout?: number;
  hazards?: number[]; // shown once the round is over
  beans: number;
};

export type CrashView = {
  phase: "wait" | "fly" | "crashed";
  deadline: number | null; // server time (ms) the next flight takes off, during "wait"
  now: number; // server time of this message
  mult: number; // current multiplier (final one once crashed)
  history: number[]; // recent crash points, newest last
  players: { name: string; amount: number; cashedAt?: number }[];
  mine: { amount: number; auto?: number; cashedAt?: number; payout?: number } | null;
};

export type RouletteView = {
  phase: "bet" | "spin" | "result";
  deadline: number | null; // server time (ms) betting closes / spin ends / next round
  now: number;
  result: number | null; // known from the moment the wheel starts spinning
  spinMs: number;
  history: number[];
  mine: RouletteBet[];
  watching: number; // how many people are betting this round
  returned: number | null; // result phase: total beans your bets paid out
};

export type BjSeatView = {
  name: string;
  bet: number;
  cards: Card[];
  total: number;
  status: "waiting" | "bet" | "playing" | "stand" | "bust" | "blackjack";
  result?: BjResult;
  payout?: number;
  mine: boolean;
};
export type BlackjackView = {
  phase: "bet" | "play" | "dealer" | "payout";
  deadline: number | null;
  now: number;
  dealer: Card[]; // the hole card is "??" until the dealer's turn
  dealerTotal: number | null;
  seats: (BjSeatView | null)[];
  turn: number | null;
  mySeat: number; // -1 when you are not seated
  canDouble: boolean;
};

// ------------------------------------------------------------------ Floor 3: rooftop views
/** Your marshmallow is on the stick: heat rises at `rate` x real time (see roastHeat in shared/rooftop.ts). */
export type RoastStart = { rate: number };
export type RoastResult = { grade: RoastGrade; heat: number; perfect: boolean; bonus: number; beans: number };

/** An anonymous wish on the star wall. `id` is public; the author's device is never sent. */
export type StarWishView = { id: string; text: string; ts: number; mine: boolean };
export type StarsView = { wishes: StarWishView[] };

export type PolaroidPerson = { name: string; sprite: PackedSprite };
/** One photo on the Rooftop Polaroid Wall. */
export type PolaroidView = { id: string; ts: number; by: string; people: PolaroidPerson[] };

// ------------------------------------------------------------------ Floor 4: party games
export type PartyRosterEntry = { name: string; bot: boolean; mine: boolean; host: boolean };
export type PartyGameView = SpellView | UnoView | SketchView | TriviaView | BombView;
/** A party table as one of its players sees it (lobby, the game itself, then the result and prize). */
export type PartyView = {
  kind: PartyKind; phase: "lobby" | "play" | "over"; now: number;
  stake: number; pot: number; // entry fee in Cafe Beans (0 = free play) and the prize pot
  host: boolean; // you may change the table and start the game
  bots: "auto" | number; botCount: number; // how many NPC bots will join
  min: number; max: number; canStart: boolean;
  roster: PartyRosterEntry[]; mySeat: number; // your player index in the game (-1 when only watching)
  game: PartyGameView | null;
  result: { winners: string[]; pot: number; mine: number; won: boolean } | null;
};
export type PartyDraw = { from: number; ops: DrawOp[] };

// ---- Penguin Cross
export type PenguinView = {
  active: boolean;
  bet: number;
  lane: PenguinLane;
  steps: number; // safe tiles crossed so far
  tiles: number; // tiles between the start and the shore
  mult: number; // current multiplier (what a cash-out pays)
  next: number; // multiplier if the next tile holds
  chance: number; // chance the next tile cracks
  over?: "cracked" | "cashed" | "shore";
  payout?: number;
  beans: number;
};

// ---- Texas Hold'em
export type PkSeatView = {
  name: string; stack: number; bet: number; folded: boolean; allIn: boolean; bot: boolean; dealer: boolean; mine: boolean;
  cards: Card[]; // your own two cards, "??" for everyone else's while the hand is live, real cards at a showdown
  hand?: string; // "Full House" etc., at a showdown
  won?: number;
};
export type PokerView = {
  phase: "wait" | "preflop" | "flop" | "turn" | "river" | "showdown";
  seats: (PkSeatView | null)[];
  board: Card[];
  pot: number;
  turn: number | null; // seat to act
  deadline: number | null; // server time (ms) the acting seat runs out of time
  now: number;
  mySeat: number; // -1 when you are watching without a seat
  toCall: number; // beans you need to call
  minRaise: number; // smallest legal raise-to total this round
  maxRaise: number; // your all-in total this round
  canCheck: boolean;
  bots: number;
  blinds: { sb: number; bb: number };
  buyIn: { min: number; max: number };
  msg: string;
};

// ---- 8-Ball Pool
export type PoolBallView = { id: number; x: number; y: number; out: boolean };
export type PoolView = {
  phase: "lobby" | "offer" | "play" | "over";
  players: ({ name: string; bot: boolean; mine: boolean; group: PoolGroup | null } | null)[]; // 2 entries
  turn: 0 | 1;
  me: 0 | 1 | -1; // your side, -1 when you are only watching
  balls: PoolBallView[];
  /** The shot just taken: replay it from `from` with the shared physics to animate it. */
  shot: { from: PoolBallView[]; angle: number; power: number; by: 0 | 1; seq: number } | null;
  stake: number;
  host: boolean; // you are the one who may start the match
  vsBot: boolean;
  deadline: number | null;
  now: number;
  winner: 0 | 1 | null;
  msg: string;
  returned: number | null; // beans you were paid when the match ended
  inHand: boolean; // the player to shoot may place the cue ball first (after a foul)
  kitchen: boolean; // ...behind the head string only (a scratch on the break)
  targets: number[]; // ball ids that are legal to hit first this turn (just the 8 once a group is cleared)
};

// ---- Pixel Fighter II
export type FighterView = {
  mode: "menu" | "queue" | "fight" | "over";
  match: FightMatch | null;
  chars: [number, number];
  names: [string, string];
  me: 0 | 1;
  ladder: number | null; // CPU ladder stage (0-based) or null for a live 1v1
  streak: number;
  best: number;
  result: { won: boolean; beans: number; ladderDone?: boolean; capped?: boolean } | null;
};

// ---- Neon Drift GP / Beat Battle: a token proves you started a run, the finish is checked by the server
export type RunStart = { token: number };
/** `capped` = the free-play bean limit (see FREE_REWARD_CAP) held back some or all of this reward. Only present when true. */
export type RunFinish = { beans: number; best: boolean; rank: number | null; value: number; capped?: boolean };

/** Ack for arcade requests: the reply fields on success, a reason on failure. */
export type Ack<T = object> = ({ ok: true } & T) | { ok: false; reason: string };

export type ChatMessage = { id: string; from: string; name: string; text: string; ts: number; scope?: "table" };
export type Result = { ok: true } | { ok: false; reason: string };

// ------------------------------------------------------------------ events
/** Browser -> server. A trailing callback is the acknowledgement. */
export interface ClientToServer {
  join: (p: JoinPayload, ack: (r: { ok: true; init: InitPayload } | { ok: false; reason: string }) => void) => void;
  move: (p: { x: number; y: number; flip: boolean; moving: boolean }) => void;
  profile: (p: { pixels: string[] }) => void; // you switched characters
  drink: (p: { kind: DrinkKind | null }) => void; // you picked up / put down a drink
  emote: (p: { n: number }) => void; // 0..3 for keys 1-4
  afk: (p: { on: boolean }) => void; // you started / stopped auto-play (shows the "AFK / Auto-Spinning" badge to your floor)
  sit: (p: { seatId: string }, ack: (r: Result) => void) => void;
  stand: () => void;
  chat: (p: { text: string }, ack: (r: Result) => void) => void;
  "world:action": (p: { action: WorldAction }, ack?: (r: Result) => void) => void;
  "rumour:post": (p: { text: string }, ack: (r: Result) => void) => void;
  "rumour:like": (p: { id: string }) => void;
  "guestbook:sign": (p: { text: string }, ack: (r: Result) => void) => void;
  "table:lock": (p: { locked: boolean }, ack: (r: Result) => void) => void;
  "outfit:list": (ack: (r: { ok: true; view: OutfitView } | { ok: false; reason: string }) => void) => void;
  "outfit:vote": (p: { id: string }, ack: (r: Result) => void) => void;
  // ---- floors + Cafe Beans
  "floor:go": (p: { floor: Floor }, ack: (r: Result) => void) => void;
  "beans:earn": (p: { amount: number }) => void; // from a drink you made or a gift you gave
  // ---- Floor 2 mini-games (every one answers with an Ack)
  "slots:spin": (p: { bet: number }, ack: (r: Ack<SlotsResult>) => void) => void;
  "plinko:drop": (p: { bet: number; gate: number }, ack: (r: Ack<PlinkoResult>) => void) => void;
  "plinko:batch": (p: { bet: number; gate: number; count: number }, ack: (r: Ack<PlinkoBatchResult>) => void) => void;
  "wheel:spin": (p: { bet: number; count: number }, ack: (r: Ack<WheelResultMsg>) => void) => void;
  "poster:join": (ack: (r: Ack<{ posters: PosterView[] }>) => void) => void;
  "poster:leave": () => void;
  "poster:ticket": (p: { mime: string; size: number; caption: string }, ack: (r: Ack<PosterTicket>) => void) => void;
  "poster:like": (p: { id: string }, ack: (r: Result) => void) => void;
  "poster:comment": (p: { id: string; text: string }, ack: (r: Result) => void) => void;
  "poster:delete": (p: { id: string }, ack: (r: Result) => void) => void;
  "phone:floors": (ack: (r: Ack<{ floors: FloorCount[]; here: Floor }>) => void) => void; // how many guests are on each floor: numbers only, never who
  "phone:warp": (p: { floor?: Floor; room?: boolean }, ack: (r: Result) => void) => void; // jump to a floor (or your own room)
  "pg:join": (ack: (r: Ack<{ feed: PgFeed }>) => void) => void;
  "pg:leave": () => void;
  "pg:post": (p: { img: string; caption: string; kind: PgKind; source: PgSource }, ack: (r: Result) => void) => void;
  "pg:like": (p: { id: string }, ack: (r: Result) => void) => void;
  "pg:comment": (p: { id: string; text: string }, ack: (r: Result) => void) => void;
  "pg:react": (p: { id: string; emoji: string }, ack: (r: Result) => void) => void;
  "pg:report": (p: { id: string; reason: PgReportReason; note?: string }, ack: (r: Result) => void) => void;
  "pg:queue": (ack: (r: Ack<{ items: PgQueueItem[] }>) => void) => void; // admins only (ADMIN_USERS): reported posts and stories with their reasons
  "pg:dismiss": (p: { id: string }, ack: (r: Result) => void) => void; // admins only: clear a post's reports, keep the post
  "pg:delete": (p: { id: string }, ack: (r: Result) => void) => void;
  "bowl:state": (ack: (r: Ack<BowlStateMsg>) => void) => void;
  "bowl:start": (p: { lane: number }, ack: (r: Ack<BowlStateMsg>) => void) => void;
  "bowl:roll": (p: { aim: number; power: number; spin?: number }, ack: (r: Ack<BowlResultMsg>) => void) => void;
  "bowl:leave": (ack: (r: Ack) => void) => void;
  "huff:spin": (p: { machine: HuffMachine; bet: number }, ack: (r: Ack<HuffResultMsg>) => void) => void;
  "lottery:enter": (p: { pick: number }, ack: (r: Ack<LotteryResult>) => void) => void;
  "lottery:hourly": (ack: (r: Ack<{ view: HourlyLotteryView }>) => void) => void;
  "lottery:hourlyBuy": (p: { pick: number }, ack: (r: Ack<{ view: HourlyLotteryView }>) => void) => void;
  "mines:state": (ack: (r: Ack<{ view: MinesView }>) => void) => void; // pick up a round you left running
  "mines:start": (p: { bet: number; mines: number }, ack: (r: Ack<{ view: MinesView }>) => void) => void;
  "mines:reveal": (p: { tile: number }, ack: (r: Ack<{ view: MinesView }>) => void) => void;
  "mines:cashout": (ack: (r: Ack<{ view: MinesView }>) => void) => void;
  "crash:join": (ack: (r: Ack<{ view: CrashView }>) => void) => void;
  "crash:leave": () => void;
  "crash:bet": (p: { amount: number; auto?: number }, ack: (r: Ack) => void) => void;
  "crash:cashout": (ack: (r: Ack<{ mult: number; payout: number }>) => void) => void;
  "roulette:join": (ack: (r: Ack<{ view: RouletteView }>) => void) => void;
  "roulette:leave": () => void;
  "roulette:bet": (p: RouletteBet, ack: (r: Ack) => void) => void;
  "roulette:clear": (ack: (r: Ack) => void) => void;
  "bj:bet": (p: { amount: number }, ack: (r: Ack) => void) => void;
  "bj:hit": (ack: (r: Ack) => void) => void;
  "bj:stand": (ack: (r: Ack) => void) => void;
  "bj:double": (ack: (r: Ack) => void) => void;
  "penguin:state": (ack: (r: Ack<{ view: PenguinView }>) => void) => void;
  "penguin:start": (p: { bet: number; lane: PenguinLane }, ack: (r: Ack<{ view: PenguinView }>) => void) => void;
  "penguin:step": (ack: (r: Ack<{ view: PenguinView }>) => void) => void;
  "penguin:cashout": (ack: (r: Ack<{ view: PenguinView }>) => void) => void;
  "pk:buyin": (p: { amount: number }, ack: (r: Ack) => void) => void;
  "pk:act": (p: { action: "fold" | "check" | "call" | "raise"; amount?: number }, ack: (r: Ack) => void) => void;
  "pk:bot": (p: { add: boolean }, ack: (r: Ack) => void) => void;
  "pl:start": (p: { stake: number; ai: boolean }, ack: (r: Ack) => void) => void;
  "pl:accept": (p: { accept: boolean }, ack: (r: Ack) => void) => void;
  "pl:shot": (p: { angle: number; power: number; cue?: { x: number; y: number }; pocket?: number }, ack: (r: Ack) => void) => void;
  "pl:resign": (ack: (r: Ack) => void) => void;
  "fg:join": (p: { char: number; ladder: boolean }, ack: (r: Ack<{ view: FighterView }>) => void) => void;
  "fg:cancel": (ack: (r: Ack) => void) => void;
  "fg:input": (p: { bits: number }) => void;
  "racer:start": (ack: (r: Ack<RunStart>) => void) => void;
  "racer:finish": (p: { token: number; totalMs: number; bestLapMs: number; position: number }, ack: (r: Ack<RunFinish>) => void) => void;
  "beat:start": (p: { diff?: string }, ack: (r: Ack<RunStart>) => void) => void;
  "beat:finish": (p: { token: number; seq: string }, ack: (r: Ack<RunFinish & { rankLetter: string; score: number; maxCombo: number }>) => void) => void;
  "arcade:board": (ack: (r: Ack<{ view: BoardView }>) => void) => void;
  // ---- Floor 2: the Pixel Sportsbook in the sports lounge
  "sb:join": (p: { sport: Sport }, ack: (r: Ack<{ view: SbView }>) => void) => void; // open the window / switch sport tab
  "sb:leave": (ack: (r: Ack) => void) => void;
  "sb:bet": (p: { legs: SbBetLeg[]; stake: number; mode: "parlay" | "singles" }, ack: (r: Ack<{ tickets: SbTicketView[]; view: SbView }> | { ok: false; reason: string; view?: SbView }) => void) => void;
  "sb:channel": (p: { sport: Sport }, ack: (r: Ack<{ channel: Sport }>) => void) => void; // change the big screen
  // ---- Floor 7: Bean Street Exchange (stocks, ETFs, crypto and options, all in Cafe Beans)
  "ex:join": (ack: (r: Ack<{ view: ExView }>) => void) => void; // open the terminal / the exchange floor: the whole market
  "ex:leave": (ack: (r: Ack) => void) => void;
  "ex:order": (p: { sym: string; side: OrderSide; qty: number }, ack: (r: Ack<{ fill: { sym: string; side: OrderSide; qty: number; price: number; beans: number; pnl?: number }; account: Account; beans: number }>) => void) => void;
  "ex:stop": (p: { sym: string; price: number | null }, ack: (r: Ack<{ account: Account }>) => void) => void;
  "ex:optbuy": (p: { sym: string; call: boolean; k: number; expiry: string; qty: number; max?: number }, ack: (r: Ack<{ lot: OptionLot; cost: number; account: Account; beans: number }>) => void) => void;
  "ex:optsell": (p: { id: string }, ack: (r: Ack<{ payout: number; account: Account; beans: number }>) => void) => void;
  "ex:gazette": (p: { sym: string }, ack: (r: Ack<{ page: GazettePage }>) => void) => void; // the newspaper's page for a ticker: logged catalysts and what is in progress (read-only)
  "ex:tip": (p: { tier: string }, ack: (r: Ack<{ whisper: string; sym: string; fireAt: number; tier: string; price: number; beans: number; mine: TipMine; tip: TipStats; tips: TipPending[] }>) => void) => void; // pay the Leaked Tipster (Cafe Beans) for a "guaranteed" leak
  // ---- Floor 1: the Pixel Mart, lobby toys and room-wide flash events
  "mart:state": (ack: (r: MartAck<{ inv: import("./mart.ts").Inventory; fx: ActiveFx[] }>) => void) => void;
  "mart:buy": (p: { item: MartItem; count?: number }, ack: (r: MartAck<BuyResult>) => void) => void;
  "mart:use": (p: { item: MartItem }, ack: (r: MartAck<MartUse>) => void) => void;
  "bean:grab": (p: { id: number }, ack: (r: MartAck<{ v: number; beans: number }>) => void) => void;
  "flash:trigger": (p: { kind: "rain" | "happy"; venue?: Venue }, ack: (r: Ack) => void) => void;
  "vial:buy": (p: { id: string }, ack: (r: VialAck) => void) => void;
  "vial:clear": (ack: (r: Ack<{ cleared: string[] }>) => void) => void;
  // ---- Yes Frills & Beyond homes and private rooms (every one answers with an ack)
  "home:state": (ack: (r: HomeAck) => void) => void;
  "home:buy": (p: { id: string; count?: number }, ack: (r: HomeAck) => void) => void;
  "home:buyStyle": (p: { kind: "wall" | "floor" | "scenery"; id: string }, ack: (r: HomeAck) => void) => void;
  "home:buyWing": (ack: (r: HomeAck) => void) => void;
  "home:buyPet": (p: { id: string }, ack: (r: HomeAck) => void) => void;
  "home:companion": (p: { id: string | null }, ack: (r: HomeAck) => void) => void;
  "home:box": (ack: (r: BoxAck) => void) => void;
  "home:buySnack": (p: { id: string; count?: number }, ack: (r: HomeAck) => void) => void;
  "home:feed": (p: { pet: string; snack: string }, ack: (r: FeedAck) => void) => void;
  "home:pet": (p: { id: string; out: boolean }, ack: (r: HomeAck) => void) => void;
  "home:expand": (p: { cx: number; cy: number }, ack: (r: HomeAck) => void) => void;
  "home:style": (p: { wall?: string; floor?: string; scenery?: string }, ack: (r: HomeAck) => void) => void;
  "home:place": (p: { id: string; x: number; y: number; fx?: boolean; fy?: boolean; wr?: number }, ack: (r: HomeAck) => void) => void;
  "home:move": (p: { uid: string; x: number; y: number; fx?: boolean; fy?: boolean; wr?: number }, ack: (r: HomeAck) => void) => void;
  "home:stow": (p: { uid: string }, ack: (r: HomeAck) => void) => void;
  "home:use": (p: { uid: string }, ack: (r: UseAck) => void) => void;
  "room:enter": (p: { owner?: string }, ack: (r: Result) => void) => void;
  "room:leave": (ack: (r: Result) => void) => void;
  "room:invite": (p: { to: string }, ack: (r: Result) => void) => void;
  "room:kick": (p: { id: string }, ack: (r: Result) => void) => void;
  "room:close": (ack: (r: Result) => void) => void;
  "room:who": (ack: (r: { ok: true; players: { id: string; name: string; here: boolean }[] }) => void) => void;
  // ---- Floor 4 party games (every one answers with an Ack)
  "pty:cfg": (p: { stake?: number; bots?: number | "auto" }, ack: (r: Ack) => void) => void;
  "pty:start": (ack: (r: Ack) => void) => void;
  "pty:again": (ack: (r: Ack) => void) => void;
  "pty:act": (p: unknown, ack: (r: Ack) => void) => void;
  "pty:canvas": (ack: (r: Ack<{ ops: DrawOp[] }>) => void) => void;
  // ---- Floor 3 rooftop (every one answers with an Ack)
  "roast:start": (ack: (r: Ack<RoastStart>) => void) => void;
  "roast:pull": (ack: (r: Ack<RoastResult>) => void) => void;
  "stars:join": (ack: (r: Ack<StarsView>) => void) => void;
  "stars:leave": () => void;
  "stars:wish": (p: { text: string }, ack: (r: Ack<StarsView>) => void) => void;
  "polaroid:take": (ack: (r: Ack<{ photo: PolaroidView }>) => void) => void;
  "polaroid:wall": (ack: (r: Ack<{ photos: PolaroidView[] }>) => void) => void;
  // ---- Floor 8 boxing club (the corner and state calls answer with an Ack; input is fire-and-forget)
  "box:state": (ack: (r: Ack<{ view: BoxView; you: 0 | 1 | null }>) => void) => void;
  "box:corner": (p: { side: 0 | 1; bot?: "rookie" | "pro" | "champ" }, ack: (r: Ack<{ side: 0 | 1; view: BoxView }>) => void) => void;
  "box:leave": (ack: (r: Ack) => void) => void;
  "box:input": (p: { bits: number }) => void;
  // ---- Pixel Games (the Pocket Phone's Vault Circuit tournament; every one answers with an Ack except the fire-and-forget button press)
  "pgm:open": (ack: (r: Ack<{ view: PgmView }>) => void) => void;
  "pgm:close": () => void;
  "pgm:join": (ack: (r: Ack<{ view: PgmView }>) => void) => void;
  "pgm:leave": (ack: (r: Ack) => void) => void;
  "pgm:act": (p: { a: string }) => void;
  "pgm:skip": (ack: (r: Ack) => void) => void;
  "pgm:return": (ack: (r: Ack) => void) => void;
}

/** The Poster Wall requests (the file bytes themselves go over HTTP, see server/app.ts). */
export const POSTER_EVENTS = ["poster:join", "poster:leave", "poster:ticket", "poster:like", "poster:comment", "poster:delete"] as const;
export type PosterEvent = (typeof POSTER_EVENTS)[number];
/** Pixelgram (the Pocket Phone's anonymous photo app) requests. */
/** The Pocket Phone's Floor Map: anonymous headcounts, and a fast warp (the elevator's own checks, minus the walk). */
export const PHONE_EVENTS = ["phone:floors", "phone:warp"] as const;
export type PhoneEvent = (typeof PHONE_EVENTS)[number];
export type FloorCount = { floor: Floor; count: number };
export const PG_EVENTS = ["pg:join", "pg:leave", "pg:post", "pg:like", "pg:comment", "pg:react", "pg:report", "pg:delete", "pg:queue", "pg:dismiss"] as const;
export type PgEvent = (typeof PG_EVENTS)[number];

/** The rooftop requests the server routes to the Rooftop class (see server/rooftop.ts). */
export const ROOFTOP_EVENTS = ["roast:start", "roast:pull", "stars:join", "stars:leave", "stars:wish", "polaroid:take", "polaroid:wall"] as const;
export type RooftopEvent = (typeof ROOFTOP_EVENTS)[number];

/** The Pixel Games requests the server routes to the PixelGames class (see server/pixelgames.ts). */
export const PGM_EVENTS = ["pgm:open", "pgm:close", "pgm:join", "pgm:leave", "pgm:act", "pgm:skip", "pgm:return"] as const;
export type PgmEvent = (typeof PGM_EVENTS)[number];

/** The boxing club requests the server routes to the Boxing class (see server/boxing.ts). */
export const BOX_EVENTS = ["box:state", "box:corner", "box:leave", "box:input"] as const;
export type BoxEvent = (typeof BOX_EVENTS)[number];

// ------------------------------------------------------------------ Yes Frills & Beyond homes and private rooms
/** What you own, the paid wall / floor styles you unlocked, and your room's layout. (Your device id is never in here.) */
export type HomeView = { owned: Record<string, number>; styles: string[]; wall: string; floor: string; scenery: string; wings: Wing[]; credits: number; placed: Placed[]; pets: string[]; petsOut: string[]; companion: string | null; petXp: Record<string, number>; snacks: Record<string, number> };
/** A private room as the people inside see it. `owner` is the owner's socket id (public); `invited` is shown to the owner only. */
export type RoomView = { owner: string; ownerName: string; mine: boolean; wall: string; floor: string; scenery: string; wings: Wing[]; placed: Placed[]; pets: string[]; /** how far each pet out has evolved */ petStages?: Record<string, 1 | 2 | 3>; guests: { id: string; name: string }[]; invited: { id: string; name: string }[] };
export type HomeAck = { ok: true; home: HomeView; /** the Secret Pet just joined your collection */ unlocked?: boolean } | { ok: false; reason: string };
/** One of your pets earned XP. `source` says why: a winning arcade round, hanging out together, or a snack. */
export type PetXpMsg = { pet: string; xp: number; gain: number; level: number; stage: 1 | 2 | 3; evolved: boolean; source: "arcade" | "hangout" | "snack" };
export type FeedAck = { ok: true; home: HomeView; xp: PetXpMsg } | { ok: false; reason: string };
/** The answer to opening a Mystery Box: what dropped, and what a duplicate turned into. */
export type BoxAck = { ok: true; home: HomeView; prize: BoxPrize; duplicate: boolean; refund: number; unlocked: boolean; beans: number } | { ok: false; reason: string };
export type UseAck =
  | { ok: true; act: "cycle"; st: number } | { ok: true; act: "shoot"; make: boolean; streak: number }
  | { ok: true; act: "drink"; drink: "espresso" | "matcha" | "macchiato" | "cocoa"; label: string }
  | { ok: true; act: "play"; score: number } | { ok: true; act: "safe"; items: number; value: number } | { ok: true; act: "feed" }
  | { ok: false; reason: string };

/** The home / private room requests the server routes to the Room (see server/home.ts and Room.homeEvent / roomEnter). */
export const HOME_EVENTS = ["home:state", "home:buy", "home:buyStyle", "home:buyWing", "home:buyPet", "home:companion", "home:box", "home:buySnack", "home:feed", "home:pet", "home:expand", "home:style", "home:place", "home:move", "home:stow", "home:use"] as const;
export type HomeEvent = (typeof HOME_EVENTS)[number];
export const ROOM_EVENTS = ["room:enter", "room:leave", "room:invite", "room:kick", "room:close", "room:who"] as const;
export type RoomEvent = (typeof ROOM_EVENTS)[number];

/** The answer to buying a vial from Dr. Sketchy. */
export type VialAck =
  | { ok: true; vial: Exclude<VialId, "adrenaline">; fx: VialFx[]; beans: number; swing?: { won: boolean; delta: number } }
  | { ok: true; vial: "adrenaline"; outcome: "double"; fx: VialFx[]; beans: number }
  | { ok: true; vial: "adrenaline"; outcome: "bad"; lost: number; fx: VialFx[]; beans: number }
  | { ok: false; reason: string };

/** The Pixel Mart / flash-event requests the server routes to the Room (see server/mart.ts and server/flash.ts). */
export const MART_EVENTS = ["mart:state", "mart:buy", "mart:use", "bean:grab", "flash:trigger", "vial:buy", "vial:clear"] as const;
export type MartEvent = (typeof MART_EVENTS)[number];

/** The Bean Street Exchange requests the server routes to the Exchange class (see server/exchange.ts). */
export const EXCHANGE_EVENTS = ["ex:join", "ex:leave", "ex:order", "ex:stop", "ex:optbuy", "ex:optsell", "ex:tip", "ex:gazette", "ex:npc"] as const;
export type ExchangeEvent = (typeof EXCHANGE_EVENTS)[number];

/** The party-table requests the server routes to the Party class (see server/party.ts). */
export const PARTY_EVENTS = ["pty:cfg", "pty:start", "pty:again", "pty:act", "pty:canvas"] as const;
export type PartyEvent = (typeof PARTY_EVENTS)[number];

/** The arcade requests the server routes to the Arcade class (see server/arcade.ts). */
export const ARCADE_EVENTS = [
  "slots:spin", "plinko:drop", "plinko:batch", "wheel:spin", "huff:spin", "lottery:enter", "lottery:hourly", "lottery:hourlyBuy", "mines:state", "mines:start", "mines:reveal", "mines:cashout", "crash:join", "crash:leave", "crash:bet", "crash:cashout",
  "roulette:join", "roulette:leave", "roulette:bet", "roulette:clear", "bj:bet", "bj:hit", "bj:stand", "bj:double",
  "penguin:state", "penguin:start", "penguin:step", "penguin:cashout", "pk:buyin", "pk:act", "pk:bot",
  "pl:start", "pl:accept", "pl:shot", "pl:resign", "fg:join", "fg:cancel", "fg:input",
  "racer:start", "racer:finish", "beat:start", "beat:finish", "arcade:board",
  "sb:join", "sb:leave", "sb:bet", "sb:channel",
  "bowl:state", "bowl:start", "bowl:roll", "bowl:leave",
] as const;
export type ArcadeEvent = (typeof ARCADE_EVENTS)[number];

/** Server -> browser. */
export interface ServerToClient {
  "player:joined": (p: PlayerState) => void;
  "player:left": (p: { id: string }) => void;
  "player:profile": (p: { id: string; pixels: string[] }) => void;
  "player:drink": (p: { id: string; kind: DrinkKind | null }) => void;
  "player:afk": (p: { id: string; on: boolean }) => void;
  "player:pet": (p: { id: string; pet: string | null; stage?: 1 | 2 | 3 }) => void;
  "pet:xp": (p: PetXpMsg) => void; // one of YOUR pets gained XP (and maybe evolved)
  moves: (p: MoveUpdate[]) => void; // batched, volatile (may be dropped; the next one fixes it)
  emote: (p: { id: string; n: number }) => void;
  seats: (p: SeatSnapshot) => void; // full seat snapshot after any change
  chat: (p: ChatMessage) => void; // only sent to players near the sender, or (scope "table") to the sender's private table
  system: (p: { text: string }) => void; // "X switched the jukebox to ..."
  world: (p: WorldState) => void; // full shared state after any change
  rumours: (p: RumourView[]) => void; // personalised per player
  guestbook: (p: GuestbookView) => void; // personalised per player
  online: (p: { count: number }) => void;
  "table:info": (p: TableInfo | null) => void; // your own private table, sent when it changes
  locks: (p: string[]) => void; // which private tables are locked (for the padlock on the table)
  crowns: (p: string[]) => void; // who wears the #1 outfit crown right now (socket ids)
  "floor:state": (p: FloorState) => void; // you changed floor
  wallet: (p: WalletMsg) => void; // your Cafe Beans balance changed
  "crash:state": (p: CrashView | null) => void; // only while you watch the To the Moon terminal
  "roulette:state": (p: RouletteView | null) => void; // only while you sit or watch at the roulette table
  "bj:state": (p: BlackjackView | null) => void; // only while you sit at the blackjack table
  "pk:state": (p: PokerView | null) => void; // only while you sit at the poker table
  "pl:state": (p: PoolView | null) => void; // only while you sit at the pool table
  "fg:state": (p: FighterView | null) => void; // only while you play Pixel Fighter II
  "pgm:state": (p: PgmView) => void; // Pixel Games: the lobby / round / standings as YOU see them (only while the app is open or you are a runner)
  "box:state": (p: BoxView) => void; // Floor 8: the ring (who is in it, the bout, hits and knockdowns), for everyone on the floor
  "sb:state": (p: SbView) => void; // only while the Sportsbook window is open
  "sb:screen": (p: SbScreen) => void; // the sports lounge's big screen (everyone on Floor 2)
  "sb:settled": (p: SbTicketView) => void; // one of your tickets was just settled
  "stars:wishes": (p: { wishes: StarWishView[]; fresh: string | null }) => void; // only while you are at the telescope; `fresh` = id of a wish that just arrived
  "room:state": (p: RoomView) => void; // a private room you are in: its layout and who is there
  "room:item": (p: { uid: string; st: number }) => void; // a TV, lamp or light in your room changed
  "room:fx": (p: { uid: string; by: string } & Record<string, unknown>) => void; // a hoop shot, fish feeding, arcade game or fridge drink
  "room:invited": (p: { from: string; name: string; ms: number }) => void; // someone invited you to their private room
  "room:ended": (p: { reason: string }) => void; // you were sent out of a private room
  "mart:inv": (p: import("./mart.ts").Inventory) => void; // your backpack changed
  "vial:fx": (p: { fx: VialFx[] }) => void; // your vial effects changed (private to you)
  "vial:end": (p: { k: VialFxKind }) => void; // one wore off or was cleared
  "posters": (p: PosterView[]) => void; // the Poster Wall as you see it (only while you are looking at it)
  "posters:latest": (p: PosterLatest[]) => void; // the newest few, for the poster display in the cafe
  "pg:feed": (p: PgFeed) => void; // Pixelgram as you see it (only while the app is open)
  "pg:newest": (p: number) => void; // a new post or story went up (everyone: drives the phone's badge)
  "bowl:lanes": (p: LaneView[]) => void; // the bowling alley: how all six lanes stand (everyone on Floor 2)
  "bowl:callout": (p: BowlCallout) => void; // a strike, a spare or a finished game
  "player:fx": (p: { id: string; fx: ActiveFx[] }) => void; // someone's snack effects changed
  toy: (p: ToyEvent) => void; // a confetti cannon, airhorn or snowball went off nearby
  "flash:rain": (p: RainEvent) => void; // Golden Bean Rain: countdown, go, end
  "beans:taken": (p: { id: number; by: string; v: number }) => void; // a golden bean was grabbed (by a player's socket id, or "npc:<id>")
  "flash:happy": (p: { venue: Venue; ms: number } | null) => void; // Happy Hour started / ended
  "flash:king": (p: KingMsg) => void; // the King of the Cafe crown changed hands
  "pty:state": (p: PartyView | null) => void; // only while you sit at a party table
  "pty:draw": (p: PartyDraw) => void; // new Pixel Sketch strokes (everyone at the table except the drawer)
  "ex:tick": (p: ExTick) => void; // every in-game minute (a real second) while you are on Floor 7 or have the terminal open
  "ex:news": (p: NewsItem) => void; // a Bean Street Wire headline (sent to everyone, on every floor)
  "ex:npcs": (p: NpcSnap[]) => void; // trader NPCs whose books just changed (a trade, a mood flag): sent to everyone
  "ex:alert": (p: ExAlert) => void; // a bell, a circuit breaker or a rug pull (bell and alarm sounds, jumbotron flashes)
  "ex:note": (p: ExNote) => void; // private: one of your stops, margin calls or options just settled
  "polaroid:new": (p: PolaroidView) => void; // a photo was just pinned (sent to everyone on Floor 3)
}
