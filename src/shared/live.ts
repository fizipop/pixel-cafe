// The wire types of the live (non-game) systems: the Pixel Mart backpack and snack effects, lobby toys, Golden Bean Rain,
// Happy Hour and the King of the Cafe crown. Types only, shared by the server, the browser and the offline solo mode.
import type { BagLoot, EffectKind, Inventory, MartItem, ScratchCard, ToyKind } from "./mart.ts";
import type { Venue } from "./flash.ts";
import type { VialFx } from "./vials.ts";

/** One active snack effect with the milliseconds it has left (clients turn that into their own expiry time). */
export type ActiveFx = { k: EffectKind; ms: number };
export type ToyEvent = { id: string; kind: ToyKind; x: number; y: number; flip: boolean; floor: number };
export type Bean = { id: number; x: number; y: number; v: number };
export type RainEvent =
  | { phase: "countdown"; ms: number }
  | { phase: "go"; ms: number; beans: Bean[] }
  | { phase: "end" };
/** The crown: `sock` is the holder's socket id (null = nobody), `prev` the name of whoever just lost it. */
export type KingMsg = { sock: string | null; name: string; gain: number; prev: string | null };
export type LiveSnapshot = {
  king: KingMsg | null;
  happy: { venue: Venue; ms: number } | null;
  rain: { phase: "countdown" | "go"; ms: number; beans: Bean[] } | null;
  inv: Inventory;
  fx: ActiveFx[];
  vials?: VialFx[]; // your active vial effects (private)
};
export type BuyResult = { inv: Inventory; beans: number; cost: number };
export type UseResult =
  | { used: "effect"; fx: ActiveFx[]; inv: Inventory }
  | { used: "toy"; inv: Inventory }
  | { used: "scratch"; card: ScratchCard; beans: number; inv: Inventory }
  | { used: "bag"; loot: BagLoot; overflow: number; refund: number; beans: number; inv: Inventory };
export type MartAck<T> = ({ ok: true } & T) | { ok: false; reason: string };
export type { Inventory, MartItem };
