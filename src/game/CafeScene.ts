import * as Phaser from "phaser";
import { GRID } from "@/lib/editor";
import { buildTextures } from "./art";
import { buildSpriteTextures } from "./sprites";
import { PLAYER_ID, SPAWN, TILE, WORLD_H, WORLD_W, WALL_H } from "./constants";
import {
  BOARD, COFFEE_TABLE, POSTER_WALL, COUNTER, COUNTER_ZONE, GAME_NPC, GAME_SEAT_PREFIX, GAME_TABLE,
  GUESTBOOK_SPOT, JUKEBOX_SPOT, OUTFIT_STAND, PRIVATE_TABLES, SOFAS, TABLES, buildSeats, gameBoardPos, privateTableOf, type Seat,
} from "./layout";
import { SeatState, mergeRemoteSeats, sitPose } from "./seats";
import { RemotePlayer } from "./remotePlayers";
import type { NetClient } from "@/net/client";
import { MOVE_HZ, type FloorState, type PlayerState } from "@/shared/protocol";
import { unescapeHtml } from "@/shared/text";
import { NavGrid, type Rect } from "./pathing";
import { Bubbles } from "./bubbles";
import { HeldCup, type DrinkKind } from "./heldCup";
import { NPC_SPECS, Npc, type NpcWorld } from "./npcs";
import { buildPropTextures, JUKEBOX } from "./props";
import { buildArcadeTextures } from "./arcadeArt";
import { buildBowlingTextures } from "./bowlingArt";
import { buildArcadeFloor } from "./arcadeFloor";
import { buildRooftopTextures } from "./rooftopArt";
import { buildRooftopFloor } from "./rooftopFloor";
import { buildAlleyTextures, buildMartTextures } from "./martArt";
import { buildExchangeTextures } from "./exchangeArt";
import { ExchangeFloor } from "./exchangeFloor";
import { perfStore } from "@/lib/perf";
import { setFpsLimit } from "./fpsLimit";
import { exchangeCrew } from "./exchangeCrowd";
import { FLOOR7_WAYPOINTS, openSpots, traderCrew, traderFloor } from "./traderCrew";
import { exchangeFeed } from "@/net/exchangeFeed";
import { MOOD_COLOR, MOOD_ICON, TRADER_BY_NPC, TRADERS, assess } from "@/shared/traderNpcs";
import { DESKS, DESK_RANGE, GAZETTE, floor7Solids, type Desk } from "./exchangeLayout";
import { CLERK_HOME, ALLEY_CURTAIN, ALLEY_WALLS, VENDOR_SPOT, VENDOR_TABLE, MART_FIXTURES, STORE_EXIT, STORE_FRONT, STORE_PLANTS, STORE_PROPS, STORE_SIGN, STORE_SIGNS, STORE_TVS, floor5Solids, plantBox, type MartFixture } from "./martLayout";
import { RoomWorld } from "./roomWorld";
import { buildDecorTextures, drawScreen } from "./roomArt";
import type { HomeStore } from "@/net/home";
import { DOOR } from "@/shared/decor";
import { MOVE as VIAL_MOVE } from "@/shared/vials";
import { PetCompanion } from "./petCompanion";
import { PosterDisplay, buildPosterTextures } from "./posterDisplay";
import { stageOf } from "@/shared/pets";
import { FxLayer } from "./fxTrails";
import type { LiveStore } from "@/net/live";
import { TOY_REACH, type Aisle } from "@/shared/mart";
import { buildPartyTextures } from "./partyArt";
import { buildPartyFloor } from "./partyFloor";
import { buildBoxingFloor, setBoardText } from "./boxingFloor";
import { BOXING_REACH, CORNERS, RING as BOXING_RING } from "./boxingLayout";
import { DJ_BOOTH, PARTY_TABLES, isLoungeSeat } from "./partyLayout";
import { PARTY_INFO, partySeatInfo, type PartyKind } from "@/shared/party/common";
import { FIREPIT, PHOTO_STAND, POLAROID_WALL, TELESCOPE, isFireSeat, type RooftopGame } from "./rooftopLayout";
import { SPORT_LABEL } from "@/shared/sports";
import { sportsFeed } from "./sportsFeed";
import { ARCADE_H, BIG_SCREEN, MACHINES, ROULETTE_WATCH, SCREEN_SPOT, TABLE_GAME, TABLE_NAME, arcadeSeatInfo, arcadeSolids, arcadeWalls, isRigSeat, type ArcadeGame, type Machine } from "./arcadeLayout";
import { FLOOR2_X, FLOOR3_X, FLOOR4_X, FLOOR5_X, FLOOR6_X, FLOOR7_X, FLOOR8_X, STAIRS, WORLD_TOTAL_H, WORLD_TOTAL_W, floorBounds, type Floor } from "@/shared/floors";
import { buildCasinoTextures } from "./casinoArt";
import { ARCADE_CROWD, CAFE_REGULARS, CREW, MART_CREW, PARTY_CROWD, STORE_CREW, ROOFTOP_CROWD, TALK_GROUPS } from "./crowd";
import type { CrowdMood } from "./npcs";
import { WeatherLayer } from "./weather";
import { Cat } from "./cat";
import { reactionFor } from "./gifts";
import { chooseMove, newTable, type TttState } from "./tictactoe";
import type { WorldAction, WorldState, WorldStore } from "./worldState";
import { BARISTA_REACTION, GIFT_BEANS, beansFor, drinkName, type Rating } from "@/lib/drinks";
import type { Mood } from "@/lib/moods";
import type { SfxName } from "@/lib/sfx";

/** How the scene talks to the React UI. Everything is optional-safe on the React side. */
export type CafeCallbacks = {
  onOpenBoard: () => void;
  /** E at the Poster Wall next to the rumour board. */
  onOpenPosters: () => void;
  onOpenOrder: () => void;
  onOpenJukebox: () => void;
  onOpenGuestbook: () => void;
  onOpenGame: () => void;
  onOpenOutfits: () => void;
  onOpenArcade: (game: ArcadeGame, arg?: string) => void;
  /** The elevator's floor picker (pick a floor, then the page calls `travel`). */
  onOpenFloors: () => void;
  /** A Floor 3 window: roast a marshmallow, stargaze, take a Polaroid or look at the Polaroid Wall. */
  onOpenRooftop: (game: RooftopGame) => void;
  /** E at Dr. Sketchy in the secret back room: open his vial shop. */
  onOpenVials: () => void;
  /** E at a trading desk on Floor 7: open the Trading Terminal. */
  onOpenExchange: () => void;
  /** You talked to one of the twelve live-trading NPCs (E or a click): open their portfolio card. */
  onTalkTrader: (traderId: string, npcId: string) => void;
  /** E at the Leaked Tipster in the hallway outside the exchange office: open his (very sketchy) shop. */
  onOpenTipster: () => void;
  /** E at a corner of the Floor 8 boxing ring (0 = red, 1 = blue): step in to fight. */
  onBoxCorner: (side: 0 | 1) => void;
  /** E at the newsstand in the Floor 7 lobby: open The Bean Street Gazette, Ticker Ledger. */
  onOpenGazette: () => void;
  /** E at the Pixel Mart (the aisle you stand at picks the tab): open the store window. */
  onOpenMart: (aisle: Aisle) => void;
  /** Sit at a Floor 4 party table (or press E there): open that table's lobby / game window. */
  onOpenParty: (kind: PartyKind) => void;
  /** E at the lounge's big screen: put the next sport on (shared through the server). */
  onChannel: () => void;
  onSfx: (name: SfxName) => void;
  onBeans: (amount: number, drinkMade: boolean) => void;
};

const MOOD_GLOW: Record<Mood, number> = { dusk: 0xf2a93b, rain: 0x7fa8e8, bossa: 0xa8e07f };

const SPEED = 130; // pixels per second
const SEAT_RANGE = 34;
const NPC_RANGE = 56;
const BOARD_RANGE = 46;
const JUKEBOX_RANGE = 40;
const GUESTBOOK_RANGE = 54;
const OUTFIT_RANGE = 46;
const CAT_RANGE = 40;
const MACHINE_RANGE = 40;
const STAIRS_RANGE = 46;
/** Score bonus (lower wins) so the elevator and the doors always beat an NPC who happens to stand next to them. */
const EXIT_BONUS = 40;
const MART_RANGE = 40;
const ROOF_RANGE = 44; // telescope / photo stand / Polaroid Wall prompts
const CUP_MS = 60_000;
/** The camera may scroll this far above a floor's back wall, so the HUD's top bar sits over a dark "ceiling" band
 *  instead of covering what hangs on the wall (the sports lounge's big screen and its sign, the cabinet marquees). */
export const CAM_TOP = 64;
/** CSS pixels the HUD keeps over the left edge (profile column) and the bottom edge (chat + hint bars): the camera may scroll this far past a floor so nothing at its edge hides behind them. */
export const HUD_LEFT_PX = 256;
export const HUD_BOTTOM_PX = 150;
/** Inside My Room the room-controls panel sits on the right: the camera may scroll that far past the arena so the room isn't choked by it. */
export const HUD_RIGHT_ROOM_PX = 300;
/** How far above the player the camera centres (world px). */
export const CAM_LOOK_UP = 64;

const PLANTS: [number, number][] = [
  [62, 740], [962, 740], [962, 150], [456, 168], [452, 726], [580, 726], [662, 372],
];

const EMOTES = ["emote_wave", "emote_coffee", "emote_heart", "emote_note"]; // keys 1-4

type Target =
  | { kind: "seat"; seat: Seat }
  | { kind: "npc"; npc: Npc }
  | { kind: "counter" }
  | { kind: "board" }
  | { kind: "posters" }
  | { kind: "jukebox" }
  | { kind: "guestbook" }
  | { kind: "outfits" }
  | { kind: "cat" }
  | { kind: "elevator" }
  | { kind: "machine"; machine: Machine }
  | { kind: "watch" }
  | { kind: "screen" }
  | { kind: "stars" }
  | { kind: "photo" }
  | { kind: "wall" }
  | { kind: "mart"; fixture: MartFixture }
  | { kind: "storedoor" }
  | { kind: "vendor" }
  | { kind: "desk"; desk: Desk }
  | { kind: "gazette" }
  | { kind: "storeexit" }
  | { kind: "corner"; side: 0 | 1 }
  | { kind: "roomdoor" }
  | { kind: "roomitem"; item: { uid: string; x: number; y: number; label: string } };

export class CafeScene extends Phaser.Scene {
  private hitbox!: Phaser.Physics.Arcade.Image;
  private avatar!: Phaser.GameObjects.Image;
  private label!: Phaser.GameObjects.Text;
  private shadow!: Phaser.GameObjects.Image;
  private prompt!: Phaser.GameObjects.Text;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private glows: Phaser.GameObjects.Image[] = [];

  private solidRects: Rect[] = [];
  private nav!: NavGrid;
  private seats = new SeatState(); // who sits where (sync-ready, see seats.ts)
  private seatList: Seat[] = buildSeats();
  private seatMap = new Map(this.seatList.map((s) => [s.id, s]));
  private bubbles!: Bubbles;
  private npcs: Npc[] = [];
  private barista!: Npc;

  private art = { minY: 8, maxY: 31 }; // first/last painted rows of the player's art
  private seated: Seat | null = null;
  private inputEnabled = true;
  private playerCup!: HeldCup;
  private cupUntil = 0;
  private lastEmoteAt = 0;
  private giftCount = 0;
  private world!: WorldStore;
  private weather!: WeatherLayer;
  private cat!: Cat;
  private badge!: Phaser.GameObjects.Image;
  private crown!: Phaser.GameObjects.Image;
  private selfCrowned = false;
  private afkTag!: Phaser.GameObjects.Text;
  private kingTag!: Phaser.GameObjects.Text;
  private kingCrown!: Phaser.GameObjects.Image;
  private live: LiveStore | null = null;
  private livePos: ((x: number, y: number, flip: boolean) => void) | null = null;
  private fxLayer!: FxLayer;
  private beanSprites = new Map<number, Phaser.GameObjects.Image>();
  private dyingBeans = new Set<number>();
  private grabbing = new Set<number>();
  private liveVer = -1;
  private prevFx = new Map<string, Set<string>>();
  private rainTimer: Phaser.Time.TimerEvent | null = null;
  private home: HomeStore | null = null;
  private roomWorld: RoomWorld | null = null;
  private padlocks = new Map<string, Phaser.GameObjects.Image>(); // private table id -> padlock
  private jukeGlow!: Phaser.GameObjects.Image;
  private jukeMood: Mood | null = null;
  private tttTex!: Phaser.Textures.CanvasTexture;
  private aiPending = false;
  private lastWinner: TttState["winner"] = null;
  private unsubWorld: (() => void) | null = null;
  // ---- multiplayer (all null/empty when playing solo)
  private net: NetClient | null = null;
  /** Your companion pet: it walks around every floor with you (see petCompanion.ts). */
  private companion: PetCompanion | null = null;
  private offReact: (() => void) | null = null;
  private selfOcc = PLAYER_ID; // our id in seat + table state
  private remotes = new Map<string, RemotePlayer>();
  private offNet: (() => void)[] = [];
  private lastSent = { x: -1, y: -1, flip: false, moving: false, t: 0 };
  private sitPending = false;
  private floor: Floor = 1;
  private exchangeFloor: ExchangeFloor | null = null;
  private floorBusy = false;
  private shuttingDown = false;
  // Key presses are captured from keydown *events* (not polled), so a very quick tap that
  // goes down and up inside one frame is never lost.
  private pressed = { interact: false, gift: false, emotes: [false, false, false, false], move: false };

