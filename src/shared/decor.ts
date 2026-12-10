// Yes Frills & Beyond home decor and the private room: the catalogue, the modular room plan, wall / floor / scenery styles, and
// the layered placement rules (pure, so the server and the browser agree). Everything costs fictional Cafe Beans: never bought
// with real money, cashed out or traded.
import { FLOOR6_X, ROOM_ARENA } from "./floors.ts";
import { MAX_PETS_OUT, PET_BY_ID, SECRET_PET, SNACK_BY_ID, SNACK_MAX, clampXp, completionist } from "./pets.ts";

// ------------------------------------------------------------------------------------------------ the room grid
export const CELL = 32;
/** Rooms are built from 9x9 squares ("chunks"). The starter room is two of them side by side (18x9); a Wing is one more. */
export const CHUNK = 9;
export const WALL_ROWS = 3; // a wall is three cells tall (upper, middle and lower wall slots)
export type Wing = [number, number]; // chunk coordinates: chunk (cx, cy) covers floor cells x in [cx*9, cx*9+9), y in [cy*9, cy*9+9)
export const BASE_CHUNKS: readonly Wing[] = [[0, 0], [1, 0]];
export const ROOM = { cols: 18, rows: 9, wallRows: WALL_ROWS };
export const MAX_WINGS = 8;
/** Where wings may go (so a room always fits inside the arena on Floor 6). */
export const WING_LIMITS = { minX: -4, maxX: 6, minY: -5, maxY: 5 };
/** Price of the next wing, by how many you already have (or have bought). Cafe Beans only. */
export const WING_PRICES = [3000, 4200, 5600, 7200, 9000, 11000, 13500, 16000];
export const wingPrice = (have: number) => WING_PRICES[Math.max(0, Math.min(WING_PRICES.length - 1, have))];

/** World x of the starter room's left edge, and of the top of its first floor row (floor cell (0, 0)). */
export const roomX0 = () => FLOOR6_X + ROOM_ARENA.ox * CELL;
export const FLOOR_TOP = ROOM_ARENA.oy * CELL;
export const cellX = (c: number) => roomX0() + c * CELL;
export const floorCellY = (r: number) => FLOOR_TOP + r * CELL;
/** World y of the top of a wall slot: `baseRow` is the floor row the wall stands on, `wr` is 0 (top) to 2 (bottom). */
export const wallCellY = (baseRow: number, wr: number) => floorCellY(baseRow) - WALL_ROWS * CELL + wr * CELL;
/** The door on the left wall of the starter room: you arrive a few steps inside it, and press E beside it to leave. */
export const DOOR = { spot: { x: roomX0() + 22, y: floorCellY(4) + 16 }, arrive: { x: roomX0() + 70, y: floorCellY(4) + 16 }, reach: 46 };
/** Floor cells next to the door that no solid furniture may cover (so nobody gets walled in). */
export const LANDING = { x: 0, y: 3, w: 3, h: 3 };
export const MAX_PLACED = 40; // plus 12 for every wing
export const maxPlaced = (wings: readonly Wing[]) => MAX_PLACED + 12 * wings.length;
export const MAX_OWNED = 6; // of any one decor item
export const MAX_GUESTS = 10;
export const INVITE_MS = 120_000;

export const chunkKey = (cx: number, cy: number) => `${cx},${cy}`;
export type Plan = { chunks: Wing[]; has: (cx: number, cy: number) => boolean; floorAt: (x: number, y: number) => boolean };
/** The shape of a room: the starter chunks plus its wings. A floor cell exists when its chunk does. */
export function planOf(wings: readonly Wing[]): Plan {
  const chunks: Wing[] = [...BASE_CHUNKS.map((c) => [c[0], c[1]] as Wing), ...wings.map((w) => [w[0], w[1]] as Wing)];
  const set = new Set(chunks.map((c) => chunkKey(c[0], c[1])));
  const has = (cx: number, cy: number) => set.has(chunkKey(cx, cy));
  return { chunks, has, floorAt: (x, y) => has(Math.floor(x / CHUNK), Math.floor(y / CHUNK)) };
}
const NEIGHBOURS: { side: "north" | "south" | "east" | "west"; dx: number; dy: number }[] = [
  { side: "north", dx: 0, dy: -1 }, { side: "south", dx: 0, dy: 1 }, { side: "east", dx: 1, dy: 0 }, { side: "west", dx: -1, dy: 0 },
];
/** Which sides of a chunk are outside walls (no chunk beside it). A side with a neighbour is an open archway. */
export function exposedSides(plan: Plan, cx: number, cy: number) {
  return { north: !plan.has(cx, cy - 1), south: !plan.has(cx, cy + 1), east: !plan.has(cx + 1, cy), west: !plan.has(cx - 1, cy) };
}
/** Why a wing can't go at chunk (cx, cy), or null. */
export function wingError(wings: readonly Wing[], cx: unknown, cy: unknown): string | null {
  if (typeof cx !== "number" || typeof cy !== "number" || !Number.isInteger(cx) || !Number.isInteger(cy)) return "Bad spot.";
  if (wings.length >= MAX_WINGS) return `You can build at most ${MAX_WINGS} extra wings.`;
  if (cx < WING_LIMITS.minX || cx > WING_LIMITS.maxX || cy < WING_LIMITS.minY || cy > WING_LIMITS.maxY) return "That's too far from the main room.";
  const plan = planOf(wings);
  if (plan.has(cx, cy)) return "There's already a room there.";
  if (cx === -1 && cy === 0) return "The front door is on that side.";
  if (!NEIGHBOURS.some((n) => plan.has(cx + n.dx, cy + n.dy))) return "A new wing has to join one of your rooms.";
  return null;
}
export type WingSpot = { cx: number; cy: number; side: "north" | "south" | "east" | "west"; from: Wing };
/** Every place a new 9x9 wing could attach: `side` is the side of the existing room it joins (North of it, South of it...). */
export function wingSpots(wings: readonly Wing[]): WingSpot[] {
  const plan = planOf(wings);
  const out: WingSpot[] = [];
  for (const c of plan.chunks) for (const n of NEIGHBOURS) {
    const cx = c[0] + n.dx, cy = c[1] + n.dy;
    if (out.some((o) => o.cx === cx && o.cy === cy)) continue;
    if (!wingError(wings, cx, cy)) out.push({ cx, cy, side: n.side, from: c });
  }
  return out;
}
/** World rectangle of a chunk's floor. */
export const chunkRect = (cx: number, cy: number) => ({ x: cellX(cx * CHUNK), y: floorCellY(cy * CHUNK), w: CHUNK * CELL, h: CHUNK * CELL });

