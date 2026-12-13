// Pocket Phone apps beyond Pixelgram: the Google app's built-in answers, the Stonks quick-trade maths, and the Floor Map's labels.
// Plain logic (no React, no network) so it is tested. Nothing here is a second economy: Stonks only decides WHAT to send to the
// exchange's own order handler, and the server does all the pricing, checking and paying.
import { FREE_REWARD_CAP, FREE_REWARD_WINDOW_MS, START_BEANS, TOPUP_BEANS, TOPUP_BELOW } from "../shared/arcade.ts";
import { PG_CHAMPION_PAYOUT, PG_ENTRY_FEE, PG_ROUND_POINTS, PG_TOTAL_POINTS } from "../shared/pixelgames.ts";
import { FLOORS_BOTTOM_UP, FLOOR_LABEL, type Floor } from "../shared/floors.ts";

export type PhoneApp = "home" | "pixelgram" | "google" | "stonks" | "floors" | "pixelgames";

// ------------------------------------------------------------------------------------------------ Google
export type Knowledge = { id: string; title: string; icon: string; tags: string[]; lines: string[] };
export const FLOOR_BLURB: Record<Floor | 6, string> = {
  1: "Main Cafe: drinks, the jukebox, the cat and the Rumour Board.",
  2: "Arcade: poker, pool, fighting, racing, slots, bowling and the Sportsbook.",
  3: "Rooftop Lounge: fairy lights, a campfire, a telescope and the Polaroid Wall.",
  4: "Party Games: Spelling Bee, UNO, Sketch, Trivia and Pass the Bomb.",
  5: "Yes Frills & Beyond: groceries, scratchers and decor for your room.",
  6: "Your private room.",
  7: "Bean Street Exchange: stocks, ETFs, crypto and options.",
  8: "Fight Night Boxing Club: a real-time ring with ringside seats.",
};
const mins = FREE_REWARD_WINDOW_MS / 60_000;

/** Instant answers about Pixel Cafe itself: short, scannable, and checked against the game's own numbers. */
export const KNOWLEDGE: Knowledge[] = [
  { id: "beans", title: "Earning Cafe Beans", icon: "🫘", tags: ["bean", "beans", "earn", "money", "coins", "rich", "cash", "guide", "wallet"], lines: [
    "Make a drink at the counter and serve or gift it: up to 20 Beans each, about 60 Beans a minute at most.",
    `A new wallet starts with ${START_BEANS} Beans. Down to under ${TOPUP_BELOW}? A free ${TOPUP_BEANS}-Bean top-up arrives once a day.`,
    "Win games on Floor 2, or trade on Bean Street. Beans are pretend: they can't be bought or cashed out.",
  ] },
  { id: "pixelgames", title: "Pixel Games", icon: "🎮", tags: ["pixel games", "games", "tournament", "vault", "circuit", "architect", "champion", "entry", "compete", "multiplayer", "purse"], lines: [
    `Open Pixel Games on this phone to enter the Vault Circuit: ${PG_ENTRY_FEE} Beans to enter, up to 10 runners, 10 trials.`,
    `Every round shares ${PG_ROUND_POINTS} points by rank (${PG_TOTAL_POINTS} over the tournament). The Vault Champion wins ${PG_CHAMPION_PAYOUT.toLocaleString("en-US")} Beans.`,
    "Runners are callsigns only. If the lobby cancels before Round 1, your entry is refunded.",
  ] },
  { id: "floors", title: "Floor directory", icon: "🛗", tags: ["floor", "floors", "elevator", "directory", "where", "map", "lift"], lines: [
    ...FLOORS_BOTTOM_UP.map((f) => `${FLOOR_LABEL[f]}: ${FLOOR_BLURB[f]}`),
    "Open Floor Map on this phone to see how busy each floor is and warp straight there.",
  ] },
  { id: "myroom", title: "My Room", icon: "🏠", tags: ["room", "home", "decor", "decorate", "furniture", "private", "invite", "guests"], lines: [
    "Your private room. Tap My Room in Floor Map to go in.",
    "Turn on Decorate to place furniture and pets; buy decor at Yes Frills & Beyond.",
    "Invite up to 10 guests. Only people you invite can come in.",
  ] },
  { id: "arcade", title: "Arcade caps", icon: "🕹️", tags: ["arcade", "cap", "caps", "limit", "limits", "floor 2", "games", "free", "reward", "casino"], lines: [
    `Free cabinets (Pixel Fighter II, Neon Drift GP, Beat Battle) cost nothing, so they pay at most ${FREE_REWARD_CAP} Beans every ${mins} minutes.`,
    "Paid games (Mines, To The Moon, Penguin Cross, slots and more) let you bet what you have. The server checks every bet.",
  ] },
  { id: "pixelgram", title: "Pixelgram", icon: "📷", tags: ["pixelgram", "photo", "photos", "story", "stories", "post", "camera", "picture", "instagram", "anonymous"], lines: [
    "Share a snapshot of the cafe or a picture from your device. Everything is posted as Anonymous with only a place tag.",
    "Stories vanish after 24 hours. Pictures are shrunk to 360x450 and stripped of hidden data (like GPS) before they leave your browser.",
    "Report anything that's not okay: pick a reason. Nothing is removed automatically; an admin reviews every report.",
  ] },
  { id: "stonks", title: "Stonks", icon: "📈", tags: ["stonks", "stock", "stocks", "trade", "trading", "exchange", "invest", "buy", "sell", "market", "crypto", "etf"], lines: [
    "Stonks is the phone's quick-trade screen for Bean Street Exchange: your Beans, live prices and what you hold.",
    "It uses the exchange's own orders, so prices, slippage and limits match the trading desks exactly.",
    "Trades go through while you're standing on the Bean Street Exchange floor. Everything is pretend Beans.",
  ] },
  { id: "shortcuts", title: "Keyboard shortcuts", icon: "⌨️", tags: ["key", "keys", "keyboard", "shortcut", "shortcuts", "controls", "wasd", "move", "walk", "hotkey"], lines: [
    "WASD or the arrow keys walk. E uses whatever you're next to. Enter opens chat.",
    "P opens or closes this phone. Esc backs out of a screen or window.",
    "In the elevator list, press 1 to 7 to ride straight to that floor.",
  ] },
  { id: "drinks", title: "Drink recipes", icon: "☕", tags: ["drink", "drinks", "recipe", "recipes", "coffee", "latte", "make", "mina", "barista", "order", "brew"], lines: [
    "Walk up to Mina the barista on Floor 1 and press E to order.",
    "Pick a drink, then make it by following the steps. Serve it or gift it to a friend for Beans.",
  ] },
  { id: "tips", title: "Pixel Cafe tips", icon: "💡", tags: ["tip", "tips", "help", "start", "new", "begin", "beginner", "how", "tutorial", "play", "spy"], lines: [
    "Start on Floor 1: say hi to Mina, check the corkboard and queue a song at the jukebox.",
    "Chat is anonymous: your words float over your head. Your login name is never shown to anyone.",
    "Lost? Settings has Replay Tutorials to bring Agent Bean back.",
  ] },
];

