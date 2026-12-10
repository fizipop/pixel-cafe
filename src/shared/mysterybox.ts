// The Mystery Box at Yes Frills & Beyond: pay Cafe Beans (a fictional play currency: never bought with real money, cashed out or
// traded) and the server rolls a tier by weight, then a random item or pet from that tier. Duplicates turn into a Cafe Bean bonus.
import { DECOR, type DecorDef } from "./decor.ts";
import { PETS, SECRET_PET, type PetDef, type PetRarity } from "./pets.ts";

export type BoxTier = "Basic" | "Rare" | "Exotic" | "Mythic" | "Dev Rare";
export const BOX_TIERS: BoxTier[] = ["Basic", "Rare", "Exotic", "Mythic", "Dev Rare"];
/**
 * A box is a real gamble, not a cheap way to buy basics: it costs more than ANY Basic-tier item in the shop (the priciest is 950) and
 * pays back, on average, a bit over half of its price in value. Rare and better prizes (30% of pulls) are where it pays off.
 */
export const BOX_PRICE = 1_500;
/**
 * Tier weights, in percent: Basic ~70, Rare ~25, Exotic ~4, Mythic ~0.9, and Dev Rare a one-in-a-hundred-million (0.000001%) jackpot.
 * They add up to 99.900001, so the real chances are each weight divided by that (Basic 70.07%, Rare 25.03%, ...).
 */
export const BOX_WEIGHTS: Record<BoxTier, number> = { Basic: 70, Rare: 25, Exotic: 4, Mythic: 0.9, "Dev Rare": 0.000001 };
export const BOX_TOTAL = BOX_TIERS.reduce((s, t) => s + BOX_WEIGHTS[t], 0);
export const BOX_COLOR: Record<BoxTier, string> = { Basic: "#9ad9a0", Rare: "#58a6ff", Exotic: "#c06bff", Mythic: "#ffd23a", "Dev Rare": "#ff5fe0" };
/** The real chance of a tier, 0..1. */
export const boxChance = (t: BoxTier) => BOX_WEIGHTS[t] / BOX_TOTAL;

/** Pick a tier from one random number in [0, 1). Dev Rare sits at the very top of the range. */
export function rollTier(u: number): BoxTier {
  let r = u * BOX_TOTAL;
  for (const t of BOX_TIERS) { if (r < BOX_WEIGHTS[t]) return t; r -= BOX_WEIGHTS[t]; }
  return "Dev Rare";
}

/** Which price band of decor, and which pet rarities, belong to each tier, and how often a tier gives a pet instead of an item. */
const ITEM_BAND: Record<Exclude<BoxTier, "Dev Rare">, [number, number]> = { Basic: [0, 1_000], Rare: [1_000, 3_000], Exotic: [3_000, 6_000], Mythic: [6_000, Infinity] };
const PET_RARITIES: Record<Exclude<BoxTier, "Dev Rare">, PetRarity[]> = { Basic: ["Normal"], Rare: ["Uncommon", "Rare"], Exotic: ["Epic"], Mythic: ["Exotic"] };
export const PET_CHANCE: Record<Exclude<BoxTier, "Dev Rare">, number> = { Basic: 0.12, Rare: 0.2, Exotic: 0.3, Mythic: 0.5 };

export type BoxPrize =
  | { tier: BoxTier; kind: "item"; id: string; name: string; value: number }
  | { tier: BoxTier; kind: "pet"; id: string; name: string; value: number };

export const itemsOfTier = (t: Exclude<BoxTier, "Dev Rare">): DecorDef[] => DECOR.filter((d) => !d.starter && d.price >= ITEM_BAND[t][0] && d.price < ITEM_BAND[t][1]);
export const petsOfTier = (t: Exclude<BoxTier, "Dev Rare">): PetDef[] => PETS.filter((p) => !p.starter && PET_RARITIES[t].includes(p.rarity));

/** The prize for a tier (two more random numbers). Dev Rare is the Secret Pet. */
export function rollPrize(tier: BoxTier, uKind: number, uPick: number): BoxPrize {
  if (tier === "Dev Rare") return { tier, kind: "pet", id: SECRET_PET.id, name: SECRET_PET.name, value: 0 };
  const pets = petsOfTier(tier), items = itemsOfTier(tier);
  if (pets.length && (uKind < PET_CHANCE[tier] || !items.length)) { const p = pets[Math.floor(uPick * pets.length) % pets.length]; return { tier, kind: "pet", id: p.id, name: p.name, value: p.price }; }
  const d = items[Math.floor(uPick * items.length) % items.length];
  return { tier, kind: "item", id: d.id, name: d.name, value: d.price };
}

/** A duplicate (a pet you already have, or an item you already own six of) pays back this share of its value in Cafe Beans. */
export const DUPLICATE_REFUND = 0.4;
export const duplicateRefund = (value: number) => Math.max(25, Math.floor(value * DUPLICATE_REFUND));
/** If the Dev Rare jackpot would be a pet you already have, you get this many Cafe Beans instead. */
export const DEV_RARE_BEANS = 100_000;