// ------------------------------------------------------------------------------------------------ the catalogue
export type DecorCat = "Gaming & Electronics" | "Lighting & Windows" | "Furniture & Carpets" | "Exotic & High-Roller" | "Cozy & Aesthetic";
/** rug = layer 0 (under everything), floor = layer 1 (solid furniture), top = layer 2 (sits on a desk, table or shelf), wall = layer 3. */
export type DecorKind = "floor" | "wall" | "rug" | "top";
export type DecorAct = "cycle" | "shoot" | "drink" | "play" | "safe" | "feed" | "none";
export type DecorTier = "Starter" | "Mid" | "Premium" | "Exotic";
/** How much of a window item is frame (px): what is left in the middle is the glass opening cut through the wall. */
export type Inset = { l: number; t: number; r: number; b: number };
export type DecorDef = {
  id: string; name: string; price: number; cat: DecorCat; kind: DecorKind; w: number; h: number; seats: number;
  act: DecorAct; states: number; blurb: string; verb?: string;
  /** Floor furniture with a flat top: tabletop items can sit on it. */
  surface: boolean;
  /** A tabletop item that may also stand on the bare floor (older items kept this so rooms built before layers still work). */
  floorOk: boolean;
  /** An entry-level piece (50-150 beans) added so new players have something to buy early. Kept out of Mystery Box prize pools so the box odds stay as they were. */
  starter?: boolean;
  /** A window: the wall is cut away inside the frame so the outdoor scenery shows through. */
  win?: Inset;
  /** An opaque, switchable display: the inset leaves the live viewport inside the bezel (nothing is cut out of the wall). */
  screen?: Inset;
};
type Opts = Partial<Pick<DecorDef, "seats" | "act" | "states" | "verb" | "surface" | "floorOk" | "win" | "screen" | "starter">>;

const D = (id: string, name: string, price: number, cat: DecorCat, kind: DecorKind, w: number, h: number, blurb: string, o: Opts = {}): DecorDef =>
  ({ id, name, price, cat, kind, w, h, blurb, seats: o.seats ?? 0, act: o.act ?? "none", states: o.states ?? 1, verb: o.verb, surface: o.surface ?? false, floorOk: o.floorOk ?? false, win: o.win, screen: o.screen, ...(o.starter ? { starter: true } : {}) });
const G = "Gaming & Electronics", L = "Lighting & Windows", F = "Furniture & Carpets", X = "Exotic & High-Roller", Z = "Cozy & Aesthetic";
const inset = (n: number, t = n, r = n, b = n): Inset => ({ l: n, t, r, b });

