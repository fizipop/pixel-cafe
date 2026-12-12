// The train-to-cafe arrival: a short cutscene played once when a player finishes in the Character Studio and heads into the cafe.
// This file is plain logic with no browser objects, so it is easy to test: the one-shot "arrival" flag, and the timeline
// (where the train, the cafe, the doors and the character are at any moment). src/components/TrainArrival.tsx only draws it.

export type ArrivalStore = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

/** One-shot, per tab: set by the studio's "Take the train" button, taken (and cleared) by the cafe. Reloads and later logins never see it. */
export const ARRIVAL_KEY = "pixelcafe.arrival.v1";

const browserStore = (): ArrivalStore | null => { try { return typeof window !== "undefined" ? window.sessionStorage : null; } catch { return null; } };

/** The player is on their way in from the studio: the next cafe load plays the arrival. */
export function armArrival(store: ArrivalStore | null = browserStore()): void {
  try { store?.setItem(ARRIVAL_KEY, "1"); } catch { /* storage blocked: the cafe just opens without the cutscene */ }
}

/** Is an arrival waiting? Clears it either way, so it can only ever play once. `reducedMotion` players are never shown the cutscene. */
export function takeArrival(reducedMotion = false, store: ArrivalStore | null = browserStore()): boolean {
  let armed = false;
  try { armed = store?.getItem(ARRIVAL_KEY) === "1"; store?.removeItem(ARRIVAL_KEY); } catch { /* ignore */ }
  return armed && !reducedMotion;
}

// ---- timeline (milliseconds) ----
// Beat 1 (0-1800): at the departure station the character walks to the train, steps in and the doors close.
// Beat 2 (1800-4500): a wipe to Pixel Cafe's stop; the train glides in, brakes, the doors open and the character walks into the cafe.
export const ARRIVAL_MS = 4500;
export const BEAT1_MS = 1800;
export const SCENE_W = 256;
export const SCENE_H = 144;
export const TRAIN_W = 176;
export const TRAIN_STOP_X = 24; // the train's left edge when it stands at a platform
export const DOOR_L = 26; // centre of the left / right passenger doors, measured from the train's left edge
export const DOOR_R = 150;
export const PLATFORM_Y = 124; // feet of someone on the foreground platform
export const DOORWAY_Y = 97; // feet of someone standing inside a train door
export const CAFE_DOOR_X = 232; // centre of the Pixel Cafe entrance, on the foreground platform

const T_WALK_END = 900; // reaches the door
const T_BOARDED = 1300; // stepped inside
const T_DOORS_SHUT = 1650;
const T_WIPE_IN = 1800; // black wipe starts, train pulls out
const T_SWAP = 2050; // fully black: the scene changes to the cafe stop
const T_WIPE_OUT = 2350;
const T_GLIDE_START = 2150;
const T_STOPPED = 3250; // train brakes to a halt
const T_DOORS_OPEN = 3500;
const T_STEP_OUT = 3500; // character appears in the doorway
const T_ON_PLATFORM = 3850;
const T_AT_CAFE = 4250;
const T_FADE = 4300;

const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);
const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp01(t);
const easeOut = (t: number) => 1 - (1 - clamp01(t)) ** 3;
const easeIn = (t: number) => clamp01(t) ** 2;

export type ArrivalScene = "depart" | "cafe";
export type ArrivalPhase = "boarding" | "leaving" | "arriving" | "stepping-off" | "done";
export type ArrivalFrame = {
  phase: ArrivalPhase;
  scene: ArrivalScene;
  /** Left edge of the train on screen (it can be partly or fully off screen while it glides in or out). */
  trainX: number;
  /** 0 = sliding doors shut, 1 = wide open. */
  doors: number;
  /** 0..1 brightness of the headlight cones. */
  headlights: number; // the cones are lit the whole time; kept in the frame so the art can dim them later
  /** The player's character: feet position in scene pixels, and whether to draw them. */
  char: { visible: boolean; x: number; y: number };
  /** 0..1 black wipe between the two beats. */
  cover: number;
  /** 1 while the scene shows; falls to 0 as the overlay lifts onto the real cafe. */
  opacity: number;
  /** Animation counter for walking steps and blinking lights. */
  tick: number;
};

/** Everything the scene needs at `ms` since the arrival began (clamped to the length of the cutscene). */
export function arrivalFrame(ms: number): ArrivalFrame {
  const t = Math.max(0, Math.min(ARRIVAL_MS, ms));
  const scene: ArrivalScene = t < T_SWAP ? "depart" : "cafe";
  const phase: ArrivalPhase = t >= ARRIVAL_MS ? "done" : t < T_WIPE_IN ? "boarding" : t < T_STEP_OUT ? (scene === "depart" ? "leaving" : "arriving") : "stepping-off";

  let trainX = TRAIN_STOP_X;
  if (t >= T_DOORS_SHUT && scene === "depart") trainX = TRAIN_STOP_X + 320 * easeIn((t - T_DOORS_SHUT) / (T_SWAP - T_DOORS_SHUT)); // pulls out
  if (scene === "cafe") trainX = lerp(-TRAIN_W - 30, TRAIN_STOP_X, easeOut((t - T_GLIDE_START) / (T_STOPPED - T_GLIDE_START)));

  const doors = scene === "depart"
    ? (t < 1000 ? 1 : t < T_DOORS_SHUT ? 1 - (t - 1000) / (T_DOORS_SHUT - 1000) : 0)
    : (t < T_STOPPED ? 0 : lerp(0, 1, (t - T_STOPPED) / (T_DOORS_OPEN - T_STOPPED)));

  let char: ArrivalFrame["char"];
  if (t < T_WALK_END) char = { visible: true, x: lerp(-12, TRAIN_STOP_X + DOOR_L, t / T_WALK_END), y: PLATFORM_Y };
  else if (t < T_BOARDED) char = { visible: true, x: TRAIN_STOP_X + DOOR_L, y: lerp(PLATFORM_Y, DOORWAY_Y, (t - T_WALK_END) / (T_BOARDED - T_WALK_END)) };
  else if (t < T_STEP_OUT) char = { visible: false, x: TRAIN_STOP_X + DOOR_R, y: DOORWAY_Y };
  else if (t < T_ON_PLATFORM) char = { visible: true, x: TRAIN_STOP_X + DOOR_R, y: lerp(DOORWAY_Y, PLATFORM_Y - 2, (t - T_STEP_OUT) / (T_ON_PLATFORM - T_STEP_OUT)) };
  else if (t < T_AT_CAFE) char = { visible: true, x: lerp(TRAIN_STOP_X + DOOR_R, CAFE_DOOR_X, (t - T_ON_PLATFORM) / (T_AT_CAFE - T_ON_PLATFORM)), y: lerp(PLATFORM_Y - 2, PLATFORM_Y - 8, (t - T_ON_PLATFORM) / (T_AT_CAFE - T_ON_PLATFORM)) };
  else char = { visible: false, x: CAFE_DOOR_X, y: PLATFORM_Y - 8 };

  const cover = t < T_WIPE_IN ? 0 : t < T_SWAP ? (t - T_WIPE_IN) / (T_SWAP - T_WIPE_IN) : t < T_WIPE_OUT ? 1 - (t - T_SWAP) / (T_WIPE_OUT - T_SWAP) : 0;
  return { phase, scene, trainX, doors, headlights: 1, char, cover, opacity: t < T_FADE ? 1 : 1 - clamp01((t - T_FADE) / (ARRIVAL_MS - T_FADE)), tick: Math.floor(t / 110) };
}
