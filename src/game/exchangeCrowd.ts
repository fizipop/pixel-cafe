// The people of Bean Street Exchange (Floor 7): eight floor traders who live in the pit and react to the market (cheering
// bulls, shrugging bears, panicking at a circuit breaker), plus the market analyst and the compliance officer by the doors.
import type { Mood } from "../shared/exchange.ts";
import type { NpcSpec } from "./npcs.ts";
import { QUILL_HOME, TRADER_HOMES, VEE_HOME } from "./exchangeLayout.ts";

const TRADERS: [string, string, string[]][] = [
  ["tr_ace", "Ace", ["I scalp the open. Nine thirty sharp, in and out.", "Pre-market spreads are wide as a barn door. Careful."]],
  ["tr_bo", "Bo", ["I only trade the blue chips. Boring pays.", "Insider selling on a high flyer? That's a Form 4 and a red candle."]],
  ["tr_cy", "Cy", ["Penny stocks are lottery tickets with ticker symbols.", "If a penny stock is up 300% on a Telegram rumour, I'm already leaving."]],
  ["tr_di", "Di", ["Options expire fast here: thirty in-game minutes is thirty real seconds.", "Calls if you're bullish, puts if you're not. You can only lose the premium."]],
  ["tr_el", "El", ["Low-float stocks squeeze both ways. Wear a seatbelt.", "Dilution after a big rally? Classic. The ATM shelf opens and the chart falls off a cliff."]],
  ["tr_fox", "Fox", ["Liquidity sweeps hunt the stops. Don't put yours where everyone puts theirs.", "Wicks are just the market checking who's paying attention."]],
  ["tr_gus", "Gus", ["The three-times bear ETF loves a crash. It hates everything else.", "Leveraged ETFs decay. Don't marry them."]],
  ["tr_hal", "Hal", ["Crypto never sleeps. I haven't either.", "RUGZ? I wouldn't touch it. ... I'm touching it."]],
];

/** The pit crew. Their `idle` is changed live by the exchange floor as the market's mood changes. */
export function exchangeCrew(): NpcSpec[] {
  const traders = TRADERS.map(([id, name, lines], i): NpcSpec => ({
    id, name, tag: "Floor Trader", behavior: "stander", floor: 7, home: TRADER_HOMES[i], face: i % 2 ? -1 : 1, idle: "gesture",
    greet: ["Watch the board. It moves fast in here."], lines,
    ambientSay: ["Bid, bid, bid!", "Who's got size?", "Offer's thin."],
  }));
  const staff: NpcSpec[] = [
    {
      id: "quill", name: "Quill", tag: "Market Analyst", behavior: "stander", floor: 7, home: QUILL_HOME, face: 1, idle: "gesture",
      greet: ["Welcome to Bean Street. Mind the clock: it runs fast in here.", "New on the floor? Walk up to any desk and press E."],
      lines: [
        "One real second is one in-game minute. A whole market day takes about 24 real minutes, and the regular session is just six and a half.",
        "04:00 to 09:30 is pre-market: thin books and wide spreads. 09:30 to 16:00 is the open. 16:00 to 20:00 is after-hours. Then equities sleep until 04:00.",
        "Crypto trades all day and all night. That is where the rug pulls happen, too.",
        "A fast 15% fall halts a ticker with a circuit breaker. The jumbotron goes red. Don't panic. Everyone panics.",
        "Options here are calls and puts that you buy. Your worst case is the premium. They expire in 30 minutes to 3 hours of in-game time, or at the closing bell.",
        "Open the News button in the bottom right for the Bean Street Wire: Form 4 filings, dilution alerts, sweep warnings and rug-pull bulletins.",
      ],
      ambientSay: ["Futures look jumpy.", "Check the wire."],
    },
    {
      id: "vee", name: "Vee", tag: "Compliance", behavior: "stander", floor: 7, home: VEE_HOME, face: -1, idle: "look",
      greet: ["Compliance here. Everything on this floor is pretend.", "Friendly reminder: Cafe Beans are play money."],
      lines: [
        "Every price, every ticker and every company on this floor is fictional. Nothing here is real finance.",
        "Cafe Beans can't be bought with real money, cashed out or traded outside the cafe. That is a rule, not a suggestion.",
        "Orders are not capped, but big orders move the price against you. The wallet is your only limit.",
        "Shorting escrows the full value, and a squeeze can wipe that out. Option buyers can only lose the premium.",
        "No, you can't trade with other players. You trade against the market, and the market is rigged only by chaos.",
      ],
      ambientSay: ["Everything is fictional.", "Play money only."],
    },
  ];
  return [...traders, ...staff];
}

/** What the pit shouts for each mood. */
export const PIT_SHOUTS: Record<Mood, string[]> = {
  bull: ["BUY! BUY! BUY!", "We're ripping!", "To the moon!", "Bulls are running!"],
  bear: ["Sell sell sell...", "It's bleeding.", "Hold the line!", "Where's the bid?"],
  panic: ["HALT!!", "CIRCUIT BREAKER!", "MY BEANS!!", "Who's selling?!", "Get me out!"],
  calm: ["Bid, bid, bid.", "Quiet tape.", "Sideways...", "Anyone got size?"],
  sleep: ["zzz...", "Wake me at four.", "Overnight crypto only..."],
};
/** How each mood moves a trader: "hype" bounces, "gesture" talks with the hands, "bob" sways, "look" scans the board. */
export const PIT_IDLE: Record<Mood, "hype" | "gesture" | "bob" | "look"> = { bull: "hype", bear: "look", panic: "hype", calm: "gesture", sleep: "bob" };