export const DECOR: DecorDef[] = [
  D("ps5", "PS5 Console Setup", 1800, G, "top", 1, 1, "A compact white console tower with a blue glow. Sits on a desk or TV stand.", { act: "cycle", states: 2, verb: "Power", floorOk: true }),
  D("xbox", "Xbox Series Tower Setup", 1700, G, "top", 1, 1, "A compact matte black tower with a green glow. Sits on a desk or TV stand.", { act: "cycle", states: 2, verb: "Power", floorOk: true }),
  D("tv65", "65\" 4K OLED Wall TV", 3200, G, "wall", 4, 2, "Wall-mounted with animated ambient screens. Five channels.", { act: "cycle", states: 6, verb: "Change channel" }),
  D("gamingdesk", "Dual-Monitor RGB Gaming Desk & Chair", 2400, G, "floor", 3, 2, "Two RGB monitors, a glowing keyboard and a racing chair you can sit in.", { seats: 1 }),
  D("miniarcade", "Mini Arcade Cabinet", 1500, G, "floor", 1, 2, "A tiny cabinet with a very big high score.", { act: "play", verb: "Play" }),
  D("ledstrip", "RGB LED Strip Lights", 400, L, "wall", 6, 1, "A neon glow along the wall. Tap to change the colour.", { act: "cycle", states: 9, verb: "Change colour" }),
  D("neon_pixel", "Neon Sign: PIXEL", 650, L, "wall", 3, 1, "Hot pink block letters.", { act: "cycle", states: 2, verb: "Switch" }),
  D("neon_gg", "Neon Sign: GG", 600, L, "wall", 3, 1, "For the good games.", { act: "cycle", states: 2, verb: "Switch" }),
  D("neon_palm", "Neon Sign: Palm", 700, L, "wall", 2, 2, "A palm tree in sunset pink and teal.", { act: "cycle", states: 2, verb: "Switch" }),
  D("neon_bolt", "Neon Sign: Lightning", 700, L, "wall", 2, 2, "A yellow lightning bolt.", { act: "cycle", states: 2, verb: "Switch" }),
  D("lamp", "Floor Standing Lamp", 250, L, "floor", 1, 1, "A warm reading lamp.", { act: "cycle", states: 2, verb: "Switch" }),
  D("skyline", "Wide Picture Window", 1100, L, "wall", 4, 2, "A wide white-framed window. Whatever scenery you own shows right through the glass.", { win: inset(6) }),
  D("penthouse", "Floor-to-Ceiling Penthouse Window", 5200, L, "wall", 6, 3, "A full panoramic three-pane window over your scenery.", { win: inset(8) }),
  D("sectional", "Plush Sectional Couch", 2600, F, "floor", 4, 2, "Seats three. Extremely plush.", { seats: 3 }),
  D("beanbag", "Beanbag Chair", 300, F, "floor", 1, 1, "Sit down and sink.", { seats: 1 }),
  D("coffeetable", "Coffee Table", 350, F, "floor", 2, 1, "For drinks and controllers. Small things sit on top.", { surface: true }),
  D("kingbed", "King Bed", 3400, F, "floor", 3, 2, "Plenty of room for two.", { seats: 2 }),
  D("loftbed", "Loft Bed", 2200, F, "floor", 2, 2, "A bed up high with a desk chair underneath.", { seats: 1 }),
  D("bookshelf", "Bookshelf / Display Rack", 700, F, "floor", 2, 1, "Books, plants and trophies. Display pieces go on top.", { surface: true }),
  D("rug_checker", "Checkered Area Carpet", 250, F, "rug", 4, 3, "Cream and red checks.", {}),
  D("rug_persian", "Persian Area Carpet", 900, F, "rug", 5, 3, "Deep red with a gold border.", {}),
  D("rug_grid", "Neon Grid Area Carpet", 700, F, "rug", 4, 3, "A synthwave grid that glows.", {}),
  D("monstera", "Indoor Potted Monstera", 220, F, "floor", 1, 1, "Big split leaves.", {}),
  D("palm", "Indoor Potted Palm", 320, F, "floor", 1, 1, "A little indoor jungle.", {}),
  D("aquarium", "Saltwater Aquarium Tank", 6500, X, "floor", 3, 1, "Animated swimming fish. Tap to feed them.", { act: "feed", verb: "Feed the fish" }),
  D("trophy", "Golden Cafe Bean Trophy Pedestal", 9000, X, "floor", 1, 1, "The ultimate flex: a giant golden bean.", {}),
  D("hoop", "Indoor Mini Basketball Hoop", 3000, X, "floor", 2, 2, "Shoot some hoops. Swish!", { act: "shoot", verb: "Shoot a hoop" }),
  D("dj", "DJ Turntable Booth", 4800, X, "floor", 3, 1, "Two decks and a mixer. Drop the beat.", { act: "cycle", states: 2, verb: "Drop the beat" }),
  D("minifridge", "Mini Fridge", 1200, X, "floor", 1, 1, "Free cold drinks, forever.", { act: "drink", verb: "Grab a cold drink" }),
  D("safe", "Golden Vault Safe", 8500, X, "floor", 1, 1, "A gleaming golden safe. Look, don't touch.", { act: "safe", verb: "Open the vault" }),
  // ---- electronics & streaming
  D("streamrig", "Dual-PC Streaming Rig + Ring Light", 3800, G, "floor", 3, 2, "Two towers, two monitors and a glowing ring light. Go live!", { seats: 1, act: "cycle", states: 2, verb: "Go live" }),
  D("ultrawide", "Wall-Mounted Ultrawide Curved Monitor", 2600, G, "wall", 5, 2, "A sweeping curved screen with four modes.", { act: "cycle", states: 4, verb: "Change mode" }),
  D("crtgc", "Retro CRT TV + GameCube-Style Console", 1400, G, "top", 2, 1, "A chunky CRT, a little purple console and two games. Sits on a desk or TV stand.", { act: "cycle", states: 3, verb: "Change game", floorOk: true }),
  D("soundbar", "Smart Home Soundbar & Subwoofer", 1900, G, "top", 2, 1, "Equaliser lights and a little sub. Sits on a TV stand or shelf.", { act: "cycle", states: 2, verb: "Turn it up", floorOk: true }),
  D("hologram", "Hologram Globe Projector", 3600, G, "top", 1, 1, "A spinning hologram Earth floating above its base.", { act: "cycle", states: 2, verb: "Project", floorOk: true }),
  // ---- luxury & exotic flex
  D("koipond", "Indoor Koi Pond Floor Feature", 7500, X, "floor", 4, 3, "A stone pond with lilies and a lazy school of koi.", { act: "feed", verb: "Feed the koi" }),
  D("espressobar", "Gold-Plated Espresso Bar", 6200, X, "floor", 3, 1, "A gleaming gold machine that pours free hot drinks.", { act: "drink", verb: "Pull a free shot" }),
  D("pooltable", "Neon Billiards / Pool Table", 5600, X, "floor", 4, 2, "A glowing green table with neon rails.", { act: "play", verb: "Break the rack" }),
  D("puttinggreen", "Indoor Putting Green", 2300, X, "rug", 4, 2, "A strip of turf with a flag and a hole. Walk right over it.", { act: "shoot", verb: "Sink a putt" }),
  D("sneakerwall", "Floor-to-Ceiling Sneaker & Trophy Display Wall", 4200, X, "wall", 4, 3, "Lit shelves of sneakers and golden trophies.", {}),
  D("laser", "Laser Light Show Projector", 3300, X, "top", 1, 1, "Sweeping laser beams across the whole room.", { act: "cycle", states: 3, verb: "Start the show", floorOk: true }),
  // ---- cozy & aesthetic
  D("lavalamp", "Lava Lamp", 450, Z, "top", 1, 1, "Slow, hypnotic blobs. Sits on any table or shelf.", { act: "cycle", states: 2, verb: "Switch", floorOk: true }),
  D("recordplayer", "Record Player + Vinyl Crate", 1100, Z, "top", 2, 1, "A spinning record and a crate of vinyl.", { act: "cycle", states: 2, verb: "Drop the needle", floorOk: true }),
  D("cloudceiling", "LED Cloud Ceiling Panel", 1800, Z, "wall", 4, 1, "A fluffy cloud that glows in any colour.", { act: "cycle", states: 9, verb: "Change colour" }),
  D("bearchair", "Plush Bear Lounge Chair", 900, Z, "floor", 2, 2, "A giant teddy bear you can sit in.", { seats: 1 }),
  D("mural", "Custom Pixel Art Wall Mural", 1500, Z, "wall", 6, 3, "A huge pixel-art wall painting. Pick one of four scenes.", { act: "cycle", states: 4, verb: "Change the mural" }),
  // ---- surfaces, tabletop pieces and wall hangings (layers)
  D("desk", "Oak Writing Desk", 800, F, "floor", 3, 2, "A broad desk with room on top for a console, a monitor or two.", { surface: true }),
  D("tvstand", "Media TV Stand", 950, F, "floor", 4, 2, "A low media console: put a console, soundbar or CRT on it.", { surface: true }),
  D("monitor", "Desktop Monitor", 900, G, "top", 2, 1, "A slim monitor with a glowing desktop. Needs a desk or table.", {}),
  D("minitrophy", "Mini Cafe Bean Trophy", 650, X, "top", 1, 1, "A little golden bean on a plinth. Needs a shelf or table.", {}),
  D("cactus", "Tiny Desk Cactus", 140, Z, "top", 1, 1, "A very small, very brave cactus. Needs a table.", {}),
  // ---- entry-level pieces (50-150 beans): the first things a new player can afford
  D("mug", "Cafe Mug", 60, Z, "top", 1, 1, "A steaming mug of cafe blend. Needs a table or shelf.", { starter: true }),
  D("pennant", "Cafe Pennant Flag", 75, Z, "wall", 2, 1, "A little felt pennant for the wall.", { starter: true }),
  D("plushbean", "Plush Bean Buddy", 90, Z, "top", 1, 1, "A squishy, smiling coffee bean. Needs a table or shelf.", { starter: true }),
  D("footstool", "Round Footstool", 120, F, "floor", 1, 1, "A squat padded stool for resting your feet.", { starter: true }),
  D("poster", "Framed Pixel Poster", 300, Z, "wall", 2, 2, "A framed poster of a very good game.", {}),
  D("wallshelf", "Floating Wall Shelf", 500, F, "wall", 3, 1, "A floating shelf with books and a plant.", {}),
  // ---- windows (see-through: the wall is cut away behind the glass)
  D("win_classic", "Classic White Wood Trim Window", 900, L, "wall", 3, 2, "Four panes with white wood cross mullions.", { win: inset(6) }),
  D("win_industrial", "Industrial Black Steel Loft Window", 1500, L, "wall", 3, 3, "A tall factory frame of black steel and many small panes.", { win: inset(5) }),
  D("win_gold", "Golden Arch Royal Window", 2800, L, "wall", 3, 3, "An ornate gold frame with a curved top.", { win: { l: 8, t: 14, r: 8, b: 8 } }),
  D("win_glass", "Modern Frameless Floor-to-Ceiling Glass Panel", 3000, L, "wall", 4, 3, "Sleek glass from top to bottom with the thinnest trim.", { win: inset(2) }),
  D("win_neon", "Neon Cyber Frame Window", 2100, L, "wall", 3, 2, "A cyan and magenta glowing bevel. Tap to change the glow.", { act: "cycle", states: 3, verb: "Change the glow", win: inset(6) }),
  D("win_screen", "Computer Screen Window", 3600, L, "wall", 6, 3, "A giant opaque wall monitor. Tap it to switch screens: terminal, lo-fi visualizer, arcade, ticker or clock.", { act: "cycle", states: 5, verb: "Change screen", screen: { l: 5, t: 5, r: 5, b: 5 } }),
];
export const DECOR_BY_ID = new Map(DECOR.map((d) => [d.id, d]));
export const decorDef = (id: unknown): DecorDef | undefined => (typeof id === "string" ? DECOR_BY_ID.get(id) : undefined);
export const DECOR_CATS: DecorCat[] = ["Gaming & Electronics", "Lighting & Windows", "Furniture & Carpets", "Cozy & Aesthetic", "Exotic & High-Roller"];
export const tierOf = (price: number): DecorTier => (price < 500 ? "Starter" : price < 2000 ? "Mid" : price < 5000 ? "Premium" : "Exotic");
export const LED_COLORS = ["#ff2bd6", "#00e5ff", "#7cff3a", "#ffd23a", "#ff4a3a", "#9a5cff", "#ffffff", "#ff8a3a", "rainbow"];
export const NEON_GLOWS = ["Cyan & Magenta", "Cyan", "Magenta"];
export const TV_CHANNELS = ["OFF", "Nature Cam", "Big Game", "Cartoon Cafe", "Synthwave", "Fireplace"];
export const WINDOW_MODES = ["Live (day & night)", "Daytime", "Night", "Rain"];
export const ULTRA_MODES = ["OFF", "Racing Sim", "Stock Ticker", "Matrix Code"];
export const CRT_GAMES = ["OFF", "Pixel Plumber", "Space Blasters"];
export const SCREEN_MODES = ["Desktop / Code Terminal", "Lo-Fi Chill / Visualizer", "Retro Arcade Screen", "Live Cafe / Sports Ticker", "Clock / Weather Dashboard"];
export const MURALS = ["Sunset City", "Enchanted Forest", "Deep Space", "Ocean Wave"];
export const isWindow = (d: DecorDef) => !!d.win;
/** The layer an item lives on: 0 rugs, 1 floor furniture, 2 tabletop pieces, 3 walls. */
export const layerOf = (d: DecorDef): 0 | 1 | 2 | 3 => (d.kind === "rug" ? 0 : d.kind === "floor" ? 1 : d.kind === "top" ? 2 : 3);