  constructor() {
    super("Cafe");
  }

  create() {
    buildTextures(this);
    buildSpriteTextures(this);
    buildPropTextures(this);
    buildArcadeTextures(this);
    buildBowlingTextures(this);
    buildPosterTextures(this);
    buildCasinoTextures(this);
    buildRooftopTextures(this);
    buildPartyTextures(this);
    buildMartTextures(this);
    buildExchangeTextures(this);
    buildAlleyTextures(this);
    buildDecorTextures(this);
    this.home = (this.registry.get("home") as HomeStore | undefined) ?? null;
    this.live = (this.registry.get("live") as LiveStore | undefined) ?? null;
    this.livePos = (this.registry.get("livePos") as typeof this.livePos | undefined) ?? null;
    this.world = this.registry.get("world") as WorldStore;
    this.net = (this.registry.get("net") as NetClient | null | undefined) ?? null;
    if (this.net) this.selfOcc = this.net.occupant;
    this.physics.world.setBounds(0, 0, WORLD_TOTAL_W, WORLD_TOTAL_H); // all three floors live side by side (Floor 2 is the tallest)
    this.add.image(0, 0, "bg").setOrigin(0).setDepth(0);
    this.add.image(BOARD.x, BOARD.y, "board").setOrigin(0).setDepth(2);

    this.bubbles = new Bubbles(this);
    this.createPlayer();
    this.buildWorld();
    this.nav = new NavGrid(WORLD_W, WORLD_H, this.solidRects);
    this.createNpcs();
    this.playerCup = new HeldCup(this);
    this.badge = this.add.image(0, 0, "cup_espresso").setVisible(false);
    this.crown = this.add.image(0, 0, "crown").setVisible(false);
    this.fxLayer = new FxLayer(this);
    this.kingTag = this.add
      .text(0, 0, "KING OF THE CAFE", { fontFamily: "VT323, monospace", fontSize: "14px", color: "#fff6d0", stroke: "#8a5a10", strokeThickness: 3 })
      .setOrigin(0.5, 1).setResolution(3).setVisible(false);
    this.kingCrown = this.add.image(0, 0, "king_crown").setOrigin(0.5, 1).setVisible(false);
    this.afkTag = this.add
      .text(0, 0, "AFK · AUTO-SPINNING", { fontFamily: "VT323, monospace", fontSize: "13px", color: "#1f140d", backgroundColor: "#f2c36b", padding: { x: 4, y: 0 } })
      .setOrigin(0.5, 1).setResolution(3).setVisible(false);
    this.cat = new Cat(this, this.nav, this.bubbles);
    this.weather = new WeatherLayer(this, WORLD_W, WORLD_H);
    this.startJukeboxNotes();

    this.add.image(0, 0, "vignette").setOrigin(0).setDepth(100000);

    this.prompt = this.add
      .text(0, 0, "", {
        fontFamily: "VT323, monospace",
        fontSize: "16px",
        color: "#fff6e0",
        backgroundColor: "#1f140dd9",
        align: "center",
        padding: { x: 6, y: 2 },
      })
      .setOrigin(0.5, 0)
      .setResolution(3)
      .setDepth(90002)
      .setVisible(false);

    const cam = this.cameras.main;
    this.fitCameraZoom(); // (the canvas is drawn at this fraction of its size on weaker devices: the zoom keeps the view the same)
    this.applyPerf();
    const offPerf = perfStore.subscribe(() => this.applyPerf());
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, offPerf);
    // browser zoom-out / window resize makes the canvas bigger: keep the view inside the player's own floor
    const onResize = () => { if (!this.viewLocked) this.fitCameraZoom(); };
    this.scale.on(Phaser.Scale.Events.RESIZE, onResize);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off(Phaser.Scale.Events.RESIZE, onResize));
    this.fitCameraZoom(); // also sets the camera bounds (Floor 1 here; changeFloor() moves them to the floor you travel to)
    // the ceiling band above each floor (what the camera shows behind the HUD's top bar)
    for (const [x0, col] of [[0, 0x140d08], [FLOOR2_X, 0x0a0716], [FLOOR3_X, 0x0b1020], [FLOOR4_X, 0x120a22], [FLOOR5_X, 0x1a1a14], [FLOOR6_X, 0x0b0814], [FLOOR7_X, 0x06081a], [FLOOR8_X, 0x0c0612]] as const) this.add.rectangle(x0, -CAM_TOP, WORLD_W, CAM_TOP, col).setOrigin(0).setDepth(0);
    cam.startFollow(this.hitbox, true, 0.12, 0.12);
    cam.setFollowOffset(0, CAM_LOOK_UP); // frame a little above you: wall-mounted things (the lounge screen) clear the top bar
    cam.roundPixels = true;

    this.keys = this.input.keyboard!.addKeys(
      "W,A,S,D,UP,DOWN,LEFT,RIGHT,E,SPACE,ONE,TWO,THREE,FOUR",
    ) as Record<string, Phaser.Input.Keyboard.Key>;

    this.input.keyboard!.on("keydown", this.onKeyDown, this);
    this.registry.events.on("changedata-pixels", this.onPixels, this);

    // Shared state (jukebox mood, weather, table game) comes from the WorldStore.
    this.unsubWorld = this.world.subscribe((state, action) => this.onWorld(state, action));
    if (this.net) {
      this.goOnline(this.net);
    } else {
      this.world.dispatch({ type: "ttt", action: { type: "leave", by: PLAYER_ID } }); // clean slate if we re-enter
      this.world.dispatch({ type: "ttt", action: { type: "join", side: "O", by: GAME_NPC } }); // Theo takes the O seat
    }
    this.lastWinner = this.world.getState().table.winner; // don't "react" to a game that ended before we arrived
    this.onWorld(this.world.getState(), null);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.shuttingDown = true;
      this.offNet.forEach((f) => f());
      this.offNet = [];
      this.remotes.forEach((r) => r.destroy());
      this.remotes.clear();
      if (this.net) this.world.setRemote(null);
      this.unsubWorld?.();
      this.unsubWorld = null;
      this.registry.events.off("changedata-pixels", this.onPixels, this);
      this.input.keyboard?.off("keydown", this.onKeyDown, this);
    });

    this.tweens.add({
      targets: this.glows,
      alpha: { from: 0.2, to: 0.28 },
      duration: 2400,
      yoyo: true,
      repeat: -1,
      ease: "Sine.easeInOut",
    });
  }

  private onKeyDown(e: KeyboardEvent) {
    if (e.repeat) return;
    switch (e.code) {
      case "KeyE": case "Space": this.pressed.interact = true; break;
      case "KeyG": this.pressed.gift = true; break;
      case "Digit1": case "Numpad1": this.pressed.emotes[0] = true; break;
      case "Digit2": case "Numpad2": this.pressed.emotes[1] = true; break;
      case "Digit3": case "Numpad3": this.pressed.emotes[2] = true; break;
      case "Digit4": case "Numpad4": this.pressed.emotes[3] = true; break;
      case "KeyW": case "KeyA": case "KeyS": case "KeyD":
      case "ArrowUp": case "ArrowDown": case "ArrowLeft": case "ArrowRight":
        this.pressed.move = true; break;
    }
  }

  private takePresses() {
    const p = this.pressed;
    const out = { interact: p.interact, gift: p.gift, emotes: [...p.emotes], move: p.move };
    p.interact = false; p.gift = false; p.move = false; p.emotes = [false, false, false, false];
    return out;
  }

  // ---------------------------------------------------------------- world

  private solid(x: number, y: number, w: number, h: number, nav = true) {
    if (nav) this.solidRects.push({ x, y, w, h }); // Floor 2 furniture isn't on the NPCs' map
    const z = this.add.zone(x + w / 2, y + h / 2, w, h);
    this.physics.add.existing(z, true);
    this.physics.add.collider(this.hitbox, z);
  }

  private place(key: string, x: number, y: number, flipX = false) {
    // (x, y) is the top-left; depth = bottom edge so things sort correctly
    const img = this.add.image(x, y, key).setOrigin(0).setFlipX(flipX);
    img.setDepth(y + img.height);
    return img;
  }

  private buildWorld() {
    // boundary walls
    this.solid(0, 0, WORLD_W, WALL_H);
    this.solid(0, 0, TILE, WORLD_H);
    this.solid(WORLD_W - TILE, 0, TILE, WORLD_H);
    this.solid(0, WORLD_H - TILE, WORLD_W, TILE);

    // counter + staff area behind it
    for (let col = COUNTER.col0; col <= COUNTER.col1; col++) this.place("counter", col * TILE, COUNTER.row * TILE);
    this.solid(COUNTER.col0 * TILE, COUNTER.row * TILE, (COUNTER.col1 - COUNTER.col0 + 1) * TILE, TILE);
    this.solid(TILE, WALL_H, 12 * TILE, 2 * TILE);
    const top = COUNTER.row * TILE + 8;
    const onCounter = COUNTER.row * TILE + 40;
    this.place("machine", 3 * TILE + 2, top - 30).setDepth(onCounter);
    this.place("register", 11 * TILE + 6, top - 12).setDepth(onCounter);
    [6, 7, 8].forEach((col, i) => this.place("cup", col * TILE + 12, top - 4 + (i % 2)).setDepth(onCounter));
    this.steam(3 * TILE + 14, top - 34);

    // tables + chairs
    TABLES.forEach(([col, row], i) => {
      const x = col * TILE;
      const y = row * TILE;
      this.place("chair_front", x + 20, y - 14).setDepth(y + 10); // behind the table
      this.place("chair_side", x - 18, y + 18);
      this.place("chair_side", x + 62, y + 18, true);
      this.place("table", x, y);
      this.place("chair_back", x + 20, y + 44).setDepth(y + 80); // in front of the table
      this.solid(x + 6, y + 22, 52, 28);
      this.lamp(x + 32, y);
      if (i === 3) this.place("laptop", x + 24, y + 12).setDepth(y + 57); // Kai's laptop (lid faces us)
      if (i === 5) this.crewProps(x, y); // the Pixel Restaurant crew's table
      if (i === GAME_TABLE) this.place("book", x + 8, y + 15).setDepth(y + 57); // Theo's book (he also plays tic-tac-toe)
    });

    // private table (6 seats): one long table, chairs placed from the seat list
    for (const t of PRIVATE_TABLES) {
      const seats = this.seatList.filter((s) => privateTableOf(s.id) === t.id);
      this.place("table_long", t.x, t.y);
      this.solid(t.x + 6, t.y + 22, t.w - 12, 28);
      this.lamp(t.x + t.w / 2, t.y);
      for (const s of seats) {
        const kind = s.id.slice(t.id.length + 1);
        if (kind.startsWith("top")) this.place("chair_front", s.x - 12, t.y - 14).setDepth(t.y + 10);
        else if (kind.startsWith("bottom")) this.place("chair_back", s.x - 12, t.y + 44).setDepth(t.y + 80);
        else if (kind === "left") this.place("chair_side", s.x - 9, t.y + 18);
        else this.place("chair_side", s.x - 11, t.y + 18, true);
      }
      const lock = this.add.image(t.x + t.w / 2, t.y + 8, "lock_icon").setDepth(t.y + 90).setVisible(false);
      this.padlocks.set(t.id, lock);
    }

    // fashion stand (outfit leaderboard)
    const os = OUTFIT_STAND;
    this.place("outfit_stand", os.x, os.y);
    this.solid(os.solid.x, os.solid.y, os.solid.w, os.solid.h);

    // lounge: two sofas around a coffee table on the rug
    const [sofaA, sofaB] = SOFAS;
    this.place("sofa_back", sofaA.x, sofaA.y);
    this.solid(sofaA.x, sofaA.y + 4, 96, 36);
    this.place("coffee_table", COFFEE_TABLE.x, COFFEE_TABLE.y);
    this.solid(COFFEE_TABLE.x + 4, COFFEE_TABLE.y + 8, 48, 18);
    this.place("sofa_front", sofaB.x, sofaB.y);
    this.solid(sofaB.x, sofaB.y, 96, 36);
    this.glow(748, 480, 1.7);
    this.place("guestbook", GUESTBOOK_SPOT.x, GUESTBOOK_SPOT.y).setDepth(COFFEE_TABLE.y + 40);

    // tic-tac-toe board on the game table (redrawn whenever the table state changes)
    const bp = gameBoardPos();
    this.tttTex = this.textures.createCanvas("ttt_board", 19, 13)!;
    this.add.image(bp.x, bp.y, "ttt_board").setOrigin(0).setDepth(bp.y + 60);

    // the Poster Wall, a gallery panel right next to the rumour board
    new PosterDisplay(this, this.net);
    this.solid(POSTER_WALL.solid.x, POSTER_WALL.solid.y, POSTER_WALL.solid.w, POSTER_WALL.solid.h);

    // jukebox against the back wall
    const j = JUKEBOX_SPOT;
    this.place("jukebox", j.x, j.y).setDepth(j.y + JUKEBOX.h);
    this.solid(j.solid.x, j.solid.y, j.solid.w, j.solid.h);
    this.jukeGlow = this.add
      .image(j.x + JUKEBOX.w / 2, j.y + 18, "glow")
      .setScale(0.8)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0.3)
      .setDepth(90001);
    this.tweens.add({ targets: this.jukeGlow, alpha: { from: 0.22, to: 0.38 }, duration: 900, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });

    for (const [x, y] of PLANTS) {
      const p = this.place("plant", x - 12, y - 40);
      p.setDepth(y);
      this.solid(x - 8, y - 12, 16, 12);
    }

    // the elevator on Floor 1, the whole Arcade on Floor 2 and the Rooftop Lounge on Floor 3
    const floorBuilder = {
      scene: this,
      place: (key: string, x: number, y: number, flip?: boolean) => this.place(key, x, y, flip),
      solid: (x: number, y: number, w: number, h: number, nav = false) => this.solid(x, y, w, h, nav),
    };
    buildArcadeFloor(floorBuilder, this.live);
    buildRooftopFloor(floorBuilder);
    buildPartyFloor(floorBuilder);
    buildBoxingFloor(floorBuilder);
    this.buildMart();
    this.buildExchange();
    this.wireLive();
    if (this.home && this.net) {
      this.roomWorld = new RoomWorld(this, this.home, {
        hitbox: this.hitbox, selfId: () => this.net!.selfId, posOf: (id) => { const r = this.remotes.get(id); return r ? { x: r.x, y: r.y } : null; },
        sfx: (n) => this.sfx(n), toast: (t) => this.bubbles.say("player", this.playerHead, t, 2800),
      });
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => { this.roomWorld?.destroy(); this.roomWorld = null; });
    }
  }

  /** Four laptops (one per crew member, facing them) and a little Pixel Restaurant table tent, plus a subtle sign. */
  private crewProps(x: number, y: number) {
    this.place("laptop", x + 24, y + 10).setDepth(y + 57); // Faizan's (top seat): we see the lid
    this.place("laptop_screen", x + 24, y + 30).setDepth(y + 58); // Nick's (bottom seat): its screen faces us, the site is up
    this.place("laptop_side", x + 6, y + 24).setDepth(y + 57); // Puneet's (left)
    this.place("laptop_side", x + 52, y + 24, true).setDepth(y + 57); // Cris's (right)
    this.place("tent_card", x + 40, y + 14).setDepth(y + 57);
    this.add.text(x + 32, y + 104, "Pixel Restaurant HQ", { fontFamily: "VT323, monospace", fontSize: "12px", color: "#e8a070", stroke: "#1f140d", strokeThickness: 2 })
      .setOrigin(0.5, 1).setResolution(3).setAlpha(0.8).setDepth(y + 2); // below the table, clear of the crew's nameplates
  }

  private lamp(cx: number, tableY: number) {
    this.place("lamp", cx - 7, tableY - 70).setDepth(90000);
    this.glow(cx, tableY + 24, 1.5);
  }

  private glow(x: number, y: number, scale: number) {
    const g = this.add
      .image(x, y, "glow")
      .setScale(scale)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0.22)
      .setDepth(90001);
    this.glows.push(g);
  }

  private steam(x: number, y: number) {
    for (let i = 0; i < 3; i++) {
      const p = this.add.image(x + i * 4 - 4, y, "puff").setDepth(COUNTER.row * TILE + 60).setAlpha(0);
      this.tweens.add({
        targets: p,
        y: y - 22,
        alpha: { from: 0.55, to: 0 },
        scale: { from: 0.6, to: 1.4 },
        duration: 1700,
        delay: i * 560,
        repeat: -1,
      });
    }
  }

  private createNpcs() {
    const world: NpcWorld = {
      scene: this,
      bubbles: this.bubbles,
      seats: this.seats,
      seatMap: this.seatMap,
      nav: this.nav,
      playerPos: () => ({ x: this.hitbox.x, y: this.hitbox.y }),
      onClick: (npc) => this.onNpcClick(npc),
    };
    const floor1 = [...NPC_SPECS, ...CREW, ...CAFE_REGULARS, ...MART_CREW].map((spec) => new Npc(spec, world));
    world.others = () => floor1;
    // Floor 2 has its own path-finding grid built from the Arcade's furniture, so the crowd walks around machines,
    // tables, rigs and couches instead of through them
    const nav2 = new NavGrid(WORLD_TOTAL_W, ARCADE_H, [...arcadeSolids(STAIRS[2].solid), ...arcadeWalls()]);
    const world2: NpcWorld = { ...world, nav: nav2 };
    this.arcadeCrowd = ARCADE_CROWD.map((spec) => new Npc(spec, world2));
    world2.others = () => this.arcadeCrowd;
    // the rooftop has its own people (they stay at their spots, so they share Floor 1's grid just for the bookkeeping)
    const floor3 = ROOFTOP_CROWD.map((spec) => new Npc(spec, world));
    const floor4 = PARTY_CROWD.map((spec) => new Npc(spec, world)); // the party hosts: they stay by their tables
    const floor5 = STORE_CREW.map((spec) => new Npc(spec, world)); // the superstore's clerk, shopper and home advisor
    const floor7 = exchangeCrew().map((spec) => new Npc(spec, world)); // the pit traders, the analyst and compliance
    // the twelve live traders: Floor 7 is home (its own path-finding grid), and the Cafe and the Arcade are where they go visiting
    const nav7 = new NavGrid(WORLD_TOTAL_W, WORLD_H, floor7Solids());
    const world7: NpcWorld = { ...world, nav: nav7 };
    this.traders = traderCrew().map((spec) => new Npc(spec, world7));
    world7.others = () => this.traders;
    this.traderWorlds = { 1: world, 2: world2, 7: world7 };
    const b1 = floorBounds(1), b2 = floorBounds(2);
    this.traderSpots = { 1: openSpots(this.nav, b1.x, b1.y, b1.w, b1.h), 2: openSpots(nav2, b2.x, b2.y, b2.w, Math.min(b2.h, ARCADE_H)), 7: FLOOR7_WAYPOINTS };
    this.npcs = [...floor1, ...this.arcadeCrowd, ...floor3, ...floor4, ...floor5, ...floor7, ...this.traders];
    this.barista = this.npcs.find((n) => n.spec.id === "mina")!;
    this.talks = TALK_GROUPS.map((g) => ({ ...g, people: this.npcs.filter((n) => g.members.includes(n.spec.id)), next: this.time.now + 5000 + Math.random() * 6000, idx: Math.floor(Math.random() * g.talks.length) }));
  }

  // ---------------------------------------------------------------- Bean Street Exchange (Floor 7)

  private buildExchange() {
    this.exchangeFloor = new ExchangeFloor(this, {
      solid: (x, y, w, h, nav) => this.solid(x, y, w, h, nav),
      place: (key, x, y) => this.place(key, x, y),
      crew: () => this.npcs.filter((n) => n.spec.floor === 7),
      sfx: (n) => this.sfx(n),
    });
    this.exchangeFloor.build();
    this.exchangeFloor.setPerf(perfStore.profile);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => { this.exchangeFloor?.destroy(); this.exchangeFloor = null; });
  }

  // ---------------------------------------------------------------- Yes Frills & Beyond (Floor 5) and its storefront (Floor 1)

  /** The superstore: grocery racks, glass-door coolers, a slushie machine, a Home & Electronics section with catalogue kiosks, registers. */
  private buildMart() {
    const X5 = FLOOR5_X;
    this.add.image(X5, 0, "store_bg").setOrigin(0).setDepth(0);
    for (const w of floor5Solids().slice(0, 4)) this.solid(w.x, w.y, w.w, w.h, false);
    const yellow = (x: number, y: number, text: string, size: number, depth: number, color = "#f2c200") => {
      const t = this.add.text(x, y, text, { fontFamily: "VT323, monospace", fontSize: `${size}px`, color, stroke: "#0a0716", strokeThickness: Math.max(3, size / 6) }).setOrigin(0.5, 1).setResolution(3).setDepth(depth);
      return t;
    };
    const sign = yellow(STORE_SIGN.x, STORE_SIGN.y + 8, STORE_SIGN.text, 34, WALL_H + 4);
    sign.setShadow(0, 0, "#f2c200", 12, true, true);
    this.tweens.add({ targets: sign, alpha: { from: 0.85, to: 1 }, duration: 1300, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
    for (const [text, x, y] of STORE_SIGNS) yellow(x, y, text, 17, 90000, "#fff6e0").setBackgroundColor("#0a0716cc").setPadding(6, 0, 6, 0);
    const lift = STAIRS[5];
    this.place("elevator_down", lift.x, lift.y);
    this.solid(lift.solid.x, lift.solid.y, lift.solid.w, lift.solid.h);
    yellow(lift.x + lift.w / 2, lift.y - 2, "ELEVATOR ▼", 14, lift.y + lift.h + 1, "#7fe0a9");
    const prop = (art: string, x: number, y: number, sb: { x: number; y: number; w: number; h: number }) => { this.place(art, x, y); this.solid(sb.x, sb.y, sb.w, sb.h); };
    for (const f of MART_FIXTURES) {
      prop(f.art, f.x, f.y, f.solid);
      const tint = f.aisle === "cooler" ? 0x58e1ff : f.aisle === "slushie" ? 0x58a6ff : f.aisle === "rack" ? 0xf2c200 : f.aisle === "home" ? 0xf2c36b : 0x7fe0a9;
      this.glows.push(this.add.image(f.x + f.w / 2, f.y + f.h / 2, "glow").setScale(f.aisle === "register" ? 1.5 : 0.9).setTint(tint).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.18).setDepth(90001));
      if (f.sign) yellow(f.x + f.w / 2, f.y - 2, f.sign, 13, f.y + f.h + 2, "#fff6e0");
    }
    for (const q of STORE_PROPS) prop(q.art, q.x, q.y, q.solid);
    for (const [x, y] of STORE_PLANTS) { this.place("plant", x - 12, y - 40).setDepth(y); const pb = plantBox([x, y]); this.solid(pb.x, pb.y, pb.w, pb.h); }
    // the demo TV wall: three animated screens (the same pictures the TVs in your own room show)
    const tvTex = this.textures.createCanvas("store_tv", 64, 40)!;
    const tvImgs = STORE_TVS.map((t) => this.add.image(t.x, t.y, "store_tv").setOrigin(0).setDepth(WALL_H - 4));
    void tvImgs;
    let tvT = 0, tvCh = 1, nextCh = 0;
    this.time.addEvent({ delay: 120, loop: true, callback: () => {
      tvT += 0.12;
      if (this.floor !== 5) return;
      if (tvT > nextCh) { tvCh = (tvCh % 5) + 1; nextCh = tvT + 7; }
      const c = tvTex.getContext();
      c.fillStyle = "#0a0716"; c.fillRect(0, 0, 64, 40);
      const inner = document.createElement("canvas"); inner.width = 58; inner.height = 34;
      drawScreen(inner.getContext("2d")!, tvCh, 58, 34, tvT);
      c.drawImage(inner, 3, 3);
      tvTex.refresh();
    } });
    // the secret back room in the bottom-right corner: dark brick walls, a beaded curtain, a purple lantern and Dr. Sketchy's table
    for (const w of ALLEY_WALLS) { this.add.rectangle(w.x, w.y, w.w, w.h, 0x1a1020).setOrigin(0).setStrokeStyle(1, 0x3a2a4a).setDepth(w.y + w.h + 30); this.solid(w.x, w.y, w.w, w.h); }
    const cur = this.add.image(ALLEY_CURTAIN.x, ALLEY_CURTAIN.y, "store_curtain").setOrigin(0.5, 0).setPosition(ALLEY_CURTAIN.x + 5, ALLEY_CURTAIN.y).setDepth(ALLEY_CURTAIN.y + 60);
    this.tweens.add({ targets: cur, scaleX: { from: 0.85, to: 1.1 }, duration: 1600, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
    this.add.text(ALLEY_CURTAIN.x + 5, ALLEY_CURTAIN.y - 6, "STORAGE", { fontFamily: "VT323, monospace", fontSize: "10px", color: "#7a6a8a" }).setOrigin(0.5, 1).setResolution(3).setDepth(ALLEY_CURTAIN.y + 61);
    this.place(VENDOR_TABLE.art, VENDOR_TABLE.x, VENDOR_TABLE.y); this.solid(VENDOR_TABLE.solid.x, VENDOR_TABLE.solid.y, VENDOR_TABLE.solid.w, VENDOR_TABLE.solid.h);
    this.add.rectangle(X5 + 856, 600, 136, 132, 0x0a0418, 0.5).setOrigin(0).setDepth(89990); // the room is dim: everything inside looks a little dark
    const lamp = this.add.image(X5 + 930, 620, "glow").setScale(2.1).setTint(0xb060ff).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.35).setDepth(90001);
    this.tweens.add({ targets: lamp, alpha: { from: 0.22, to: 0.4 }, duration: 1500, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
    this.glows.push(this.add.image(VENDOR_TABLE.x + 32, VENDOR_TABLE.y + 10, "glow").setScale(0.9).setTint(0xff5fa8).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.3).setDepth(90001));
    // the glass doors back out to the cafe
    this.add.image(STORE_EXIT.x, STORE_EXIT.y, "store_exit").setOrigin(0).setDepth(2);
    yellow(STORE_EXIT.x + 48, STORE_EXIT.y - 2, "EXIT ▸ CAFE", 14, 90000, "#fff6e0");
    this.glows.push(this.add.image(STORE_EXIT.x + 48, STORE_EXIT.y + 20, "glow").setScale(0.9).setTint(0xf2c200).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.25).setDepth(90001));
    this.add.image(X5, 0, "vignette").setOrigin(0).setDepth(100000);

    // ---- Floor 1: the glass-door storefront where the old corner shop was
    const sf = STORE_FRONT;
    this.place("store_front", sf.x, sf.y);
    this.solid(sf.solid.x, sf.solid.y, sf.solid.w, sf.solid.h);
    const fs1 = this.add.text(sf.x + sf.w / 2, sf.y - 4, sf.sign, { fontFamily: "VT323, monospace", fontSize: "20px", color: "#f2c200", stroke: "#0a0716", strokeThickness: 4 }).setOrigin(0.5, 1).setResolution(3).setDepth(sf.y + sf.h + 2);
    fs1.setShadow(0, 0, "#f2c200", 10, true, true);
    this.tweens.add({ targets: fs1, alpha: { from: 0.8, to: 1 }, duration: 1100, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
    this.add.text(sf.x + sf.w / 2, sf.y + sf.h + 12, "SUPERSTORE ▸ press E", { fontFamily: "VT323, monospace", fontSize: "13px", color: "#fff6e0", stroke: "#0a0716", strokeThickness: 3 }).setOrigin(0.5).setResolution(3).setDepth(sf.y + sf.h + 3);
    this.glows.push(this.add.image(sf.x + sf.w / 2, sf.y + 60, "glow").setScale(1.4).setTint(0xf2c200).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.18).setDepth(90001));
  }

  // ------------------------------------------------- live events: snack trails, toys, golden beans

  private wireLive() {
    const live = this.live;
    if (!live) return;
    const off = [
      live.on("toy", (ev) => this.onToy(ev)),
      live.on("player:fx", (m) => this.onFxChange(m.id, m.fx.map((f) => f.k))),
      live.on("flash:rain", (r) => { if (r.phase === "go") this.startRainFx(); else if (r.phase === "end") this.stopRainFx(); }),
      live.on("beans:taken", (t) => this.onBeanTaken(t)),
    ];
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => { off.forEach((f) => f()); this.stopRainFx(); });
    if (live.rain?.phase === "go") this.startRainFx(); // we joined in the middle of a rain
  }

  private onToy(ev: { kind: "confetti" | "airhorn" | "snowball"; x: number; y: number; flip: boolean; floor: number }) {
    if (ev.floor !== this.floor) return;
    if (Math.hypot(ev.x - this.hitbox.x, ev.y - this.hitbox.y) > TOY_REACH) return;
    this.fxLayer.toy(ev.kind, ev.x, ev.y, ev.flip);
    if (ev.kind === "confetti") this.sfx("confettiPop");
    else if (ev.kind === "airhorn") this.sfx("airhorn");
    else this.time.delayedCall(520, () => this.sfx("splat"));
  }

  /** A snack effect started: a little pop-up over the head (and a crunch or a sip for your own). */
  private onFxChange(id: string, kinds: string[]) {
    const prev = this.prevFx.get(id) ?? new Set<string>();
    this.prevFx.set(id, new Set(kinds));
    const mine = id === this.live?.selfId;
    const head = mine ? this.playerHead : this.remotes.get(id)?.head;
    if (!head) return;
    const who = mine ? "player" : id;
    for (const k of kinds) {
      if (prev.has(k)) continue;
      if (k === "biscuit") this.bubbles.say(who, head, "SO GOOD!", 2600);
      else if (k === "takis") this.bubbles.say(who, head, "💨 HOT HOT HOT!", 2400);
      else if (k === "popstar") this.bubbles.emote(who, head, "emote_note", 2600);
      else if (k === "honeybun") this.bubbles.emote(who, head, "emote_heart", 2400);
      if (mine) this.sfx(k === "beast" || k === "popstar" || k === "slushie" ? "sip" : "crunch");
    }
  }

  private startRainFx() {
    if (this.rainTimer) return;
    this.rainTimer = this.time.addEvent({
      delay: 60, loop: true,
      callback: () => {
        if (this.floor !== 1 || Math.random() > perfStore.profile.fx) return;
        const x = 40 + Math.random() * 940;
        const p = this.add.image(x, 100, "golden_bean").setScale(0.45 + Math.random() * 0.3).setDepth(90004).setAlpha(0.9);
        this.tweens.add({ targets: p, y: 100 + 300 + Math.random() * 360, angle: 240, alpha: 0, duration: 1200 + Math.random() * 900, ease: "Sine.easeIn", onComplete: () => p.destroy() });
      },
    });
  }
  private stopRainFx() { this.rainTimer?.remove(); this.rainTimer = null; }

  private destroyBean(id: number) {
    const s = this.beanSprites.get(id);
    if (!s) return;
    (s.getData("glow") as Phaser.GameObjects.Image | undefined)?.destroy();
    s.destroy();
    this.beanSprites.delete(id);
  }

  private onBeanTaken(t: { id: number; by: string; v: number }) {
    const spr = this.beanSprites.get(t.id);
    this.grabbing.delete(t.id);
    if (spr) {
      for (let i = 0; i < 8; i++) {
        const d = this.add.image(spr.x, spr.y, "px").setTint(0xffe080).setBlendMode(Phaser.BlendModes.ADD).setDepth(90005);
        this.tweens.add({ targets: d, x: d.x + (Math.random() - 0.5) * 40, y: d.y - 8 - Math.random() * 26, alpha: 0, duration: 520, onComplete: () => d.destroy() });
      }
      if (t.by.startsWith("npc:")) {
        const npc = this.npcs.find((n) => n.spec.id === t.by.slice(4));
        if (npc?.rush(spr.x, spr.y)) { // the NPC dashes over for it: keep the bean on screen until they get there
          this.dyingBeans.add(t.id);
          this.time.delayedCall(2300, () => { this.dyingBeans.delete(t.id); this.destroyBean(t.id); });
          return;
        }
      }
      this.destroyBean(t.id);
    }
    if (t.by === this.live?.selfId) { this.floatText(`+${t.v} golden bean${t.v > 1 ? "s" : ""}`, "#ffe080"); this.sfx("goldBean"); }
  }

  private syncBeans() {
    const live = this.live!;
    const want = live.rain?.phase === "go" ? live.rain.beans : [];
    const ids = new Set(want.map((b) => b.id));
    for (const b of want) {
      if (this.beanSprites.has(b.id)) continue;
      const s = this.add.image(b.x, b.y, "golden_bean").setDepth(b.y + 10);
      const g = this.add.image(b.x, b.y, "glow").setScale(b.v > 3 ? 0.5 : 0.32).setTint(0xffd36b).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.5).setDepth(90001);
      if (b.v > 3) s.setScale(1.4);
      s.setData("glow", g).setData("by", b.y);
      this.beanSprites.set(b.id, s);
    }
    for (const id of [...this.beanSprites.keys()]) if (!ids.has(id) && !this.dyingBeans.has(id)) this.destroyBean(id);
    if (!want.length) this.stopRainFx();
  }

  /** Per frame: bean sprites bob, you grab the ones you touch, snack trails and auras follow everyone, crowns go on remote kings. */
  /** The hanging scoreboard over the Floor 8 ring: who is fighting and the clock. */
  private boardLine(): string {
    const v = this.net?.box;
    if (!v || v.mode === "empty") return "STEP INTO A CORNER (E)";
    const [r, b] = v.names;
    if (v.mode === "waiting") return `${r ?? "RED CORNER"}  vs  ${b ?? "who dares?"}`;
    const clock = `${Math.floor(v.clock / 60000)}:${String(Math.floor(v.clock / 1000) % 60).padStart(2, "0")}`;
    if (v.mode === "over") return v.winner === null ? "DRAW" : `WINNER: ${(v.names[v.winner] ?? "").toUpperCase()}`;
    return `${(r ?? "").slice(0, 9)}  ${clock}  ${(b ?? "").slice(0, 9)}`;
  }

  private liveStep(time: number) {
    const live = this.live;
    if (!live) return;
    if (live.getVersion() !== this.liveVer) { this.liveVer = live.getVersion(); this.syncBeans(); }
    for (const [id, s] of this.beanSprites) {
      const baseY = s.getData("by") as number;
      s.y = baseY + Math.sin(time / 260 + id) * 2.5;
      (s.getData("glow") as Phaser.GameObjects.Image | undefined)?.setPosition(s.x, s.y);
      if (this.floor === 1 && !this.seated && !this.dyingBeans.has(id) && !this.grabbing.has(id) && Math.hypot(this.hitbox.x - s.x, this.hitbox.y - s.y) < 30) {
        this.grabbing.add(id);
        void live.actions.grab(id).then(() => { this.grabbing.delete(id); }); // the server decides; the result arrives as a beans:taken event
      }
    }
    const seen = new Set<string>(["self"]);
    const moving = (this.hitbox.body as Phaser.Physics.Arcade.Body).velocity.lengthSq() > 25;
    this.fxLayer.step("self", live.activeFx(live.selfId).map((f) => f.k), this.hitbox.x, this.hitbox.y, moving, this.avatar.depth, time);
    for (const r of this.remotes.values()) {
      seen.add(r.id);
      this.fxLayer.step(r.id, live.activeFx(r.id).map((f) => f.k), r.x, r.y, false, r.y + 4, time);
      r.setKing(live.isKing(r.id));
    }
    this.fxLayer.sweep(seen);
  }

  private arcadeCrowd: Npc[] = [];
  /** The twelve live-trading NPCs: they live on Floor 7 and take trips to the Cafe and the Arcade (see traderCrew.ts). */
  private traders: Npc[] = [];
  private traderWorlds!: Record<1 | 2 | 7, NpcWorld>;
  private traderSpots!: Record<1 | 2 | 7, import("./npcs").Waypoint[]>;
  private traderTick = 0;
  private talks: ((typeof TALK_GROUPS)[number] & { people: Npc[]; next: number; idx: number })[] = [];

  /**
   * Every so often each group (the crew, the friends, the rooftop couple) chats: each line in turn, the others turn to
   * look at whoever is speaking, and their idle chatter is held back so the conversation never piles up bubbles.
   */
  private updateGroupTalks(time: number) {
    const p = { x: this.hitbox.x, y: this.hitbox.y };
    for (const g of this.talks) {
      if (g.floor !== this.floor || time < g.next || g.people.length < g.members.length) continue;
      const talking = g.people.some((n) => Math.hypot(p.x - n.x, p.y - n.y) < 44); // the player is chatting with them: let them
      g.next = time + (talking ? 6000 : 14000 + Math.random() * 10000);
      if (talking) continue;
      const script = g.talks[g.idx++ % g.talks.length];
      for (const n of g.people) n.hold(script.length * 2700 + 600);
      script.forEach(([who, line], k) => {
        this.time.delayedCall(k * 2700, () => {
          const speaker = g.people.find((n) => n.spec.id === who);
          if (!speaker) return;
          speaker.say(line, 2600, "direct"); // a scripted line: shown (the held-back idle chatter is what gives way)
          for (const n of g.people) if (n !== speaker) n.lookAt(speaker.x, 2700);
        });
      });
      g.next = Math.max(g.next, time + script.length * 2700 + 4000);
    }
  }

  /** The announcer called a result: arcade NPCs near the player react (Togi reacts to anything he can hear). */
  crowdReact(mood: CrowdMood | "neutral") {
    if (mood === "neutral" || this.floor !== 2) return;
    const p = { x: this.hitbox.x, y: this.hitbox.y };
    const near = this.arcadeCrowd
      .map((n) => ({ n, d: Math.hypot(n.x - p.x, n.y - p.y) }))
      .filter(({ n, d }) => d < (n.spec.id === "togi" ? 420 : 280))
      .sort((a, b) => a.d - b.d);
    const togi = near.find((q) => q.n.spec.id === "togi");
    const pickd = [...(togi ? [togi] : []), ...near.filter((q) => q !== togi)].slice(0, mood === "jackpot" ? 3 : 2);
    pickd.forEach(({ n }, k) => this.time.delayedCall(350 + k * 700, () => n.react(mood)));
  }

  // --------------------------------------------------------------- player

  private createPlayer() {
    this.paintPlayer(this.registry.get("pixels") as string[]);

    this.hitbox = this.physics.add.image(SPAWN.x, SPAWN.y, "px").setVisible(false);
    (this.hitbox.body as Phaser.Physics.Arcade.Body).setSize(14, 10);
    this.hitbox.setCollideWorldBounds(true);

    this.shadow = this.add.image(SPAWN.x, SPAWN.y, "shadow");
    this.avatar = this.add.image(SPAWN.x, SPAWN.y, "player").setOrigin(0.5, 1);

    const name = (this.registry.get("username") as string) ?? "";
    this.label = this.add
      .text(SPAWN.x, SPAWN.y, name, {
        fontFamily: "VT323, monospace",
        fontSize: "16px",
        color: "#fff6e0",
        stroke: "#1f140d",
        strokeThickness: 3,
      })
      .setOrigin(0.5, 1)
      .setResolution(3);
  }

  // Phaser calls "changedata-<key>" handlers with (parent, newValue, previousValue)
  private onPixels(_parent: unknown, value: string[]) {
    this.paintPlayer(value);
    this.net?.sendProfile(value); // everyone else sees the new look right away
  }

  private paintPlayer(pixels: string[]) {
    const tex = this.textures.exists("player")
      ? (this.textures.get("player") as Phaser.Textures.CanvasTexture)
      : this.textures.createCanvas("player", GRID, GRID);
    if (!tex) return;
    const ctx = tex.getContext();
    ctx.clearRect(0, 0, GRID, GRID);
    let minY = GRID;
    let maxY = -1;
    pixels.forEach((color, i) => {
      if (!color) return;
      const y = Math.floor(i / GRID);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      ctx.fillStyle = color;
      ctx.fillRect(i % GRID, y, 1, 1);
    });
    tex.refresh();
    this.art = maxY < 0 ? { minY: 8, maxY: 31 } : { minY, maxY }; // used to rest feet/seat correctly
  }

  private playerHead = () => ({ x: this.avatar.x, y: this.label.y - this.label.height - 2 });

  // --------------------------------------------------------- public hooks

  /**
   * Where a named thing in the world is on the player's screen (client pixels), for the spy guide to walk up to; null if it is not on this floor or not in view.
   * Names: elevator, tv, corkboard, jukebox, ring, telescope, photo, polaroid, firepit, dj, party, vendor, clerk, machine:<id>, npc:<id>.
   */
  guideTarget(name: string): { left: number; top: number; right: number; bottom: number } | null {
    const w = this.guideBox(name);
    if (!w) return null;
    const cam = this.cameras.main, wv = cam.worldView, rect = this.game.canvas.getBoundingClientRect();
    const sx = rect.width / wv.width, sy = rect.height / wv.height;
    const out = { left: rect.left + (w.x - wv.x) * sx, top: rect.top + (w.y - wv.y) * sy, right: rect.left + (w.x + w.w - wv.x) * sx, bottom: rect.top + (w.y + w.h - wv.y) * sy };
    if (out.right < rect.left || out.left > rect.right || out.bottom < rect.top || out.top > rect.bottom) return null; // off screen
    return out;
  }

  private guideFocused = false;
  /** Slide the camera over to a named world object so the spy can stand beside it (null = hand the camera back to the player). */
  guideFocus(name: string | null) {
    const cam = this.cameras.main;
    const w = name ? this.guideBox(name) : null;
    if (!w) {
      if (this.guideFocused && !this.viewLocked) { this.guideFocused = false; cam.startFollow(this.hitbox, true, 0.12, 0.12); cam.setFollowOffset(0, CAM_LOOK_UP); }
      return;
    }
    if (this.viewLocked) return;
    this.guideFocused = true;
    cam.stopFollow();
    cam.pan(w.x + w.w / 2, w.y + w.h / 2 + 24, 650, "Sine.easeInOut", true);
  }

  /** The world rectangle of a named thing (null if it is not on this floor). */
  private guideBox(name: string): { x: number; y: number; w: number; h: number } | null {
    const box = (b: { x: number; y: number; w: number; h: number }) => b;
    const [kind, arg] = name.split(":");
    let w: { x: number; y: number; w: number; h: number } | null = null;
    switch (kind) {
      case "elevator": { const s = STAIRS[this.floor]; w = box(s); break; }
      case "tv": w = this.floor === 2 ? box(BIG_SCREEN) : null; break;
      case "corkboard": w = this.floor === 1 ? box(BOARD) : null; break;
      case "jukebox": w = this.floor === 1 ? { x: JUKEBOX_SPOT.x, y: JUKEBOX_SPOT.y, w: 32, h: 44 } : null; break;
      case "ring": w = this.floor === 8 ? box(BOXING_RING) : null; break;
      case "telescope": w = this.floor === 3 ? box(TELESCOPE) : null; break;
      case "photo": w = this.floor === 3 ? box(PHOTO_STAND) : null; break;
      case "polaroid": w = this.floor === 3 ? box(POLAROID_WALL) : null; break;
      case "firepit": w = this.floor === 3 ? box(FIREPIT) : null; break;
      case "dj": w = this.floor === 4 ? box(DJ_BOOTH) : null; break;
      case "party": { const t = PARTY_TABLES.find((q) => q.kind === (arg ?? "spell")); w = this.floor === 4 && t ? { x: t.x, y: t.y, w: t.w, h: 50 } : null; break; }
      case "vendor": w = this.floor === 5 ? { x: VENDOR_TABLE.solid.x - 20, y: VENDOR_TABLE.y, w: 90, h: 64 } : null; break;
      case "clerk": w = this.floor === 5 ? { x: CLERK_HOME.x - 20, y: CLERK_HOME.y - 56, w: 40, h: 60 } : null; break;
      case "machine": { const m = MACHINES.find((q) => q.id === arg); w = this.floor === 2 && m ? box(m) : null; break; }
      case "npc": { const n = this.npcs.find((q) => q.spec.id === arg); w = n ? { x: n.x - 16, y: n.y - 52, w: 32, h: 56 } : null; break; }
      default: return null;
    }
    return w;
  }

  /** True while a full-screen game (bowling) is up: the camera stays exactly where it was, whatever resizes or resets happen behind it. */
  private viewLocked = false;
  lockView(locked: boolean) {
    if (locked === this.viewLocked) return;
    this.viewLocked = locked;
    const cam = this.cameras.main;
    if (locked) { cam.stopFollow(); return; }
    this.fitCameraZoom();
    cam.startFollow(this.hitbox, true, 0.12, 0.12);
    cam.setFollowOffset(0, CAM_LOOK_UP);
  }

  /** Called by React when a modal opens/closes so typing doesn't walk the character. */
  setInputEnabled(enabled: boolean) {
    this.inputEnabled = enabled;
    const kb = this.input.keyboard!;
    kb.enabled = enabled;
    // Phaser also stops the browser from typing W/A/S/D/E/Space/1-4 ("global capture").
    // Turn that off while a text box is open, or those letters would never reach it.
    if (enabled) kb.enableGlobalCapture();
    else kb.disableGlobalCapture();
    this.takePresses();
    if (!enabled) {
      kb.resetKeys();
      this.hitbox.setVelocity(0, 0);
      this.prompt.setVisible(false);
    }
  }

  /** You finished the drink mini-game: hold the cup, show the badge, collect beans. */
  serveDrink(kind: DrinkKind, rating: Rating) {
    this.playerCup.show(kind);
    this.net?.sendDrink(kind);
    this.cupUntil = this.time.now + CUP_MS;
    this.bubbles.emote("player", this.playerHead, "emote_coffee", 3000);
    this.barista.say(BARISTA_REACTION[rating], 3400, "direct");
    const beans = beansFor(rating);
    this.cb()?.onBeans(beans, true);
    this.floatText(`+${beans} beans`);
  }

  private cb() {
    return this.registry.get("callbacks") as CafeCallbacks | undefined;
  }

  private sfx(name: SfxName) {
    this.cb()?.onSfx?.(name);
  }

  private floatText(text: string, color = "#f2c36b") {
    const t = this.add
      .text(this.avatar.x + 30, this.label.y - 6, text, {
        fontFamily: "VT323, monospace", fontSize: "16px", color, stroke: "#1f140d", strokeThickness: 3,
      })
      .setOrigin(0.5, 1)
      .setResolution(3)
      .setDepth(90003);
    this.tweens.add({ targets: t, y: t.y - 28, alpha: 0, duration: 1500, ease: "Cubic.easeOut", onComplete: () => t.destroy() });
  }

  talkToBarista() {
    this.talkTo(this.barista);
  }

  /** The table window's "Leave table" button. */
  standUpFromHud() {
    if (this.seated) this.standUp();
  }

  // ---------------------------------------------------------- interaction

  private findTarget(): Target | null {
    const px = this.hitbox.x;
    const py = this.hitbox.y;
    let best: { score: number; t: Target } | null = null;
    const offer = (score: number, t: Target) => {
      if (!best || score < best.score) best = { score, t };
    };

    for (const seat of this.seatList) {
      if (!this.seats.isFree(seat.id)) continue;
      const d = Math.hypot(px - seat.exit.x, py - seat.exit.y);
      if (d <= SEAT_RANGE) offer(d, { kind: "seat", seat });
    }
    for (const npc of this.npcs) {
      const d = Math.hypot(px - npc.x, py - npc.y);
      if (d <= NPC_RANGE) offer(d + 5, { kind: "npc", npc });
    }
    if (px >= COUNTER_ZONE.x0 && px <= COUNTER_ZONE.x1 && py >= COUNTER_ZONE.y0 && py <= COUNTER_ZONE.y1) {
      offer(4, { kind: "counter" }); // beats an NPC standing at the counter
    }
    const bd = Math.hypot(px - BOARD.spot.x, py - BOARD.spot.y);
    if (bd <= BOARD_RANGE) offer(bd, { kind: "board" });
    const pd = Math.hypot(px - POSTER_WALL.spot.x, py - POSTER_WALL.spot.y);
    if (pd <= BOARD_RANGE) offer(pd, { kind: "posters" });
    const jd = Math.hypot(px - JUKEBOX_SPOT.spot.x, py - JUKEBOX_SPOT.spot.y);
    if (jd <= JUKEBOX_RANGE) offer(jd, { kind: "jukebox" });
    const gd = Math.hypot(px - GUESTBOOK_SPOT.spot.x, py - GUESTBOOK_SPOT.spot.y);
    if (gd <= GUESTBOOK_RANGE) offer(gd + 8, { kind: "guestbook" });
    const od = Math.hypot(px - OUTFIT_STAND.spot.x, py - OUTFIT_STAND.spot.y);
    if (od <= OUTFIT_RANGE) offer(od + 4, { kind: "outfits" });
    const cd = Math.hypot(px - this.cat.x, py - this.cat.y);
    if (cd <= CAT_RANGE) offer(cd - 6, { kind: "cat" }); // the cat is small and cute: it wins ties
    const sp = STAIRS[this.floor].spot;
    const sd = Math.hypot(px - sp.x, py - sp.y);
    if (sd <= STAIRS_RANGE) offer(sd - EXIT_BONUS, { kind: "elevator" }); // exits beat an NPC standing by them
    if (this.floor === 1) {
      const dd = Math.hypot(px - STORE_FRONT.spot.x, py - STORE_FRONT.spot.y);
      if (dd <= MART_RANGE + 10) offer(dd - EXIT_BONUS, { kind: "storedoor" });
    }
    if (this.floor === 5) {
      for (const f of MART_FIXTURES) {
        const md = Math.hypot(px - f.spot.x, py - f.spot.y);
        if (md <= MART_RANGE) offer(md, { kind: "mart", fixture: f });
      }
      const vd = Math.hypot(px - VENDOR_SPOT.x, py - VENDOR_SPOT.y);
      if (vd <= MART_RANGE + 6) offer(vd - 4, { kind: "vendor" });
      const ed = Math.hypot(px - STORE_EXIT.spot.x, py - STORE_EXIT.spot.y);
      if (ed <= MART_RANGE + 10) offer(ed - EXIT_BONUS, { kind: "storeexit" });
    }
    if (this.floor === 7) {
      for (const dk of DESKS) {
        const dd = Math.hypot(px - dk.spot.x, py - dk.spot.y);
        if (dd <= DESK_RANGE) offer(dd, { kind: "desk", desk: dk });
      }
      const gd = Math.hypot(px - GAZETTE.spot.x, py - GAZETTE.spot.y);
      if (gd <= GAZETTE.reach) offer(gd, { kind: "gazette" });
    }
    if (this.floor === 8) {
      for (const c of CORNERS) {
        const cd = Math.hypot(px - c.spot.x, py - c.spot.y);
        if (cd <= BOXING_REACH - 8) offer(cd, { kind: "corner", side: c.side });
      }
    }
    if (this.floor === 6 && this.roomWorld) {
      const rd = Math.hypot(px - DOOR.spot.x, py - DOOR.spot.y);
      if (rd <= DOOR.reach) offer(rd - EXIT_BONUS, { kind: "roomdoor" });
      for (const it of this.roomWorld.targets()) { const d = Math.hypot(px - it.x, py - it.y); if (d <= 44) offer(d - 2, { kind: "roomitem", item: it }); }
      for (const seat of this.roomWorld.seats()) { if (!this.seats.isFree(seat.id)) continue; const d = Math.hypot(px - seat.exit.x, py - seat.exit.y); if (d <= SEAT_RANGE) offer(d, { kind: "seat", seat }); }
    }
    if (this.floor === 2) {
      for (const m of MACHINES) {
        if (!m.game) continue;
        const md = Math.hypot(px - m.spot.x, py - m.spot.y);
        if (md <= MACHINE_RANGE) offer(md, { kind: "machine", machine: m });
      }
      const wd = Math.hypot(px - ROULETTE_WATCH.x, py - ROULETTE_WATCH.y);
      if (wd <= 40) offer(wd, { kind: "watch" });
      const tv = Math.hypot(px - SCREEN_SPOT.x, py - SCREEN_SPOT.y);
      if (tv <= 38) offer(tv + 2, { kind: "screen" });
    }
    if (this.floor === 3) {
      const near = (spot: { x: number; y: number }) => Math.hypot(px - spot.x, py - spot.y);
      if (near(TELESCOPE.spot) <= ROOF_RANGE) offer(near(TELESCOPE.spot), { kind: "stars" });
      if (near(PHOTO_STAND.spot) <= ROOF_RANGE) offer(near(PHOTO_STAND.spot), { kind: "photo" });
      if (near(POLAROID_WALL.spot) <= ROOF_RANGE) offer(near(POLAROID_WALL.spot), { kind: "wall" });
    }
    return best ? (best as { score: number; t: Target }).t : null;
  }

  private atGameTable() {
    return !!this.seated && this.seated.id.startsWith(GAME_SEAT_PREFIX);
  }

  private arcadeSeat() {
    return arcadeSeatInfo(this.seated?.id);
  }

  private promptFor(t: Target | null): string {
    if (this.seated) {
      const arc = this.arcadeSeat();
      if (arc) return `Press E to open the ${TABLE_NAME[arc.table]} table\nMove to stand up`;
      if (isRigSeat(this.seated.id)) return "Press E to race Neon Drift GP\nMove to climb out";
      if (this.seated.id.startsWith("f2-ls-")) return `Watching ${SPORT_LABEL[sportsFeed.channel]} on the big screen\nPress E for the Sportsbook · Move to stand`;
      if (isFireSeat(this.seated.id)) return "Press E to roast a marshmallow\nMove to stand up";
      const party = partySeatInfo(this.seated.id);
      if (party) return `Press E to open ${PARTY_INFO[party.kind].name}\nMove to stand up`;
      if (isLoungeSeat(this.seated.id)) return "Chilling on the lounge couch\nMove to stand up";
      if (this.atGameTable()) return "Press E to play Tic-Tac-Toe\nMove to stand up";
      if (privateTableOf(this.seated.id)) return "Private Table: chat stays at this table\nPress E to stand";
      return "Press E to stand";
    }
    if (!t) return "";
    switch (t.kind) {
      case "seat": {
        const arc = arcadeSeatInfo(t.seat.id);
        if (arc) return `Press E to sit at the ${TABLE_NAME[arc.table]} table`;
        if (isRigSeat(t.seat.id)) return "Press E to sit in the racing rig";
        if (t.seat.id.startsWith("f2-ls-")) return "Press E to sit and watch the game";
        if (isFireSeat(t.seat.id)) return "Press E to sit by the campfire";
        const ps = partySeatInfo(t.seat.id);
        if (ps) return this.net ? `Press E to sit and play ${PARTY_INFO[ps.kind].name}\n(NPCs join if you are solo)` : "Party games need the cafe server\n(npm run dev:all)";
        if (isLoungeSeat(t.seat.id)) return "Press E to sit on the lounge couch";
        if (t.seat.id.startsWith(GAME_SEAT_PREFIX)) return "Press E to sit and play Tic-Tac-Toe";
        return privateTableOf(t.seat.id) ? "Press E to join the Private Table (up to 6)" : "Press E to sit";
      }
      case "npc": {
        const talk = `Press E to talk to ${t.npc.spec.name}`;
        return this.playerCup.visible && this.playerCup.kind ? `${talk}\nPress G to gift your ${drinkName(this.playerCup.kind)}` : talk;
      }
      case "counter": return "Press E to make a drink";
      case "board": return "Press E to read the rumours";
      case "posters": return "Press E to see the Poster Wall";
      case "gazette": return "Press E to read The Bean Street Gazette (a page for every ticker)";
      case "corner": return this.net ? `Press E to step into the ${t.side === 0 ? "red" : "blue"} corner and fight` : "The boxing ring needs the cafe server\n(npm run dev:all)";
      case "jukebox": return "Press E to use the jukebox";
      case "guestbook": return "Press E to open the guestbook";
      case "outfits": return "Press E to view the Outfit Board";
      case "cat": return "Press E to pet Biscuit";
      case "elevator":
        if (!this.net) return "The elevator needs the cafe server\n(npm run dev:all)";
        return "Press E to use the elevator\n(pick a floor, or press 1-7)";
      case "mart": return `Press E to ${t.fixture.label}`;
      case "vendor": return "Press E to deal with Dr. Sketchy\n(psst: keep your voice down)";
      case "storedoor": return this.net ? "Press E to walk into Yes Frills & Beyond" : "The superstore needs the cafe server\n(npm run dev:all)";
      case "storeexit": return "Press E to head back out to the cafe";
      case "desk": return this.net ? "Press E to open the Trading Terminal\n(Cafe Beans only: pretend money)" : "The exchange needs the cafe server\n(npm run dev:all)";
      case "roomdoor": return "Press E to leave through the door";
      case "roomitem": return `Press E to ${t.item.label}`;
      case "machine": return `Press E to ${t.machine.label}`;
      case "watch": return "Press E to watch & bet at the Roulette table";
      case "screen": return `Press E to change the channel\nNow: ${SPORT_LABEL[sportsFeed.channel]} · Next: ${SPORT_LABEL[sportsFeed.nextChannel()]}`;
      case "stars": return this.net ? "Press E to stargaze through the telescope" : "The stars need the cafe server\n(npm run dev:all)";
      case "photo": return this.net ? "Press E to take a group Polaroid" : "The photo stand needs the cafe server\n(npm run dev:all)";
      case "wall": return this.net ? "Press E to look at the Polaroid Wall" : "The wall needs the cafe server\n(npm run dev:all)";
    }
  }

  private activate(t: Target) {
    const cb = this.cb();
    switch (t.kind) {
      case "seat": this.sit(t.seat); break;
      case "npc": this.sfx("interact"); this.talkTo(t.npc); if (t.npc.spec.id === "marty") cb?.onOpenMart("register"); else if (t.npc.spec.id === "shade") cb?.onOpenTipster(); break;
      case "counter": this.sfx("interact"); cb?.onOpenOrder(); break;
      case "board": this.sfx("interact"); cb?.onOpenBoard(); break;
      case "posters": this.sfx("interact"); cb?.onOpenPosters(); break;
      case "gazette": this.sfx("interact"); cb?.onOpenGazette(); break;
      case "corner": if (!this.net) { this.bubbles.say("player", this.playerHead, "The ring needs the cafe server.", 2600); break; } this.sfx("interact"); cb?.onBoxCorner(t.side); break;
      case "jukebox": this.sfx("jukebox"); cb?.onOpenJukebox(); break;
      case "guestbook": this.sfx("page"); cb?.onOpenGuestbook(); break;
      case "outfits": this.sfx("page"); cb?.onOpenOutfits(); break;
      case "cat": this.petCat(); break;
      case "elevator": this.openElevator(); break;
      case "mart": this.sfx("interact"); cb?.onOpenMart(t.fixture.aisle); break;
      case "vendor": this.sfx("interact"); cb?.onOpenVials(); break;
      case "storedoor": this.sfx("interact"); void this.travel(5); break;
      case "storeexit": this.sfx("interact"); void this.travel(1); break;
      case "desk": if (!this.net) { this.bubbles.say("player", this.playerHead, "The exchange needs the cafe server.", 2600); break; } this.sfx("interact"); cb?.onOpenExchange(); break;
      case "roomdoor": this.sfx("interact"); void this.home?.actions.leave().then((r) => { if (!r.ok) this.bubbles.say("player", this.playerHead, r.reason ?? "Can't leave.", 2400); }); break;
      case "roomitem": this.useRoomItem(t.item.uid); break;
      case "machine": this.sfx("interact"); if (t.machine.game) cb?.onOpenArcade(t.machine.game, t.machine.id); break;
      case "watch": this.sfx("interact"); cb?.onOpenArcade("roulette"); break;
      case "screen": this.sfx("click"); cb?.onChannel(); break;
      case "stars": this.roofWindow("stars"); break;
      case "photo": this.roofWindow("photo"); break;
      case "wall": this.roofWindow("wall"); break;
    }
  }

  // ------------------------------------------------------------- floors

  /** E at the elevator: the page opens its floor picker, which calls `travel` with the floor you chose. */
  private openElevator() {
    if (!this.net) {
      this.bubbles.say("player", this.playerHead, "The elevator needs the cafe server.", 2600);
      return;
    }
    this.sfx("interact");
    this.cb()?.onOpenFloors();
  }

  /** Floor 3 windows (telescope, photo stand, Polaroid Wall) all need the server. */
  private roofWindow(game: RooftopGame) {
    if (!this.net) {
      this.bubbles.say("player", this.playerHead, "That needs the cafe server.", 2600);
      return;
    }
    this.sfx("interact");
    this.cb()?.onOpenRooftop(game);
  }

  /** Ride the elevator to `to` (you must be standing at it; the server checks). The answer also arrives as a `floor:state` event. */
  async travel(to: Floor) {
    if (!this.net || this.floorBusy || this.shuttingDown) return;
    if (to === this.floor) return;
    this.floorBusy = true;
    const r = await this.net.goFloor(to);
    this.floorBusy = false;
    if (!r.ok && !this.shuttingDown) this.bubbles.say("player", this.playerHead, r.reason, 2600);
  }

  /** Move everything that depends on the floor: who is visible, seats, camera, where we stand. */
  private changeFloor(floor: Floor, x: number, y: number, players: PlayerState[], seats: FloorState["seats"] | null) {
    if (this.seated) { // moved away while seated (kicked out of a room, the owner left): stand up locally
      this.seats.stand(this.selfOcc);
      this.seated = null;
      this.avatar.setCrop();
    }
    this.floor = floor;
    this.lockView(false); // travelling always releases a held view
    for (const r of this.remotes.values()) { this.bubbles.clear(r.id); r.destroy(); }
    this.remotes.clear();
    if (seats) mergeRemoteSeats(this.seats, seats, this.selfOcc, (id) => this.evictNpc(id));
    for (const p of players) this.addRemote(p);
    this.refreshRemoteSeats();
    const body = this.hitbox.body as Phaser.Physics.Arcade.Body;
    body.enable = true;
    body.reset(x, y);
    const b = floorBounds(floor);
    const cam = this.cameras.main;
    this.fitCameraZoom(); // sets the bounds for this floor
    cam.centerOn(x, y);
    cam.fadeIn(350, 12, 8, 24);
    this.lastSent = { x: -1, y: -1, flip: false, moving: false, t: 0 };
    this.sfx("elevator");
  }

  /** E at something in your room: the server decides what it does (a TV changes channel, the fridge pours a drink...). */
  private useRoomItem(uid: string) {
    this.sfx("click");
    void this.home?.actions.use(uid).then((r) => {
      if (!r.ok) { this.bubbles.say("player", this.playerHead, r.reason, 2400); return; }
      if (r.act === "safe") this.floatText(`Vault: ${r.items} items, worth ${r.value.toLocaleString()} beans`, "#ffe080");
    });
  }

  private petCat() {
    this.cat.pet();
    this.sfx("purr");
    if (Math.random() < 0.35) this.time.delayedCall(450, () => this.sfx("meow"));
  }

  /** Put the cup down (it ran out, or we gave it away) and tell everyone. */
  private dropCup() {
    this.playerCup.hide();
    this.cupUntil = 0;
    this.net?.sendDrink(null);
  }

  private tryGift() {
    let near: Npc | null = null;
    let nd = NPC_RANGE;
    for (const npc of this.npcs) {
      const d = Math.hypot(this.hitbox.x - npc.x, this.hitbox.y - npc.y);
      if (d <= nd) { near = npc; nd = d; }
    }
    if (!near) return;
    const kind = this.playerCup.kind;
    if (!this.playerCup.visible || !kind) {
      this.bubbles.say("player", this.playerHead, "I need a drink to give!", 1800);
      return;
    }
    this.dropCup();
    const r = reactionFor(near.spec.id, kind, this.giftCount++);
    near.receiveGift(kind, r.line, r.loved);
    this.cb()?.onBeans(GIFT_BEANS, false);
    this.floatText(`+${GIFT_BEANS} beans`);
    this.sfx("gift");
  }

  private talkTo(npc: Npc) {
    const tr = TRADER_BY_NPC[npc.spec.id];
    if (tr && this.net) { npc.faceTowards(this.hitbox.x); this.cb()?.onTalkTrader(tr.id, npc.spec.id); return; } // the server answers with their live portfolio and a reply
    npc.talk();
  }

  /** A speech bubble over an NPC (the trader card's live reply). */
  npcSay(npcId: string, text: string) {
    this.npcs.find((n) => n.spec.id === npcId)?.say(text, 5200, "direct");
  }

  private onNpcClick(npc: Npc) {
    if (!this.inputEnabled) return;
    const d = Math.hypot(this.hitbox.x - npc.x, this.hitbox.y - npc.y);
    if (d <= NPC_RANGE + 40) this.talkTo(npc);
    else this.bubbles.say("player", this.playerHead, "Walk a bit closer!", 1800);
  }

  private sit(seat: Seat) {
    if (this.net) {
      // the server decides who gets the chair
      if (this.sitPending) return;
      this.sitPending = true;
      void this.net.sit(seat.id).then((r) => {
        this.sitPending = false;
        if (this.shuttingDown || this.seated) return;
        if (r.ok) this.finishSit(seat);
        else this.bubbles.say("player", this.playerHead, r.reason, 2600);
      });
      return;
    }
    if (!this.seats.sit(this.selfOcc, seat.id)) return;
    this.finishSit(seat);
  }

  private finishSit(seat: Seat) {
    if (this.net) {
      // the server already said yes: if a local NPC (Ollie) was in that chair, he gets up
      const holder = this.seats.occupantOf(seat.id);
      if (holder && holder !== this.selfOcc) {
        this.npcs.find((n) => n.id === holder)?.yieldSeat();
        if (this.seats.occupantOf(seat.id)) this.seats.stand(holder);
      }
      this.seats.sit(this.selfOcc, seat.id);
    }
    this.seated = seat;
    const body = this.hitbox.body as Phaser.Physics.Arcade.Body;
    body.enable = false;
    this.hitbox.setVelocity(0, 0);
    this.hitbox.setPosition(seat.x, seat.y - 4);
    this.sfx("sit");
    const arc = arcadeSeatInfo(seat.id);
    if (arc) this.time.delayedCall(450, () => { if (this.seated?.id === seat.id) this.cb()?.onOpenArcade(TABLE_GAME[arc.table]); });
    const party = partySeatInfo(seat.id);
    if (party) this.time.delayedCall(450, () => { if (this.seated?.id === seat.id) this.cb()?.onOpenParty(party.kind); }); // the lobby opens: bots fill the table if you are solo
    if (isRigSeat(seat.id)) this.time.delayedCall(450, () => { if (this.seated?.id === seat.id) this.cb()?.onOpenArcade("racer"); }); // buckle in, the race window opens
    if (seat.id.startsWith(GAME_SEAT_PREFIX)) {
      if (!this.net) this.world.dispatch({ type: "ttt", action: { type: "join", side: "X", by: this.selfOcc } }); // online: the server seats us
      this.time.delayedCall(450, () => { if (this.atGameTable()) this.cb()?.onOpenGame(); }); // the board comes to you
    }
  }

  private standUp() {
    const seat = this.seated;
    if (!seat) return;
    this.seats.stand(this.selfOcc);
    this.seated = null;
    this.sfx("stand");
    if (this.net) this.net.stand();
    else if (seat.id.startsWith(GAME_SEAT_PREFIX)) {
      this.world.dispatch({ type: "ttt", action: { type: "leave", by: this.selfOcc } });
    }
    const body = this.hitbox.body as Phaser.Physics.Arcade.Body;
    body.enable = true;
    body.reset(seat.exit.x, seat.exit.y);
    this.avatar.setCrop();
    this.lastSent.x = -1; // make sure our new position goes out right away
  }

  private emote(n: number) {
    const now = this.time.now;
    if (now - this.lastEmoteAt < 450) return;
    this.lastEmoteAt = now;
    this.bubbles.emote("player", this.playerHead, EMOTES[n], 2600);
    this.net?.sendEmote(n);
    this.sfx("emote");
  }

  // --------------------------------------------------------------- update

  /**
   * The camera zoom: the normal 2x (times the render scale), but never so far out that the view is bigger than the floor
   * you are on. Otherwise zooming the browser out (a bigger canvas) would show the neighbouring floors that sit beside this
   * one in the world. Only the active floor's rectangle is ever in view.
   */
  private fitCameraZoom() {
    if (this.viewLocked) return;
    const cam = this.cameras.main;
    const b = floorBounds(this.floor);
    const base = 2 * perfStore.profile.renderScale;
    const need = Math.max(cam.width / b.w, cam.height / (b.h + CAM_TOP));
    const zoom = Math.max(base, need);
    cam.setZoom(zoom);
    // the camera may scroll a HUD-width past the left wall and a chat-bar-height past the bottom wall, so the elevator, the
    // player and the E prompt at a floor edge are never hidden under the profile column or the chat bars
    const k = cam.width / Math.max(1, this.scale.displaySize.width || cam.width);
    const padL = Math.round((Math.min(HUD_LEFT_PX, cam.width * 0.46 + 12) * k) / zoom);
    const padB = Math.round((HUD_BOTTOM_PX * k) / zoom);
    const padR = this.floor === 6 ? Math.round((HUD_RIGHT_ROOM_PX * k) / zoom) : 0;
    cam.setBounds(b.x - padL, b.y - CAM_TOP, b.w + padL + padR, b.h + CAM_TOP + padB);
  }

  /** The live traders: send them to the Cafe / Arcade / home on the server's schedule, and keep each one's mood badge current. */
  private updateTraders(time: number) {
    if (time < this.traderTick || !this.traders.length) return;
    this.traderTick = time + 1000;
    const now = exchangeFeed.serverNow();
    this.traders.forEach((n, i) => {
      const want = traderFloor(i, now);
      if ((n.spec.floor ?? 7) !== want) {
        const spots = this.traderSpots[want];
        const lift = STAIRS[want].arrive;
        n.relocate(want, this.traderWorlds[want], spots.length ? spots : FLOOR7_WAYPOINTS, want === 7 ? { x: n.spec.home.x, y: n.spec.home.y } : { x: lift.x, y: lift.y });
      }
      const snap = exchangeFeed.npcs[TRADERS[i].id];
      if (!snap) { n.setBadge(null); return; }
      const mood = assess(snap, exchangeFeed.priceOf).mood;
      n.setBadge(MOOD_ICON[mood], MOOD_COLOR[mood]);
    });
  }

  /** Graphics / Performance mode: the camera zoom that matches the render scale, the frame cap, and which optional layers are drawn. */
  private applyPerf() {
    const p = perfStore.profile;
    this.fitCameraZoom();
    setFpsLimit(this.game, p.fpsCap);
    for (const o of this.children.list) {
      const key = (o as Phaser.GameObjects.Image).texture?.key;
      if (key === "vignette") (o as Phaser.GameObjects.Image).setVisible(p.vignette);
      else if (key === "glow") (o as Phaser.GameObjects.Image).setVisible(p.glow);
    }
    this.exchangeFloor?.setPerf(p);
  }

  update(time: number, delta: number) {
    perfStore.report(delta); // (Auto mode watches the frame rate and steps the level up or down)
    this.bubbles.update(time);
    // NPCs only think when the player is on their floor (a hidden floor costs nothing)
    for (const npc of this.npcs) if ((npc.spec.floor ?? 1) === this.floor || npc.spec.behavior === "barista") npc.update(time, delta);
    this.updateTraders(time);
    this.updateGroupTalks(time);
    this.cat.update(time, delta);
    this.weather.update(delta);
    for (const r of this.remotes.values()) r.update(time, delta);
    this.liveStep(time);
    this.roomWorld?.update(time);
    if (this.floor === 7) this.exchangeFloor?.update(time);
    if (this.floor === 8) setBoardText(this.boardLine());
    this.updateCompanion(time);

    if (this.playerCup.visible && time > this.cupUntil) this.dropCup();

    const k = this.keys;
    const { interact, gift, emotes, move: moveTapped } = this.takePresses();

    let dx = 0;
    let dy = 0;
    let target: Target | null = null;

    if (this.inputEnabled) {
      emotes.forEach((hit, n) => hit && this.emote(n));

      if (this.seated) {
        if (moveTapped) this.standUp();
        else if (interact) {
          const arc = this.arcadeSeat();
          if (isFireSeat(this.seated.id)) this.roofWindow("roast"); // E at the campfire: roast a marshmallow
          else if (arc) this.cb()?.onOpenArcade(TABLE_GAME[arc.table]); // E re-opens the table
          else if (isRigSeat(this.seated.id)) this.cb()?.onOpenArcade("racer"); // E in the rig: race again
          else if (partySeatInfo(this.seated.id)) this.cb()?.onOpenParty(partySeatInfo(this.seated.id)!.kind); // E re-opens the party table window
          else if (this.seated.id.startsWith("f2-ls-")) this.cb()?.onOpenArcade("sportsbook"); // E on a lounge couch: the Sportsbook comes to you
          else if (this.atGameTable()) this.cb()?.onOpenGame(); // E re-opens the board; walking away stands you up
          else this.standUp();
        }
      } else {
        dx = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0);
        dy = (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0);
        if (dx && dy) { dx *= Math.SQRT1_2; dy *= Math.SQRT1_2; }
        target = this.findTarget();
        if (gift) this.tryGift();
        if (interact && target) { this.activate(target); target = null; }
      }
    }
    let speed = SPEED * (this.live?.speedMult() ?? 1); // snack effects: Beast Mode +40%, Popstar +30%, honey bun burst
    const lv = this.live;
    if (lv && !this.seated) { // Dr. Sketchy's bottles: inverted controls, super-speed twitching, a slow moonwalk
      if (lv.hasVial("invert")) { dx = -dx; dy = -dy; }
      if (lv.hasVial("jitter")) { speed *= VIAL_MOVE.jitterSpeed; if (dx || dy) { dx += (Math.random() - 0.5) * 0.7; dy += (Math.random() - 0.5) * 0.7; } }
      if (lv.hasVial("slowmo")) speed *= VIAL_MOVE.slowSpeed;
    }
    if (!this.seated) this.hitbox.setVelocity(dx * speed, dy * speed);
    this.livePos?.(this.hitbox.x, this.hitbox.y, this.avatar.flipX);

    this.renderPlayer(time, dx !== 0 || dy !== 0, dx);
    this.sendPosition(time, dx !== 0 || dy !== 0);

    const text = this.inputEnabled ? this.promptFor(target) : "";
    if (text) {
      if (this.prompt.text !== text) this.prompt.setText(text);
      const bounce = Math.round(Math.sin(time / 220));
      this.prompt.setPosition(Math.round(this.hitbox.x), Math.round(this.hitbox.y) + 10 + bounce).setVisible(true);
    } else {
      this.prompt.setVisible(false);
    }
  }

  // ------------------------------------------------- shared state -> visuals

  private onWorld(state: WorldState, action: WorldAction | null) {
    if (this.weather.weather !== state.weather || action === null) this.weather.set(state.weather);
    if (this.jukeMood !== state.mood) {
      this.jukeMood = state.mood;
      this.jukeGlow.setTint(MOOD_GLOW[state.mood]);
    }
    this.drawTable(state.table);
    if (!this.world.isRemote) this.tableAi(state.table); // online, the server plays Theo's moves
    this.tableReactions(state.table);
  }

  private drawTable(t: TttState) {
    const c = this.tttTex.getContext();
    c.clearRect(0, 0, 19, 13);
    c.fillStyle = "#8a5a36";
    c.fillRect(0, 0, 19, 13);
    c.fillStyle = "#f4e4c1";
    c.fillRect(1, 1, 17, 11);
    c.fillStyle = "#8a5a36"; // grid lines
    [6, 12].forEach((x) => c.fillRect(x, 1, 1, 11));
    [4, 8].forEach((y) => c.fillRect(1, y, 17, 1));
    t.board.forEach((cell, i) => {
      if (!cell) return;
      const cx = 1 + (i % 3) * 6 + 1;
      const cy = 1 + Math.floor(i / 3) * 4;
      const px = (dx: number, dy: number, col: string) => { c.fillStyle = col; c.fillRect(cx + dx, cy + dy, 1, 1); };
      if (cell === "X") [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]].forEach(([dx, dy]) => px(dx, dy, "#d9622b"));
      else [[0, 0], [1, 0], [2, 0], [0, 1], [2, 1], [0, 2], [1, 2], [2, 2]].forEach(([dx, dy]) => px(dx, dy, "#3a6fb0"));
    });
    this.tttTex.refresh();
  }

  /** When the table's turn belongs to an NPC, it thinks for a moment and then plays. */
  private tableAi(t: TttState) {
    if (t.winner || !t.players.X || !t.players.O || this.aiPending) return;
    const who = t.players[t.turn];
    if (!who || !who.startsWith("npc:")) return;
    this.aiPending = true;
    this.time.delayedCall(750 + Math.random() * 650, () => {
      this.aiPending = false;
      const cur = this.world.getState().table;
      if (cur.winner || cur.players[cur.turn] !== who) return; // things changed while thinking
      const idx = chooseMove(cur.board, cur.turn);
      if (idx >= 0) this.world.dispatch({ type: "ttt", action: { type: "move", idx, by: who } });
    });
  }

  private tableReactions(t: TttState) {
    if (t.winner === this.lastWinner) return;
    this.lastWinner = t.winner;
    if (!t.winner) return;
    const theo = this.npcs.find((n) => `npc:${n.spec.id}` === GAME_NPC);
    if (!theo || (t.players.X !== GAME_NPC && t.players.O !== GAME_NPC)) return; // only when Theo was playing
    const mine = t.winner !== "draw" && t.players[t.winner] === GAME_NPC;
    theo.say(t.winner === "draw" ? "A draw! Again?" : mine ? "Ha! Got you. Rematch?" : "Well played! You got me.", 3600, "direct");
  }

  private startJukeboxNotes() {
    const j = JUKEBOX_SPOT;
    this.time.addEvent({
      delay: 1500,
      loop: true,
      callback: () => {
        if (this.floor !== 1 || Math.random() > perfStore.profile.fx) return; // (nobody sees them from another floor)
        const n = this.add
          .image(j.x + 8 + Math.random() * 16, j.y - 2, "mini_note")
          .setTint(MOOD_GLOW[this.jukeMood ?? "dusk"])
          .setDepth(90004)
          .setAlpha(0.9);
        this.tweens.add({
          targets: n, y: n.y - 26, x: n.x + (Math.random() - 0.5) * 14, alpha: 0, duration: 2200,
          ease: "Sine.easeOut", onComplete: () => n.destroy(),
        });
      },
    });
  }

  // ----------------------------------------------------------- multiplayer

  /** Switch the room to the server: shared world, other players, seats, chat bubbles. */
  private goOnline(net: NetClient) {
    const init = net.init;
    this.world.setRemote((a) => net.worldAction(a));
    this.world.load(init.world);
    this.paintPlayer(this.registry.get("pixels") as string[]);
    net.sendProfile(this.registry.get("pixels") as string[]); // in case the character changed while connecting

    mergeRemoteSeats(this.seats, init.seats, this.selfOcc, (id) => this.evictNpc(id));
    for (const p of init.players) this.addRemote(p);
    this.refreshRemoteSeats();
    this.showLocks(init.locks);
    this.showCrowns(init.crowns);

    this.offNet.push(
      net.on("player:joined", (p) => { this.addRemote(p); this.refreshRemoteSeats(); }),
      net.on("player:left", ({ id }) => {
        this.remotes.get(id)?.destroy();
        this.remotes.delete(id);
        this.bubbles.clear(id);
      }),
      net.on("player:profile", ({ id, pixels }) => this.remotes.get(id)?.setPixels(pixels)),
      net.on("player:drink", ({ id, kind }) => this.remotes.get(id)?.setDrink(kind)),
      net.on("player:afk", ({ id, on }) => this.remotes.get(id)?.setAfk(on)),
      net.on("player:pet", ({ id, pet, stage }) => this.remotes.get(id)?.setPet(pet, stage ?? 1)),
      net.on("moves", (list) => {
        for (const m of list) this.remotes.get(m.id)?.setTarget(m.x, m.y, m.flip, m.moving);
      }),
      net.on("emote", ({ id, n }) => {
        const r = this.remotes.get(id);
        if (r && EMOTES[n]) this.bubbles.emote(id, r.head, EMOTES[n], 2600);
      }),
      net.on("seats", (snap) => {
        mergeRemoteSeats(this.seats, snap, this.selfOcc, (id) => this.evictNpc(id));
        this.refreshRemoteSeats();
      }),
      net.on("chat", (m) => {
        const text = unescapeHtml(m.text);
        const ms = Math.min(8000, 3200 + text.length * 40);
        if (m.from === net.selfId) this.bubbles.say("player", this.playerHead, text, ms);
        else {
          const r = this.remotes.get(m.from);
          if (r) this.bubbles.say(m.from, r.head, text, ms);
        }
      }),
      net.on("world", (state) => this.world.load(state)),
      net.on("floor:state", (fs) => {
        if (this.seated) { this.seats.stand(this.selfOcc); this.seated = null; this.avatar.setCrop(); }
        this.changeFloor(fs.floor, fs.x, fs.y, fs.players, fs.seats);
      }),
      net.on("locks", (ids) => this.showLocks(ids)),
      net.on("crowns", (ids) => this.showCrowns(ids)),
      net.onClose(() => this.goSolo()),
    );
  }

  private showLocks(ids: string[]) {
    for (const [id, img] of this.padlocks) img.setVisible(ids.includes(id));
  }

  private showCrowns(ids: string[]) {
    this.selfCrowned = !!this.net && ids.includes(this.net.selfId);
    for (const [id, r] of this.remotes) r.setCrowned(ids.includes(id));
  }

  private addRemote(p: PlayerState) {
    if (p.id === this.net?.selfId) return;
    this.remotes.get(p.id)?.destroy();
    const r = new RemotePlayer(this, p);
    r.setCrowned(!!this.net?.crowns.includes(p.id));
    this.remotes.set(p.id, r);
  }

  /** Your companion pet follows you on every floor; inside a private room that already shows it among the pets let out, it stays in the room view. */
  private updateCompanion(time: number) {
    if (!this.companion) this.companion = new PetCompanion(this);
    const id = this.home?.home?.companion ?? null;
    if (!this.offReact && this.home) this.offReact = this.home.on("pet:react", (m) => { if (m.pet === this.companion?.petId) this.companion.react(m.kind); this.roomWorld?.reactPet(m.pet); });
    this.companion.setPet(id, id ? stageOf(this.home?.home?.petXp?.[id] ?? 0) : 1);
    const room = this.home?.room;
    const inRoomAlready = this.floor === 6 && !!id && !!room?.pets.includes(id);
    this.companion.update(time, this.hitbox.x, this.hitbox.y, !!this.seated, !inRoomAlready);
  }

  /** Make each remote player sit in the chair the server says they are in. */
  private refreshRemoteSeats() {
    for (const [id, r] of this.remotes) {
      const seatId = this.seats.seatOf(`player:${id}`);
      r.seat = seatId ? this.seatMap.get(seatId) ?? this.roomWorld?.seatById(seatId) ?? null : null;
    }
  }

  private evictNpc(occupant: string) {
    this.npcs.find((n) => n.id === occupant)?.yieldSeat();
  }

  /** Our position, at most MOVE_HZ times a second and only when something changed. */
  private sendPosition(time: number, moving: boolean) {
    if (!this.net || this.seated) return;
    const x = Math.round(this.hitbox.x);
    const y = Math.round(this.hitbox.y);
    const flip = this.avatar.flipX;
    const l = this.lastSent;
    if (x === l.x && y === l.y && moving === l.moving && flip === l.flip) return;
    if (time - l.t < 1000 / MOVE_HZ && moving === l.moving) return; // throttle (a stop is sent at once)
    this.lastSent = { x, y, flip, moving, t: time };
    this.net.sendMove(x, y, flip, moving);
  }

  /** The connection dropped: keep playing alone, like before the server existed. */
  private goSolo() {
    if (!this.net || this.shuttingDown) return;
    this.companion?.destroy(); this.companion = null; this.offReact?.(); this.offReact = null;
    this.net = null;
    this.selfCrowned = false;
    if (this.floor !== 1) this.changeFloor(1, STAIRS[1].arrive.x, STAIRS[1].arrive.y, [], null); // the Arcade and Rooftop need the server
    this.showLocks([]);
    this.offNet.forEach((f) => f());
    this.offNet = [];
    this.remotes.forEach((r) => { this.bubbles.clear(r.id); r.destroy(); });
    this.remotes.clear();
    for (const [, who] of Object.entries(this.seats.snapshot())) {
      if (who.startsWith("player:") && who !== this.selfOcc) this.seats.stand(who);
    }
    this.world.setRemote(null);
    const w = this.world.getState();
    this.world.load({ ...w, table: newTable() });
    this.world.dispatch({ type: "ttt", action: { type: "join", side: "O", by: GAME_NPC } });
    if (this.atGameTable()) this.world.dispatch({ type: "ttt", action: { type: "join", side: "X", by: this.selfOcc } });
    this.bubbles.say("player", this.playerHead, "Lost the connection. Playing solo.", 3600);
  }

  private renderPlayer(time: number, moving: boolean, dx: number) {
    const { minY, maxY } = this.art;
    const { x, y } = this.hitbox;
    // giant and tiny bobbleheads: the whole avatar scales, and a bobbling head wobbles it side to side
    const lvv = this.live, big = (lvv?.hasVial("giant") ? VIAL_MOVE.giantScale : 1) * (lvv?.hasVial("tiny") ? VIAL_MOVE.tinyScale : 1);
    this.avatar.setAngle(big !== 1 ? Math.sin(time / 170) * 6 : 0);

    if (this.seated) {
      const seat = this.seated;
      const pose = sitPose(minY, maxY);
      this.avatar
        .setCrop(0, 0, GRID, pose.cropH)
        .setFlipX(seat.flipX)
        .setScale(big)
        .setPosition(seat.x, seat.y + pose.lift)
        .setDepth(seat.depth);
      this.shadow.setVisible(false);
    } else {
      // little hop while walking, a gentle squash on each step
      const phase = Math.abs(Math.sin(time / 95));
      const hop = moving ? Math.round(phase * 3) : 0;
      const moon = !!this.live?.hasVial("slowmo"); // the moonwalk: you face the way you came from
      if (dx !== 0) this.avatar.setFlipX(moon ? dx > 0 : dx < 0);
      const feet = GRID - 1 - maxY; // empty rows under the art, so feet touch the floor
      this.avatar
        .setScale((moving ? 1 + (1 - phase) * 0.04 : 1) * big, (moving ? 1 - (1 - phase) * 0.06 : 1) * big)
        .setPosition(Math.round(x), Math.round(y) + 4 + feet - hop)
        .setDepth(y + 4);
      this.shadow.setVisible(true).setPosition(Math.round(x), Math.round(y) + 2).setScale(1 - hop * 0.06).setDepth(y + 3);
    }

    const artTop = this.avatar.y - (GRID - minY) * big;
    this.label.setPosition(Math.round(this.avatar.x), Math.round(artTop) - 4).setDepth(80000);
    // a tiny cup next to the name shows which drink you are holding
    if (this.playerCup.visible && this.playerCup.kind) {
      this.badge
        .setTexture(`cup_${this.playerCup.kind}`)
        .setVisible(true)
        .setPosition(Math.round(this.label.x - this.label.width / 2 - 6), Math.round(this.label.y - this.label.height / 2))
        .setDepth(80001);
    } else this.badge.setVisible(false);
    if (this.selfCrowned) {
      this.crown
        .setVisible(true)
        .setPosition(Math.round(this.label.x + this.label.width / 2 + 7), Math.round(this.label.y - this.label.height / 2) - 1)
        .setDepth(80001);
    } else this.crown.setVisible(false);
    const afk = !!this.net?.selfAfk;
    this.afkTag.setVisible(afk);
    let stack = this.label.y - this.label.height - 2;
    if (afk) { this.afkTag.setPosition(Math.round(this.label.x), Math.round(stack)).setDepth(80002); stack -= 16; }
    const king = !!this.live && this.live.isKing(this.live.selfId);
    this.kingTag.setVisible(king); this.kingCrown.setVisible(king);
    if (king) {
      this.kingTag.setPosition(Math.round(this.label.x), Math.round(stack)).setDepth(80003).setAlpha(0.8 + 0.2 * Math.sin(time / 180));
      this.kingCrown.setPosition(Math.round(this.label.x), Math.round(stack - 15)).setDepth(80003);
    }
    const handY = artTop + (maxY - minY + 1) * 0.62;
    this.playerCup.follow(this.avatar.x + (this.avatar.flipX ? -9 : 9), handY, this.avatar.depth + 1, time);
  }
}
