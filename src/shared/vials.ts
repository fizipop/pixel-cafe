// The secret back room of Yes Frills & Beyond: Dr. Sketchy's vials. Each one costs Cafe Beans (the fictional play currency:
// never bought with real money, cashed out or traded) and starts a temporary, server-tracked effect with a countdown. Three are
// purely visual; the adrenaline serum is a gamble that can double your mini-game payouts for a minute.
import { FLOOR5_X } from "./floors.ts";

export type VialId =
  | "dizzy" | "mirage" | "adrenaline" | "pixel"
  | "percs" | "xans" | "molly" | "ketamine" | "lean" | "addy" | "dmt" | "salvia" | "peyote";
export const VIAL_IDS: VialId[] = ["percs", "xans", "molly", "dizzy", "mirage", "ketamine", "lean", "pixel", "addy", "dmt", "salvia", "peyote", "adrenaline"];
export const isVialId = (v: unknown): v is VialId => VIAL_IDS.includes(v as VialId);
/**
 * What can be active on you. Screen: "dizzy" (a wavy, melting picture), "mirage" (fake 999,999,999 beans), "pixel" (neon invert and
 * scanlines), "kaleido" (a rainbow kaleidoscope) and "tilt" (a skewed, swaying world). Sound: "muffle" (a muffled lo-fi mix).
 * Movement: "invert" (controls flipped), "jitter" (super-speed twitching), "slowmo" (a slow moonwalk). Body: "giant" and "tiny" bobbleheads.
 * Chaos: "emotes" (random goofy popups and sounds). And "double": every mini-game win pays twice (from a lucky Speedball).
 */
export type VialFxKind = "dizzy" | "mirage" | "pixel" | "double" | "kaleido" | "tilt" | "muffle" | "invert" | "jitter" | "slowmo" | "giant" | "tiny" | "emotes";
export type VialFx = { k: VialFxKind; ms: number };
/** A high-risk swing of Cafe Beans: with probability `chance` you gain `gainPct` of your balance (at most `gainCap`), otherwise you lose `lossPct` of it. Always costs more than it wins on average. */
export type Swing = { chance: number; gainPct: number; gainCap: number; lossPct: number };

/** `fx` and `swing` are what really happens; the shop only ever shows `name`, `price` and `mystery` (the effects are meant to be a surprise). */
export type VialDef = { name: string; price: number; ms: number; fx: VialFxKind[]; swing?: Swing; mystery: string; visual: boolean };
export const VIALS: Record<VialId, VialDef> = {
  percs: { name: "Percs", price: 70, ms: 45_000, fx: ["slowmo", "muffle", "tiny"], mystery: "???", visual: true },
  xans: { name: "Xans", price: 80, ms: 45_000, fx: ["muffle", "dizzy", "slowmo"], mystery: "No refunds. See what happens.", visual: true },
  molly: { name: "Molly", price: 110, ms: 45_000, fx: ["kaleido", "emotes"], mystery: "The label is scribbled out.", visual: true },
  dizzy: { name: "Shrooms", price: 100, ms: 45_000, fx: ["dizzy"], mystery: "???", visual: true },
  mirage: { name: "Snow", price: 150, ms: 45_000, fx: ["mirage", "jitter"], mystery: "Smells like glitter. Ask no questions.", visual: true },
  ketamine: { name: "Special K", price: 130, ms: 45_000, fx: ["tilt", "slowmo", "muffle"], swing: { chance: 0.25, gainPct: 0.08, gainCap: 1_500, lossPct: 0.1 }, mystery: "Dr. Sketchy winks. That's all you get.", visual: false },
  lean: { name: "Lean", price: 90, ms: 45_000, fx: ["slowmo", "dizzy"], mystery: "???", visual: true },
  pixel: { name: "Tabs", price: 110, ms: 45_000, fx: ["pixel", "kaleido"], mystery: "Little paper squares. Who knows.", visual: true },
  addy: { name: "Addy", price: 85, ms: 45_000, fx: ["jitter", "emotes"], swing: { chance: 0.3, gainPct: 0.1, gainCap: 2_000, lossPct: 0.12 }, mystery: "No refunds. See what happens.", visual: false },
  dmt: { name: "DMT", price: 160, ms: 45_000, fx: ["kaleido", "tilt", "giant"], swing: { chance: 0.1, gainPct: 0.25, gainCap: 5_000, lossPct: 0.05 }, mystery: "???", visual: false },
  salvia: { name: "Salvia", price: 95, ms: 45_000, fx: ["invert", "dizzy", "emotes"], mystery: "A leaf. A warning. Mostly the leaf.", visual: true },
  peyote: { name: "Peyote", price: 120, ms: 45_000, fx: ["giant", "pixel"], mystery: "Looks like a cactus button. Looks can lie.", visual: true },
  adrenaline: { name: "Speedball", price: 150, ms: 60_000, fx: ["double"], mystery: "Ask around. Nobody will say.", visual: false },
};
export const FX_LABEL: Record<VialFxKind, string> = {
  dizzy: "Melting", mirage: "Billionaire", pixel: "Neon Vision", double: "2× Payouts", kaleido: "Kaleidoscope", tilt: "Tilt-a-World", muffle: "Muffled",
  invert: "Backwards", jitter: "Zoomies", slowmo: "Moonwalk", giant: "Bobblehead XL", tiny: "Bobblehead XS", emotes: "Goofy",
};
/** Effects you may clear early (everything but a payout multiplier, which is yours until it runs out). */
export const CLEARABLE: VialFxKind[] = ["dizzy", "mirage", "pixel", "kaleido", "tilt", "muffle", "invert", "jitter", "slowmo", "giant", "tiny", "emotes"];
/** What the hidden effects do to movement and size (read by the game scene). */
export const MOVE = { jitterSpeed: 1.9, slowSpeed: 0.45, giantScale: 1.75, tinyScale: 0.55 };
/** Goofy popups for the "emotes" effect: a line to flash and the sound to play. */
export const GOOFY: { text: string; sfx: "meow" | "bonus" | "register" | "interact" | "boom" }[] = [
  { text: "*HONK*", sfx: "boom" }, { text: "Skibidi-beans!", sfx: "bonus" }, { text: "Meow?! (that was me)", sfx: "meow" }, { text: "I can see sounds!", sfx: "interact" },
  { text: "BEANS BEANS BEANS", sfx: "register" }, { text: "Is the floor lava? It's lava.", sfx: "boom" }, { text: "Wheeeeeeee!", sfx: "bonus" }, { text: "Why is my hat so loud", sfx: "interact" },
];

export const MIRAGE_BEANS = 999_999_999;
export const ADRENALINE = { winChance: 0.2, badTripPct: 0.1, multiplier: 2, ms: 60_000 };
/** The 10% a bad trip costs: whole beans, rounded down, never more than you have. */
export const badTripLoss = (balance: number) => Math.max(0, Math.min(balance, Math.floor(balance * ADRENALINE.badTripPct)));

/** The dim room behind the curtain (world pixels): vials are only sold to people standing inside it. */
export const ALLEY = { x: FLOOR5_X + 856, y: 600, w: 136, h: 132 };
export const inAlley = (x: number, y: number) => x >= ALLEY.x && x <= ALLEY.x + ALLEY.w && y >= ALLEY.y && y <= ALLEY.y + ALLEY.h;

/** What the HUD shows as your Cafe Beans: a Billionaire Mirage fakes 999,999,999; otherwise the held (mid-animation) or the real balance. */
export const shownBalance = (real: number, held: number | null, mirage: boolean) => (mirage ? MIRAGE_BEANS : (held ?? real));