// ------------------------------------------------------------------------------------------------ wall paint, flooring and scenery
export type WallPattern = "plain" | "stripes" | "stars" | "brick" | "damask" | "concrete" | "paneling" | "slabs" | "hex" | "tiles" | "shoji";
export type WallStyle = { id: string; name: string; price: number; color: string; accent: string; pattern: WallPattern };
export const WALLS: WallStyle[] = [
  { id: "cream", name: "Cream Paint", price: 0, color: "#e8d9b8", accent: "#d8c79e", pattern: "plain" },
  { id: "sage", name: "Sage Paint", price: 0, color: "#a9bfa0", accent: "#97ae8e", pattern: "plain" },
  { id: "sky", name: "Sky Blue Paint", price: 0, color: "#a8c4e0", accent: "#94b2d2", pattern: "plain" },
  { id: "sunset", name: "Sunset Orange Paint", price: 150, color: "#e8895a", accent: "#d97a4c", pattern: "plain" },
  { id: "brick", name: "Exposed Red Brick", price: 250, color: "#9a4a3a", accent: "#7e3a2e", pattern: "brick" },
  { id: "neon", name: "Neon Purple Paint", price: 300, color: "#5a2a9a", accent: "#7a3ac8", pattern: "plain" },
  { id: "stripes", name: "Striped Wallpaper", price: 350, color: "#f0e0c8", accent: "#d9b8a0", pattern: "stripes" },
  { id: "concrete", name: "Matte Charcoal Concrete", price: 350, color: "#5a5c64", accent: "#4a4c54", pattern: "concrete" },
  { id: "wood", name: "Cozy Warm Wood Paneling", price: 450, color: "#a8703c", accent: "#8a5a2e", pattern: "paneling" },
  { id: "stars", name: "Starry Midnight Wallpaper", price: 500, color: "#1a1f4a", accent: "#f2e6a0", pattern: "stars" },
  { id: "mint", name: "Pastel Mint Cafe Tile", price: 500, color: "#bfe8d4", accent: "#9ed0b8", pattern: "tiles" },
  { id: "damask", name: "Emerald Damask Wallpaper", price: 800, color: "#1f5a44", accent: "#d9b85a", pattern: "damask" },
  { id: "hexgrid", name: "Cyberpunk Hex Grid", price: 900, color: "#12122a", accent: "#00e5ff", pattern: "hex" },
  { id: "shoji", name: "Cherry Blossom Shoji Wall", price: 1100, color: "#f6ecdc", accent: "#e89ab0", pattern: "shoji" },
  { id: "marblewall", name: "Marble Luxury Slabs", price: 1200, color: "#ece8e0", accent: "#b8b2a8", pattern: "slabs" },
];
export type FloorPattern = "boards" | "carpet" | "tile" | "marble" | "herringbone" | "diner" | "arcade" | "tatami" | "terracotta";
export type FloorStyle = { id: string; name: string; price: number; a: string; b: string; pattern: FloorPattern };
export const FLOORS_STYLE: FloorStyle[] = [
  { id: "hardwood", name: "Hardwood", price: 0, a: "#8a5a36", b: "#7a4c2c", pattern: "boards" },
  { id: "carpet", name: "Plush Carpet", price: 200, a: "#6a7088", b: "#5e647c", pattern: "carpet" },
  { id: "tile", name: "Checkerboard Tile", price: 300, a: "#f4f0e6", b: "#2a2a34", pattern: "tile" },
  { id: "diner", name: "Black & White Diner Checkered Tile", price: 450, a: "#f6f4ee", b: "#17171f", pattern: "diner" },
  { id: "tatami", name: "Tatami Bamboo Mat", price: 500, a: "#c8c07a", b: "#9a9250", pattern: "tatami" },
  { id: "terracotta", name: "Terracotta Stone Tile", price: 550, a: "#c8683a", b: "#a8522c", pattern: "terracotta" },
  { id: "herringbone", name: "Herringbone Oak Hardwood", price: 600, a: "#b0804a", b: "#8f6434", pattern: "herringbone" },
  { id: "velvet", name: "Plush Velvet Cream Carpet", price: 700, a: "#efe3c6", b: "#dccfae", pattern: "carpet" },
  { id: "marble", name: "Dark Marble", price: 800, a: "#2a2a34", b: "#4a4a5e", pattern: "marble" },
  { id: "arcadecarpet", name: "Neon Arcade Carpet", price: 900, a: "#1a1030", b: "#ff2bd6", pattern: "arcade" },
  { id: "obsidian", name: "Dark Obsidian Marble", price: 1400, a: "#0c0c12", b: "#34344a", pattern: "marble" },
];
export type SceneryStyle = { id: string; name: string; price: number; blurb: string };
/** The view around your room, and through every window. */
export const SCENERIES: SceneryStyle[] = [
  { id: "suburban", name: "Sunny Suburban Street", price: 0, blurb: "Blue sky, drifting clouds, tidy houses and a quiet street." },
  { id: "cityblock", name: "Dense Bird's-Eye City Block (Day)", price: 1200, blurb: "Multi-lane roads, crosswalks, tree-lined streets, rooftops with HVAC units, parking decks, tennis courts, gardens and moving traffic." },
  { id: "highway", name: "Nocturnal Aerial Highway & Skyline Grid", price: 1500, blurb: "A midnight-blue city from above: winding elevated highways streaming with headlights and taillights, lit towers and glowing billboards." },
  { id: "cyberpunk", name: "Cyberpunk Neon Downtown", price: 900, blurb: "Towering signs, hover traffic and endless neon rain-glow." },
  { id: "beach", name: "Tropical Sunset Beachfront & Boardwalk", price: 1200, blurb: "An orange-to-purple sunset, rolling waves with seafoam, swaying palms, a lit boardwalk and drifting gulls." },
  { id: "alpine", name: "Snowy Alpine Chalet & Aurora Borealis Night", price: 1500, blurb: "Northern lights over snow-capped peaks, pine forests, distant cabin lights, a glowing chalet and falling snow." },
  { id: "space", name: "Outer Space Orbital Station & Ringed Planet", price: 1800, blurb: "A nebula starfield, a turning ringed gas giant, drifting asteroids and shuttles gliding past a station." },
  { id: "tokyo", name: "Tokyo Rainy Midnight Neon Alley", price: 1500, blurb: "Neon signs on wet asphalt, ramen and arcade fronts, steam vents, crosswalks and slanting rain." },
  { id: "zen", name: "Cherry Blossom Zen Garden", price: 1600, blurb: "Drifting sakura petals, a koi stream and a pagoda silhouette." },
  { id: "skyisland", name: "Floating Sky Islands & Waterfall", price: 1800, blurb: "Drifting clouds, waterfalls pouring off sky cliffs and golden sunbeams." },
  { id: "volcano", name: "Volcanic Lava Caldera", price: 1800, blurb: "Glowing magma rivers, rising embers and obsidian peaks." },
  { id: "reef", name: "Deep Underwater Coral Reef", price: 1800, blurb: "Rising bubbles, sunbeams through the water, sea turtles and fish." },
  { id: "aurora", name: "Aurora Borealis Arctic Tundra", price: 2000, blurb: "Rippling green and purple northern lights over snowy pines." },
];
export const wallStyle = (id: unknown) => WALLS.find((w) => w.id === id);
export const floorStyle = (id: unknown) => FLOORS_STYLE.find((f) => f.id === id);
export const sceneryStyle = (id: unknown) => SCENERIES.find((s) => s.id === id);
/** Is this (wall, floor or scenery) style free, or one of the ones you bought? */
const unlocked = (price: number, id: string, styles: readonly string[]) => price === 0 || styles.includes(id);

