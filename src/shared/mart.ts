// Pixel Mart rules: the catalogue, the backpack, snack effects, the scratch-off card and the mystery bag. Pure (no sockets, no
// wallets): the server (and the offline solo mode) validate everything through these functions. Cafe Beans only: they are a
// fictional play currency, never bought with real money, cashed out or traded. Nothing here is a wearable or a cosmetic:
// snack effects are short-lived particle trails and a little speed.

export type MartItem = "beast" | "popstar" | "biscuit" | "takis" | "slushie" | "honeybun" | "cookieshake" | "scratch" | "confetti" | "airhorn" | "snowball" | "bag";
export const MART_ITEMS: MartItem[] = ["beast", "popstar", "biscuit", "takis", "slushie", "honeybun", "cookieshake", "scratch", "confetti", "airhorn", "snowball", "bag"];
export const isMartItem = (v: unknown): v is MartItem => MART_ITEMS.includes(v as MartItem);

/** Where it is sold: the glass coolers, the snack rack, the slushie machine, or the register counter. */
export type Aisle = "cooler" | "rack" | "slushie" | "register" | "home";
export type EffectKind = "beast" | "popstar" | "biscuit" | "takis" | "slushie" | "honeybun" | "cookieshake";
export type Trail = "spark" | "star" | "honey" | "fire" | "frost" | "notes";

export type ItemDef = {
  name: string; price: number; aisle: Aisle; blurb: string;
  use: "effect" | "toy" | "scratch" | "bag";
};
export const MART: Record<MartItem, ItemDef> = {
  beast: { name: "Beast Mode Energy", price: 30, aisle: "cooler", use: "effect", blurb: "Black & neon-green claw can. +40% walk speed and an electric green spark trail for 60 seconds." },
  popstar: { name: "Popstar Energy", price: 25, aisle: "cooler", use: "effect", blurb: "Gold & black star can. +30% walk speed, floating gold stars and a hype bounce for 60 seconds." },
  biscuit: { name: "Slopeyes Honey Biscuit Sandwich", price: 20, aisle: "rack", use: "effect", blurb: "Warm, flaky and golden. A honey sparkle aura and a cozy \"SO GOOD\" for 60 seconds." },
  takis: { name: "Turbo Takis", price: 15, aisle: "rack", use: "effect", blurb: "Flame-rolled chips in a purple and red bag. A spicy fire-puff trail and steam out of your ears." },
  slushie: { name: "Brainfreeze Blue Raz Slushie", price: 12, aisle: "slushie", use: "effect", blurb: "Straight from the slushie machine. A neon blue frost trail and an icy aura for 60 seconds." },
  cookieshake: { name: "Prime Cookies n Cream Shake", price: 18, aisle: "cooler", use: "effect", blurb: "Thick, ice-cold and loaded with cookie crumbles. A creamy sparkle trail and a smooth +20% walk speed for 60 seconds." },
  honeybun: { name: "Choco-Munch Glazed Honey Bun", price: 10, aisle: "rack", use: "effect", blurb: "The classic gas-station pastry. A sugar-rush speed burst and happy music notes." },
  scratch: { name: "Lucky Bean Scratch-Off", price: 20, aisle: "register", use: "scratch", blurb: "Scratch six squares. Match three Cafe Bean prizes to win." },
  confetti: { name: "Confetti Cannon", price: 15, aisle: "register", use: "toy", blurb: "A burst of confetti for the whole room to see." },
  airhorn: { name: "Stadium Airhorn", price: 10, aisle: "register", use: "toy", blurb: "BWAAAP! Everyone nearby hears it (mute-friendly)." },
  snowball: { name: "Tossable Snowball", price: 5, aisle: "register", use: "toy", blurb: "Toss it in the direction you face. It splats harmlessly." },
  bag: { name: "Mystery Bodega Bag", price: 50, aisle: "register", use: "bag", blurb: "A random bundle: store snacks, lobby toys, or a bonus Cafe Bean prize." },
};
export const ITEMS_BY_AISLE = (a: Aisle) => MART_ITEMS.filter((i) => MART[i].aisle === a);

export type EffectDef = { ms: number; speed: number; trail: Trail; popup?: string; emote?: string };
export const EFFECTS: Record<EffectKind, EffectDef> = {
  beast: { ms: 60_000, speed: 1.4, trail: "spark" },
  popstar: { ms: 60_000, speed: 1.3, trail: "star", emote: "bounce" },
  biscuit: { ms: 60_000, speed: 1, trail: "honey", popup: "SO GOOD" },
  takis: { ms: 30_000, speed: 1, trail: "fire", emote: "steam" },
  slushie: { ms: 60_000, speed: 1, trail: "frost" },
  cookieshake: { ms: 60_000, speed: 1.2, trail: "star", popup: "SO CREAMY" },
  honeybun: { ms: 20_000, speed: 1.5, trail: "notes" },
};
export const isEffect = (i: MartItem): i is EffectKind => MART[i].use === "effect";

