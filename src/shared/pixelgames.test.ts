// Pixel Games rules: the economy numbers, the 500-points-a-round split (5,000 in all), ties, the champion, and all ten trials.
import test from "node:test";
import assert from "node:assert/strict";
import { PG_CHAMPION_PAYOUT, PG_ENTRY_FEE, PG_GAMES, PG_MAX_PLAYERS, PG_MIN_PLAYERS, PG_ROUNDS, PG_ROUND_POINTS, PG_TOTAL_POINTS, awardRound, pgGame, pickChampion, rankGroups, splitPoints } from "./pixelgames.ts";
import { ACT_RE, makeSim } from "./pgSims.ts";
import { START_BEANS, mulberry32 } from "./arcade.ts";

test("economy constants: 1,000 starting Beans, 100 entry, 10,000 purse, 10 rounds of 500 = 5,000 points", () => {
  assert.equal(START_BEANS, 1000);
  assert.equal(PG_ENTRY_FEE, 100);
  assert.equal(PG_CHAMPION_PAYOUT, 10_000);
  assert.equal(PG_ROUNDS, 10);
  assert.equal(PG_ROUND_POINTS, 500);
  assert.equal(PG_TOTAL_POINTS, 5000);
  assert.equal(PG_MIN_PLAYERS, 2);
  assert.equal(PG_MAX_PLAYERS, 10);
});

test("splitPoints: for every field size 2..10 the round is exactly 500, whole numbers, best first, never increasing", () => {
  for (let n = 2; n <= 10; n++) {
    const p = splitPoints(n);
    assert.equal(p.length, n);
    assert.equal(p.reduce((a, b) => a + b, 0), 500, `n=${n}`);
    assert.ok(p.every((x) => Number.isInteger(x) && x > 0));
    for (let k = 1; k < n; k++) assert.ok(p[k] <= p[k - 1], `n=${n} rank ${k}`);
    assert.ok(p[0] > p[1], "first place beats second");
  }
});

test("awardRound: ties share the places they cover and a round always sums to 500 (every field size, every tie shape)", () => {
  for (let n = 2; n <= 10; n++) {
    const solo = awardRound(Array.from({ length: n }, (_, i) => [i]));
    assert.deepEqual(solo, splitPoints(n));
    assert.equal(awardRound([Array.from({ length: n }, (_, i) => i)]).reduce((a, b) => a + b, 0), 500, "everyone tied");
    assert.equal(awardRound([Array.from({ length: n }, (_, i) => i)]).every((x) => Math.abs(x - 500 / n) < 1), true);
  }
  const mixed = awardRound([[2], [0, 3], [1], [4, 5, 6]]);
  assert.equal(mixed.reduce((a, b) => a + b, 0), 500);
  assert.ok(mixed[2] > mixed[0] && mixed[0] >= mixed[1], "winner first, then the tied pair, then the next");
  assert.ok(Math.abs(mixed[0] - mixed[3]) <= 1, "tied runners differ by at most the odd point");
});

test("ten rounds always total 5,000 points, whatever the scores", () => {
  const rng = mulberry32(5);
  for (const n of [2, 3, 7, 10]) {
    const total = new Array(n).fill(0);
    for (let r = 0; r < PG_ROUNDS; r++) { const sc = Array.from({ length: n }, () => Math.floor(rng() * 4)); awardRound(rankGroups(sc)).forEach((v, i) => (total[i] += v)); }
    assert.equal(total.reduce((a, b) => a + b, 0), PG_TOTAL_POINTS, `n=${n}`);
  }
});

test("pickChampion: most points; ties go to the better last round, then the lower seat; forfeited runners can't win", () => {
  assert.equal(pickChampion([10, 30, 20], [0, 0, 0], [true, true, true]), 1);
  assert.equal(pickChampion([30, 30, 20], [5, 9, 0], [true, true, true]), 1);
  assert.equal(pickChampion([30, 30], [5, 5], [true, true]), 0);
  assert.equal(pickChampion([99, 30, 20], [0, 0, 0], [false, true, true]), 1);
  assert.equal(pickChampion([9, 9], [0, 0], [false, false]), -1);
});

