// Match simulation for the four Pixel Sports World leagues. Pure (randomness is injected), so the server can run the
// real match, clone it to price bets by Monte Carlo, and the tests can play thousands of games.
//
// Each sport advances in "steps": one basketball possession, one phase of soccer play, one gridiron down, one hockey
// rush. A step moves the clock and may emit events (a three, a goal, a touchdown, a save, a power play, half time...).
// Team ratings and player ratings tilt every probability, so a stronger club wins more often but never always.
import { POSITIONS, type Player, type Sport, type StatKey, type Team } from "./sports.ts";

export type Rng = () => number;
export type Side = 0 | 1; // 0 = home, 1 = away

export type EventKind =
  | "tip" | "score2" | "score3" | "dunk" | "ft" | "steal" | "block" | "miss" // basketball
  | "kickoff" | "shot" | "save" | "goal" | "yellow" | "corner" // soccer + hockey share goal / save / shot
  | "run" | "pass" | "incomplete" | "sack" | "td" | "fg" | "fgmiss" | "punt" | "int" | "fumble" | "downs" | "safety" // football
  | "penalty" | "hattrick" | "shootout" // hockey
  | "period" | "half" | "ot" | "final";

export type SimEvent = {
  seq: number;
  /** Seconds of game time elapsed since the opening whistle when it happened (monotonic). */
  at: number;
  period: number;
  team: Side;
  kind: EventKind;
  text: string;
  /** A headline moment: banner on the big screen, an announcer call. */
  big?: boolean;
  player?: string;
  /** Football: yards gained on the play (for the broadcast animation). */
  gain?: number;
};

export type Field = { yard: number; down: number; togo: number }; // yard = distance from the offence's own goal line

export type SimState = {
  sport: Sport;
  teams: [Team, Team];
  period: number; // 1-based; past the regulation periods = overtime
  pclock: number; // seconds into the current period
  elapsed: number; // total game seconds since kick-off (never goes backwards)
  score: [number, number];
  poss: Side;
  stats: Record<string, Partial<Record<StatKey, number>>>;
  shots: [number, number]; // shots on target (soccer), shots on goal (hockey), field goal attempts (basketball), plays (football)
  stoppage: number[]; // soccer: added seconds per half
  field: Field | null; // football
  pp: { team: Side; until: number } | null; // hockey power play (until = elapsed seconds)
  cards: [number, number];
  ended: boolean;
  shootout: boolean;
  seq: number;
};

export const RULES: Record<Sport, { periods: number; plen: number; otLen: number; periodName: string }> = {
  basketball: { periods: 4, plen: 720, otLen: 300, periodName: "Q" },
  soccer: { periods: 2, plen: 2700, otLen: 0, periodName: "H" },
  football: { periods: 4, plen: 900, otLen: 600, periodName: "Q" },
  hockey: { periods: 3, plen: 1200, otLen: 300, periodName: "P" },
};
/** Regulation game seconds (what a broadcast's real-time pace is based on). */
export const regulationSeconds = (sport: Sport) => RULES[sport].periods * RULES[sport].plen + (sport === "soccer" ? 300 : 0);

export function newSim(sport: Sport, home: Team, away: Team, rng: Rng): SimState {
  const s: SimState = {
    sport, teams: [home, away], period: 1, pclock: 0, elapsed: 0, score: [0, 0], poss: rng() < 0.5 ? 0 : 1, stats: {}, shots: [0, 0],
    stoppage: sport === "soccer" ? [60 + Math.floor(rng() * 4) * 60, 120 + Math.floor(rng() * 4) * 60] : [], field: null, pp: null,
    cards: [0, 0], ended: false, shootout: false, seq: 0,
  };
  if (sport === "football") s.field = { yard: 25, down: 1, togo: 10 };
  return s;
}

export function cloneSim(s: SimState): SimState {
  const stats: SimState["stats"] = {};
  for (const k in s.stats) stats[k] = { ...s.stats[k] };
  return {
    ...s, score: [s.score[0], s.score[1]], shots: [s.shots[0], s.shots[1]], cards: [s.cards[0], s.cards[1]], stoppage: [...s.stoppage],
    field: s.field ? { ...s.field } : null, pp: s.pp ? { ...s.pp } : null, stats,
  };
}