// ---------------------------------------------------------------------------------------------- backpack
export type Inventory = Partial<Record<MartItem, number>>;
export const STACK_MAX = 9;
export const cleanInventory = (v: unknown): Inventory => {
  const out: Inventory = {};
  if (v && typeof v === "object") for (const k of MART_ITEMS) { const n = (v as Record<string, unknown>)[k]; if (typeof n === "number" && Number.isInteger(n) && n > 0) out[k] = Math.min(STACK_MAX, n); }
  return out;
};
/** Put `n` of an item in the pack (up to STACK_MAX each). Returns how many did not fit. */
export function addItem(inv: Inventory, item: MartItem, n = 1): number {
  const have = inv[item] ?? 0, room = Math.max(0, STACK_MAX - have), put = Math.min(room, n);
  if (put > 0) inv[item] = have + put;
  return n - put;
}
export function takeItem(inv: Inventory, item: MartItem): boolean {
  const have = inv[item] ?? 0;
  if (have < 1) return false;
  if (have === 1) delete inv[item]; else inv[item] = have - 1;
  return true;
}
export const packItems = (inv: Inventory) => MART_ITEMS.filter((i) => (inv[i] ?? 0) > 0);
/** The backpack, as the hotbar shows it: owned items in catalogue order (the first five answer keys 5-9). */
export const hotbar = (inv: Inventory) => packItems(inv).map((item) => ({ item, n: inv[item]! }));

// ---------------------------------------------------------------------------------------------- scratch-off
export const SCRATCH_PRICE = MART.scratch.price;
export const SCRATCH_PRIZES = [20, 40, 100, 250, 1000] as const;
/** [prize, chance]: the rest of the probability is a losing card. Return = 88.5% of the ticket price. */
export const SCRATCH_ODDS: [number, number][] = [[20, 0.2], [40, 0.08], [100, 0.045], [250, 0.012], [1000, 0.003]];
export const scratchRtp = () => SCRATCH_ODDS.reduce((s, [p, c]) => s + p * c, 0) / SCRATCH_PRICE;
export type ScratchCard = { cells: number[]; prize: number };

/** Roll a card: six squares, a prize wins only when exactly three squares show the same amount (no other amount shows three times). */
export function rollScratch(rng: () => number): ScratchCard {
  let r = rng(), prize = 0;
  for (const [p, c] of SCRATCH_ODDS) { if (r < c) { prize = p; break; } r -= c; }
  const pool = [...SCRATCH_PRIZES, 5, 10];
  const cells: number[] = prize > 0 ? [prize, prize, prize] : [];
  const count = (v: number) => cells.filter((c) => c === v).length;
  while (cells.length < 6) {
    const v = pool[Math.floor(rng() * pool.length)];
    if (v === prize || count(v) >= 2) continue; // never a second set of three, never a 4th of the prize
    cells.push(v);
  }
  for (let i = cells.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [cells[i], cells[j]] = [cells[j], cells[i]]; }
  return { cells, prize };
}
/** What a card pays, read straight from its squares (the server never trusts a client's claim). */
export function scratchPrize(cells: readonly number[]): number {
  let best = 0;
  for (const v of new Set(cells)) if (cells.filter((c) => c === v).length >= 3) best = Math.max(best, v);
  return best;
}

// ---------------------------------------------------------------------------------------------- mystery bag
export type BagLoot = { kind: "snacks" | "toys" | "beans"; items: MartItem[]; beans: number };
const SNACKS: MartItem[] = ["beast", "popstar", "biscuit", "takis", "slushie", "honeybun"];
const TOYS: MartItem[] = ["confetti", "airhorn", "snowball"];
const BEAN_PRIZES = [20, 30, 40, 60, 100];
/** The bag: 45% two or three store snacks, 25% two lobby toys, 30% a bonus bean prize. No cosmetics. */
export function rollBag(rng: () => number): BagLoot {
  const r = rng();
  const pick = (a: MartItem[]) => a[Math.floor(rng() * a.length)];
  if (r < 0.45) return { kind: "snacks", items: Array.from({ length: 2 + Math.floor(rng() * 2) }, () => pick(SNACKS)), beans: 0 };
  if (r < 0.7) return { kind: "toys", items: [pick(TOYS), pick(TOYS)], beans: 0 };
  return { kind: "beans", items: [], beans: BEAN_PRIZES[Math.floor(rng() * BEAN_PRIZES.length)] };
}

/** Beans an overflowing item is worth back (half its price) when the backpack is full. */
export const refundFor = (item: MartItem, n: number) => Math.floor((MART[item].price * n) / 2);

// ---------------------------------------------------------------------------------------------- toys
export type ToyKind = "confetti" | "airhorn" | "snowball";
export const TOY_COOLDOWN_MS = 1500;
export const TOY_REACH = 640; // how far (px) other players see/hear a toy
export const isToy = (i: MartItem): i is ToyKind => MART[i].use === "toy";
/** Mart purchases need you to be near the store (px from its centre) and on Floor 1. */
export const MART_REACH = 260;

/** Kept for reference: the old corner shop. The store is now the Floor 5 superstore, so a purchase just needs you to be on that floor. */
export const MART_CENTER = { x: 912, y: 400 };
