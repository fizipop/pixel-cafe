// Fight Night Boxing Club (Floor 8): the rules of one real-time bout. Pure and deterministic: the server steps it 30 times a second from the
// two fighters' buttons, and everyone on the floor (fighters and ringside spectators) just draws the snapshots it sends. Nothing here
// touches sockets or wallets. Cafe Beans are a fictional play currency, never bought with real money, cashed out or traded.

export const STEP_MS = 1000 / 30;
export const RING_W = 400; // the ring is a line 0..400 wide; fighters stand on it and face each other
export const EDGE = 26; // how close to a rope a fighter's centre can get
export const MIN_GAP = 44; // fighters can't walk through each other
export const START_X: [number, number] = [120, 280];
export const BOUT_MS = 90_000;
export const COUNTDOWN_MS = 4_000; // 3, 2, 1, FIGHT
export const OVER_MS = 8_000; // the winner banner stays up this long, then the ring is free again
export const COUNT_STEP_MS = 700; // the referee counts one number per this long
export const MAX_KD = 3; // a third knockdown is a TKO
export const MAX_HP = 100, MAX_ST = 100;

/** The buttons a fighter holds (a bitmask, sent whenever it changes). */
export const BTN = { LEFT: 1, RIGHT: 2, JAB: 4, HEAVY: 8, BLOCK: 16, DODGE: 32 } as const;
export const cleanBits = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v & 63 : 0);

export type Act = "idle" | "jab" | "heavy" | "block" | "dodge" | "hurt" | "down";
export type Move = { dur: number; hitAt: number; hitEnd: number; reach: number; dmg: number; cost: number; stun: number; push: number };
/** The two punches: a quick jab, and a slow, costly heavy punch that can floor someone. Times are milliseconds. */
export const MOVES: Record<"jab" | "heavy", Move> = {
  jab: { dur: 330, hitAt: 90, hitEnd: 190, reach: 74, dmg: 6, cost: 7, stun: 230, push: 7 },
  heavy: { dur: 760, hitAt: 280, hitEnd: 400, reach: 84, dmg: 17, cost: 24, stun: 430, push: 24 },
};
export const DODGE = { dur: 380, safe: 250, cost: 14, dist: 54 };
export const WALK = 96, GUARD_WALK = 34; // pixels per second
export const BLOCK_CHIP = 0.18; // a blocked jab / heavy still lets this share of the damage through
export const BLOCK_DRAIN = 0.9; // and costs stamina: this multiple of the raw damage
export const REGEN = { idle: 17, block: 8 }; // stamina per second
export const WINDED = 18; // below this stamina you are winded: hits hurt more
export const GRACE_MS = 1300; // after getting up from a knockdown nothing can hurt you

export type Fighter = {
  side: 0 | 1; x: number; face: 1 | -1; hp: number; st: number;
  act: Act; t: number; landed: boolean; kd: number;
  /** Referee count while down (0 = not counting), and how many presses toward getting up. */
  countT: number; presses: number; grace: number; prev: number; stun: number;
  /** Damage dealt, for the judges. */
  dealt: number;
};
export type Phase = "countdown" | "fight" | "over";
export type How = "KO" | "TKO" | "decision" | "forfeit" | "draw";
export type BoxEventKind = "jab" | "heavy" | "block" | "guardbreak" | "dodge" | "whiff" | "knockdown" | "rise" | "bell" | "ko";
export type BoxEvent = { k: BoxEventKind; side: 0 | 1; n?: number };
export type Bout = {
  phase: Phase; t: number; clock: number; f: [Fighter, Fighter]; events: BoxEvent[];
  winner: 0 | 1 | null; how: How | null; round: number;
};

