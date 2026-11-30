// The people of Bean Street Exchange (Floor 7): eight traders in dress shirts and vests typing at their desk pods (they cheer at a
// rally, shrug at a sell-off and fret at a halt), the market analyst and the compliance officer by the office door, and the
// Leaked Tipster in a trench coat and sunglasses, lurking in the alcove in the hallway outside.
import type { Mood } from "../shared/exchange.ts";
import { TIPSTER_GREET, TIPSTER_LINES, TIPSTER_REMARKS } from "../shared/tipster.ts";
import type { NpcSpec } from "./npcs.ts";
import { QUILL_HOME, TIPSTER_HOME, TRADER_HOMES, VEE_HOME } from "./exchangeLayout.ts";

const TRADERS: [string, string, string[]][] = [
  ["tr_ace", "Ace", ["I scalp the open. Nine thirty sharp, in and out.", "Pre-market spreads are wide as a barn door. Careful."]],
  ["tr_bo", "Bo", ["I only trade the blue chips. Boring pays.", "Insider selling on a high flyer? That's a Form 4 and a red candle."]],
  ["tr_cy", "Cy", ["Penny stocks are thin and jumpy. Read the business before you trade the chart.", "If a penny stock is up 300% on a chat-room rumour and the business hasn't changed, I'm already leaving."]],
  ["tr_di", "Di", ["Options expire fast here: thirty in-game minutes is thirty real seconds.", "Calls if you're bullish, puts if you're not. You can only lose the premium."]],
  ["tr_el", "El", ["Low-float stocks squeeze both ways. Wear a seatbelt.", "Dilution after a big rally? Classic. The ATM shelf opens and the chart falls off a cliff."]],
  ["tr_fox", "Fox", ["Liquidity sweeps hunt the stops. Don't put yours where everyone puts theirs.", "Wicks are just the market checking who's paying attention."]],
  ["tr_gus", "Gus", ["The three-times bear ETF loves a crash. It hates everything else. The fear gauge likes it too.", "Leveraged ETFs decay. Don't marry them."]],
  ["tr_hal", "Hal", ["Crypto never sleeps. I haven't either.", "RUGZ? I wouldn't touch it. ... I'm touching it. Same for the frog."]],
];

/** The office crew. Their `idle` is changed live by the exchange floor as the market's mood changes. */
export function exchangeCrew(): NpcSpec[] {
  const traders = TRADERS.map(([id, name, lines], i): NpcSpec => ({
    id, name, tag: "Floor Trader", behavior: "stander", floor: 7, home: TRADER_HOMES[i], face: i % 2 ? -1 : 1, idle: "type",
    greet: ["Quiet, I'm on a call. ...Okay, hi."], lines,
    ambientSay: ["Bid, bid, bid.", "Who's got size?", "Offer's thin.", "Hold, please."],
  }));
  const staff: NpcSpec[] = [
    {
      id: "quill", name: "Quill", tag: "Market Analyst", behavior: "stander", floor: 7, home: QUILL_HOME, face: 1, idle: "gesture",
      greet: ["Welcome to Bean Street. Mind the clock: it runs fast in here.", "New on the floor? Walk up to any desk and press E."],
      lines: [
        "One real second is one in-game minute. A whole market day takes about 24 real minutes, and the regular session is just six and a half.",
        "04:00 to 09:30 is pre-market: thin books and wide spreads. 09:30 to 16:00 is the open. 16:00 to 20:00 is after-hours. Then equities sleep overnight until 04:00.",
        "Crypto trades all day and all night. That is where the rug pulls happen, too.",
        "A fast 15% fall halts a ticker. A quiet amber banner goes up on the clock. Don't panic. Everyone panics.",
        "The VIXB fear gauge moves the other way to the market: it spikes in crashes and halts, then leaks back down.",
        "Options here are calls and puts that you buy. Your worst case is the premium. They expire in 30 minutes to 3 hours of in-game time, or at the closing bell.",
        "Open the News button in the bottom right for the Bean Street Wire: Form 4 filings, dilution alerts, sweep warnings and rug-pull bulletins.",
        "Whatever the guy in the sunglasses in the hallway tells you: I did not recommend him.",
      ],
      ambientSay: ["Futures look jumpy.", "Check the wire."],
    },
    {
      id: "vee", name: "Vee", tag: "Compliance", behavior: "stander", floor: 7, home: VEE_HOME, face: -1, idle: "look",
      greet: ["Compliance here. Everything on this floor is pretend.", "Friendly reminder: Cafe Beans are play money."],
      lines: [
        "Every price, every ticker and every company on this floor is fictional. Nothing here is real finance.",
        "Cafe Beans can't be bought with real money, cashed out or traded. That is a rule, not a suggestion.",
        "Orders are not capped, but big orders move the price against you. The wallet is your only limit.",
        "Shorting escrows the full value, and a squeeze can wipe that out. Option buyers can only lose the premium.",
        "No, you can't trade with other players. You trade against the market, and the market is rigged only by chaos.",
        "The man in the trench coat is not licensed. His 'leaks' are not tips. They're entertainment. Mostly bad entertainment.",
      ],
      ambientSay: ["Everything is fictional.", "Play money only."],
    },
    {
      id: "shade", name: "Honest Eddie", tag: "Leaked Tipster", behavior: "stander", floor: 7, home: TIPSTER_HOME, face: 1, idle: "look",
      greet: TIPSTER_GREET, lines: TIPSTER_LINES, ambientSay: TIPSTER_REMARKS,
    },
  ];
  return [...traders, ...staff];
}

/** What the desks mutter for each mood (a halt is "panic": everyone is on the phone at once). */
export const DESK_SHOUTS: Record<Mood, string[]> = {
  bull: ["BUY! BUY! BUY!", "We're ripping!", "Lift the offer!", "Green across the board!"],
  bear: ["Sell sell sell...", "It's bleeding.", "Where's the bid?", "Cut it. Cut it all."],
  panic: ["It's HALTED!", "Get me the desk!", "My beans!!", "Who's selling?!", "Call compliance!"],
  calm: ["Bid, bid, bid.", "Quiet tape.", "Sideways...", "Anyone got size?"],
  sleep: ["zzz...", "Wake me at four.", "Overnight crypto only..."],
};
/** How each mood moves a trader: "type" works the keyboard, "hype" bounces, "gesture" talks with the hands, "bob" dozes, "look" scans the board. */
export const DESK_IDLE: Record<Mood, "hype" | "gesture" | "bob" | "look" | "type"> = { bull: "hype", bear: "look", panic: "gesture", calm: "type", sleep: "bob" };
