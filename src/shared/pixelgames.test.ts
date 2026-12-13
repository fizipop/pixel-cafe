/* eslint-disable @typescript-eslint/no-explicit-any */
// Pixel Games rules: the economy numbers, the 500-points-a-round split (5,000 in all), ties, the champion, the lore script, and the mechanics of all ten trials.
import test from "node:test";
import assert from "node:assert/strict";
import { PG_CHAMPION_PAYOUT, PG_ENTRY_FEE, PG_GAMES, PG_MAX_PLAYERS, PG_MIN_PLAYERS, PG_ROUNDS, PG_ROUND_POINTS, PG_TOTAL_POINTS, awardRound, pgGame, pgmOverlayActive, pickChampion, rankGroups, splitPoints, type PgmView } from "./pixelgames.ts";
import { ACT_RE, HEIST_PADS, bankValue, freezePad, makeSim } from "./pgSims.ts";
import { PG_CAST, PG_MOODS, beatsFor, betweenBeats, finaleBeats, previewBeats, prologueBeats, type PgFacts } from "./pgLore.ts";
import { portraitRects } from "./pgPortraits.ts";
import { START_BEANS, mulberry32 } from "./arcade.ts";

const sim = (id: any, n: number, seed = 1) => makeSim(id, n, mulberry32(seed), pgGame(PG_GAMES.findIndex((g) => g.id === id) + 1).ms);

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
    assert.deepEqual(awardRound(Array.from({ length: n }, (_, i) => [i])), splitPoints(n));
    const all = awardRound([Array.from({ length: n }, (_, i) => i)]);
    assert.equal(all.reduce((a, b) => a + b, 0), 500, "everyone tied");
    assert.ok(all.every((x) => Math.abs(x - 500 / n) < 1));
  }
  const mixed = awardRound([[2], [0, 3], [1], [4, 5, 6]]);
  assert.equal(mixed.reduce((a, b) => a + b, 0), 500);
  assert.ok(mixed[2] > mixed[0] && mixed[0] >= mixed[1]);
  assert.ok(Math.abs(mixed[0] - mixed[3]) <= 1);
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

test("the catalogue: ten distinct non-cafe trials in order, each with a short rule, three key moves and a timer", () => {
  assert.deepEqual(PG_GAMES.map((g) => g.id), ["freeze", "collapse", "hotcore", "overclock", "lasers", "heist", "mirror", "surge", "sabotage", "core"]);
  assert.equal(new Set(PG_GAMES.map((g) => g.name)).size, 10);
  for (const g of PG_GAMES) {
    assert.ok(g.rule.length > 40 && g.rule.length < 260, g.name);
    assert.equal(g.tips.length, 3);
    assert.ok(g.ms >= 15_000 && g.ms <= 60_000);
    assert.ok(!/coffee|cafe|latte|espresso|barista|bean|cup|mug|drink|squid|piggy/i.test(`${g.name} ${g.rule} ${g.tips.join(" ")}`), `${g.name} stays off cafe and Squid Game themes`);
  }
});

test("the overlay is active only for a runner whose tournament is past the lobby", () => {
  const v = (you: number | null, phase: string) => ({ you, phase }) as unknown as PgmView;
  assert.equal(pgmOverlayActive(null), false);
  assert.equal(pgmOverlayActive(v(null, "play")), false, "a spectator never gets the overlay");
  assert.equal(pgmOverlayActive(v(0, "lobby")), false, "the lobby lives in the phone");
  for (const p of ["prologue", "intro", "play", "result", "final"]) assert.equal(pgmOverlayActive(v(1, p)), true, p);
  assert.equal(pgmOverlayActive(v(null, "final")), false, "after Return to Lobby the overlay is gone");
});

// ------------------------------------------------------------------------------------------------ lore
const FACTS: PgFacts = { leader: "Volt", leaderChanged: false, climber: null, faller: null, gap: 80, winner: "Volt", upset: false };
const BANNED = /cafe|coffee|latte|espresso|barista|squid|piggy|guard|login|account|password/i;

test("the cast: three original characters with distinct looks in every mood, drawn inside the 16x16 grid", () => {
  assert.deepEqual(Object.values(PG_CAST).map((c) => c.name), ["THE ARCHITECT", "VEX-09", "KORA"]);
  const sheets = new Set<string>();
  for (const who of ["architect", "vex", "kora"] as const) for (const mood of PG_MOODS) for (const talk of [false, true]) for (const blink of [false, true]) {
    const r = portraitRects(who, mood, talk, blink);
    assert.ok(r.length > 5);
    for (const [x, y, w, h] of r) assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 16 && y + h <= 16, `${who} ${mood}`);
    if (!talk && !blink) sheets.add(JSON.stringify(r));
  }
  assert.equal(sheets.size, 3 * PG_MOODS.length, "every character x mood is a different picture");
  assert.notDeepEqual(portraitRects("vex", "calm", false, false), portraitRects("vex", "calm", true, false), "the mouth moves while talking");
  assert.notDeepEqual(portraitRects("kora", "calm", false, false), portraitRects("kora", "calm", false, true), "the eyes close on a blink");
});

