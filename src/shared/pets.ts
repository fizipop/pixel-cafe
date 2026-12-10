// The pet shop at Yes Frills & Beyond: eleven companions from everyday to exotic, bought with Cafe Beans (a fictional play
// currency: never bought with real money, cashed out or traded). A pet you own can be let out in your private room, where it
// wanders, sits, follows you around a little and answers a pat with hearts. What you own and who is out is saved with your home.
export type PetRarity = "Normal" | "Uncommon" | "Rare" | "Epic" | "Exotic" | "Secret";
export type PetKind = "cat" | "dog" | "rodent" | "panda" | "axolotl" | "dragon" | "chick" | "wyvern" | "bunny" | "penguin" | "owl" | "unicorn";
export type PetDef = {
  id: string; name: string; rarity: PetRarity; price: number; kind: PetKind; blurb: string;
  /** An entry-level companion (under 200 beans) so new players can adopt early. Kept out of Mystery Box prize pools so the box odds stay as they were. */
  starter?: boolean;
  /** Pixel-art palette: main coat, belly / face / paws, an accent (markings, glow, eyes). */
  body: string; light: string; accent: string; glow?: string;
};
/** The five tiers of the store; "Secret" is the completionist pet that is never for sale. */
export const PET_RARITIES: PetRarity[] = ["Normal", "Uncommon", "Rare", "Epic", "Exotic"];
export const PET_RARITY_COLOR: Record<PetRarity, string> = { Normal: "#9ad9a0", Uncommon: "#7fe0d0", Rare: "#58a6ff", Epic: "#c06bff", Exotic: "#ffd23a", Secret: "#ff5fe0" };

export const PETS: PetDef[] = [
  { id: "tabby", name: "Tabby Cat", rarity: "Normal", price: 300, kind: "cat", blurb: "Stripes, purrs and a loaf-shaped nap.", body: "#c8864a", light: "#f2d0a0", accent: "#7a4a22" },
  { id: "retriever", name: "Golden Retriever Pup", rarity: "Normal", price: 350, kind: "dog", blurb: "Fluffy, loyal and extremely wiggly.", body: "#e6b050", light: "#f8e0a0", accent: "#a8741e" },
  { id: "guinea", name: "Guinea Pig", rarity: "Normal", price: 200, kind: "rodent", blurb: "Wheek! A tiny, round snack-enthusiast.", body: "#d9a070", light: "#fff0d8", accent: "#7a4a2a" },
  { id: "corgi", name: "Corgi", rarity: "Uncommon", price: 900, kind: "dog", blurb: "Short legs, big ears, legendary loaf.", body: "#e08a3a", light: "#fff6e0", accent: "#a85a1a" },
  { id: "calico", name: "Calico Kitten", rarity: "Uncommon", price: 950, kind: "cat", blurb: "Three colours, zero chill.", body: "#f4ecd8", light: "#ffffff", accent: "#d9783a", glow: "#3a3a44" },
  { id: "shiba", name: "Shiba Inu", rarity: "Rare", price: 1_500, kind: "dog", blurb: "Curly tail. Strong opinions. Much wow.", body: "#e69a4a", light: "#fff2dc", accent: "#b0601e" },
  { id: "redpanda", name: "Red Panda", rarity: "Rare", price: 1_800, kind: "panda", blurb: "A fluffy ringed tail and a snack habit.", body: "#c84a2a", light: "#fff0e0", accent: "#4a1a12" },
  { id: "cyberhusky", name: "Cyber Husky", rarity: "Epic", price: 3_800, kind: "dog", blurb: "Neon circuits and a very real howl.", body: "#4a5470", light: "#e8f0ff", accent: "#3affea", glow: "#3affea" },
  { id: "axolotl", name: "Cosmic Axolotl", rarity: "Epic", price: 4_400, kind: "axolotl", blurb: "Galaxy-pink with starlit gills.", body: "#ff9ad0", light: "#ffe0f2", accent: "#7a5cff", glow: "#c9a0ff" },
  { id: "dragon", name: "Mini Dragon", rarity: "Exotic", price: 7_500, kind: "dragon", blurb: "A wyvern the size of a loaf. Warm to hold.", body: "#4aa86a", light: "#e8e07a", accent: "#d9304a", glow: "#ff8a3a" },
  { id: "bunny", name: "Fluffy Bunny", rarity: "Normal", price: 250, kind: "bunny", blurb: "Long ears, a cotton tail and a lot of hops.", body: "#e8e0d8", light: "#ffffff", accent: "#ffb0c0" },
  { id: "penguin", name: "Pixel Penguin", rarity: "Uncommon", price: 1_100, kind: "penguin", blurb: "Waddles in a tuxedo. Slides on everything.", body: "#2a3050", light: "#f4f8ff", accent: "#ffb02a" },
  { id: "arcticfox", name: "Arctic Fox", rarity: "Rare", price: 2_000, kind: "dog", blurb: "A snow-white coat and a tail like a cloud.", body: "#e6f0fa", light: "#ffffff", accent: "#8aa8c8" },
  { id: "babypanda", name: "Baby Panda", rarity: "Rare", price: 2_300, kind: "panda", blurb: "Black and white and rolling everywhere.", body: "#f4f4f8", light: "#ffffff", accent: "#1c1c26" },
  { id: "owl", name: "Moon Owl", rarity: "Epic", price: 5_000, kind: "owl", blurb: "Big golden eyes that watch the stars.", body: "#8a6a4a", light: "#f0e0c0", accent: "#ffd23a", glow: "#9ab8ff" },
  { id: "unicorn", name: "Crystal Unicorn Foal", rarity: "Exotic", price: 8_200, kind: "unicorn", blurb: "A rainbow mane and a horn that sparkles.", body: "#f2eaff", light: "#ffffff", accent: "#c06bff", glow: "#ff9ad0" },
  { id: "beagle", name: "Beagle Pup", rarity: "Normal", price: 100, kind: "dog", blurb: "Floppy ears, a nose for snacks and a wagging stub of a tail.", body: "#d8a060", light: "#fff4e0", accent: "#6a3a1a", starter: true },
  { id: "gingerkit", name: "Ginger Kitten", rarity: "Normal", price: 150, kind: "cat", blurb: "Tiny, orange and absolutely certain the sofa is hers.", body: "#e8883a", light: "#ffe0b8", accent: "#b8561a", starter: true },
  { id: "phoenix", name: "Phoenix Chick", rarity: "Exotic", price: 9_000, kind: "chick", blurb: "Fluffy ember feathers and a little glow.", body: "#ff7a2a", light: "#ffd23a", accent: "#d9304a", glow: "#ffb04a" },
];
/**
 * The Secret Pet. It has no price and is never sold: it joins your collection by itself the moment you own every pet in the shop
 * (see `completionist`), or, with astronomical luck, drops from a Dev Rare Mystery Box.
 */
