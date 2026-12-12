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
export const ARRIVAL_MS = 3900;
export const SCENE_W = 192;
export const SCENE_H = 108;
export const TRAIN_X = 18; // the train's left edge when it is standing still
export const TRAIN_W = 96;
export const TRAIN_DOOR_X = TRAIN_X + 48; // centre of the train's door
export const CAFE_DOOR_X = 150; // centre of the cafe's door, where the character walks in
export const CAFE_LEFT = 122; // the cafe's left edge once the train has pulled up
export const TRAVEL_PX = 900; // how far the scenery slides while the train rides

const T_BOARDED = 700; // the character has stepped on
const T_DEPART = 800; // doors shut, wheels turn
const T_STOPPED = 2800; // the train has pulled up outside Pixel Cafe
const T_DOORS_OPEN = 3000;
const T_WALK_END = 3600; // the character is at the cafe door
const T_FADE = 3650; // the overlay lifts onto the real cafe

const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);
const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp01(t);
const inOut = (t: number) => { const x = clamp01(t); return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2; };

export type ArrivalPhase = "boarding" | "riding" | "arriving" | "stepping-off" | "done";
export type ArrivalFrame = {
  phase: ArrivalPhase;
  /** How far the scenery has slid past the train (0 at the start station, TRAVEL_PX when the train stops at the cafe). */
  scroll: number;
  /** Left edge of the cafe building on screen: far off to the right while riding, CAFE_LEFT once the train has stopped. */
  cafeLeft: number;
  /** 0 = train doors shut, 1 = wide open. */
  doors: number;
  /** The character: on the platform walking, sitting in the train window, or gone (inside the cafe). x is the centre of their feet. */
  char: { mode: "walking" | "seated" | "gone"; x: number };
  /** 1 while the scene shows; falls to 0 as the overlay lifts. */
  opacity: number;
  /** Wheels and the little hop of walking steps: a counter to alternate frames with. */
  tick: number;
};

/** Everything the scene needs at `ms` since the arrival began (clamped to the length of the cutscene). */
export function arrivalFrame(ms: number): ArrivalFrame {
  const t = Math.max(0, Math.min(ARRIVAL_MS, ms));
  const scroll = TRAVEL_PX * inOut((t - T_DEPART) / (T_STOPPED - T_DEPART));
  const cafeLeft = CAFE_LEFT + (TRAVEL_PX - scroll);
  const doors = t < 550 ? 1 : t < T_DEPART ? 1 - (t - 550) / (T_DEPART - 550) : t < T_STOPPED ? 0 : lerp(0, 1, (t - T_STOPPED) / (T_DOORS_OPEN - T_STOPPED));
  const phase: ArrivalPhase = t >= ARRIVAL_MS ? "done" : t < T_DEPART ? "boarding" : t < T_STOPPED - 700 ? "riding" : t < T_DOORS_OPEN ? "arriving" : "stepping-off";
  const char: ArrivalFrame["char"] = t < T_BOARDED ? { mode: "walking", x: lerp(-14, TRAIN_DOOR_X, t / T_BOARDED) }
    : t < T_DOORS_OPEN ? { mode: "seated", x: TRAIN_DOOR_X }
    : t < T_WALK_END ? { mode: "walking", x: lerp(TRAIN_DOOR_X, CAFE_DOOR_X, (t - T_DOORS_OPEN) / (T_WALK_END - T_DOORS_OPEN)) }
    : { mode: "gone", x: CAFE_DOOR_X };
  return { phase, scroll, cafeLeft, doors, char, opacity: t < T_FADE ? 1 : 1 - clamp01((t - T_FADE) / (ARRIVAL_MS - T_FADE)), tick: Math.floor(t / 110) };
}