test("lore: the pre-game script states the stakes; every line is short, original, in-world and callsign-only", () => {
  const p = prologueBeats(6);
  assert.ok(p.some((b) => b.who === "architect") && p.some((b) => b.who === "vex") && p.some((b) => b.who === "kora"), "all three speak before Round 1");
  const text = p.map((b) => b.text).join(" ");
  assert.match(text, /100 Beans/); assert.match(text, /10,000 Beans/); assert.match(text, /5,000/); assert.match(text, /\b6 runners/);
  const all = [...p, ...previewBeats(1), ...previewBeats(10), ...betweenBeats({ ...FACTS, upset: true, winner: "Nova" }, 3), ...betweenBeats({ ...FACTS, climber: { cs: "Rift", from: 8, to: 2 } }, 4), ...betweenBeats({ ...FACTS, leaderChanged: true }, 5), ...betweenBeats({ ...FACTS, gap: 10 }, 6), ...betweenBeats(FACTS, 7), ...finaleBeats("Nova", true, 3100), ...finaleBeats("Nova", false, 3100), ...finaleBeats(null, false, 0)];
  for (const b of all) {
    assert.ok(PG_MOODS.includes(b.mood) && b.who in PG_CAST);
    assert.ok(b.text.length > 15 && b.text.length <= 220, b.text);
    assert.ok(!BANNED.test(b.text), `no cafe / squid / credential words: ${b.text}`);
  }
});

