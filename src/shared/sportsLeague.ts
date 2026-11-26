// The live Pixel Sports World: for each of the four sports, one match on air and the next one on the schedule.
// Matches play in real time (a whole game in a few minutes) from the pure simulator, a step at a time as the clock
// reaches it, so nothing about the future exists before it is played. The server runs the real one (with markets);
// a browser with no server runs its own copy just to keep the lounge's big screen alive (no markets, no bets).
import { formStat, LEAGUES, SPORTS, type Sport, type Team } from "./sports.ts";
import { buildMarkets, estimate, makeLines, progressOf, propList, SB, type Lines, type Market } from "./sportsbook.ts";
import { clockText, newSim, regulationSeconds, simulateToEnd, stepSim, statOf, type Rng, type Side, type SimEvent, type SimState } from "./sportsSim.ts";

export type MatchStatus = "pre" | "live" | "final";

export type LeagueMatch = {
  id: string;
  sport: Sport;
  home: Team;
  away: Team;
  kickoffAt: number; // ms, server clock
  status: MatchStatus;
  sim: SimState;
  rng: Rng; // the match's own randomness (the real future)
  events: SimEvent[]; // recent, newest last
  props: ReturnType<typeof propList>;
  lines: Lines | null;
  markets: Market[];
  pricedAt: number;
  pricedScore: string; // the score the markets were priced at
  pricedSeq: number; // the last play the markets had seen
  finalAt: number | null;
};

/** What a scoreboard / big screen / market list needs to know about a match. */
export type SbMatchView = {
  id: string;
  sport: Sport;
  home: string; // team ids
  away: string;
  status: MatchStatus;
  kickoffAt: number;
  clock: string;
  score: [number, number];
  progress: number;
  open: boolean; // betting open
  poss: Side;
  field: { yard: number; down: number; togo: number; dir: 1 | -1 } | null; // football, yard measured from the home goal line
  pp: Side | null; // hockey power play
  shots: [number, number];
  ticker: { seq: number; text: string; big: boolean; team: Side; kind: string }[];
  last: { seq: number; kind: string; team: Side; big: boolean; gain?: number } | null;
  markets?: Market[];
};
export type SbScreen = { channel: Sport; match: SbMatchView; next: { home: string; away: string; kickoffAt: number }; now: number };

export type LeagueOpts = {
  now: () => number;
  rng: Rng;
  /** Real milliseconds a regulation game lasts on air. */
  matchMs?: number;
  /** Gap between one final whistle and the next kick-off (the pre-game, betting on the next match). */
  breakMs?: number;
  /** Price markets (the server). The offline screen copy leaves this off. */
  markets?: boolean;
  mcRuns?: number;
  idPrefix?: string;
};

export const MATCH_MS = 5 * 60_000;
export const BREAK_MS = 75_000;
const KEEP_EVENTS = 40;
const REPRICE_MS = 2500;

export class SportsLeague {
  readonly slots = {} as Record<Sport, { live: LeagueMatch; next: LeagueMatch }>;
  readonly standings: Record<string, { w: number; l: number; d: number }> = {};
  readonly form: Record<string, number[]> = {};
  /** Finished matches by id (recent), so tickets can always be settled from the final box score. */
  readonly finals = new Map<string, LeagueMatch>();
  onEvents: ((m: LeagueMatch, evs: SimEvent[]) => void) | null = null;
  onFinal: ((m: LeagueMatch) => void) | null = null;

  private o: Required<Omit<LeagueOpts, "idPrefix">> & { idPrefix: string };
  private counter = 0;

  constructor(opts: LeagueOpts) {
    this.o = { matchMs: MATCH_MS, breakMs: BREAK_MS, markets: false, mcRuns: SB.MC_RUNS, idPrefix: Math.floor(opts.rng() * 36 ** 4).toString(36), ...opts };
    for (const sport of SPORTS) for (const t of LEAGUES[sport].teams) this.standings[t.id] = { w: 0, l: 0, d: 0 };
    this.preseason();
    const now = this.o.now();
    // stagger the four channels so their big moments don't all land together; each starts already under way
    SPORTS.forEach((sport, i) => {
      const live = this.makeMatch(sport, now - Math.round(this.o.matchMs * (0.07 + 0.18 * i)), null);
      const next = this.makeMatch(sport, live.kickoffAt + this.o.matchMs + this.o.breakMs, live);
      this.slots[sport] = { live, next };
      this.advance(live, now, true);
    });
  }

