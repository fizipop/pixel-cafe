// The Pixel Sportsbook's maths: markets, Monte Carlo pricing, and settlement. Pure, so the server and tests share it.
//
// Pricing: clone the live match and play the rest of it out a few hundred times with fresh randomness. The share of
// those futures where a selection wins is its probability; the decimal odds are that, less a small house margin.
// Lines (spread, totals, prop lines) are set once, before kick-off, from the pre-match simulations (always on a half
// point, so there are no pushes); live, only the odds move as the score and the clock change.
//
// Settlement is a pure function of the final box score, so a ticket's result never depends on when it is settled.
// Cafe Beans are a fictional play currency: they can't be bought, cashed out or traded.
import { LEAGUES, playerById, STAT_LABEL, teamById, type Sport, type StatKey, type Team } from "./sports.ts";
import { cloneSim, regulationSeconds, simulateToEnd, statOf, type Rng, type SimState } from "./sportsSim.ts";

export const SB = {
  MIN_STAKE: 1,
  MAX_STAKE: 1_000_000_000_000, // no table cap: bounded only by your balance (and the wallet ceiling, so payouts never overflow)
  MAX_LEGS: 6,
  MAX_PARLAY_ODDS: 250,
  MAX_OPEN_TICKETS: 25,
  MARGIN: 0.06, // the house edge folded into every price
  MIN_ODDS: 1.02,
  MAX_ODDS: 41,
  /** Selections whose chance is outside this band are suspended (as good as settled). */
  P_MIN: 0.02, P_MAX: 0.975,
  /** Live betting closes once this share of regulation time has been played. */
  LIVE_CLOSE: 0.8,
  MC_RUNS: 200,
} as const;

export type MarketKind = "ml" | "spread" | "total" | "ou" | "anytime";
export type Selection = { id: string; label: string; odds: number }; // odds 0 = suspended
export type Market = {
  id: string; // unique within a match: "ml", "spread", "total", "ou:<player>:<stat>", "any:<player>"
  kind: MarketKind;
  label: string;
  line?: number;
  player?: string;
  stat?: StatKey;
  sels: Selection[];
};

/** One leg of a ticket, frozen at placement: everything needed to settle it later without the market. */
export type Leg = {
  matchId: string;
  sport: Sport;
  market: string;
  kind: MarketKind;
  sel: string;
  line?: number;
  player?: string;
  stat?: StatKey;
  odds: number;
  label: string; // "Metro Knights -4.5", "Jalen Ashford Over 24.5 PTS"
  match: string; // "MET vs BAY"
};
export type FinalBox = { score: [number, number]; stats: SimState["stats"] };

/** Props offered per sport: which players (by position) and on what. */
type PropSpec = { pos: string[]; per: number; kind: "ou" | "anytime"; stat: StatKey };
export const PROPS: Record<Sport, PropSpec[]> = {
  basketball: [
    { pos: ["PG", "SG", "SF", "PF", "C"], per: 3, kind: "ou", stat: "pts" },
    { pos: ["C", "PF"], per: 1, kind: "ou", stat: "reb" },
    { pos: ["PG"], per: 1, kind: "ou", stat: "ast" },
  ],
  soccer: [
    { pos: ["ST", "LW", "RW", "AM"], per: 3, kind: "anytime", stat: "goals" },
    { pos: ["ST"], per: 1, kind: "ou", stat: "sot" },
  ],
  football: [
    { pos: ["RB", "WR", "TE"], per: 3, kind: "anytime", stat: "tds" },
    { pos: ["QB"], per: 1, kind: "ou", stat: "passYds" },
    { pos: ["RB"], per: 1, kind: "ou", stat: "rushYds" },
  ],
  hockey: [
    { pos: ["C", "LW", "RW"], per: 3, kind: "anytime", stat: "goals" },
    { pos: ["C", "LW", "RW"], per: 1, kind: "ou", stat: "sog" },
  ],
};