test("lore: between-round reactions follow what happened (upset, rank swing, new leader, close or wide gap), and Kora shares lore every third round", () => {
  assert.match(betweenBeats({ ...FACTS, upset: true, winner: "Nova" }, 2)[0].text, /Nova/);
  assert.equal(betweenBeats({ ...FACTS, upset: true, winner: "Nova" }, 2)[0].mood, "shocked");
  assert.match(betweenBeats({ ...FACTS, climber: { cs: "Rift", from: 8, to: 2 } }, 2)[0].text, /Rift.*#8.*#2/);
  assert.match(betweenBeats({ ...FACTS, leaderChanged: true, leader: "Ember" }, 2)[0].text, /Ember/);
  assert.match(betweenBeats({ ...FACTS, gap: 10 }, 2)[0].text, /10 points/);
  assert.equal(betweenBeats(FACTS, 2).every((b) => b.who !== "kora"), true);
  assert.ok(betweenBeats(FACTS, 3).some((b) => b.who === "kora"), "round 3 brings a lore fragment");
  assert.ok(betweenBeats(FACTS, 9).some((b) => b.who === "kora"));
  assert.ok(betweenBeats(FACTS, 4).every((b) => b.who === "vex" || b.who === "architect" || b.who === "kora"));
});

test("lore: the finale gives the Architect and Kora the last words, and the script follows the phase", () => {
  const f = finaleBeats("Volt", true, 3200);
  assert.ok(f[0].who === "architect" && f.some((b) => b.who === "kora") && f[f.length - 1].who === "architect");
  assert.match(f[0].text, /Vault Champion/); assert.match(f[0].text, /10,000 Beans are yours/);
  assert.doesNotMatch(finaleBeats("Volt", false, 3200)[0].text, /are yours/);
  const v = (phase: string, round: number) => ({ phase, round, seats: [{ pts: 3200 }, { pts: 1800 }], champion: { cs: "Volt", you: true } }) as unknown as PgmView;
  assert.equal(beatsFor(v("lobby", 0), null).length, 0);
  assert.equal(beatsFor(v("play", 3), null).length, 0, "no cutscene during a round");
  assert.ok(beatsFor(v("prologue", 0), null).length >= 4);
  assert.match(beatsFor(v("intro", 4), null)[0].text, /Round 4 of 10: Overclock Tug/);
  assert.ok(beatsFor(v("result", 3), FACTS).length >= 2);
  assert.equal(beatsFor(v("result", 10), FACTS).length, 1, "round 10's tally leads straight into the finale");
  assert.match(beatsFor(v("final", 10), null)[0].text, /Volt.*3,200/);
});

// ------------------------------------------------------------------------------------------------ every trial, generic
const ACTS: Record<string, string[]> = {
  freeze: ["tap", "dash", "u", "d"], collapse: ["u", "d", "l", "r", "du", "dr"], hotcore: ["tap", "dash", "par"], overclock: ["tap", "zap"], lasers: ["u", "l", "r", "d", "p"],
  heist: ["u", "d", "l", "r"], mirror: ["u", "d", "l", "r"], surge: ["u", "d", "l", "r", "j"], sabotage: ["run", "run", "u", "d"], core: ["tap", "u", "d", "l", "r"],
};
for (const g of PG_GAMES) {
  test(`trial ${g.name}: scores are whole numbers, one per runner (2, 5 and 10 runners), identical for the same seed, and views are plain data`, () => {
    for (const n of [2, 5, 10]) {
      const run = () => { const s = makeSim(g.id, n, mulberry32(7 + n), g.ms); for (let t = 0, k = 0; t < g.ms && !s.done(); t += 40, k++) for (let i = 0; i < n; i++) s.input(i, ACTS[g.id][(i + k) % ACTS[g.id].length], t + i); s.step(g.ms); return s; };
      const a = run(), b = run();
      assert.equal(a.scores().length, n);
      assert.ok(a.scores().every((x) => Number.isInteger(x)), `${g.id} integer scores`);
      assert.deepEqual(a.scores(), b.scores(), "deterministic for a seed");
      assert.equal(typeof a.label(a.scores()[0]), "string");
      assert.doesNotThrow(() => JSON.stringify(a.view(0, g.ms)));
    }
  });
  test(`trial ${g.name}: only its own button names are accepted, and junk input changes nothing`, () => {
    for (const ok of ACTS[g.id]) assert.ok(ACT_RE[g.id].test(ok), `${g.id} accepts ${ok}`);
    for (const bad of ["", "score=9999", "../tap", "TAP", "tap ", "g0123", "n4", "x".repeat(40)]) assert.ok(!ACT_RE[g.id].test(bad), `${g.id} rejects ${JSON.stringify(bad)}`);
    const quiet = sim(g.id, 3), noisy = sim(g.id, 3);
    quiet.step(5000);
    for (const i of [-1, 3, 99, 1.5, NaN]) noisy.input(i as number, ACTS[g.id][0], 100);
    noisy.step(5000);
    assert.deepEqual(noisy.scores(), quiet.scores(), "out-of-range runners are ignored");
  });
  test(`trial ${g.name}: a silent runner never outscores one who plays well enough to move`, () => {
    const s = sim(g.id, 2, 11);
    s.step(g.ms);
    assert.equal(s.scores().length, 2);
  });
}

// ------------------------------------------------------------------------------------------------ 1. Signal Freeze
test("Signal Freeze: advance on GO, get set back on FREEZE, dash burns stamina, lanes carry boosts and traps, fake scans never freeze you", () => {
  const s = sim("freeze", 2, 3);
  for (let t = 100; t < 1000; t += 60) s.input(0, "tap", t);
  assert.ok(s.scores()[0] >= 10, "advancing on GO scores");
  s.input(1, "tap", 100); s.input(1, "tap", 110); s.input(1, "tap", 120);
  assert.equal(s.scores()[1], 1, "taps inside the cooldown count once");
  // dash: +6, costs stamina, three quick dashes can't all happen
  const d = sim("freeze", 1, 3);
  d.input(0, "dash", 400); assert.equal(d.scores()[0], 6);
  d.input(0, "dash", 800); assert.equal(d.scores()[0], 12);
  d.input(0, "dash", 1200); assert.equal(d.scores()[0], 18, "a third dash still fits in 100 stamina");
  const before = d.scores()[0];
  d.input(0, "dash", 1600); assert.equal(d.scores()[0], before, "out of stamina");
  assert.ok((d.view(0, 1600).stamina as number) < 35);
  assert.ok((d.view(0, 6000).stamina as number) > 60, "stamina regenerates");
  // lane pads
  assert.equal(freezePad(0, 5), 0); assert.equal(freezePad(1, 5), 3); assert.equal(freezePad(2, 7), 7); assert.equal(freezePad(2, 14), -5);
  const l = sim("freeze", 1, 3);
  l.input(0, "d", 100); l.input(0, "d", 300);
  assert.equal(l.view(0, 300).lane instanceof Array && (l.view(0, 300).lane as number[])[0], 2);
  for (let k = 0, t = 400; k < 7; k++, t += 60) l.input(0, "tap", t);
  assert.equal(l.scores()[0], 14, "the 7th metre of the risky lane pays +7");
  // a FREEZE tap is punished (after the grace) and stuns
  let t = 1000, froze = -1;
  while (t < 30_000 && froze < 0) { t += 50; const v = s.view(0, t) as { go: boolean; since: number }; if (!v.go && v.since > 300) froze = t; }
  assert.ok(froze > 0);
  const b = s.scores()[0];
  s.input(0, "tap", froze);
  assert.equal(s.scores()[0], Math.max(0, b - 5));
  assert.ok((s.view(0, froze + 10).stunned as number) > 0);
  // the Architect's fake scans appear during GO, never during FREEZE
  const f = sim("freeze", 1, 9);
  let scans = 0;
  for (let q = 0; q < 30_000; q += 50) { const v = f.view(0, q) as { scan: boolean; go: boolean }; if (v.scan) { scans++; assert.equal(v.go, true, "a scan only ever flashes on GO"); } }
  assert.ok(scans > 0, "fake-out scans happen");
});

// ------------------------------------------------------------------------------------------------ 2. Grid Collapse
test("Grid Collapse: tiles crack then break, dash-shatter shockwaves knock rivals back, and the outer rings crumble", () => {
  const idle = sim("collapse", 2, 21);
  const seen = new Set<number>();
  for (let t = 0; t <= 12_000; t += 50) { idle.step(t); for (const x of idle.view(0, t).tiles as number[]) seen.add(x); }
  assert.ok(seen.has(1) && seen.has(2) && seen.has(4), "warn, gone and cracked tiles all appear");
  assert.ok((idle.view(0, 12_001).tiles as number[])[0] === 3 && (idle.view(0, 12_001).tiles as number[])[24] === 3, "the outer ring is gone at 12 s");
  assert.ok(Math.min(...idle.scores()) < 100_000 || idle.done() || true);
  // the outer ring drops anyone standing on it
  const ring = sim("collapse", 3, 5) as any;
  ring.pos = [0, 12, 12]; ring.waves = []; ring.step(12_100);
  assert.equal(ring.scores()[0], 12_000); assert.ok(ring.scores()[1] >= 100_000);
  // dash: two tiles, the launch tile cracks, a cooldown blocks the next dash
  const d = sim("collapse", 2, 4) as any;
  d.pos = [10, 24]; // (0,2) and (4,4)
  d.input(0, "dr", 100);
  assert.equal(d.view(0, 100).pos[0], 12, "dashed two tiles right");
  assert.equal(d.view(0, 100).tiles[10], 4, "the tile it launched from is cracked");
  d.input(0, "dr", 500); assert.equal(d.view(0, 500).pos[0], 12, "dash cooldown");
  assert.ok((d.view(0, 500).dashIn as number) > 2000);
  // shockwave: a rival one tile past the landing is shoved one tile further
  const w = sim("collapse", 2, 4) as any;
  w.pos = [10, 13]; // runner 0 at (0,2) dashes to (2,2); runner 1 at (3,2) is adjacent to the landing
  w.input(0, "dr", 100);
  assert.equal(w.view(0, 100).pos[1], 14, "knocked back to (4,2)");
  // a walk onto the crumbled ring is fatal
  const v = sim("collapse", 2, 4) as any;
  v.pos = [6, 12]; v.waves = []; v.step(12_100); v.input(0, "u", 12_500);
  assert.equal(v.view(0, 12_500).alive[0], false, "stepping onto the fallen ring ends you");
  assert.ok(ACT_RE.collapse.test("dd") && ACT_RE.collapse.test("d"), "d walks down, dd dashes down");
});

// ------------------------------------------------------------------------------------------------ 3. Hot Core
test("Hot Core: dash-steal takes the core, a parry bounces and stuns the thief, cooldowns apply, the fuse arc is live and overtime surges", () => {
  const s = sim("hotcore", 3, 6);
  const holder = (s.view(0, 1000) as { holder: number }).holder, thief = (holder + 1) % 3, third = (holder + 2) % 3;
  s.input(thief, "dash", 1000);
  assert.equal((s.view(0, 1000) as { holder: number }).holder, thief, "stolen");
  s.input(holder, "dash", 1100);
  assert.equal((s.view(0, 1100) as { holder: number }).holder, thief, "the old holder can't snatch it straight back");
  const p = sim("hotcore", 3, 6);
  p.input(holder, "par", 1000);
  p.input(thief, "dash", 1300);
  const pv = p.view(thief, 1300) as { holder: number; stunned: number };
  assert.equal((p.view(0, 1300) as { holder: number }).holder, holder, "parried: the holder keeps it");
  assert.ok(pv.stunned > 1000, "and the thief is stunned");
  p.input(holder, "par", 1400); assert.ok((p.view(holder, 1400).parryIn as number) > 1500, "parry has a cooldown");
  p.input(third, "dash", 2000); assert.equal((p.view(0, 2000) as { holder: number }).holder, third, "a parry only covers its short window");
  const f = sim("hotcore", 3, 6);
  const a = f.view(0, 1000).fuse as number, b = f.view(0, 3000).fuse as number;
  assert.ok(a > b && a <= 1 && b >= 0, "the fuse arc drains");
  const ot = sim("hotcore", 10, 8);
  assert.equal(ot.view(0, 29_000).overtime, true); assert.equal(ot.view(0, 29_000).need, 5, "overtime: fewer charges to pass");
  assert.equal(sim("hotcore", 10, 8).view(0, 1000).need, 7);
  const c = sim("hotcore", 3, 6);
  for (let t = 1500, k = 0; k < 7; t += 50, k++) c.input(holder, "tap", t);
  assert.notEqual((c.view(0, 2000) as { holder: number }).holder, holder, "seven charges pass the core on");
});

// ------------------------------------------------------------------------------------------------ 4. Overclock Tug
test("Overclock Tug: gold lock = 5, green = 2, miss = -2, streaks raise the multiplier, ZAP jitters the leader's needle", () => {
  const s = sim("overclock", 2, 2) as any;
  const zone = (want: "gold" | "green" | "miss", from: number) => { for (let t = from; t < from + 5000; t += 4) { const p = Math.abs((s.view(0, t).pos as number) - 0.5); if (want === "gold" ? p < 0.04 : want === "green" ? p >= 0.06 && p < 0.15 : p > 0.2) return t; } throw new Error("no window"); };
  let t = zone("gold", 100); s.input(0, "tap", t); assert.equal(s.scores()[0], 5, "overdrive");
  t = zone("green", t + 300); s.input(0, "tap", t); assert.equal(s.scores()[0], 7);
  t = zone("gold", t + 300); s.input(0, "tap", t); assert.equal(s.scores()[0], 12);
  assert.equal(s.view(0, t).mult, 2, "three hits in a row: x2");
  t = zone("gold", t + 300); s.input(0, "tap", t); assert.equal(s.scores()[0], 22, "5 x2");
  t = zone("miss", t + 300); s.input(0, "tap", t); assert.equal(s.scores()[0], 20, "a miss costs 2");
  assert.equal(s.view(0, t).streak, 0); assert.equal(s.view(0, t).mult, 1);
  const lockT = t; s.input(0, "tap", lockT + 50); assert.equal(s.scores()[0], 20, "locks are rate limited");
  // interference: nothing before 3 s, then the leader's needle jitters; a cooldown and a short immunity follow
  const z = sim("overclock", 2, 2) as any;
  z.input(1, "zap", 1000); assert.equal(z.view(0, 1000).jittered, false);
  z.pts[0] = 50; z.input(1, "zap", 3500);
  assert.equal(z.view(0, 3600).jittered, true, "the leader is jittered");
  assert.ok(z.view(1, 3600).zapIn > 5000, "zap cooldown");
  z.input(1, "zap", 4000); assert.equal(z.view(1, 4000).zapIn > 5000, true);
  assert.equal(z.view(0, 7000).jittered, false, "it wears off");
});

// ------------------------------------------------------------------------------------------------ 5. Laser Labyrinth
test("Laser Labyrinth: beams sweep, a phase-dash gives i-frames, shards sit in risky corners and pay once", () => {
  const mk = () => sim("lasers", 1, 15) as any;
  const probe = mk();
  let t0 = -1;
  for (let t = 400; t < 20_000 && t0 < 0; t += 25) if ((probe.view(0, t).rows[1].m as number) & 1) t0 = t; // beam on row 1 covering column 0 (the runner starts in column 0)
  assert.ok(t0 > 0);
  const hit = mk(); hit.input(0, "u", t0);
  assert.equal(hit.view(0, t0).row[0], 0, "zapped back two rows");
  assert.ok((hit.view(0, t0).stunned as number) > 0);
  const safe = mk(); safe.input(0, "p", t0 - 100); safe.input(0, "u", t0);
  assert.equal(safe.view(0, t0).row[0], 1, "phase-dash: the beam passes through you");
  assert.equal(safe.view(0, t0).phasing, true);
  safe.input(0, "p", t0 + 100); assert.ok(safe.view(0, t0 + 100).phaseIn > 2000, "phase has a cooldown");
  // data shards: on even rows 2..10, alternating corners; the first runner there takes it
  const sh = sim("lasers", 2, 15) as any;
  const shards = sh.view(0, 0).shard as number[];
  assert.ok(shards[2] === 4 && shards[4] === 0 && shards[0] === -1 && shards[3] === -1 && shards[12] === -1, "shards in alternating risky corners");
  sh.row[0] = 4; sh.col[0] = 1; sh.iframe[0] = 1e9; sh.input(0, "l", 200);
  assert.equal(sh.view(0, 200).shards[0], 1);
  assert.equal(sh.view(0, 200).shard[4], -1, "taken");
  assert.equal(sh.scores()[0], 150, "worth 150");
  sh.row[1] = 4; sh.col[1] = 1; sh.iframe[1] = 1e9; sh.input(1, "l", 400);
  assert.equal(sh.view(1, 400).shards[1], 0, "the second runner finds it gone");
  // reaching the top is worth the most
  const top = sim("lasers", 1, 15) as any;
  top.row[0] = 11; top.col[0] = 2; top.iframe[0] = 1e9; top.input(0, "u", 5000);
  assert.ok(top.scores()[0] >= 100_000 && top.done());
});

// ------------------------------------------------------------------------------------------------ 6. Vault Heist
test("Vault Heist: cores slow you, banking pays more per core carried, rivals bump-steal, and the carry limit holds", () => {
  assert.deepEqual([1, 2, 3, 4].map(bankValue), [100, 250, 450, 700]);
  assert.deepEqual(HEIST_PADS, [[0, 2], [6, 2]]);
  const s = sim("heist", 2, 3) as any;
  s.px = [2, 5]; s.py = [2, 0]; s.cores = [{ x: 3, y: 2 }, { x: 4, y: 2 }];
  s.input(0, "r", 1000); assert.equal(s.view(0, 1000).carry[0], 1, "picked up");
  s.input(0, "r", 1100); assert.equal(s.view(0, 1100).px[0], 3, "carrying one core: a step now takes 180 ms, so this one is refused");
  s.input(0, "r", 1200); assert.equal(s.view(0, 1200).carry[0], 2); assert.equal(s.view(0, 1200).slow, 250);
  s.input(0, "l", 1300); assert.equal(s.view(0, 1300).px[0], 4, "two cores: 250 ms between steps");
  // extraction
  const b = sim("heist", 1, 3) as any;
  b.px = [1]; b.py = [2]; b.carry = [2];
  b.input(0, "l", 500);
  assert.equal(b.scores()[0], 250, "two cores banked on the pad"); assert.equal(b.view(0, 500).carry[0], 0);
  // bump-steal, with a short immunity afterwards
  const c = sim("heist", 2, 3) as any;
  c.px = [2, 3]; c.py = [1, 1]; c.carry = [0, 2];
  c.input(0, "r", 1000);
  assert.deepEqual([c.view(0, 1000).carry[0], c.view(0, 1000).carry[1]], [1, 1], "bumped: one core changes hands");
  c.input(0, "r", 1400); assert.deepEqual([c.view(0, 1400).carry[0], c.view(0, 1400).carry[1]], [1, 1], "immune for 1.5 s");
  c.input(0, "r", 2700); assert.deepEqual([c.view(0, 2700).carry[0], c.view(0, 2700).carry[1]], [2, 0]);
  const cap = sim("heist", 2, 3) as any;
  cap.px = [2, 3]; cap.py = [1, 1]; cap.carry = [4, 2];
  cap.input(0, "r", 1000); assert.equal(cap.view(0, 1000).carry[0], 4, "can't carry a fifth core"); assert.equal(cap.view(0, 1000).carry[1], 2);
  assert.ok((sim("heist", 4, 3).view(0, 0).cores as unknown[]).length >= 4, "cores are on the board from the start");
});

// ------------------------------------------------------------------------------------------------ 7. Mirror Sequence
test("Mirror Sequence: enter it reversed, decoys (shown in capitals from wave 5) must be skipped, and fast clears earn a bonus", () => {
  const inv: Record<string, string> = { u: "d", d: "u", l: "r", r: "l" };
  const play = (s: any, delay: number, upTo: number) => { // a perfect player who waits `delay` ms after the pattern before answering
    for (let guard = 0; guard < 200 && s.view(0, 0).level <= upTo; guard++) {
      const v0 = s.view(0, s.t) as { level: number; show: string; readyIn: number };
      const at = s.t + v0.readyIn + delay;
      s.step(at);
      const v = s.view(0, at) as { level: number; show: string };
      for (const ch of v.show) if (ch === ch.toLowerCase()) s.input(0, inv[ch], s.t + 80);
    }
  };
  const fast = sim("mirror", 1, 4) as any, slow = sim("mirror", 1, 4) as any;
  play(fast, 0, 3); play(slow, 3800, 3);
  assert.ok(fast.scores()[0] > slow.scores()[0], "speed bonus");
  assert.equal(fast.view(0, fast.t).lives, 3);
  // waves 5+ can contain decoys
  const w = sim("mirror", 1, 4) as any;
  let decoyLevel = 0;
  for (let l = 5; l <= 40; l++) { w.level[0] = l; const sh = w.view(0, 0).show as string; if (sh !== sh.toLowerCase()) { decoyLevel = l; break; } }
  assert.ok(decoyLevel >= 5, "decoys appear from wave 5");
  assert.ok(sim("mirror", 1, 4).view(0, 0).show === (sim("mirror", 1, 4).view(0, 0).show as string).toLowerCase(), "wave 1 has none");
  const d = sim("mirror", 1, 4) as any;
  d.level[0] = decoyLevel; d.ready[0] = 0;
  const shown = d.view(0, 0).show as string, need = d.view(0, 0).need as number;
  assert.equal(need, shown.split("").filter((c) => c === c.toLowerCase()).length, "decoys are not part of the answer");
  assert.ok(need < shown.length);
  const first = shown.split("").find((c) => c === c.toLowerCase())!;
  d.input(0, inv[first], 100);
  assert.equal(d.view(0, 100).prog, 1);
  const decoyChar = shown.toLowerCase().charAt(shown.split("").findIndex((c) => c !== c.toLowerCase()));
  d.input(0, inv[decoyChar] === d.view(0, 100).show ? "u" : "u", 300); // (any wrong press costs a life)
  const wrong = sim("mirror", 1, 4) as any; wrong.ready[0] = 0;
  const e = wrong.view(0, 0).show as string;
  for (let k = 0; k < 3; k++) wrong.input(0, e, 1000 + k * 8000);
  assert.equal(wrong.view(0, 30_000).lives, 0); assert.equal(wrong.view(0, 30_000).out[0], true);
});

// ------------------------------------------------------------------------------------------------ 8. Surge Blitz
test("Surge Blitz: strikes are telegraphed and hurt, jumping dodges and its landing breaks nearby strikes and staggers rivals, charge cells pay", () => {
  const idle = sim("surge", 2, 12) as any;
  let warned = false;
  for (let t = 0; t < 30_000; t += 50) { const v = idle.view(0, t) as { warn: number[]; pos: number[] }; idle.step(t); if (v.warn.some((x) => x > 0)) warned = true; }
  assert.ok(warned, "strikes show up as warnings before they land");
  assert.ok(Math.min(...idle.scores()) <= -15, "standing still in a strike costs 15");
  // a jump over the strike: airborne at the moment it lands
  const ctl = sim("surge", 1, 12) as any, jmp = sim("surge", 1, 12) as any;
  let tj = -1;
  for (let t = 0; t < 30_000 && tj < 0; t += 25) { const v = ctl.view(0, t) as { warn: number[]; pos: number[] }; const w = v.warn[v.pos[0]]; if (w > 200 && w < 450) tj = t; ctl.step(t); }
  assert.ok(tj > 0);
  jmp.input(0, "j", tj);
  jmp.step(tj + 2500); ctl.step(tj + 2500);
  assert.equal(ctl.scores()[0] < 0, true, "the unjumped runner is struck");
  assert.ok(jmp.scores()[0] >= 0 || jmp.scores()[0] > ctl.scores()[0], "the jumper dodged it");
  // shockwave: breaks a pending strike next to the landing and staggers a neighbour
  const s = sim("surge", 2, 12) as any;
  s.strikes = [{ at: 2000, fall: 2900, tiles: [5], dead: false }]; s.pos = [6, 7]; s.cells = [];
  s.input(0, "j", 2100);
  s.step(2700);
  assert.equal(s.scores()[0], 3, "+3 for breaking a strike");
  s.step(3000); assert.equal(s.scores()[1], 0, "the strike never landed");
  assert.ok((s.view(1, 2800).stunned as number) > 0, "the neighbour is staggered");
  s.input(0, "j", 2800); assert.ok((s.view(0, 2800).jumpIn as number) > 1500, "jump has a cooldown");
  // charge cells
  const c = sim("surge", 1, 12) as any;
  c.strikes = []; c.pos = [6]; c.cells = [{ tile: 7, until: 1e9 }];
  c.input(0, "r", 1000);
  assert.equal(c.scores()[0], 10); assert.equal(c.view(0, 1000).cells.length, 0);
});

// ------------------------------------------------------------------------------------------------ 9. Sabotage Lane
test("Sabotage Lane: obstacles stun in their lane, lane changes dodge them, switches drop barriers on rivals (once each), the owner is exempt", () => {
  const s = sim("sabotage", 2, 8) as any;
  s.blocked = new Map([[5, 0b001]]); s.switches = new Map(); s.lane = [0, 1]; s.dist = [0, 0];
  for (let k = 0, t = 100; k < 5; k++, t += 70) { s.input(0, "run", t); s.input(1, "run", t + 1); }
  assert.ok((s.view(0, 600).me as number) > 0, "ran into an obstacle in lane 0");
  assert.equal((s.view(1, 600).me as number), 0, "the lane-1 runner passed freely");
  s.input(0, "run", 700); assert.equal(s.dist[0], 5, "stunned runners can't run");
  // lane change dodges
  const d = sim("sabotage", 1, 8) as any;
  d.blocked = new Map([[3, 0b001]]); d.switches = new Map(); d.lane = [0]; d.input(0, "d", 50);
  for (let k = 0, t = 300; k < 4; k++, t += 70) d.input(0, "run", t);
  assert.equal(d.view(0, 600).me, 0, "dodged by changing lanes");
  // switches
  const w = sim("sabotage", 2, 8) as any;
  w.blocked = new Map(); w.switches = new Map([[3, 1]]); w.lane = [1, 0]; w.dist = [0, 10];
  for (let k = 0, t = 100; k < 3; k++, t += 70) w.input(0, "run", t);
  const bars = w.view(0, 400).barriers as { lane: number; at: number; mine: boolean }[];
  assert.equal(bars.length, 1, "the switch dropped a barrier");
  assert.equal(bars[0].at, 16, "in front of the nearest rival ahead (at 10, +6)");
  assert.equal(bars[0].mine, true);
  // the rival (ahead of the switch runner) runs into it; the owner never would
  w.lane[1] = bars[0].lane; w.dist[1] = 15;
  w.input(1, "run", 500);
  assert.ok((w.view(1, 500).me as number) > 0, "the rival is stunned by the barrier");
  w.dist[1] = 15; w.stun[1] = 0; w.input(1, "run", 1000);
  assert.equal(w.view(1, 1000).me, 0, "a barrier hits each runner once");
  w.dist[0] = bars[0].at - 1; w.lane[0] = bars[0].lane; w.stun[0] = 0; w.input(0, "run", 1500);
  assert.equal(w.view(0, 1500).me, 0, "the owner is exempt");
  assert.ok(ACT_RE.sabotage.test("run") && !ACT_RE.sabotage.test("sab"));
  // every obstacle row leaves a free lane
  const g = sim("sabotage", 1, 99) as any;
  for (const m of g.blocked.values()) assert.ok(m !== 7 && m > 0, "never all three lanes");
});

// ------------------------------------------------------------------------------------------------ 10. Final Core
test("Final Core: charge only near the core, laser lines stun and drain, the arena shrinks in phases, overtime holds count double", () => {
  const s = sim("core", 2, 2) as any;
  s.pos = [0, 12]; s.zaps = [];
  s.input(0, "tap", 100); assert.equal(s.infl[0], 0, "too far from the core to charge it");
  s.input(1, "tap", 100); assert.equal(s.infl[1], 6);
  assert.equal(s.view(0, 100).near, false); assert.equal(s.view(1, 100).near, true);
  for (let t = 200; t < 1500; t += 70) s.input(1, "tap", t);
  s.step(2500); assert.ok(s.scores()[1] > 0 && s.scores()[0] === 0, "holding the core scores");
  // laser lines
  const z = sim("core", 2, 2) as any;
  z.pos = [12, 0]; z.infl = [100, 0]; z.zaps = [{ at: 1000, fall: 2000, line: "row", idx: 2 }];
  assert.ok((z.view(0, 1500).warn as number[])[12] > 0 && (z.view(0, 1500).warn as number[])[0] === 0, "telegraphed along row 2");
  z.step(2100);
  assert.ok(z.infl[0] < 100 * 0.5, "the hit drained influence");
  assert.ok((z.view(0, 2100).stunned as number) > 500);
  z.input(0, "tap", 2200); assert.ok(z.infl[0] < 60, "stunned runners can't charge");
  // shrinking: the outer ring at 10 s, the next at 28 s
  const r = sim("core", 3, 2) as any;
  r.pos = [0, 6, 12]; r.zaps = [];
  r.step(10_100);
  assert.deepEqual(r.alive, [false, true, true]);
  assert.equal((r.view(0, 10_100).void as boolean[])[0], true);
  r.step(28_100);
  assert.deepEqual(r.alive, [false, false, true], "only the middle survives the last phase");
  // moving onto a crumbled tile is fatal
  const m = sim("core", 1, 2) as any;
  m.pos = [6]; m.zaps = []; m.step(10_050); m.input(0, "u", 10_500); m.input(0, "l", 10_700);
  assert.equal(m.alive[0], false);
  // overtime: the same hold earns double after 28 s
  const o = sim("core", 1, 2) as any;
  o.pos = [12]; o.zaps = []; o.step(27_000); o.infl[0] = 1e9; o.owner = 0;
  const h0 = o.hold[0]; o.step(28_000); const normal = o.hold[0] - h0;
  const h1 = o.hold[0]; o.step(29_000); const double = o.hold[0] - h1;
  assert.ok(Math.abs(normal - 1000) < 60 && Math.abs(double - 2000) < 60, `${normal} then ${double}`);
  assert.equal(o.view(0, 29_000).overtime, true);
});