const add = (s: SimState, p: Player | string, k: StatKey, n = 1) => {
  const id = typeof p === "string" ? p : p.id;
  const st = (s.stats[id] ??= {});
  st[k] = (st[k] ?? 0) + n;
};
export const statOf = (s: { stats: SimState["stats"] }, id: string, k: StatKey) => s.stats[id]?.[k] ?? 0;

function pick<T>(rng: Rng, items: T[], weight: (t: T) => number): T {
  let total = 0;
  for (const it of items) total += Math.max(0, weight(it));
  let r = rng() * total;
  for (const it of items) { r -= Math.max(0, weight(it)); if (r <= 0) return it; }
  return items[items.length - 1];
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const rf = (p: Player) => 1 + (p.rating - 80) * 0.025; // a better player gets the ball more
const last = (p: Player) => p.name.split(" ").slice(1).join(" ");

/** Length of the period being played (soccer halves include their added time). */
export function periodLength(s: SimState): number {
  const R = RULES[s.sport];
  if (s.period > R.periods) return R.otLen;
  return R.plen + (s.sport === "soccer" ? s.stoppage[s.period - 1] ?? 0 : 0);
}

type Ctx = { s: SimState; rng: Rng; out: SimEvent[] };
function emit(c: Ctx, team: Side, kind: EventKind, text: string, extra: Partial<SimEvent> = {}) {
  c.out.push({ seq: ++c.s.seq, at: c.s.elapsed, period: c.s.period, team, kind, text, ...extra });
}

// ------------------------------------------------------------------ basketball

const BB_USAGE: Record<string, number> = { PG: 1.1, SG: 1.15, SF: 1.05, PF: 0.95, C: 0.9, G: 0.5, F: 0.45 };
const BB_REB: Record<string, number> = { PG: 0.45, SG: 0.5, SF: 0.8, PF: 1.25, C: 1.5, G: 0.3, F: 0.5 };
const BB_AST: Record<string, number> = { PG: 1.7, SG: 0.9, SF: 0.75, PF: 0.45, C: 0.35, G: 0.6, F: 0.3 };
const BB_THREE: Record<string, number> = { PG: 0.42, SG: 0.46, SF: 0.36, PF: 0.2, C: 0.08, G: 0.4, F: 0.28 };
const bbUsage = (p: Player, i: number) => (BB_USAGE[p.pos] ?? 0.5) * rf(p) * (i < 5 ? 1 : 0.55) * (p.star ? 1.35 : 1);

function basketballStep(c: Ctx): number {
  const { s, rng } = c;
  const o = s.poss, d = (1 - o) as Side, T = s.teams[o], D = s.teams[d];
  const edge = (T.off - D.def) * 0.004 + (o === 0 ? 0.01 : 0);
  const dt = 9 + Math.floor(rng() * 16);
  const roster = T.roster.map((p, i) => ({ p, i }));
  const r = rng();
  if (r < 0.125 - edge * 0.5) { // turnover
    const thief = pick(rng, D.roster.map((p, i) => ({ p, i })), (q) => (q.i < 5 ? 1 : 0.4) * (q.p.pos.includes("G") ? 1.4 : 0.8)).p;
    if (rng() < 0.55) emit(c, d, "steal", `${thief.name} picks the pocket`, { player: thief.id });
    s.poss = d;
    return dt;
  }
  let keep = true;
  let tries = 0;
  while (keep && tries++ < 3) {
    keep = false;
    const shooter = pick(rng, roster, (q) => bbUsage(q.p, q.i)).p;
    const three = rng() < (BB_THREE[shooter.pos] ?? 0.3);
    const dunk = !three && rng() < (shooter.pos === "C" || shooter.pos === "PF" ? 0.32 : 0.12);
    s.shots[o]++;
    const pMake = clamp((three ? 0.33 : dunk ? 0.8 : 0.44) + edge + (shooter.rating - 80) * 0.003, 0.15, 0.95);
    const fouled = rng() < 0.08;
    if (rng() < pMake) {
      const pts = three ? 3 : 2;
      s.score[o] += pts; add(s, shooter, "pts", pts); if (three) add(s, shooter, "threes");
      let passer: Player | null = null;
      if (rng() < (three ? 0.85 : 0.55)) {
        passer = pick(rng, roster.filter((q) => q.p !== shooter), (q) => (BB_AST[q.p.pos] ?? 0.4) * (q.i < 5 ? 1 : 0.4) * rf(q.p)).p;
        add(s, passer, "ast");
      }
      const from = passer ? ` (${last(passer)} with the dish)` : "";
      if (three) emit(c, o, "score3", `${shooter.name} FROM DOWNTOWN!${from}`, { big: true, player: shooter.id });
      else if (dunk) emit(c, o, "dunk", `${shooter.name} throws it DOWN!${from}`, { big: true, player: shooter.id });
      else emit(c, o, "score2", `${shooter.name} hits the jumper${from}`, { player: shooter.id });
      if (fouled && rng() < 0.7) { s.score[o]++; add(s, shooter, "pts"); emit(c, o, "ft", `And one! ${last(shooter)} converts`, { player: shooter.id }); }
      s.poss = d;
    } else if (fouled) {
      const n = three ? 3 : 2;
      let made = 0;
      for (let k = 0; k < n; k++) if (rng() < 0.6 + shooter.rating * 0.002) made++;
      s.score[o] += made; add(s, shooter, "pts", made);
      if (made) emit(c, o, "ft", `${shooter.name} ${made} of ${n} at the line`, { player: shooter.id });
      s.poss = d;
    } else {
      if (rng() < 0.06) { const b = pick(rng, D.roster.slice(0, 5), (p) => BB_REB[p.pos] ?? 0.5); emit(c, d, "block", `Rejected by ${b.name}!`, { player: b.id }); }
      const offReb = rng() < 0.2 + edge;
      const side = offReb ? T : D;
      const reb = pick(rng, side.roster.map((p, i) => ({ p, i })), (q) => (BB_REB[q.p.pos] ?? 0.5) * (q.i < 5 ? 1 : 0.4) * rf(q.p)).p;
      add(s, reb, "reb");
      if (offReb) keep = true; else s.poss = d;
    }
  }
  if (keep) s.poss = d;
  return dt;
}

// ------------------------------------------------------------------ soccer

const SC_GOAL: Record<string, number> = { GK: 0, LB: 0.18, CB: 0.25, RB: 0.18, CM: 0.6, AM: 1.4, LW: 1.7, ST: 3, RW: 1.7 };

function soccerStep(c: Ctx): number {
  const { s, rng } = c;
  const dt = 38 + Math.floor(rng() * 70);
  const pHome = clamp(0.5 + (s.teams[0].off - s.teams[1].off) * 0.012 + (s.teams[0].def - s.teams[1].def) * 0.006 + 0.03, 0.2, 0.8);
  const o: Side = rng() < pHome ? 0 : 1, d = (1 - o) as Side, T = s.teams[o], D = s.teams[d];
  s.poss = o;
  const edge = (T.off - D.def) * 0.008;
  const r = rng();
  if (r < 0.05) {
    const p = T.roster[1 + Math.floor(rng() * 10)];
    s.cards[o]++;
    emit(c, o, "yellow", `Yellow card: ${p.name} (${T.short})`, { player: p.id });
    return dt;
  }
  if (r < 0.15) { emit(c, o, "corner", `Corner kick to ${T.city} ${T.name}`); return dt; }
  if (rng() < 0.38 + edge * 0.5) {
    const shooter = pick(rng, T.roster, (p) => (SC_GOAL[p.pos] ?? 0.3) * rf(p) * (p.star ? 1.4 : 1));
    if (rng() < clamp(0.4 + (shooter.rating - 80) * 0.006, 0.2, 0.7)) {
      add(s, shooter, "sot"); s.shots[o]++;
      const keeper = D.roster[0];
      if (rng() < clamp(0.25 + edge - (keeper.rating - 80) * 0.004, 0.08, 0.6)) {
        s.score[o]++; add(s, shooter, "goals");
        const goals = statOf(s, shooter.id, "goals");
        emit(c, o, "goal", goals === 3 ? `HAT TRICK! ${shooter.name} again for ${T.short}!` : `GOAL! ${shooter.name} scores for ${T.short}!`, { big: true, player: shooter.id });
        if (goals === 3) emit(c, o, "hattrick", `${shooter.name} completes the hat trick`, { player: shooter.id });
        s.poss = d;
      } else {
        add(s, keeper, "saves");
        const great = rng() < 0.25;
        emit(c, d, "save", great ? `WHAT A SAVE! ${keeper.name} denies ${last(shooter)}` : `${keeper.name} saves from ${last(shooter)}`, { big: great, player: keeper.id });
      }
    } else emit(c, o, "shot", `${shooter.name} fires wide`, { player: shooter.id });
  }
  return dt;
}

// ------------------------------------------------------------------ football

function fbKickoff(c: Ctx, receiving: Side) {
  const { s } = c;
  s.poss = receiving;
  s.field = { yard: 25, down: 1, togo: 10 };
  emit(c, receiving, "kickoff", `${s.teams[receiving].city} ${s.teams[receiving].name} take over at their own 25`);
}
function fbTurnover(s: SimState, yardForOffence: number) {
  s.poss = (1 - s.poss) as Side;
  const y = clamp(100 - yardForOffence, 1, 99);
  s.field = { yard: y, down: 1, togo: Math.min(10, 100 - y) };
}
const byPos = (t: Team, pos: string, n = 0) => t.roster.filter((p) => p.pos === pos)[n] ?? t.roster[0];

function footballStep(c: Ctx): number {
  const { s, rng } = c;
  const o = s.poss, d = (1 - o) as Side, T = s.teams[o], D = s.teams[d];
  const f = (s.field ??= { yard: 25, down: 1, togo: 10 });
  const edge = (T.off - D.def) * 0.005;
  const dt = 14 + Math.floor(rng() * 15);
  s.shots[o]++;
  if (f.down === 4) {
    const dist = 100 - f.yard + 17;
    const goFor = f.togo <= 2 && f.yard >= 45 && f.yard < 70;
    if (!goFor && dist <= 56) {
      const k = byPos(T, "K");
      if (rng() < clamp(1.08 - dist * 0.0125 + (k.rating - 80) * 0.004, 0.2, 0.98)) {
        s.score[o] += 3; add(s, k, "fgm"); add(s, k, "pts", 3);
        emit(c, o, "fg", `${k.name} drills a ${dist}-yard FIELD GOAL!`, { big: true, player: k.id });
        fbKickoff(c, d);
      } else {
        emit(c, o, "fgmiss", `${k.name}'s ${dist}-yard try is NO GOOD`, { player: k.id });
        fbTurnover(s, Math.max(f.yard, 20));
      }
      return dt;
    }
    if (!goFor) {
      const net = 36 + Math.floor(rng() * 14);
      emit(c, o, "punt", `${T.short} punt it away`);
      if (f.yard + net >= 100) { s.poss = d; s.field = { yard: 20, down: 1, togo: 10 }; }
      else fbTurnover(s, f.yard + net);
      return dt;
    }
  }
  const qb = byPos(T, "QB"), rb = byPos(T, "RB");
  let gain = 0, carrier: Player, text = "";
  let kind: EventKind = "run";
  if (rng() < 0.56) { // pass
    if (rng() < 0.065) { // sack
      gain = -(4 + Math.floor(rng() * 6));
      const de = byPos(D, "DE");
      emit(c, d, "sack", `SACKED! ${de.name} drops ${last(qb)}`, { player: de.id, gain });
      f.yard = Math.max(1, f.yard + gain); f.togo -= gain; f.down++;
      if (f.down > 4) { emit(c, d, "downs", `Turnover on downs`); fbTurnover(s, f.yard); }
      return dt;
    }
    if (rng() < 0.024 - edge * 0.3) { // interception
      const db = pick(rng, D.roster.filter((p) => ["CB", "S", "LB"].includes(p.pos)), (p) => (p.pos === "CB" ? 1.4 : 1) * rf(p));
      add(s, db, "ints");
      const at = Math.min(95, f.yard + 8 + Math.floor(rng() * 14));
      emit(c, d, "int", `INTERCEPTED! ${db.name} picks off ${last(qb)}`, { big: true, player: db.id });
      fbTurnover(s, at);
      return dt;
    }
    const target = pick(rng, T.roster.filter((p) => ["WR", "TE", "RB"].includes(p.pos)), (p) => ({ WR: 1.3, TE: 0.75, RB: 0.5 } as Record<string, number>)[p.pos] * rf(p) * (p.star ? 1.3 : 1));
    if (rng() < clamp(0.63 + edge + (qb.rating - 80) * 0.004, 0.4, 0.82)) {
      gain = rng() < 0.08 ? 20 + Math.floor(rng() * 45) : 2 + Math.floor(rng() * 13);
      gain = Math.min(gain, 100 - f.yard);
      add(s, qb, "passYds", gain); add(s, target, "recYds", gain);
      carrier = target; kind = "pass";
      text = `${last(qb)} to ${target.name}, ${gain} yards`;
    } else {
      emit(c, o, "incomplete", `${last(qb)}'s pass falls incomplete`);
      f.down++;
      if (f.down > 4) { emit(c, d, "downs", `Turnover on downs`); fbTurnover(s, f.yard); }
      return dt;
    }
  } else { // run
    carrier = rng() < 0.86 ? rb : qb;
    gain = rng() < 0.045 ? 15 + Math.floor(rng() * 50) : -1 + Math.floor(rng() * 10) + Math.round(edge * 10);
    gain = Math.min(gain, 100 - f.yard);
    if (rng() < 0.01) {
      emit(c, d, "fumble", `FUMBLE! ${D.short} recover`, { big: true });
      fbTurnover(s, f.yard + Math.max(0, gain));
      return dt;
    }
    add(s, carrier, "rushYds", gain);
    text = `${carrier.name} runs for ${gain} yards`;
  }
  f.yard += gain;
  if (f.yard >= 100) {
    s.score[o] += 6; add(s, carrier, "tds"); add(s, carrier, "pts", 6);
    emit(c, o, "td", `TOUCHDOWN! ${carrier.name} (${T.short})`, { big: true, player: carrier.id, gain });
    if (rng() < 0.94) { s.score[o] += 1; add(s, byPos(T, "K"), "pts", 1); }
    fbKickoff(c, d);
    return dt;
  }
  if (f.yard <= 0) {
    s.score[d] += 2;
    emit(c, d, "safety", `SAFETY! ${D.short} score two`, { big: true });
    fbKickoff(c, o);
    return dt;
  }
  emit(c, o, kind, text, { player: carrier.id, gain });
  if (gain >= f.togo) { f.down = 1; f.togo = Math.min(10, 100 - f.yard); }
  else { f.down++; f.togo -= gain; if (f.down > 4) { emit(c, d, "downs", `Turnover on downs`); fbTurnover(s, f.yard); } }
  return dt;
}

// ------------------------------------------------------------------ hockey

const HK_GOAL: Record<string, number> = { C: 1.25, LW: 1.15, RW: 1.15, D: 0.35, G: 0 };

function hockeyStep(c: Ctx): number {
  const { s, rng } = c;
  const dt = 20 + Math.floor(rng() * 36);
  if (s.pp && s.elapsed >= s.pp.until) s.pp = null;
  let pHome = clamp(0.5 + (s.teams[0].off - s.teams[1].off) * 0.01 + (s.teams[0].def - s.teams[1].def) * 0.005 + 0.02, 0.25, 0.75);
  if (s.pp) pHome = s.pp.team === 0 ? Math.min(0.85, pHome + 0.25) : Math.max(0.15, pHome - 0.25);
  const o: Side = rng() < pHome ? 0 : 1, d = (1 - o) as Side, T = s.teams[o], D = s.teams[d];
  s.poss = o;
  if (!s.pp && rng() < 0.045) {
    const p = pick(rng, D.roster.filter((q) => q.pos !== "G"), () => 1);
    s.pp = { team: o, until: s.elapsed + 120 };
    emit(c, o, "penalty", `${p.name} (${D.short}) to the box — POWER PLAY ${T.short}!`, { big: true, player: p.id });
    return dt;
  }
  if (rng() < 0.72) {
    const lines = T.roster.map((p, i) => ({ p, i })).filter((q) => q.p.pos !== "G");
    const shooter = pick(rng, lines, (q) => (HK_GOAL[q.p.pos] ?? 0.5) * (q.i < 3 ? 1.25 : 0.8) * rf(q.p) * (q.p.star ? 1.3 : 1)).p;
    if (rng() < 0.74) {
      add(s, shooter, "sog"); s.shots[o]++;
      const g = D.roster.find((p) => p.pos === "G") ?? D.roster[D.roster.length - 1];
      const ppBoost = s.pp?.team === o ? 0.07 : 0;
      const pGoal = clamp(0.095 + (T.off - D.def) * 0.003 - (g.rating - 80) * 0.002 + ppBoost, 0.04, 0.25);
      if (rng() < pGoal) {
        s.score[o]++; add(s, shooter, "goals");
        const goals = statOf(s, shooter.id, "goals");
        emit(c, o, "goal", goals === 3 ? `HAT TRICK! ${shooter.name} (${T.short})!` : `HE SCORES! ${shooter.name} lights the lamp for ${T.short}`, { big: true, player: shooter.id });
        if (goals === 3) emit(c, o, "hattrick", `Hats rain down for ${shooter.name}`, { player: shooter.id });
        if (s.pp?.team === o) s.pp = null;
      } else {
        add(s, g, "saves");
        const great = rng() < 0.12;
        emit(c, d, "save", great ? `WHAT A SAVE by ${g.name}!` : `${last(g)} turns away ${last(shooter)}`, { big: great, player: g.id });
      }
    } else emit(c, o, "shot", `${shooter.name}'s slapshot goes wide`, { player: shooter.id });
  }
  return dt;
}

// ------------------------------------------------------------------ the clock

const STEP: Record<Sport, (c: Ctx) => number> = { basketball: basketballStep, soccer: soccerStep, football: footballStep, hockey: hockeyStep };

/** Play one step (possession / phase / down / rush). Returns the events it produced. */
export function stepSim(s: SimState, rng: Rng): SimEvent[] {
  const c: Ctx = { s, rng, out: [] };
  if (s.ended) return c.out;
  if (s.elapsed === 0 && s.seq === 0) {
    if (s.sport === "basketball") emit(c, s.poss, "tip", `${s.teams[s.poss].short} win the opening tip`);
    else if (s.sport === "football") emit(c, s.poss, "kickoff", `Kick-off! ${s.teams[s.poss].short} receive`);
    else emit(c, s.poss, "kickoff", s.sport === "soccer" ? "KICK-OFF!" : "The puck drops!");
  }
  const plen = periodLength(s);
  let dt = STEP[s.sport](c);
  dt = Math.max(1, Math.min(dt, plen - s.pclock));
  s.pclock += dt;
  s.elapsed += dt;
  // a score that happened in this step is stamped at its end (when the step's time has run)
  for (const e of c.out) e.at = s.elapsed;
  if (s.pclock >= plen) endPeriod(c);
  // sudden death in hockey and football overtime: the first score wins
  if (!s.ended && s.period > RULES[s.sport].periods && (s.sport === "hockey" || s.sport === "football") && s.score[0] !== s.score[1]) finish(c);
  return c.out;
}

function finish(c: Ctx) {
  const { s } = c;
  s.ended = true;
  const w: Side = s.score[0] >= s.score[1] ? 0 : 1;
  emit(c, w, "final", `FINAL: ${s.teams[0].short} ${s.score[0]} - ${s.score[1]} ${s.teams[1].short}`, { big: true });
}

function endPeriod(c: Ctx) {
  const { s, rng } = c;
  const R = RULES[s.sport];
  const tied = s.score[0] === s.score[1];
  if (s.period < R.periods) {
    const half = (s.sport === "soccer" && s.period === 1) || ((s.sport === "basketball" || s.sport === "football") && s.period === 2);
    if (half) emit(c, 0, "half", `HALFTIME: ${s.teams[0].short} ${s.score[0]} - ${s.score[1]} ${s.teams[1].short}`, { big: true });
    else emit(c, 0, "period", `End of ${R.periodName}${s.period}`);
    s.period++; s.pclock = 0;
    if (half && s.sport === "football") fbKickoff(c, (1 - s.poss) as Side);
    return;
  }
  if (s.sport === "soccer" || !tied) return finish(c);
  // tied after regulation (or an overtime)
  const ots = s.period - R.periods;
  if (s.sport === "hockey" && ots >= 1) {
    const w: Side = rng() < 0.5 + (s.teams[0].off - s.teams[1].off) * 0.01 ? 0 : 1;
    s.score[w]++; s.shootout = true;
    emit(c, w, "shootout", `${s.teams[w].short} win the SHOOTOUT!`, { big: true });
    return finish(c);
  }
  if (ots >= (s.sport === "basketball" ? 3 : 1)) {
    // a decider so a broadcast never runs forever: a last free throw / a walk-off field goal
    const w: Side = rng() < 0.5 ? 0 : 1, T = s.teams[w];
    if (s.sport === "football") { const k = byPos(T, "K"); s.score[w] += 3; add(s, k, "fgm"); add(s, k, "pts", 3); emit(c, w, "fg", `WALK-OFF FIELD GOAL by ${k.name}!`, { big: true, player: k.id }); }
    else { const p = T.roster[0]; s.score[w] += 1; add(s, p, "pts"); emit(c, w, "ft", `${p.name} wins it at the line!`, { player: p.id }); }
    return finish(c);
  }
  emit(c, 0, "ot", "We are going to OVERTIME!", { big: true });
  s.period++; s.pclock = 0;
  if (s.sport === "football") fbKickoff(c, rng() < 0.5 ? 0 : 1);
}

/** Play a match out to the final whistle (used for Monte Carlo pricing and the season-so-far). */
export function simulateToEnd(s: SimState, rng: Rng, maxSteps = 2000) {
  for (let i = 0; i < maxSteps && !s.ended; i++) stepSim(s, rng);
  if (!s.ended) { s.ended = true; }
  return s;
}

/** The scoreboard clock for the broadcast: "Q3 4:12", "67'", "45+2'", "P2 11:05", "OT 2:40", "FINAL". */
export function clockText(s: SimState, lag = 0): string {
  if (s.ended && lag <= 0) return s.shootout ? "FINAL/SO" : s.period > RULES[s.sport].periods ? "FINAL/OT" : "FINAL";
  const R = RULES[s.sport];
  // `lag`: the broadcast shows the clock a little behind the last simulated step, so it ticks smoothly
  const pclock = Math.max(0, Math.min(periodLength(s), s.pclock - Math.max(0, lag)));
  if (s.sport === "soccer") {
    const base = (s.period - 1) * R.plen;
    const min = Math.floor(pclock / 60);
    return pclock >= R.plen ? `${(base + R.plen) / 60}+${min - R.plen / 60 + 1}'` : `${Math.floor(base / 60) + min + 1}'`;
  }
  const plen = periodLength(s), left = Math.max(0, Math.ceil(plen - pclock));
  const lab = s.period > R.periods ? (s.period - R.periods > 1 ? `${s.period - R.periods}OT` : "OT") : `${R.periodName}${s.period}`;
  return `${lab} ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}

/** Every player who can appear on a team sheet for a sport (used by the tests and the roster view). */
export const rosterSize = (sport: Sport) => POSITIONS[sport].length;