// ------------------------------------------------------------------------------------------------ a home
/** How an item is mirrored (there is no turning): a bitmask, 1 = flipped left-right (flip X), 2 = flipped top-bottom (flip Y). */
export type Flip = 0 | 1 | 2 | 3;
/** Floor items: x, y are floor cells (they can be negative in a wing). Wall items: x is the column, y is the floor row the wall stands on and `wr` the wall row (0 top .. 2 bottom). */
export type Placed = { uid: string; id: string; x: number; y: number; st: number; wr?: number; /** mirrored left-right / top-bottom (saved only when true) */ fx?: boolean; fy?: boolean };
/** What the server saves for each player: what they own, what is placed where, the paint, floor and scenery, the wings, and the paid styles they unlocked. */
export type HomeRecord = { owned: Record<string, number>; placed: Placed[]; wall: string; floor: string; scenery: string; styles: string[]; wings: Wing[]; credits: number; seq: number; /** pets you own, and which of them are out in the room */ pets: string[]; petsOut: string[]; /** the pet that walks around the cafe with you (null = none) */ companion: string | null; /** each pet's XP (its level and evolution stage follow from it) */ petXp: Record<string, number>; /** pet snacks you are carrying */ snacks: Record<string, number>; /** true once the free starter pack has been handed out (so stowing it never makes it come back) */ starter?: true };
/** What a brand-new room starts with, free: somewhere to sit, light, a rug and a poster, so the room is never bare on first open. */
export const STARTER_PACK = ["beanbag", "lamp", "rug_checker", "poster"] as const;
export const emptyHome = (): HomeRecord => ({ owned: {}, placed: [], wall: "cream", floor: "hardwood", scenery: "suburban", styles: [], wings: [], credits: 0, seq: 0, pets: [], petsOut: [], companion: null, petXp: {}, snacks: {} });