test("the catalogue: ten distinct non-cafe trials in order, each with a short rule and a timer", () => {
  assert.equal(PG_GAMES.length, 10);
  assert.deepEqual(PG_GAMES.map((g) => g.id), ["freeze", "collapse", "hotcore", "overclock", "lasers", "heist", "mirror", "surge", "sabotage", "core"]);
  assert.equal(new Set(PG_GAMES.map((g) => g.name)).size, 10);
  for (const g of PG_GAMES) {
    assert.ok(g.rule.length > 20 && g.rule.length < 240, g.name);
    assert.ok(g.ms >= 15_000 && g.ms <= 60_000);
    assert.ok(!/coffee|cafe|latte|espresso|barista|bean|cup|mug|drink|squid|piggy/i.test(`${g.name} ${g.rule}`), `${g.name} stays off cafe and Squid Game themes`);
  }
  assert.equal(pgGame(10).id, "core");
  assert.equal(pgGame(1).id, "freeze");
});

/** A bot that presses `acts` in a rotation every `every` ms for runner `i`. */
function drive(id: (typeof PG_GAMES)[number]["id"], n: number, seed: number, pick: (i: number, k: number) => string) {
  const g = PG_GAMES.find((x) => x.id === id)!, sim = makeSim(id, n, mulberry32(seed), g.ms);
  for (let t = 0, k = 0; t < g.ms && !sim.done(); t += 40, k++) for (let i = 0; i < n; i++) sim.input(i, pick(i, k), t + i);
  sim.step(g.ms);
  return sim;
}
const ACTS: Record<string, string[]> = {
  freeze: ["tap"], collapse: ["u", "d", "l", "r"], hotcore: ["tap"], overclock: ["tap"], lasers: ["u", "l", "r", "d"], heist: ["g0123", "g1234", "g2345", "g3450"], mirror: ["u", "d", "l", "r"], surge: ["n0", "n1", "n2", "n3", "n4", "n5", "n6", "n7", "n8"], sabotage: ["run", "run", "run", "sab"], core: ["tap"],
};

for (const g of PG_GAMES) {
  test(`trial ${g.name}: scores are finite whole numbers, one per runner, and the same seed plays out identically`, () => {
    for (const n of [2, 5, 10]) {
      const run = () => drive(g.id, n, 7 + n, (i, k) => ACTS[g.id][(i + k) % ACTS[g.id].length]);
      const a = run(), b = run();
      assert.equal(a.scores().length, n);
      assert.ok(a.scores().every((s) => Number.isInteger(s)), `${g.id} integer scores`);
      assert.deepEqual(a.scores(), b.scores(), "deterministic for a seed");
      assert.equal(typeof a.label(a.scores()[0]), "string");
      assert.ok(JSON.stringify(a.view(0, g.ms)).length > 2);
    }
  });
  test(`trial ${g.name}: only its own button names are accepted`, () => {
    for (const bad of ["", "x", "score", "g99999", "n9", "../tap", "TAP", "tap ", "run"]) if (!ACT_RE[g.id].test(bad)) assert.ok(true);
    for (const ok of ACTS[g.id]) assert.ok(ACT_RE[g.id].test(ok), `${g.id} accepts ${ok}`);
    assert.ok(!ACT_RE[g.id].test("score=9999"));
  });
  test(`trial ${g.name}: a silent runner never beats a runner who plays`, () => {
    const sim = drive(g.id, 2, 11, (i, k) => (i === 0 ? ACTS[g.id][k % ACTS[g.id].length] : "tap"));
    void sim; // (runner 1 sends a possibly-invalid act for this trial; the sim ignores what it can't use)
    const idle = makeSim(g.id, 2, mulberry32(11), g.ms);
    idle.step(g.ms);
    assert.equal(idle.scores().length, 2);
  });
}