export const SECRET_PET: PetDef = {
  id: "astral", name: "Grandmaster Bean Wyvern", rarity: "Secret", price: 0, kind: "wyvern",
  blurb: "The Astral Sovereign. It only comes to those who have adopted every other pet in the shop.",
  body: "#4a2a8a", light: "#ffe9a0", accent: "#ffd23a", glow: "#ff5fe0",
};
/** Every pet that exists: the eleven in the shop plus the secret one. */
export const ALL_PETS: PetDef[] = [...PETS, SECRET_PET];
export const PET_BY_ID = new Map(ALL_PETS.map((p) => [p.id, p]));
export const isSecretPet = (id: string) => id === SECRET_PET.id;
/** Does this collection own every purchasable pet? (The secret pet itself is not required, so it can be the reward.) */
export const completionist = (owned: readonly string[]) => PETS.every((p) => owned.includes(p.id));
export const petDef = (id: unknown): PetDef | undefined => (typeof id === "string" ? PET_BY_ID.get(id) : undefined);
// ------------------------------------------------------------------------------------------------ growing up
/**
 * Pets earn XP and evolve through three stages. XP comes from winning arcade and mini-game rounds with your pet beside you, from simply
 * hanging out together (in the cafe or in rooms), and from snacks. It is purely a collection feature: no pet XP ever changes a payout.
 */
export const XP_STAGE = [0, 300, 780] as const; // the XP a pet needs to reach stage 1, 2 and 3
export const XP_MAX = 1_200;
export const XP_PER_LEVEL = 60;
export type Stage = 1 | 2 | 3;
export const stageOf = (xp: number): Stage => (xp >= XP_STAGE[2] ? 3 : xp >= XP_STAGE[1] ? 2 : 1);
export const levelOf = (xp: number) => 1 + Math.floor(Math.max(0, Math.min(XP_MAX, xp)) / XP_PER_LEVEL);
export const STAGE_TITLE: Record<Stage, string> = { 1: "Rookie", 2: "Veteran", 3: "Legend" };
export const STAGE_STARS: Record<Stage, string> = { 1: "★", 2: "★★", 3: "★★★" };
export const STAGE_COLOR: Record<Stage, string> = { 1: "#9ad9a0", 2: "#58e1ff", 3: "#ffd23a" };
/** Progress to the next stage: XP into it, XP it needs, or null at the last stage. */
export function stageProgress(xp: number): { have: number; need: number } | null {
  const s = stageOf(xp);
  return s === 3 ? null : { have: xp - XP_STAGE[s - 1], need: XP_STAGE[s] - XP_STAGE[s - 1] };
}
export const clampXp = (n: number) => Math.max(0, Math.min(XP_MAX, Math.floor(n)));
/** XP for a winning arcade payout (bigger wins earn a little more), for each half minute of hanging out, and the cooldowns that keep it fair. */
export const XP_ARCADE_WIN = 3, XP_ARCADE_BIG_WIN = 5, BIG_WIN_BEANS = 100, ARCADE_XP_COOLDOWN_MS = 2_500;
export const XP_HANGOUT = 2, HANGOUT_MS = 30_000;

// ------------------------------------------------------------------------------------------------ pet snacks
export type Snack = { id: string; name: string; price: number; xp: number; emoji: string; blurb: string };
/** Cheap Cafe Bean treats to toss to your pet: hearts, a happy reaction and a small XP bump. */
export const SNACKS: Snack[] = [
  { id: "kibble", name: "Kibble Bits", price: 12, xp: 8, emoji: "🦴", blurb: "Crunchy and plain. Everybody loves it." },
  { id: "tuna", name: "Tuna Treat", price: 20, xp: 14, emoji: "🐟", blurb: "Fishy. Cats go wild." },
  { id: "berry", name: "Berry Bites", price: 30, xp: 22, emoji: "🍓", blurb: "Sweet little berries." },
  { id: "biscuit", name: "Honey Biscuit", price: 45, xp: 32, emoji: "🍯", blurb: "Warm, golden and sticky." },
  { id: "star", name: "Star Cookie", price: 80, xp: 60, emoji: "⭐", blurb: "A sparkly treat for a special day." },
];
export const SNACK_BY_ID = new Map(SNACKS.map((s) => [s.id, s]));
export const snackDef = (id: unknown): Snack | undefined => (typeof id === "string" ? SNACK_BY_ID.get(id) : undefined);
export const SNACK_MAX = 30; // most of one snack you can carry
export const FEED_COOLDOWN_MS = 30_000; // a pet can be fed once every half minute

/** How many companions can be out in a room at once. */
export const MAX_PETS_OUT = 3;