/** The players a match offers props on, with what (top-rated at each listed position, stars first). */
export function propList(sport: Sport, home: Team, away: Team): { player: string; kind: "ou" | "anytime"; stat: StatKey }[] {
  const out: { player: string; kind: "ou" | "anytime"; stat: StatKey }[] = [];
  for (const t of [home, away]) for (const spec of PROPS[sport]) {
    const cands = t.roster.filter((p) => spec.pos.includes(p.pos)).sort((a, b) => Number(b.star) - Number(a.star) || b.rating - a.rating);
    for (const p of cands.slice(0, spec.per)) out.push({ player: p.id, kind: spec.kind, stat: spec.stat });
  }
  return out;
}

export type Lines = { spread: number; total: number; props: Record<string, number> }; // props: "<player>:<stat>" -> line

/** The futures of a match, played out `runs` times from its current state. */
export type Estimate = {
  runs: number;
  home: number; away: number; draw: number; // counts
  margins: number[]; // home - away, per run
  totals: number[];
  stat: Record<string, number[]>; // "<player>:<stat>" -> per run
};

export function estimate(s: SimState, rng: Rng, runs: number, props: { player: string; stat: StatKey }[]): Estimate {
  const e: Estimate = { runs, home: 0, away: 0, draw: 0, margins: [], totals: [], stat: {} };
  for (const p of props) e.stat[`${p.player}:${p.stat}`] = [];
  for (let i = 0; i < runs; i++) {
    const f = simulateToEnd(cloneSim(s), rng);
    const m = f.score[0] - f.score[1];
    if (m > 0) e.home++; else if (m < 0) e.away++; else e.draw++;
    e.margins.push(m); e.totals.push(f.score[0] + f.score[1]);
    for (const p of props) e.stat[`${p.player}:${p.stat}`].push(statOf(f, p.player, p.stat));
  }
  return e;
}

const median = (xs: number[]) => { const a = [...xs].sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : 0; };
/** A half-point line near the middle of the outcomes (never a whole number, so a bet can't push). */
export const halfLine = (xs: number[], floor = 0.5) => Math.max(floor, Math.floor(median(xs)) + 0.5);

/** Lines for a match, from its pre-match futures. The spread is the home handicap: home -4.5 means home must win by 5+. */
export function makeLines(e: Estimate, props: { player: string; kind: string; stat: StatKey }[]): Lines {
  const spread = -halfLine(e.margins.map((m) => m), -1e9); // home handicap = -(median margin) on a half point
  const lines: Lines = { spread, total: halfLine(e.totals), props: {} };
  for (const p of props) if (p.kind === "ou") lines.props[`${p.player}:${p.stat}`] = halfLine(e.stat[`${p.player}:${p.stat}`] ?? [0]);
  return lines;
}

/** Decimal odds for a probability (0 = suspended). */
export function price(p: number): number {
  if (!(p >= SB.P_MIN) || p > SB.P_MAX) return 0;
  const o = 1 / (p * (1 + SB.MARGIN));
  return Math.min(SB.MAX_ODDS, Math.max(SB.MIN_ODDS, Math.floor(o * 100) / 100));
}
const share = (k: number, n: number) => (k + 0.5) / (n + 1);
const count = (xs: number[], f: (x: number) => boolean) => { let k = 0; for (const x of xs) if (f(x)) k++; return k; };

