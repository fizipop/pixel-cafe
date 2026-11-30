// Room-wide flash events: Golden Bean Rain, Happy Hour (a 2x spotlight on one place) and the King of the Cafe crown.
// Pure rules shared by the server and the offline solo mode. All rewards are fictional Cafe Beans.

export const RAIN = {
  minGapMs: 10 * 60_000, maxGapMs: 12 * 60_000, // a rain about every 10-12 minutes
  countdownMs: 7_000, // "GET READY!" ... "THREE, TWO, ONE! GO!"
  durationMs: 20_000, // how long the beans stay
  beans: 36, bigEvery: 6, value: 3, bigValue: 10, // 36 golden beans, every 6th worth 10
  reach: 70, // how close (px) you must be to grab one (the server checks)
  npcTakes: 6, // how many the NPCs scramble for (no reward: a bean an NPC takes is gone)
};
export const rainTotal = () => Array.from({ length: RAIN.beans }, (_, i) => beanValue(i)).reduce((a, b) => a + b, 0);
export const beanValue = (i: number) => ((i + 1) % RAIN.bigEvery === 0 ? RAIN.bigValue : RAIN.value);

export type Venue = "plinko" | "party" | "sports";
export const VENUES: Venue[] = ["plinko", "party", "sports"];
export const VENUE_LABEL: Record<Venue, string> = { plinko: "Plinko Row", party: "the Party Floor", sports: "the Sports Lounge" };
export const VENUE_FLOOR: Record<Venue, 2 | 4> = { plinko: 2, party: 4, sports: 2 };
export const HAPPY = {
  durationMs: 3 * 60_000, minGapMs: 25 * 60_000, maxGapMs: 35 * 60_000, firstMs: 12 * 60_000,
  maxBonus: 500, // the most one payout can be topped up by
};
export const isVenue = (v: unknown): v is Venue => VENUES.includes(v as Venue);
/** Happy Hour doubles your PROFIT at the spotlight place: the bonus equals what you won above your stake (capped). */
export const happyBonus = (profit: number) => (profit > 0 ? Math.min(HAPPY.maxBonus, Math.floor(profit)) : 0);

/** A random wait between `min` and `max` ms. */
export const gap = (rng: () => number, min: number, max: number) => min + Math.floor(rng() * (max - min));

// ---------------------------------------------------------------------------------------------- bean spawn spots
/** Candidate spots on Floor 1 kept clear of furniture: [x, y]. Chosen by a conservative clearance test against the layout. */
export type Rect = { x: number; y: number; w: number; h: number };
export function beanSpots(solids: Rect[], rng: () => number, count = RAIN.beans): { x: number; y: number }[] {
  const ok: { x: number; y: number }[] = [];
  for (let y = 130; y <= 720; y += 36) for (let x = 70; x <= 960; x += 40) {
    if (solids.every((s) => x < s.x - 28 || x > s.x + s.w + 28 || y < s.y - 28 || y > s.y + s.h + 28)) ok.push({ x, y });
  }
  for (let i = ok.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [ok[i], ok[j]] = [ok[j], ok[i]]; }
  return ok.slice(0, count);
}

// ---------------------------------------------------------------------------------------------- king of the cafe
export const KING_MIN_GAIN = 25; // you need at least this much net gain to wear the crown
export type KingEntry = { id: string; name: string; gain: number };
/**
 * Who wears the crown: the highest net gain (at least KING_MIN_GAIN). A challenger must be strictly ahead of the current
 * king to take it, so ties never flip it back and forth.
 */
export function crownHolder(entries: KingEntry[], current: string | null): string | null {
  const cur = entries.find((e) => e.id === current);
  let best: KingEntry | null = cur && cur.gain >= KING_MIN_GAIN ? cur : null;
  for (const e of entries) if (e.gain >= KING_MIN_GAIN && (!best || e.gain > best.gain)) best = e;
  return best ? best.id : null;
}
