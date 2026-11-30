// The Leaked Tipster: a trench-coated rascal lurking outside the Bean Street Exchange office. He sells "guaranteed insider leaks"
// for Cafe Beans (a fictional play currency: never bought with real money, cashed out or traded). Almost every tip is bait.
// The server rolls the outcome (server/exchange.ts); this file holds the pure part: tiers, odds and everything he says.
// Nothing here touches Node or the browser, so the server, the page and the tests share it.

export type TipTier = "bronze" | "executive" | "offshore";
export type TipDef = { id: TipTier; name: string; price: number; pitch: string; moon: [number, number] };
/** The three tiers are all equally sketchy: the odds are identical, only the price (and how hard a real hit rockets) differs. */
export const TIPS: TipDef[] = [
  { id: "bronze", name: "Bronze Tip", price: 100, pitch: "A whisper from a guy who knows a guy.", moon: [1.5, 3.0] },
  { id: "executive", name: "Executive Leak", price: 500, pitch: "Photocopied at the executive washroom.", moon: [2.0, 4.5] },
  { id: "offshore", name: "Offshore Wire", price: 2500, pitch: "Routed through three islands and a cousin.", moon: [3.0, 6.5] },
];
export const TIP_BY_ID: Record<string, TipDef> = Object.fromEntries(TIPS.map((t) => [t.id, t]));
export const isTier = (v: unknown): v is TipTier => typeof v === "string" && Object.hasOwn(TIP_BY_ID, v);

/** What really happens after the whisper. `moon` is the rare genuine ballistic catalyst; everything else is bait for bag-holders. */
export type TipOutcome = "moon" | "insider" | "dilution" | "sweep" | "rug" | "dud";
export const TIP_MOON_ODDS = 0.17; // ~15-20%: once in a while he is accidentally right
/** The bait is split like this (of the other ~83%). `rug` only lands on a coin; on a stock it becomes a pump & dump instead. */
export const TIP_BAIT: { outcome: Exclude<TipOutcome, "moon">; w: number }[] = [
  { outcome: "insider", w: 0.24 }, { outcome: "dilution", w: 0.22 }, { outcome: "sweep", w: 0.2 }, { outcome: "rug", w: 0.14 }, { outcome: "dud", w: 0.2 },
];
export const TIP_DELAY: [number, number] = [26, 40]; // in-game minutes (a real second each) from the whisper to the "buyout"
export const TIP_MAX_PENDING = 6; // tips you can have waiting at once

export type TipStats = { burns: number; hits: number; sold: number };
export type TipMine = { burns: number; hits: number; spent: number };
export type TipPending = { id: string; sym: string; tier: TipTier; fireAt: number };

/** Weighted bait pick (r in [0,1)). */
export function pickBait(r: number): Exclude<TipOutcome, "moon"> {
  const total = TIP_BAIT.reduce((a, b) => a + b.w, 0);
  let x = r * total;
  for (const b of TIP_BAIT) if ((x -= b.w) < 0) return b.outcome;
  return "dud";
}
export const rollOutcome = (rMoon: number, rBait: number): TipOutcome => (rMoon < TIP_MOON_ODDS ? "moon" : pickBait(rBait));

const at = <T,>(xs: T[], r: number): T => xs[Math.min(xs.length - 1, Math.max(0, Math.floor(r * xs.length)))];
const fill = (s: string, sym: string) => s.replaceAll("{S}", () => `$${sym}`);

/** What he whispers when you pay (the same pushy script whether it is bait or the real thing). */
const WHISPERS = [
  "Psst. {S}. Institutional buyout in thirty seconds, trust me bro. Mortgage your room.",
  "{S}. I did not say that. But if I HAD said it, you'd want to be early. Very early.",
  "Listen close: {S}. A man in a very nice coat told me. Well, this coat. But still.",
  "{S}! The CEO's golf partner's dentist says it's happening. Don't tell anyone. Tell everyone. No, nobody.",
  "Buy {S} now. Or don't. Legally I have to say don't. But BUY. Disclaimer: this is not advice. Also it is.",
  "{S}. Guaranteed. (Guarantee void if the stock goes down, sideways, or is looked at.)",
];
export const whisperLine = (sym: string, r: number) => fill(at(WHISPERS, r), sym);

/** What he says (in the toast) once a bait tip fizzles or turns on you. */
const EXCUSES: Record<Exclude<TipOutcome, "moon">, string[]> = {
  insider: [
    "{S} got insider SELLING?! That... is the opposite. My cousin's Uber driver misheard the ticker. No refunds.",
    "Form 4 on {S}? Ah. So the 'buyout' was a 'buy-OUT-of-my-shares'. Semantics. No refunds.",
  ],
  dilution: [
    "{S} printed shares?! They said 'raise', I heard 'rise'. It's an accent thing. No refunds.",
    "Dilution on {S}. Look, nobody told ME about the offering. I'm a victim here too. No refunds.",
  ],
  sweep: [
    "{S} wicked the stops? That's... bullish, long-term. Probably. The chart was going to do that anyway. No refunds.",
    "A liquidity sweep on {S}! They hunted YOUR stop, not mine. I don't use stops. No refunds.",
  ],
  rug: [
    "{S} got rugged?! I... never said it wouldn't. I said 'moon'. Moons have dark sides. No refunds.",
    "The {S} deployer ran off with the pool? Hoo boy. My cousin knows him. Used to. No refunds.",
  ],
  dud: [
    "Nothing happened to {S}? Patience! The buyout is... delayed. By the weather. No refunds.",
    "{S} is flat? That's called 'consolidation before the move'. I get paid either way. No refunds.",
    "The {S} buyout fell through; the buyer's check bounced. Not my fault. Not even a little. No refunds.",
  ],
};
export const excuseLine = (o: Exclude<TipOutcome, "moon">, sym: string, r: number) => fill(at(EXCUSES[o], r), sym);
const HITS = [
  "WHAT?! {S} actually rocketed?! I... told you so! I TOLD you so! (That was a lucky guess. Please do not tell the others.)",
  "{S} is ballistic?! Did I say that? I said that. I'm a genius. Pay me double next time.",
  "A real buyout at {S}! Don't look at me like that, even a broken trench coat is right twice a day.",
];
export const hitLine = (sym: string, r: number) => fill(at(HITS, r), sym);

/** The pre-purchase patter and general chatter (spoken when you press E, before the shop opens). */
export const TIPSTER_GREET = [
  "Psst. Hey. You. Yeah, you with the Beans. Come closer. Not that close.",
  "I got LEAKS. Guaranteed. Mostly. Look, I'm legally required to say 'not financial advice'.",
];
export const TIPSTER_LINES = [
  "Bronze Tip, Executive Leak, Offshore Wire. Each one guaranteed. By me. Which, legally, means nothing.",
  "I don't do refunds. I do 'learning experiences'. They're free. The tips are not.",
  "My source is a guy in the building. Which building? Does it matter? It's a building.",
  "Sometimes the leak is real. Sometimes it's a leak in my coat. Either way, you'll get wet.",
  "Compliance lady keeps staring at me. Vee? Total square. Do not tell her about this.",
  "Rule one of the street: if a guy in sunglasses indoors tells you to buy, buy. Rule two: see rule one.",
  "Cafe Beans only! I don't take real money. I don't take ANY money. This is a play-money alcove. Totally legit.",
];
export const TIPSTER_REMARKS = ["Psst. Leaks. Guaranteed.", "Buyout. Thirty seconds.", "I did not say that.", "No refunds.", "*adjusts sunglasses*"];