  get matchMs() { return this.o.matchMs; }

  /** Five rounds of last week's games, so every club has a record and every player a "last 5". */
  private preseason() {
    for (const sport of SPORTS) {
      const teams = LEAGUES[sport].teams;
      for (let round = 0; round < 5; round++) {
        const order = [...teams].sort(() => this.o.rng() - 0.5);
        for (let i = 0; i + 1 < order.length; i += 2) {
          const s = simulateToEnd(newSim(sport, order[i], order[i + 1], this.o.rng), this.o.rng);
          this.record(sport, s);
        }
      }
    }
  }

  private record(sport: Sport, s: SimState) {
    const [h, a] = s.score, [H, A] = s.teams;
    const sh = this.standings[H.id], sa = this.standings[A.id];
    if (h > a) { sh.w++; sa.l++; } else if (a > h) { sa.w++; sh.l++; } else { sh.d++; sa.d++; }
    for (const t of s.teams) for (const p of t.roster) {
      const f = (this.form[p.id] ??= []);
      f.push(statOf(s, p.id, formStat(sport, p.pos)));
      if (f.length > 5) f.shift();
    }
  }

  private makeMatch(sport: Sport, kickoffAt: number, avoid: LeagueMatch | null): LeagueMatch {
    const teams = LEAGUES[sport].teams;
    const pool = teams.filter((t) => !avoid || (t.id !== avoid.home.id && t.id !== avoid.away.id));
    const r = this.o.rng;
    const home = pool[Math.floor(r() * pool.length)];
    const rest = pool.filter((t) => t !== home);
    const away = rest[Math.floor(r() * rest.length)];
    const seed = Math.floor(r() * 2 ** 31);
    let x = seed || 1;
    const rng: Rng = () => { // the match's own stream (mulberry32), independent of the pricing randomness
      x = (x + 0x6d2b79f5) | 0;
      let t = Math.imul(x ^ (x >>> 15), 1 | x);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const m: LeagueMatch = {
      id: `${this.o.idPrefix}-${sport[0]}${(++this.counter).toString(36)}`, sport, home, away, kickoffAt, status: "pre",
      sim: newSim(sport, home, away, rng), rng, events: [], props: propList(sport, home, away), lines: null, markets: [], pricedAt: 0, pricedScore: "", pricedSeq: -1, finalAt: null,
    };
    if (this.o.markets) this.price(m, this.o.now(), true);
    return m;
  }

  /**
   * (Re)price a match's markets from its futures. Pre-match, this also sets the lines. A pre-match price never moves
   * (nothing has happened yet, so re-running the simulations would only add noise); a live price moves when the game
   * does, at most every REPRICE_MS, or straight away when the score changes.
   */
  price(m: LeagueMatch, now: number, force = false) {
    if (!this.o.markets || m.status === "final") return;
    const score = m.sim.score.join("-");
    if (!force && m.markets.length) {
      if (m.status === "pre" || m.sim.seq === m.pricedSeq) return;
      if (now - m.pricedAt < REPRICE_MS && score === m.pricedScore) return;
    }
    const e = estimate(m.sim, this.o.rng, this.o.mcRuns, m.props);
    if (!m.lines) m.lines = makeLines(e, m.props);
    m.markets = buildMarkets(m.sport, m.home, m.away, m.lines, e, m.props);
    m.pricedAt = now;
    m.pricedScore = score;
    m.pricedSeq = m.sim.seq;
  }

  /** Before a bet is checked: a live match whose score moved since it was priced is re-priced first (no past-posting). */
  ensureFresh(m: LeagueMatch, now: number) {
    if (m.status === "live" && m.sim.score.join("-") !== m.pricedScore) this.price(m, now, true);
  }

  isOpen(m: LeagueMatch, now: number) {
    if (m.status === "final" || m.sim.ended) return false;
    if (m.status === "pre") return now < m.kickoffAt;
    return progressOf(m.sim) < SB.LIVE_CLOSE;
  }

  /** Game seconds that should have been played by `now`. */
  private target(m: LeagueMatch, now: number) {
    return ((now - m.kickoffAt) / this.o.matchMs) * regulationSeconds(m.sport);
  }

  private advance(m: LeagueMatch, now: number, quiet = false) {
    if (m.status === "final") return;
    if (now < m.kickoffAt) return;
    m.status = "live";
    const target = this.target(m, now);
    const fresh: SimEvent[] = [];
    for (let i = 0; i < 400 && !m.sim.ended && m.sim.elapsed < target; i++) fresh.push(...stepSim(m.sim, m.rng));
    if (fresh.length) {
      m.events.push(...fresh);
      if (m.events.length > KEEP_EVENTS) m.events.splice(0, m.events.length - KEEP_EVENTS);
      if (!quiet) this.onEvents?.(m, fresh);
    }
    if (m.sim.ended && m.sim.elapsed <= target) {
      m.status = "final";
      m.finalAt = now;
      m.markets = [];
      this.record(m.sport, m.sim);
      this.finals.set(m.id, m);
      if (this.finals.size > 64) this.finals.delete(this.finals.keys().next().value!);
      this.onFinal?.(m);
    }
  }

  tick(now = this.o.now()) {
    for (const sport of SPORTS) {
      const slot = this.slots[sport];
      this.advance(slot.live, now);
      if (now >= slot.next.kickoffAt) {
        if (slot.live.status !== "final") slot.next.kickoffAt = now + 10_000; // overtime ran long: push the next kick-off back
        else {
          const live = slot.next;
          slot.live = live;
          slot.next = this.makeMatch(sport, live.kickoffAt + this.o.matchMs + this.o.breakMs, live);
          this.advance(live, now);
        }
      }
    }
  }

  find(id: string): LeagueMatch | undefined {
    for (const sport of SPORTS) { const s = this.slots[sport]; if (s.live.id === id) return s.live; if (s.next.id === id) return s.next; }
    return this.finals.get(id);
  }

  view(m: LeagueMatch, now: number, withMarkets = false): SbMatchView {
    const s = m.sim;
    const target = m.status === "live" ? this.target(m, now) : 0;
    const lag = m.status === "live" ? Math.max(0, s.elapsed - target) : 0;
    const f = s.field;
    const lastEv = m.events[m.events.length - 1];
    return {
      id: m.id, sport: m.sport, home: m.home.id, away: m.away.id, status: m.status, kickoffAt: m.kickoffAt,
      clock: m.status === "pre" ? "PRE" : m.status === "final" ? clockText(s) : clockText(s, lag),
      score: [s.score[0], s.score[1]], progress: Math.min(1, progressOf(s)), open: this.isOpen(m, now), poss: s.poss,
      field: m.sport === "football" && f ? { yard: s.poss === 0 ? f.yard : 100 - f.yard, down: f.down, togo: f.togo, dir: s.poss === 0 ? 1 : -1 } : null,
      pp: s.pp && s.pp.until > s.elapsed ? s.pp.team : null,
      shots: [s.shots[0], s.shots[1]],
      ticker: m.events.filter((e) => e.big || e.kind === "score2" || e.kind === "yellow" || e.kind === "save" || e.kind === "fgmiss" || e.kind === "period" || e.kind === "sack").slice(-6).map((e) => ({ seq: e.seq, text: e.text, big: !!e.big, team: e.team, kind: e.kind })),
      last: lastEv ? { seq: lastEv.seq, kind: lastEv.kind, team: lastEv.team, big: !!lastEv.big, ...(lastEv.gain !== undefined ? { gain: lastEv.gain } : {}) } : null,
      ...(withMarkets ? { markets: this.isOpen(m, now) ? m.markets : [] } : {}),
    };
  }

  /** What the big screen shows for a channel: the match on air (or the last result, during the pre-game). */
  screen(channel: Sport, now = this.o.now()): SbScreen {
    const n = this.slots[channel].next;
    return { channel, match: this.view(this.slots[channel].live, now), next: { home: n.home.id, away: n.away.id, kickoffAt: n.kickoffAt }, now };
  }
}