/** The quick-search chips on the Google screen. */
export const QUICK_SEARCHES = ["Pixel Cafe tips", "Drink recipes", "Bean guide", "Shortcuts"] as const;
const CHIP_TO_ID: Record<string, string> = { "pixel cafe tips": "tips", "drink recipes": "drinks", "bean guide": "beans", shortcuts: "shortcuts" };

const words = (q: string) => q.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
export const QUERY_MAX = 80;

/** Best matches first. A chip's exact text jumps straight to its card; otherwise cards are ranked by how many of the words they match. Empty for a blank query. */
export function searchKnowledge(query: string, cards: Knowledge[] = KNOWLEDGE): Knowledge[] {
  const q = query.trim().slice(0, QUERY_MAX).toLowerCase();
  if (!q) return [];
  const direct = CHIP_TO_ID[q];
  const ws = words(q);
  const scored = cards.map((c) => {
    let score = c.id === direct ? 100 : 0;
    const hay = `${c.title} ${c.lines.join(" ")}`.toLowerCase();
    for (const w of ws) {
      if (c.tags.includes(w)) score += 5;
      else if (c.tags.some((t) => t.startsWith(w) && w.length >= 3)) score += 3;
      else if (w.length >= 3 && hay.includes(w)) score += 1;
    }
    return { c, score };
  }).filter((x) => x.score > 0);
  return scored.sort((a, b) => b.score - a.score).map((x) => x.c);
}

/**
 * The address for the "Open on Google" button. google.com refuses to load inside a frame (X-Frame-Options), so the phone never embeds it:
 * real web results open in a new tab, and the instant answers above them need no network at all.
 */
export function googleUrl(query: string): string {
  const q = query.trim().replace(/\s+/g, " ").slice(0, 200);
  return q ? `https://www.google.com/search?q=${encodeURIComponent(q)}` : "https://www.google.com/";
}

// ------------------------------------------------------------------------------------------------ Stonks
export type QuickAmount = 1 | 5 | "max";
export const QUICK_AMOUNTS: QuickAmount[] = [1, 5, "max"];
/**
 * How many shares a quick button sends. Buy: 1, 5 or as many as your Beans cover at the current price (the server re-prices the real fill and
 * refuses what you can't afford). Sell: 1, 5 or your whole position, never more than you hold. 0 means the button is off.
 */
export function quickQty(amount: QuickAmount, side: "buy" | "sell", ctx: { price: number; beans: number; held: number }): number {
  const n = (v: number) => (Number.isFinite(v) ? Math.max(0, v) : 0);
  const cap = side === "buy" ? (ctx.price > 0 && Number.isFinite(ctx.price) ? Math.floor(n(ctx.beans) / ctx.price) : 0) : Math.floor(n(ctx.held));
  const want = amount === "max" ? cap : amount;
  return Math.max(0, Math.min(want, cap, Number.MAX_SAFE_INTEGER));
}
/** `+1.23%` / `-0.40%` / `0.00%`. */
export const pctText = (n: number) => `${n > 0 ? "+" : n < 0 ? "-" : ""}${Math.abs(n).toFixed(2)}%`;
export const pnlText = (n: number) => `${n >= 0 ? "+" : "-"}${Math.abs(Math.round(n)).toLocaleString("en-US")}`;

// ------------------------------------------------------------------------------------------------ Floor Map
export const FLOOR_ICON: Record<Floor | 6, string> = { 1: "☕", 2: "🕹️", 3: "🌙", 4: "🎉", 5: "🛒", 6: "🏠", 7: "📈", 8: "🥊" };

/** Headcount wording. Numbers only: the Floor Map never says who is where. */
export function headcountLabel(n: number): string {
  const c = Math.max(0, Math.floor(Number.isFinite(n) ? n : 0));
  return c === 0 ? "Empty" : c === 1 ? "1 guest here" : `${c} guests here`;
}