export const isFlip = (v: unknown): v is Flip => v === 0 || v === 1 || v === 2 || v === 3;
export const flipOf = (p: { fx?: boolean; fy?: boolean }): Flip => ((p.fx ? 1 : 0) | (p.fy ? 2 : 0)) as Flip;
/** The saved form of a flip: only the true flags are stored. */
export const flipFields = (f: Flip): { fx?: true; fy?: true } => ({ ...(f & 1 ? { fx: true as const } : {}), ...(f & 2 ? { fy: true as const } : {}) });
/** The grid cells an item covers: flipping never changes it (nothing turns, so width and height stay put). */
export const footprint = (d: DecorDef, flip?: Flip) => (void flip, { w: d.w, h: d.h });
type Box = { x: number; y: number; w: number; h: number };
const hit = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const inside = (outer: Box, inner: Box) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
export const placedBox = (p: Placed): Box => { const d = DECOR_BY_ID.get(p.id)!; return { x: p.x, y: p.y, ...footprint(d) }; };
const dOf = (p: Placed) => DECOR_BY_ID.get(p.id)!;

/** The desk, table or shelf a tabletop item rests on (it must lie entirely on top of one), or null. */
export function supportOf(placed: readonly Placed[], p: Placed): Placed | null {
  if (dOf(p).kind !== "top") return null;
  const box = placedBox(p);
  return placed.find((o) => o.uid !== p.uid && dOf(o).kind === "floor" && dOf(o).surface && inside(placedBox(o), box)) ?? null;
}
/** Everything resting on this surface. */
export const itemsOn = (placed: readonly Placed[], surface: Placed) => placed.filter((o) => o.uid !== surface.uid && dOf(o).kind === "top" && supportOf(placed, o)?.uid === surface.uid);
/** Does this item block walking (solid furniture, or a tabletop piece standing on the bare floor)? */
export const isSolid = (placed: readonly Placed[], p: Placed) => { const k = dOf(p).kind; return k === "floor" || (k === "top" && !supportOf(placed, p)); };

/** Which wall slot a pointer position means: `row` is (floor row of the wall base) + (wall row). Picks the exposed wall under column x. */
export function wallSlot(plan: Plan, x: number, row: number, h: number): { y: number; wr: number } | null {
  for (let wr = Math.max(0, WALL_ROWS - h); wr >= 0; wr--) {
    const y = row - wr;
    if (plan.floorAt(x, y) && !plan.floorAt(x, y - 1)) return { y, wr };
  }
  return null;
}

/**
 * May this item go here? Returns null, or the reason it can't.
 *  Layer 0 rugs overlap only other rugs. Layer 1 floor furniture can't overlap other floor furniture (but may cover rugs).
 *  Layer 2 tabletop pieces must rest on a desk, table or shelf (and not overlap another piece there), or, for older items, stand on the floor.
 *  Layer 3 wall items hang on an outside wall in any of its three rows and never collide with floor furniture.
 */
export function placementError(placed: readonly Placed[], d: DecorDef, x: number, y: number, flip: Flip, ignoreUid?: string, opts: { wings?: readonly Wing[]; wr?: number } = {}): string | null {
  if (!Number.isInteger(x) || !Number.isInteger(y) || !isFlip(flip)) return "Bad position.";
  const plan = planOf(opts.wings ?? []);
  const others = placed.filter((o) => o.uid !== ignoreUid);
  const f = footprint(d);
  if (d.kind === "wall") {
    if (flip & 2) return "Wall items hang upright: they can't be flipped upside down.";
    const wr = opts.wr ?? 0;
    if (!Number.isInteger(wr) || wr < 0 || wr + f.h > WALL_ROWS) return "That doesn't fit on the wall.";
    for (let c = x; c < x + f.w; c++) if (!plan.floorAt(c, y) || plan.floorAt(c, y - 1)) return "That doesn't fit on the wall.";
    const mine = { x, y: wr, w: f.w, h: f.h };
    for (const o of others) {
      if (dOf(o).kind !== "wall" || o.y !== y) continue;
      if (hit(mine, { x: o.x, y: o.wr ?? 0, w: dOf(o).w, h: dOf(o).h })) return "Something is already hanging there.";
    }
    return null;
  }
  for (let cx = x; cx < x + f.w; cx++) for (let cy = y; cy < y + f.h; cy++) if (!plan.floorAt(cx, cy)) return "That doesn't fit in the room.";
  const box = { x, y, w: f.w, h: f.h };
  const landing = () => hit(box, LANDING);
  if (d.kind === "rug") {
    for (const o of others) if (dOf(o).kind === "rug" && hit(box, placedBox(o))) return "Carpets can't overlap.";
    return null;
  }
  if (d.kind === "floor") {
    if (landing()) return "Keep the doorway clear.";
    for (const o of others) if (isSolid(others, o) && hit(box, placedBox(o))) return "Something is already there.";
    return null;
  }
  // a tabletop piece
  const probe: Placed = { uid: ignoreUid ?? "~probe", id: d.id, x, y, st: 0, ...flipFields(flip) };
  const seat = supportOf(others, probe);
  if (seat) {
    for (const o of others) if (dOf(o).kind === "top" && supportOf(others, o)?.uid === seat.uid && hit(box, placedBox(o))) return "There's no room left on top.";
    return null;
  }
  if (!d.floorOk) return "Put that on a desk, table or shelf.";
  if (landing()) return "Keep the doorway clear.";
  for (const o of others) if (isSolid(others, o) && hit(box, placedBox(o))) return "Something is already there.";
  return null;
}

