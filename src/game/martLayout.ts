// Yes Frills & Beyond: the superstore on Floor 5 (grocery racks, glass-door coolers, a slushie machine, a Home & Electronics
// section with catalogue kiosks, and three checkout registers) and its glass-door storefront on Floor 1. All positions are
// WORLD pixels. Shared by the scene, the bean-rain spawner and the layout tests.
import { COUNTER, GUESTBOOK_SPOT, JUKEBOX_SPOT, OUTFIT_STAND, PRIVATE_TABLES, SOFAS, COFFEE_TABLE, TABLES } from "./layout.ts";
import { TILE, WALL_H, WORLD_H, WORLD_W } from "./constants.ts";
import { FLOOR5_X, STAIRS, STORE_DOOR_1, STORE_DOOR_5 } from "../shared/floors.ts";
import type { Aisle } from "../shared/mart.ts";
import type { Box } from "./partyLayout.ts";

const X5 = FLOOR5_X;
export type MartFixture = { id: string; aisle: Aisle; art: string; x: number; y: number; w: number; h: number; solid: Box; spot: { x: number; y: number }; label: string; sign: string };
export type StoreProp = { id: string; art: string; x: number; y: number; solid: Box };

const cooler = (id: string, x: number): MartFixture => ({ id, aisle: "cooler", art: "mart_cooler", x: X5 + x, y: 44, w: 48, h: 76, solid: { x: X5 + x + 2, y: 84, w: 46, h: 36 }, spot: { x: X5 + x + 24, y: 154 }, label: "browse the drinks cooler", sign: "" });
const rackRow = (id: string, y: number): MartFixture => ({ id, aisle: "rack", art: "mart_rack", x: X5 + 196, y, w: 56, h: 72, solid: { x: X5 + 198, y: y + 36, w: 52, h: 34 }, spot: { x: X5 + 308, y: y + 96 }, label: "browse the grocery and snack shelves", sign: "" });
const register = (id: string, x: number): MartFixture => ({ id, aisle: "register", art: "mart_counter", x: X5 + x, y: 640, w: 120, h: 48, solid: { x: X5 + x + 2, y: 658, w: 116, h: 26 }, spot: { x: X5 + x + 60, y: 712 }, label: "check out: scratchers, toys and the register", sign: "" });
const kiosk = (id: string, x: number): MartFixture => ({ id, aisle: "home", art: "store_kiosk", x: X5 + x, y: 262, w: 40, h: 64, solid: { x: X5 + x + 2, y: 296, w: 36, h: 28 }, spot: { x: X5 + x + 20, y: 352 }, label: "browse the Home, Electronics & Decor catalogue", sign: "HOME & DECOR" });

/** Everything you can walk up to and press E at. */
export const MART_FIXTURES: MartFixture[] = [
  cooler("cooler-a", 420), cooler("cooler-b", 564),
  rackRow("rack-a", 190), rackRow("rack-b", 320), rackRow("rack-c", 450),
  { id: "slushie", aisle: "slushie", art: "mart_slushie", x: X5 + 836, y: 130, w: 44, h: 60, solid: { x: X5 + 838, y: 156, w: 40, h: 32 }, spot: { x: X5 + 808, y: 214 }, label: "pour a Brainfreeze slushie", sign: "SLUSH" },
  kiosk("kiosk-a", 700), kiosk("kiosk-b", 880),
  register("register-a", 300), register("register-b", 460), register("register-c", 620),
];

/** Scenery that is solid but not interactive: the rest of the coolers and shelves, and the electronics demo floor. */
export const STORE_PROPS: StoreProp[] = [
  ...[468, 516, 612, 660].map((x): StoreProp => ({ id: `cooler-${x}`, art: "mart_cooler", x: X5 + x, y: 44, solid: { x: X5 + x + 2, y: 84, w: 46, h: 36 } })),
  ...[190, 320, 450].flatMap((y) => [252, 308, 364].map((x): StoreProp => ({ id: `rack-${y}-${x}`, art: "mart_rack", x: X5 + x, y, solid: { x: X5 + x + 2, y: y + 36, w: 52, h: 34 } }))),
  { id: "console-ps5", art: "store_console_ps5", x: X5 + 690, y: 392, solid: { x: X5 + 692, y: 420, w: 44, h: 22 } },
  { id: "console-xbox", art: "store_console_xbox", x: X5 + 770, y: 392, solid: { x: X5 + 772, y: 420, w: 44, h: 22 } },
  { id: "demo-sofa", art: "sofa_front", x: X5 + 700, y: 488, solid: { x: X5 + 700, y: 488, w: 96, h: 36 } },
  { id: "demo-arcade", art: "cab_fighter", x: X5 + 850, y: 440, solid: { x: X5 + 852, y: 472, w: 40, h: 28 } },
  { id: "demo-dj", art: "party_dj", x: X5 + 828, y: 500, solid: { x: X5 + 834, y: 528, w: 84, h: 22 } },
];
/** Potted plants and the like (base positions). */
export const STORE_PLANTS: [number, number][] = [[X5 + 62, 740], [X5 + 962, 566], [X5 + 962, 150], [X5 + 150, 150], [X5 + 600, 560], [X5 + 680, 610]];