export function newFighter(side: 0 | 1): Fighter {
  return { side, x: START_X[side], face: side === 0 ? 1 : -1, hp: MAX_HP, st: MAX_ST, act: "idle", t: 0, landed: false, kd: 0, countT: 0, presses: 0, grace: 0, prev: 0, stun: 0, dealt: 0 };
}
export function newBout(): Bout {
  return { phase: "countdown", t: 0, clock: BOUT_MS, f: [newFighter(0), newFighter(1)], events: [], winner: null, how: null, round: 1 };
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
export const isDown = (f: Fighter) => f.act === "down";
/** Presses needed to get up after the Nth knockdown. */
export const pressesToRise = (kd: number) => 4 + 2 * kd;
/** The referee's count (1..10) while a fighter is down. */
export const countOf = (f: Fighter) => (isDown(f) ? Math.min(10, 1 + Math.floor(f.countT / COUNT_STEP_MS)) : 0);

/** (A function, so a bout that a hit just ended is seen as over even after type narrowing.) */
const ended = (b: Bout) => b.phase === "over";
function setAct(f: Fighter, act: Act) { f.act = act; f.t = 0; f.landed = false; }

function finish(b: Bout, winner: 0 | 1 | null, how: How) {
  if (b.phase === "over") return;
  b.phase = "over"; b.t = 0; b.winner = winner; b.how = how;
  b.events.push({ k: how === "KO" || how === "TKO" ? "ko" : "bell", side: (winner ?? 0) as 0 | 1 });
}

/** Judge a bout that ran out of time: more health wins, then fewer knockdowns, then more damage dealt. */
export function decide(b: Bout): { winner: 0 | 1 | null } {
  const [a, c] = b.f;
  if (a.hp !== c.hp) return { winner: a.hp > c.hp ? 0 : 1 };
  if (a.kd !== c.kd) return { winner: a.kd < c.kd ? 0 : 1 };
  if (a.dealt !== c.dealt) return { winner: a.dealt > c.dealt ? 0 : 1 };
  return { winner: null };
}

function resolveHit(b: Bout, a: Fighter, d: Fighter, mv: Move, kind: "jab" | "heavy") {
  const dist = Math.abs(a.x - d.x);
  if (dist > mv.reach) { b.events.push({ k: "whiff", side: a.side }); return; }
  if (d.grace > 0 || isDown(d)) return;
  if (d.act === "dodge" && d.t < DODGE.safe) { a.st = Math.max(0, a.st - 5); b.events.push({ k: "dodge", side: d.side }); return; }
  let dmg = mv.dmg;
  if (d.st < WINDED) dmg *= 1.25; // a gassed fighter can't take a punch
  if (d.act === "heavy" && d.t < MOVES.heavy.hitAt) dmg *= 1.2; // caught winding up
  if (d.act === "block") {
    d.st = Math.max(0, d.st - dmg * BLOCK_DRAIN);
    dmg *= BLOCK_CHIP;
    if (d.st <= 0) { // the guard breaks: stunned and the punch lands in full
      d.hp = Math.max(0, d.hp - mv.dmg * 0.6); a.dealt += mv.dmg * 0.6;
      setAct(d, "hurt"); d.stun = 520; b.events.push({ k: "guardbreak", side: d.side });
      afterHit(b, a, d, kind);
      return;
    }
    d.hp = Math.max(0, d.hp - dmg); a.dealt += dmg; b.events.push({ k: "block", side: d.side });
    d.x = clamp(d.x + a.face * mv.push * 0.3, EDGE, RING_W - EDGE);
    afterHit(b, a, d, kind);
    return;
  }
  d.hp = Math.max(0, d.hp - dmg); a.dealt += dmg;
  d.x = clamp(d.x + a.face * mv.push, EDGE, RING_W - EDGE);
  setAct(d, "hurt"); d.stun = mv.stun;
  b.events.push({ k: kind, side: a.side, n: Math.round(dmg) });
  afterHit(b, a, d, kind);
}

/** After a hit lands: maybe the defender goes down (out of health, or a heavy punch on a tired fighter who is already hurt). */
function afterHit(b: Bout, a: Fighter, d: Fighter, kind: "jab" | "heavy") {
  const floored = d.hp <= 0 || (kind === "heavy" && d.act === "hurt" && d.hp <= 30 && d.st < 30);
  if (!floored) return;
  d.kd++;
  setAct(d, "down"); d.countT = 0; d.presses = 0;
  setAct(a, "idle"); // the standing fighter backs off while the referee counts
  b.events.push({ k: "knockdown", side: d.side, n: d.kd });
  if (d.kd >= MAX_KD) finish(b, a.side, "TKO");
}

function stepFighter(b: Bout, me: Fighter, foe: Fighter, bits: number, dt: number, frozen: boolean) {
  const pressed = bits & ~me.prev; me.prev = bits;
  me.face = foe.x >= me.x ? 1 : -1;
  me.t += dt;
  if (me.grace > 0) me.grace = Math.max(0, me.grace - dt);

  if (me.act === "down") { // the count: mash the punch buttons to get up
    me.countT += dt;
    if (pressed & (BTN.JAB | BTN.HEAVY | BTN.DODGE)) me.presses++;
    if (me.presses >= pressesToRise(me.kd)) {
      me.hp = Math.max(me.hp, 22); me.st = Math.max(me.st, 45); me.grace = GRACE_MS;
      setAct(me, "idle"); b.events.push({ k: "rise", side: me.side });
    } else if (me.countT >= 10 * COUNT_STEP_MS) finish(b, foe.side, "KO");
    return;
  }
  if (frozen) { setAct(me, "idle"); return; } // the other fighter is down: stand and wait

  const mv = me.act === "jab" || me.act === "heavy" ? MOVES[me.act] : null;
  if (mv) { // a swing in progress: it lands once in its active window
    if (!me.landed && me.t >= mv.hitAt && me.t <= mv.hitEnd) { me.landed = true; resolveHit(b, me, foe, mv, me.act as "jab" | "heavy"); if (b.phase === "over") return; }
    if (me.act !== "jab" && me.act !== "heavy") return; // (the swing itself may have changed our state)
    if (me.t >= mv.dur) setAct(me, "idle");
    return;
  }
  if (me.act === "hurt") { if (me.t >= me.stun) setAct(me, "idle"); return; }
  if (me.act === "dodge") {
    if (me.t < 200) me.x = clamp(me.x - me.face * (DODGE.dist / 200) * dt, EDGE, RING_W - EDGE);
    if (me.t >= DODGE.dur) setAct(me, "idle");
    return;
  }
  // free to act: block (held), then punches and a dodge, otherwise walk
  if (bits & BTN.BLOCK) { if (me.act !== "block") setAct(me, "block"); }
  else if (me.act === "block") setAct(me, "idle");
  if (me.act === "block") { me.st = Math.min(MAX_ST, me.st + (REGEN.block * dt) / 1000); }
  else {
    if (bits & BTN.HEAVY && me.st >= MOVES.heavy.cost) { me.st -= MOVES.heavy.cost; setAct(me, "heavy"); return; }
    if (bits & BTN.JAB && me.st >= MOVES.jab.cost) { me.st -= MOVES.jab.cost; setAct(me, "jab"); return; }
    if (bits & BTN.DODGE && me.st >= DODGE.cost) { me.st -= DODGE.cost; setAct(me, "dodge"); return; }
    me.st = Math.min(MAX_ST, me.st + (REGEN.idle * dt) / 1000);
  }
  const dir = (bits & BTN.RIGHT ? 1 : 0) - (bits & BTN.LEFT ? 1 : 0);
  if (dir) me.x = clamp(me.x + dir * (me.act === "block" ? GUARD_WALK : WALK) * (dt / 1000), EDGE, RING_W - EDGE);
}

/** Advance a bout by `dt` ms with each fighter's held buttons. Events (hits, knockdowns, the bell) collect in `b.events`; the caller clears them after sending. */
export function stepBout(b: Bout, bits: [number, number], dt = STEP_MS) {
  if (b.phase === "over") { b.t += dt; return; }
  b.t += dt;
  if (b.phase === "countdown") {
    if (b.t >= COUNTDOWN_MS) { b.phase = "fight"; b.t = 0; b.events.push({ k: "bell", side: 0, n: 1 }); }
    return;
  }
  b.clock = Math.max(0, b.clock - dt);
  const [a, c] = b.f;
  stepFighter(b, a, c, bits[0], dt, isDown(c));
  if (ended(b)) return;
  stepFighter(b, c, a, bits[1], dt, isDown(a));
  if (ended(b)) return;
  // keep them apart: nobody walks through the other
  const gap = c.x - a.x;
  if (Math.abs(gap) < MIN_GAP) {
    const push = (MIN_GAP - Math.abs(gap)) / 2, dir = gap >= 0 ? 1 : -1;
    a.x = clamp(a.x - dir * push, EDGE, RING_W - EDGE); c.x = clamp(c.x + dir * push, EDGE, RING_W - EDGE);
    if (Math.abs(c.x - a.x) < MIN_GAP) { if (a.x <= EDGE + 0.1) c.x = a.x + MIN_GAP; else a.x = c.x - MIN_GAP; }
  }
  if (b.clock <= 0 && !isDown(a) && !isDown(c)) { const r = decide(b); finish(b, r.winner, r.winner === null ? "draw" : "decision"); }
}

/** Someone left mid-bout: the other fighter wins by forfeit. */
export function forfeit(b: Bout, loser: 0 | 1) { finish(b, loser === 0 ? 1 : 0, "forfeit"); }

// ------------------------------------------------------------------------------------------------ what goes over the wire
export type FighterView = { name: string; side: 0 | 1; x: number; face: 1 | -1; hp: number; st: number; act: Act; t: number; kd: number; count: number; need: number; presses: number; grace: boolean };
export type BoxView = {
  /** "empty": nobody in the ring; "waiting": one fighter in a corner; otherwise a bout. */
  mode: "empty" | "waiting" | "countdown" | "fight" | "over";
  names: [string | null, string | null];
  fighters: [FighterView, FighterView] | null;
  clock: number; countdown: number; winner: 0 | 1 | null; how: How | null;
  /** Hits, knockdowns and the bell since the last snapshot (for sounds and callouts). */
  events: BoxEvent[]; seq: number;
};
export const emptyView = (names: [string | null, string | null] = [null, null]): BoxView => ({ mode: names[0] || names[1] ? "waiting" : "empty", names, fighters: null, clock: BOUT_MS, countdown: 0, winner: null, how: null, events: [], seq: 0 });

export function snapshot(b: Bout, names: [string, string], seq: number): BoxView {
  const fv = (f: Fighter): FighterView => ({ name: names[f.side], side: f.side, x: Math.round(f.x * 10) / 10, face: f.face, hp: Math.round(f.hp * 10) / 10, st: Math.round(f.st * 10) / 10, act: f.act, t: Math.round(f.t), kd: f.kd, count: countOf(f), need: isDown(f) ? pressesToRise(f.kd) : 0, presses: f.presses, grace: f.grace > 0 });
  return {
    mode: b.phase, names, fighters: [fv(b.f[0]), fv(b.f[1])], clock: Math.round(b.clock),
    countdown: b.phase === "countdown" ? Math.max(0, Math.ceil((COUNTDOWN_MS - b.t) / 1000)) : 0,
    winner: b.winner, how: b.how, events: b.events.slice(), seq,
  };
}

/** The line for the chat panel / big banner when a bout ends. */
export function resultText(names: [string, string], winner: 0 | 1 | null, how: How | null): string {
  if (winner === null || !how || how === "draw") return "It's a draw! The crowd can't decide.";
  const w = names[winner], l = names[winner === 0 ? 1 : 0];
  switch (how) {
    case "KO": return `${w} knocks out ${l}! KO!`;
    case "TKO": return `${w} wins by TKO over ${l}: three knockdowns!`;
    case "forfeit": return `${l} left the ring. ${w} wins by forfeit.`;
    default: return `${w} wins by decision over ${l}.`;
  }
}