const fmtLine = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/** Every market for a match, priced from its futures (live or pre-match). */
export function buildMarkets(sport: Sport, home: Team, away: Team, lines: Lines, e: Estimate, props: { player: string; kind: "ou" | "anytime"; stat: StatKey }[]): Market[] {
  const n = e.runs;
  const out: Market[] = [];
  const ml: Selection[] = [{ id: "home", label: `${home.city} ${home.name}`, odds: price(share(e.home, n)) }];
  if (sport === "soccer") ml.push({ id: "draw", label: "Draw", odds: price(share(e.draw, n)) });
  ml.push({ id: "away", label: `${away.city} ${away.name}`, odds: price(share(e.away, n)) });
  out.push({ id: "ml", kind: "ml", label: sport === "soccer" ? "Match Result (90 min)" : "Moneyline (incl. OT)", sels: ml });
  const homeCovers = count(e.margins, (m) => m + lines.spread > 0);
  out.push({
    id: "spread", kind: "spread", label: sport === "soccer" ? "Handicap" : sport === "hockey" ? "Puck Line" : "Spread", line: lines.spread,
    sels: [
      { id: "home", label: `${home.short} ${fmtLine(lines.spread)}`, odds: price(share(homeCovers, n)) },
      { id: "away", label: `${away.short} ${fmtLine(-lines.spread)}`, odds: price(share(n - homeCovers, n)) },
    ],
  });
  const over = count(e.totals, (t) => t > lines.total);
  const unit = sport === "soccer" || sport === "hockey" ? "Goals" : "Points";
  out.push({
    id: "total", kind: "total", label: `Total ${unit}`, line: lines.total,
    sels: [{ id: "over", label: `Over ${lines.total}`, odds: price(share(over, n)) }, { id: "under", label: `Under ${lines.total}`, odds: price(share(n - over, n)) }],
  });
  for (const p of props) {
    const info = playerById(p.player);
    if (!info) continue;
    const xs = e.stat[`${p.player}:${p.stat}`] ?? [];
    if (p.kind === "anytime") {
      const label = sport === "football" ? "Anytime TD Scorer" : "Anytime Goalscorer";
      out.push({ id: `any:${p.player}`, kind: "anytime", label: `${label}: ${info.player.name}`, player: p.player, stat: p.stat, sels: [{ id: "yes", label: `${info.player.name} to score`, odds: price(share(count(xs, (x) => x >= 1), n)) }] });
    } else {
      const line = lines.props[`${p.player}:${p.stat}`] ?? 0.5;
      const k = count(xs, (x) => x > line);
      out.push({
        id: `ou:${p.player}:${p.stat}`, kind: "ou", label: `${info.player.name} ${STAT_LABEL[p.stat]}`, player: p.player, stat: p.stat, line,
        sels: [{ id: "over", label: `Over ${line}`, odds: price(share(k, n)) }, { id: "under", label: `Under ${line}`, odds: price(share(n - k, n)) }],
      });
    }
  }
  return out;
}

/** Did this leg win, given the final box score? (Half-point lines mean there is no push.) */
export function legWon(leg: Pick<Leg, "kind" | "sel" | "line" | "player" | "stat">, f: FinalBox): boolean {
  const [h, a] = f.score;
  switch (leg.kind) {
    case "ml": return leg.sel === "home" ? h > a : leg.sel === "away" ? a > h : h === a;
    case "spread": return leg.sel === "home" ? h - a + (leg.line ?? 0) > 0 : h - a + (leg.line ?? 0) < 0;
    case "total": return leg.sel === "over" ? h + a > (leg.line ?? 0) : h + a < (leg.line ?? 0);
    case "ou": { const v = statOf(f, leg.player ?? "", leg.stat ?? "pts"); return leg.sel === "over" ? v > (leg.line ?? 0) : v < (leg.line ?? 0); }
    case "anytime": return statOf(f, leg.player ?? "", leg.stat ?? "goals") >= 1;
  }
}

/** Round down without floating-point slips (1.14 * 100 is 113.99999999999999 in binary floating point). */
const floorEps = (x: number) => Math.floor(x + 1e-7);
/** Combined decimal odds of a parlay (capped), and the payout for a stake (always whole beans, rounded down). */
export const comboOdds = (odds: number[]) => Math.min(SB.MAX_PARLAY_ODDS, floorEps(odds.reduce((x, o) => x * o, 1) * 100) / 100);
export const payoutFor = (stake: number, odds: number) => floorEps(stake * odds);

/** How far through regulation a match is (0..1+), for closing live markets. */
export const progressOf = (s: SimState) => s.elapsed / regulationSeconds(s.sport);

/** The teams of a sport, for the standings table. */
export const leagueTeams = (sport: Sport) => LEAGUES[sport].teams;
export const teamOf = (id: string) => teamById(id);
