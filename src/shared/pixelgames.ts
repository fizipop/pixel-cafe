// Pixel Games: the Vault Circuit tournament. Pure rules (no sockets, no wallet): the economy numbers, the rank-based point split and the
// ten-game catalogue. The server (server/pixelgames.ts) runs everything; the browser only draws what it is sent and sends button presses.
//
// Lore (original): beneath the city sleeps the Vault Circuit, a ring of ten neon trials built by the Architect. Contenders ("runners") pay a
// 100-Bean entry to the Vault, play ten rounds, and the runner with the most Circuit Points after Round 10 is crowned Vault Champion and
// takes the 10,000-Bean purse. Beans are the cafe's fictional, non-purchasable, non-redeemable token. There is nothing cafe-related in the trials.

export const PG_ENTRY_FEE = 100; // Beans, taken by the server when you enter the lobby
export const PG_CHAMPION_PAYOUT = 10_000; // Beans, paid by the server to the Vault Champion after Round 10
export const PG_ROUNDS = 10;
export const PG_ROUND_POINTS = 500; // handed out every round, always summing to exactly this
export const PG_TOTAL_POINTS = PG_ROUND_POINTS * PG_ROUNDS; // 5,000 over the tournament
export const PG_MIN_PLAYERS = 2;
export const PG_MAX_PLAYERS = 10;

/** Original dark-neon names for the runners. Seats only: nothing here comes from an account, a login or a device id. */
export const PG_CALLSIGNS = ["Volt", "Cipher", "Ember", "Nova", "Static", "Flux", "Pulse", "Prism", "Rift", "Zenith"] as const;
export const PG_COLORS = ["#58e1ff", "#c07aff", "#ff8a4a", "#ffd23f", "#7dff9b", "#ff5a8a", "#9aa8ff", "#5af2d0", "#f2c36b", "#ff6a6a"] as const;

export const PG_LORE = {
  place: "The Vault Circuit",
  host: "The Architect",
  intro: "Beneath the city, the Architect keeps a ring of ten neon trials. Pay the 100-Bean entry, outlast the circuit, and the Vault opens for one champion.",
};

/** Per-rank weights for `n` runners: squares, so first place is worth clearly more than second but last still earns a little. */
function weights(n: number): number[] {
  return Array.from({ length: n }, (_, k) => (n - k) * (n - k));
}

/**
 * How the 500 points of one round are split by rank, best first. Always integers, never increasing down the ranks, and always summing to
 * exactly PG_ROUND_POINTS (largest-remainder rounding). `n` is the number of runners (2 to 10).
 */
export function splitPoints(n: number, total = PG_ROUND_POINTS): number[] {
  if (!Number.isInteger(n) || n < 1) return [];
  const w = weights(n), sum = w.reduce((a, b) => a + b, 0);
  const raw = w.map((x) => (x * total) / sum);
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, f: r - Math.floor(r) })).sort((a, b) => b.f - a.f || a.i - b.i);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) out[order[k].i]++;
  return out.sort((a, b) => b - a);
}

/** Group runner indexes by score (best group first). Equal scores tie. */
export function rankGroups(scores: readonly number[]): number[][] {
  const idx = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a] || a - b);
  const groups: number[][] = [];
  for (const i of idx) {
    const g = groups[groups.length - 1];
    if (g && scores[g[0]] === scores[i]) g.push(i); else groups.push([i]);
  }
  return groups;
}

/**
 * One round's points per runner from their groups of tied runners (best first). A tie shares the points of the places it covers; any odd point
 * goes to the lower runner numbers, so the round always sums to exactly PG_ROUND_POINTS.
 */
export function awardRound(groups: readonly (readonly number[])[]): number[] {
  const n = groups.reduce((a, g) => a + g.length, 0);
  const base = splitPoints(n), pts = new Array<number>(n).fill(0);
  let pos = 0;
  for (const g of groups) {
    const pool = base.slice(pos, pos + g.length).reduce((a, b) => a + b, 0);
    const each = Math.floor(pool / g.length);
    let extra = pool - each * g.length;
    for (const i of [...g].sort((a, b) => a - b)) pts[i] = each + (extra-- > 0 ? 1 : 0);
    pos += g.length;
  }
  return pts;
}

/** The champion: most points; ties go to the better last round (the Final Core), then the lower seat. `eligible[i]` false means that runner forfeited. */
export function pickChampion(points: readonly number[], lastRound: readonly number[], eligible: readonly boolean[]): number {
  let best = -1;
  for (let i = 0; i < points.length; i++) {
    if (!eligible[i]) continue;
    if (best < 0 || points[i] > points[best] || (points[i] === points[best] && (lastRound[i] ?? 0) > (lastRound[best] ?? 0))) best = i;
  }
  return best;
}

export type PgGameId = "freeze" | "collapse" | "hotcore" | "overclock" | "lasers" | "heist" | "mirror" | "surge" | "sabotage" | "core";
export type PgGameInfo = { id: PgGameId; name: string; icon: string; rule: string; ms: number; /** three short "key moves" shown in the round preview */ tips: [string, string, string] };