/** How high (px) the top face of each desk, table or shelf is above the bottom of its footprint: tabletop pieces rest on that plane. */
/** Rows of transparent shadow under a tabletop sprite: it is drawn this many pixels lower so its base sits flush on the surface with no gap. */
export const TOP_SINK = 3;
export const SURFACE_PLANE: Record<string, number> = { desk: 36, tvstand: 35, coffeetable: 26, bookshelf: 68 }; // measured from each sprite's top face (see roomShell.ts / roomArt.ts)
/** Where a tabletop piece sits on its surface: the world y of its base (flush on the top face; the back row of a deep desk sits a little higher). */
export function topAnchor(p: Placed, base: Placed): { x: number; bottom: number } {
  const sr = itemRect(base), r = itemRect(p), hs = sr.h / CELL;
  const dy = Math.min(hs, Math.max(1, p.y + r.h / CELL - base.y)); // which row of the surface the piece's front edge is on
  return { x: r.x, bottom: sr.y + sr.h - (SURFACE_PLANE[base.id] ?? 20) - (hs - dy) * 8 };
}
/** The surface under a cell position for a tabletop piece, and the nearest legal position on it (so a dragged piece snaps onto the top). */
export function snapToSurface(placed: readonly Placed[], d: DecorDef, x: number, y: number, flip: Flip, ignoreUid?: string): { x: number; y: number; surface: Placed } | null {
  if (d.kind !== "top") return null;
  void flip;
  const f = footprint(d);
  const cx = x + (f.w - 1) / 2, cy = y + (f.h - 1) / 2;
  for (const o of placed) {
    if (o.uid === ignoreUid || dOf(o).kind !== "floor" || !dOf(o).surface) continue;
    const b = placedBox(o);
    if (f.w > b.w || f.h > b.h || cx < b.x - 0.51 || cx > b.x + b.w - 0.49 || cy < b.y - 0.51 || cy > b.y + b.h - 0.49) continue;
    return { x: Math.max(b.x, Math.min(b.x + b.w - f.w, x)), y: Math.max(b.y, Math.min(b.y + b.h - f.h, y)), surface: o };
  }
  return null;
}

/** World-pixel rectangle of a placed item (a wall item's rectangle is where it hangs, above its floor row). */
export function itemRect(p: Placed) {
  const d = dOf(p), f = footprint(d);
  return { x: cellX(p.x), y: d.kind === "wall" ? wallCellY(p.y, p.wr ?? 0) : floorCellY(p.y), w: f.w * CELL, h: f.h * CELL };
}
/** The glass of a window item, in world pixels: the wall is cut away here and the scenery shows through. */
export function apertureOf(p: Placed) {
  const d = dOf(p), r = itemRect(p);
  if (!d.win) return null;
  return { x: r.x + d.win.l, y: r.y + d.win.t, w: r.w - d.win.l - d.win.r, h: r.h - d.win.t - d.win.b };
}
/** Is any of these points (people's feet) inside the item's footprint? Solid furniture is not placed on top of anyone. */
export function someoneInside(p: Placed, people: { x: number; y: number }[], placed: readonly Placed[] = []): boolean {
  if (!isSolid(placed, p)) return false;
  const r = itemRect(p);
  return people.some((q) => q.x > r.x - 8 && q.x < r.x + r.w + 8 && q.y > r.y - 8 && q.y < r.y + r.h + 8);
}

/** Where you stand to use an item (just in front of it; for something on a desk, in front of the desk). */
export function standPoint(p: Placed, placed: readonly Placed[] = []) {
  const d = dOf(p), r = itemRect(p);
  if (d.kind === "wall") return { x: r.x + r.w / 2, y: floorCellY(p.y) + 14 };
  const base = supportOf(placed, p);
  const rr = base ? itemRect(base) : r;
  return { x: r.x + r.w / 2, y: rr.y + rr.h + 16 };
}

export type RoomSeat = { id: string; kind: "sofa" | "chair"; x: number; y: number; depth: number; flipX: boolean; exit: { x: number; y: number }; uid: string };
/** The seats on sofas, beds, beanbags and chairs. `owner` is the room owner's socket id (public); never their device id. */
export function decorSeats(owner: string, placed: readonly Placed[], wings: readonly Wing[] = []): RoomSeat[] {
  const out: RoomSeat[] = [];
  const plan = planOf(wings);
  const floorWorld = (x: number, y: number) => plan.floorAt(Math.floor((x - roomX0()) / CELL), Math.floor((y - FLOOR_TOP) / CELL));
  for (const p of placed) {
    const d = dOf(p);
    if (!d.seats) continue;
    const r = itemRect(p);
    for (let i = 0; i < d.seats; i++) {
      const x = r.x + ((i + 0.5) * r.w) / d.seats, y = r.y + r.h * 0.62;
      const below = { x, y: r.y + r.h + 18 };
      out.push({ id: `f6|${owner}|${p.uid}|${i + 1}`, kind: d.id === "gamingdesk" || d.id === "loftbed" ? "chair" : "sofa", x, y, depth: r.y + r.h, flipX: false, exit: floorWorld(below.x, below.y) ? below : { x, y: r.y + r.h - 6 }, uid: p.uid });
    }
  }
  return out;
}
export function parseRoomSeat(id: string): { owner: string; uid: string; n: number } | null {
  const m = /^f6\|([^|]+)\|([a-z0-9]+)\|(\d+)$/.exec(id);
  return m ? { owner: m[1], uid: m[2], n: Number(m[3]) } : null;
}