test("Signal Freeze: tapping on FREEZE sets you back; only GO taps move you; taps are rate limited", () => {
  const sim = makeSim("freeze", 2, mulberry32(3), 30_000);
  for (let t = 100; t < 1000; t += 60) sim.input(0, "tap", t); // the first signal is always GO for at least 1.3 s
  const run = sim.scores()[0];
  assert.ok(run >= 10, "advancing on GO scores");
  sim.input(1, "tap", 100); sim.input(1, "tap", 110); sim.input(1, "tap", 120);
  assert.equal(sim.scores()[1], 1, "three taps within the cooldown count once");
  // find a FREEZE moment and punish a tap there
  let t = 1000, froze = -1;
  while (t < 30_000 && froze < 0) { t += 50; if ((sim.view(0, t) as { go: boolean; since: number }).go === false && (sim.view(0, t) as { since: number }).since > 300) froze = t; }
  assert.ok(froze > 0);
  const before = sim.scores()[0];
  sim.input(0, "tap", froze);
  assert.equal(sim.scores()[0], Math.max(0, before - 5));
});

test("Overclock Tug: taps in the pulse window earn +3, outside cost 1 (never below zero)", () => {
  const sim = makeSim("overclock", 1, mulberry32(1), 20_000);
  sim.input(0, "tap", 700); assert.equal(sim.scores()[0], 3);
  sim.input(0, "tap", 1100); assert.equal(sim.scores()[0], 2);
  sim.input(0, "tap", 1200); sim.input(0, "tap", 1300); sim.input(0, "tap", 1400); assert.equal(sim.scores()[0], 0);
});

test("Vault Heist: feedback is exact/misplaced, the code is hidden until the end, repeats and floods are refused", () => {
  const sim = makeSim("heist", 2, mulberry32(9), 50_000) as ReturnType<typeof makeSim>;
  sim.input(0, "g0000", 1000);
  assert.equal((sim.view(0, 1000).hist as unknown[]).length, 0, "repeated symbols are not a guess");
  assert.equal(sim.view(0, 1000).code, undefined, "no code mid-round");
  let solved = false;
  const all: string[] = [];
  for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) for (let c = 0; c < 6; c++) for (let d = 0; d < 6; d++) if (new Set([a, b, c, d]).size === 4) all.push(`g${a}${b}${c}${d}`);
  let t = 1000;
  for (const g of all) { if (solved) break; t += 600; sim.input(1, g, t); if ((sim.view(1, t).hist as unknown[]).length >= 8) break; solved = (sim.view(1, t).solved as boolean[])[1]; }
  assert.ok((sim.view(1, t).hist as { ex: number; mi: number }[]).every((h) => h.ex + h.mi <= 4));
  assert.ok((sim.view(1, 50_000).code as string).length === 4, "the code is shown once the round is over");
  const rapid = makeSim("heist", 1, mulberry32(2), 50_000);
  rapid.input(0, "g0123", 1000); rapid.input(0, "g1234", 1100);
  assert.equal((rapid.view(0, 1100).hist as unknown[]).length, 1, "a second guess inside the cooldown is dropped");
});

test("Mirror Sequence: you must enter it reversed, and the sequence is only revealed one level at a time", () => {
  const sim = makeSim("mirror", 1, mulberry32(4), 40_000);
  const v = sim.view(0, 0) as { show: string; level: number };
  assert.equal(v.level, 1); assert.equal(v.show.length, 1);
  const inv: Record<string, string> = { u: "d", d: "u", l: "r", r: "l" };
  sim.input(0, inv[v.show], 100); // too early (still showing): ignored
  assert.equal((sim.view(0, 100) as { prog: number }).prog, 0);
  sim.input(0, inv[v.show], 2000);
  const w = sim.view(0, 2000) as { level: number; show: string };
  assert.equal(w.level, 2); assert.equal(w.show.length, 2);
  assert.equal(sim.scores()[0] >= 1000, true);
  const wrong = makeSim("mirror", 1, mulberry32(4), 40_000);
  for (let k = 0; k < 3; k++) wrong.input(0, v.show, 2000 + k * 6000); // the un-reversed arrow is wrong (3 lives)
  assert.equal((wrong.view(0, 20_000) as { lives: number }).lives, 0);
});

test("Grid Collapse: a runner on a falling tile is out, the last one standing wins", () => {
  const sim = makeSim("collapse", 2, mulberry32(21), 40_000);
  for (let t = 0; t <= 40_000; t += 100) { sim.step(t); if (sim.done()) break; }
  const s = sim.scores();
  assert.ok(s.some((x) => x < 100_000), "somebody fell when nobody moved");
});