// ---- the secret back room: a dim alcove in the bottom-right corner, behind a beaded curtain. Dr. Sketchy sells vials here. ----
/** Its walls (a doorway on the west side, between y 660 and 712, closed only by the curtain). */
export const ALLEY_WALLS: Box[] = [
  { x: X5 + 844, y: 588, w: 148, h: 12 }, // north wall
  { x: X5 + 844, y: 588, w: 12, h: 72 }, // west wall, above the doorway
  { x: X5 + 844, y: 712, w: 12, h: 24 }, // west wall, below it
];
export const ALLEY_CURTAIN = { x: X5 + 846, y: 660, w: 10, h: 52 };
/** The crate table Dr. Sketchy deals from, and where you stand to deal with him. */
export const VENDOR_TABLE = { art: "store_vials", x: X5 + 896, y: 636, solid: { x: X5 + 898, y: 654, w: 60, h: 20 } };
export const VENDOR_SPOT = { x: X5 + 926, y: 696 };
export const VENDOR_HOME = { x: X5 + 928, y: 626 };
export const STORE_TVS = [X5 + 720, X5 + 800, X5 + 880].map((x) => ({ x, y: 30, w: 64, h: 40 }));
export const STORE_SIGN = { x: X5 + 512, y: 34, text: "YES FRILLS & BEYOND" };
/** The big yellow aisle signs hanging over each section: [text, x, y]. */
export const STORE_SIGNS: [string, number, number][] = [
  ["DRINKS", X5 + 560, 138], ["GROCERY & SNACKS", X5 + 308, 176], ["HOME & ELECTRONICS", X5 + 800, 236], ["CHECKOUT", X5 + 460, 628],
];
/** The clerk stands behind the middle register. */
export const CLERK_HOME = { x: X5 + 520, y: 628 };
export const plantBox = ([x, y]: [number, number]): Box => ({ x: x - 8, y: y - 12, w: 16, h: 12 });

/** Floor 5's solid furniture and walls (what NPCs and bean-less paths avoid; the layout test uses it too). */
export function floor5Solids(): Box[] {
  return [
    { x: X5, y: 0, w: WORLD_W, h: WALL_H }, { x: X5, y: 0, w: TILE, h: WORLD_H }, { x: X5 + WORLD_W - TILE, y: 0, w: TILE, h: WORLD_H }, { x: X5, y: WORLD_H - TILE, w: WORLD_W, h: TILE },
    STAIRS[5].solid, ...MART_FIXTURES.map((f) => f.solid), ...STORE_PROPS.map((p) => p.solid), ...STORE_PLANTS.map(plantBox), ...ALLEY_WALLS, VENDOR_TABLE.solid,
  ];
}

// ---- the Floor 1 storefront ----------------------------------------------------------------------------------------------
/** The glass-door front of Yes Frills & Beyond on Floor 1, along the right wall where the old corner shop was. */
export const STORE_FRONT = { x: 848, y: 232, w: 128, h: 96, solid: { x: 850, y: 276, w: 124, h: 50 }, spot: STORE_DOOR_1.spot, sign: "YES FRILLS & BEYOND", sub: "SUPERSTORE ▸ HOME · SNACKS · ELECTRONICS" };
/** The glass doors just inside the superstore: walk up and press E to go back out to the cafe. */
export const STORE_EXIT = { x: X5 + 44, y: 700, w: 96, h: 40, spot: STORE_DOOR_5.spot };

/** Floor 1 plants, [x, y of the base] (the scene draws the same ones). */
export const FLOOR1_PLANTS: [number, number][] = [[62, 740], [962, 740], [962, 150], [456, 168], [452, 726], [580, 726], [662, 372]];

/** All of Floor 1's furniture and walls as boxes (what bean drops and the layout tests keep clear of). */
export function floor1Solids(): Box[] {
  const out: Box[] = [
    { x: 0, y: 0, w: WORLD_W, h: WALL_H }, { x: 0, y: 0, w: TILE, h: WORLD_H }, { x: WORLD_W - TILE, y: 0, w: TILE, h: WORLD_H }, { x: 0, y: WORLD_H - TILE, w: WORLD_W, h: TILE },
    { x: COUNTER.col0 * TILE, y: COUNTER.row * TILE, w: (COUNTER.col1 - COUNTER.col0 + 1) * TILE, h: TILE },
    { x: TILE, y: WALL_H, w: 12 * TILE, h: 2 * TILE },
    JUKEBOX_SPOT.solid, OUTFIT_STAND.solid, STAIRS[1].solid, STORE_FRONT.solid,
    { x: COFFEE_TABLE.x + 4, y: COFFEE_TABLE.y + 8, w: 48, h: 18 },
    { x: GUESTBOOK_SPOT.x, y: GUESTBOOK_SPOT.y, w: 24, h: 18 },
  ];
  for (const [col, row] of TABLES) out.push({ x: col * TILE + 6, y: row * TILE + 22, w: 52, h: 28 });
  for (const t of PRIVATE_TABLES) out.push({ x: t.x + 6, y: t.y + 22, w: t.w - 12, h: 28 });
  for (const s of SOFAS) out.push({ x: s.x, y: s.y + 4, w: 96, h: 36 });
  for (const [x, y] of FLOOR1_PLANTS) out.push({ x: x - 8, y: y - 12, w: 16, h: 12 });
  return out;
}