/** Whatever the disk (or a client) holds, turned into a valid home: unknown items dropped, counts capped, placements re-checked. */
export function cleanHome(raw: unknown): HomeRecord {
  const out = emptyHome();
  if (!raw || typeof raw !== "object") return out;
  const r = raw as Record<string, unknown>;
  if (r.starter === true) out.starter = true;
  if (r.owned && typeof r.owned === "object") for (const [id, n] of Object.entries(r.owned)) if (DECOR_BY_ID.has(id) && typeof n === "number" && Number.isInteger(n) && n > 0) out.owned[id] = Math.min(MAX_OWNED, n);
  const paid = (s: string) => (wallStyle(s)?.price ?? floorStyle(s)?.price ?? sceneryStyle(s)?.price ?? 0) > 0;
  if (Array.isArray(r.styles)) out.styles = [...new Set(r.styles.filter((s): s is string => typeof s === "string" && paid(s)))].slice(0, 60);
  const pick = <T extends { id: string; price: number }>(v: unknown, find: (id: unknown) => T | undefined, fallback: string) => { const s = typeof v === "string" ? find(v) : undefined; return s && unlocked(s.price, s.id, out.styles) ? s.id : fallback; };
  out.wall = pick(r.wall, wallStyle, "cream"); out.floor = pick(r.floor, floorStyle, "hardwood"); out.scenery = pick(r.scenery, sceneryStyle, "suburban");
  if (Array.isArray(r.wings)) for (const w of r.wings.slice(0, MAX_WINGS)) if (Array.isArray(w) && !wingError(out.wings, w[0], w[1])) out.wings.push([w[0], w[1]]);
  out.credits = typeof r.credits === "number" && Number.isInteger(r.credits) && r.credits > 0 ? Math.min(MAX_WINGS - out.wings.length, r.credits) : 0;
  if (Array.isArray(r.pets)) out.pets = [...new Set(r.pets.filter((p): p is string => typeof p === "string" && PET_BY_ID.has(p)))];
  if (completionist(out.pets) && !out.pets.includes(SECRET_PET.id)) out.pets.push(SECRET_PET.id); // once earned (by owning them all, or a Dev Rare pull) it is always there
  if (Array.isArray(r.petsOut)) out.petsOut = [...new Set(r.petsOut.filter((p): p is string => typeof p === "string" && out.pets.includes(p)))].slice(0, MAX_PETS_OUT);
  if (r.petXp && typeof r.petXp === "object") for (const [id, n] of Object.entries(r.petXp as Record<string, unknown>)) if (out.pets.includes(id) && typeof n === "number" && Number.isFinite(n) && n > 0) out.petXp[id] = clampXp(n);
  if (r.snacks && typeof r.snacks === "object") for (const [id, n] of Object.entries(r.snacks as Record<string, unknown>)) if (SNACK_BY_ID.has(id) && typeof n === "number" && Number.isInteger(n) && n > 0) out.snacks[id] = Math.min(SNACK_MAX, n);
  out.companion = typeof r.companion === "string" && out.pets.includes(r.companion) ? r.companion : null;
  const used = new Map<string, number>();
  const list = Array.isArray(r.placed) ? r.placed.slice(0, maxPlaced(out.wings)) : [];
  // surfaces first, so tabletop pieces find what they rest on
  const ordered = [...list].sort((a, b) => Number(decorDef((a as Placed)?.id)?.kind === "top") - Number(decorDef((b as Placed)?.id)?.kind === "top"));
  for (const p of ordered) {
    const q = (p ?? {}) as Partial<Placed>;
    const d = decorDef(q.id);
    if (!d || typeof q.uid !== "string" || !/^[a-z0-9]{1,8}$/.test(q.uid) || out.placed.some((o) => o.uid === q.uid)) continue;
    if ((used.get(d.id) ?? 0) >= (out.owned[d.id] ?? 0)) continue; // you can't have placed more than you own
    // flips are saved as fx / fy; rooms saved before flipping existed stored a turn count, of which only the mirrored half (2, 3) maps over
    const legacy = (q as { rot?: unknown }).rot;
    const flip: Flip = ((q.fx === true ? 1 : typeof legacy === "number" && legacy >= 2 && q.fx === undefined ? 1 : 0) | (q.fy === true && d.kind !== "wall" ? 2 : 0)) as Flip;
    if (typeof q.x !== "number" || typeof q.y !== "number") continue;
    const x = q.x;
    let y = q.y, wr: number | undefined;
    if (d.kind === "wall") { if (typeof q.wr === "number") wr = q.wr; else { wr = y; y = 0; } } // older rooms stored the wall row in y
    if (placementError(out.placed, d, x, y, flip, undefined, { wings: out.wings, wr })) continue;
    const st = typeof q.st === "number" && Number.isInteger(q.st) && q.st >= 0 && q.st < Math.max(1, d.states) ? q.st : 0;
    out.placed.push(d.kind === "wall" ? { uid: q.uid, id: d.id, x, y, st, wr, ...flipFields(flip) } : { uid: q.uid, id: d.id, x, y, st, ...flipFields(flip) });
    used.set(d.id, (used.get(d.id) ?? 0) + 1);
  }
  out.seq = typeof r.seq === "number" && Number.isInteger(r.seq) && r.seq >= 0 ? r.seq : out.placed.length;
  return out;
}
export const homeValue = (h: HomeRecord) => Object.entries(h.owned).reduce((s, [id, n]) => s + (DECOR_BY_ID.get(id)?.price ?? 0) * n, 0);
export const placedCount = (h: HomeRecord, id: string) => h.placed.filter((p) => p.id === id).length;
/** Owned but not placed: what is in your inventory. */
export const unplaced = (h: HomeRecord, id: string) => (h.owned[id] ?? 0) - placedCount(h, id);