/** The ten trials, in the order they are played. `ms` is the round timer. */
export const PG_GAMES: readonly PgGameInfo[] = [
  { id: "freeze", name: "Signal Freeze", icon: "🚦", ms: 30_000, rule: "Sprint on GO, freeze on FREEZE. Dash with stamina, ride boost pads on risky lanes, and don't fall for the Architect's fake scans.", tips: ["ADVANCE on GO only", "DASH burns stamina for +6", "Lane 3 pays big but has traps"] },
  { id: "collapse", name: "Grid Collapse", icon: "🧊", ms: 40_000, rule: "Tiles crack, then shatter. Dash to knock rivals back, and keep to the middle as the outer rings crumble.", tips: ["Cracked tiles break on the next hit", "DASH shatters the tile you leave", "Outer rings fall at 12s and 26s"] },
  { id: "hotcore", name: "Hot Core", icon: "☢️", ms: 45_000, rule: "Mash CHARGE to pass the burning core. Dash to steal it, PARRY to bounce a thief, and watch the fuse arc: overtime surges.", tips: ["CHARGE to pass it on", "STEAL grabs it from the holder", "PARRY stuns anyone who steals"] },
  { id: "overclock", name: "Overclock Tug", icon: "⚡", ms: 20_000, rule: "Lock the sweeping needle in the green for points and the gold for Overdrive. Streaks multiply; misses cost. ZAP the leader's needle.", tips: ["Gold = 5, green = 2, miss = -2", "Every 3 hits raises the multiplier", "ZAP makes the leader's needle jitter"] },
  { id: "lasers", name: "Laser Labyrinth", icon: "🔴", ms: 40_000, rule: "Climb the rows through sweeping beams. PHASE to slip through a beam, and grab Data Shards in the risky corners.", tips: ["Step into the gaps", "PHASE gives 0.6s of immunity", "Corner shards are worth 150"] },
  { id: "heist", name: "Vault Heist", icon: "🔐", ms: 50_000, rule: "Grab cores, then bank them on an extraction pad. Each core slows you, and rivals can bump-steal what you carry.", tips: ["Pick up cores by walking onto them", "Bank on a glowing end pad", "Bump a carrier to steal a core"] },
  { id: "mirror", name: "Mirror Sequence", icon: "🪞", ms: 40_000, rule: "Watch the neon arrows, then enter them reversed. From wave 5, red decoy flashes must be skipped. Fast clears earn a bonus.", tips: ["Up becomes down, left becomes right", "Ignore the red decoys", "Quick answers score extra"] },
  { id: "surge", name: "Surge Blitz", icon: "💥", ms: 30_000, rule: "Dodge telegraphed plasma strikes and collect charge cells. JUMP to dodge, and your landing shockwave breaks nearby strikes and staggers rivals.", tips: ["Orange tiles are about to be struck", "JUMP is a dodge with a shockwave", "Charge cells are worth 10"] },
  { id: "sabotage", name: "Sabotage Lane", icon: "🛠️", ms: 30_000, rule: "Sprint a three-lane track, dodge obstacles, and run over switches to drop barriers in front of your rivals.", tips: ["Change lanes to dodge obstacles", "Switches drop a barrier for rivals", "Barriers hit once and fade"] },
  { id: "core", name: "Final Core", icon: "🔆", ms: 35_000, rule: "Stand near the core and charge it to hold it. Dodge laser lines as the arena shrinks. Overtime holds count double.", tips: ["Charge only inside the inner ring", "Laser lines stun and drain you", "Outer rings fall at 10s and 28s"] },
];

export const pgGame = (round: number): PgGameInfo => PG_GAMES[Math.max(0, Math.min(PG_GAMES.length - 1, round - 1))];

// ------------------------------------------------------------------------------------------------ what goes over the wire
/** One seat as everyone in the tournament sees it. Callsigns and numbers only: never a login name, an account id, a device id or a socket id. */
export type PgSeatView = { cs: string; color: string; pts: number; last: number | null; you: boolean; online: boolean; out: boolean; hist: number[] };
export type PgPhase = "lobby" | "prologue" | "intro" | "play" | "result" | "final";
/** True while the arena overlay should cover the cafe: you hold a seat in a tournament that is not just a lobby. Everything else (scene input, HUD, movement) is normal. */
export const pgmOverlayActive = (v: PgmView | null | undefined): boolean => !!v && v.you !== null && v.phase !== "lobby";

export type PgmView = {
  phase: PgPhase;
  fee: number; payout: number; rounds: number; roundPoints: number; totalPoints: number; min: number; max: number;
  /** Lobby: how many are in, when it starts (ms from now, or null while waiting for a second runner) and whether you are one of them. */
  lobby: { count: number; startsInMs: number | null; youIn: boolean; closed: boolean; /** you entered while the last tournament was wrapping up: you open the next lobby */ queued: boolean };
  you: number | null;
  seats: PgSeatView[];
  round: number;
  game: PgGameInfo | null;
  /** Milliseconds left in this phase, and how long the phase is in all. */
  left: number;
  phaseMs: number;
  /** Cutscene phases can be skipped early once every runner who is still here presses Skip: how many have, how many are needed, and whether you did. */
  skip: { have: number; need: number; you: boolean };
  /** The live round (phase "play"), drawn from `game.id`. */
  play: Record<string, unknown> | null;
  champion: { cs: string; you: boolean; payout: number } | null;
  /** Set once at the end when nobody was left to crown. */
  note: string | null;
};