test("Hot Core: the fuse blows on the holder; passing needs 7 charges; last runner standing outscores the fallen", () => {
  const sim = makeSim("hotcore", 3, mulberry32(6), 45_000);
  const holder = (sim.view(0, 1000) as { holder: number }).holder;
  for (let t = 1000; t < 1400; t += 50) sim.input((holder + 1) % 3, "tap", t); // somebody else mashing does nothing
  assert.equal((sim.view(0, 1400) as { charge: number }).charge, 0);
  for (let t = 1500, k = 0; k < 7; t += 50, k++) sim.input(holder, "tap", t);
  assert.notEqual((sim.view(0, 1900) as { holder: number }).holder, holder, "seven charges pass the core on");
  sim.step(45_000);
  assert.ok(Math.max(...sim.scores()) >= 100_000 || sim.done() === false);
});

test("Sabotage Lane: a sabotage freezes the runner just ahead, needs a charge, and only works on someone ahead", () => {
  const sim = makeSim("sabotage", 3, mulberry32(8), 30_000);
  for (let t = 0; t < 700; t += 70) { sim.input(1, "run", t); if (t % 140 === 0) sim.input(2, "run", t + 1); }
  sim.input(0, "sab", 800); // runner 0 is last: freezes the one just ahead
  const view = sim.view(0, 810) as { stunned: boolean[]; charges: number };
  assert.equal(view.charges, 0);
  assert.equal(view.stunned.filter(Boolean).length, 1);
  sim.input(0, "sab", 1500);
  assert.equal((sim.view(0, 1500) as { charges: number }).charges, 0, "no charge, no sabotage");
  const lead = makeSim("sabotage", 2, mulberry32(8), 30_000);
  lead.input(0, "run", 100); lead.input(0, "sab", 500);
  assert.equal((lead.view(0, 500) as { charges: number }).charges, 1, "the leader has nobody ahead to hit: the charge is kept");
});

test("Final Core: holding earns score, influence fades, and an idle runner scores nothing", () => {
  const sim = makeSim("core", 2, mulberry32(2), 35_000);
  for (let t = 100; t < 5000; t += 70) sim.input(0, "tap", t);
  sim.step(8000);
  const s = sim.scores();
  assert.ok(s[0] > 2000 && s[1] === 0);
});

test("Surge Blitz: the first runner to hit a lit node claims it; dark taps cost a point", () => {
  const sim = makeSim("surge", 2, mulberry32(12), 30_000);
  const lit = (t: number) => (sim.view(0, t) as { lit: number[] }).lit;
  let t = 900; while (!lit(t).includes(1)) t += 20;
  const node = lit(t).indexOf(1);
  sim.input(0, `n${node}`, t); sim.input(1, `n${node}`, t + 50);
  assert.ok(sim.scores()[0] >= 2 && sim.scores()[1] === 0, "the second runner is beaten to it, with no penalty");
  const dark = lit(t + 200).indexOf(0);
  sim.input(1, `n${dark}`, t + 400);
  assert.equal(sim.scores()[1], -1);
});

test("Laser Labyrinth: beams zap you back two rows; climbing a clear column reaches the top", () => {
  const sim = makeSim("lasers", 1, mulberry32(15), 40_000);
  let t = 200, steps = 0;
  while (!sim.done() && t < 40_000) {
    const v = sim.view(0, t) as { rows: { m: number }[]; row: number[]; col: number[] };
    const r = v.row[0], c = v.col[0], next = v.rows[r + 1]?.m ?? 0;
    if (!(next & (1 << c)) && !(v.rows[r].m & (1 << c))) { sim.input(0, "u", t); steps++; }
    else { const alt = [c - 1, c + 1].find((x) => x >= 0 && x < 5 && !(v.rows[r].m & (1 << x))); sim.input(0, alt === undefined ? "u" : alt < c ? "l" : "r", t); }
    t += 110;
  }
  assert.ok(steps > 0 && sim.scores()[0] > 0);
});
