// The Pixel Sports World: four fictional leagues, the match simulator, the sportsbook maths (lines, prices,
// settlement), the live league scheduler, the big screen's broadcast and feed, and the arena PA announcer's clips.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { LEAGUES, POSITIONS, SPORTS, playerById, teamById, type Sport } from "../shared/sports.ts";
import { RULES, clockText, cloneSim, newSim, simulateToEnd, statOf, stepSim, type SimEvent } from "../shared/sportsSim.ts";
import { SB, buildMarkets, comboOdds, estimate, halfLine, legWon, makeLines, payoutFor, price, propList } from "../shared/sportsbook.ts";
import { SportsLeague } from "../shared/sportsLeague.ts";
import { mulberry32 } from "../shared/arcade.ts";
import { SportsFeed, callFor } from "./sportsFeed.ts";
import { drawBroadcast, newAnim, stepAnim } from "./sportsBroadcast.ts";
import { CLIP_FILES, LINE_PRIORITY, PA, PHRASING, SHOW_CUES, chooseDelivery, fillImpulse, pickVoice, type AnnounceLine } from "../lib/announcer.ts";
import { SFX_NAMES } from "../lib/sfx.ts";

const COFFEE = /coffee|bean|latte|mocha|espresso|brew|roast|cappuccino|barista|cafe|café|frapp|macchiato|americano|decaf|arabica|crema/i;

test("leagues: four sports, six original clubs each, full rosters, unique fictional players, no coffee names", () => {
  const names = new Set<string>(), ids = new Set<string>();
  for (const sport of SPORTS) {
    const L = LEAGUES[sport];
    assert.equal(L.teams.length, 6, sport);
    for (const t of L.teams) {
      assert.doesNotMatch(`${t.city} ${t.name}`, COFFEE, `${t.city} ${t.name}`);
      assert.equal(t.short.length, 3);
      assert.match(t.kit, /^#[0-9a-f]{6}$/i);
      assert.equal(t.roster.length, POSITIONS[sport].length, `${t.id}: a full ${sport} roster`);
      assert.equal(t.roster.filter((p) => p.star).length, 1, `${t.id}: one marquee star`);
      assert.equal(new Set(t.roster.map((p) => p.num)).size, t.roster.length, `${t.id}: unique shirt numbers`);
      for (const p of t.roster) {
        assert.doesNotMatch(p.name, COFFEE, p.name);
        assert.match(p.name, /^[A-Z][a-z]+ [A-Z][A-Za-z-]+$/, p.name);
        assert.ok(p.rating >= 60 && p.rating <= 97);
        assert.ok(!names.has(p.name), `duplicate player ${p.name}`);
        names.add(p.name); ids.add(p.id);
        assert.equal(playerById(p.id)?.team.id, t.id);
      }
    }
  }
  assert.equal(new Set(SPORTS.flatMap((s) => LEAGUES[s].teams.map((t) => t.id))).size, 24, "club ids are unique");
  assert.ok(names.size > 200, `${names.size} players`);
  // rosters are deterministic (the server and every browser agree)
  assert.equal(LEAGUES.basketball.teams[0].roster[0].name, LEAGUES.basketball.teams[0].roster[0].name);
  assert.ok(teamById("met") && teamById("red") && teamById("gcm") && teamById("nfb"));
});

function play(sport: Sport, seed: number, h = 0, a = 1) {
  const rng = mulberry32(seed), T = LEAGUES[sport].teams;
  const s = newSim(sport, T[h], T[a], rng);
  const events: SimEvent[] = [];
  let guard = 0;
  while (!s.ended && guard++ < 3000) events.push(...stepSim(s, rng));
  return { s, events };
}

test("simulator: every sport plays to a final with believable scores, sport-specific plays, and box scores that add up", () => {
  const range: Record<Sport, [number, number]> = { basketball: [60, 160], soccer: [0, 9], football: [0, 75], hockey: [0, 12] };
  for (const sport of SPORTS) {
    const kinds = new Set<string>();
    let draws = 0, total = 0;
    for (let g = 0; g < 60; g++) {
      const { s, events } = play(sport, 100 + g, g % 6, (g % 6 + 1 + (g % 5)) % 6); // every pairing, home and away
      assert.ok(s.ended, `${sport} #${g} finished`);
      for (const e of events) kinds.add(e.kind);
      for (const x of s.score) assert.ok(x >= range[sport][0] && x <= range[sport][1], `${sport} score ${x}`);
      total += s.score[0] + s.score[1];
      if (s.score[0] === s.score[1]) draws++;
      assert.equal(events.at(-1)!.kind, "final");
      for (let i = 1; i < events.length; i++) assert.ok(events[i].at >= events[i - 1].at && events[i].seq > events[i - 1].seq, "events in order");
      const roster = [...s.teams[0].roster, ...s.teams[1].roster];
      const sum = (team: 0 | 1, k: "pts" | "goals") => s.teams[team].roster.reduce((n, p) => n + statOf(s, p.id, k), 0);
      if (sport === "basketball") for (const t of [0, 1] as const) assert.equal(sum(t, "pts"), s.score[t], "player points add up to the team score");
      if (sport === "soccer") for (const t of [0, 1] as const) assert.equal(sum(t, "goals"), s.score[t], "every goal has a scorer");
      if (sport === "hockey") for (const t of [0, 1] as const) assert.equal(sum(t, "goals") + (s.shootout && s.score[t] > s.score[1 - t] ? 1 : 0), s.score[t]);
      if (sport === "football") for (const t of [0, 1] as const) { const gap = s.score[t] - sum(t, "pts"); assert.ok(gap >= 0 && gap % 2 === 0, "only safeties score without a player"); }
      assert.ok(roster.every((p) => Object.values(s.stats[p.id] ?? {}).every((v) => Number.isFinite(v))));
    }
    if (sport === "soccer") assert.ok(draws > 0, "soccer can end level"); else assert.equal(draws, 0, `${sport} always has a winner`);
    const want: Record<Sport, string[]> = {
      basketball: ["score3", "dunk", "score2", "half", "final"], soccer: ["goal", "save", "yellow", "half", "kickoff"],
      football: ["td", "fg", "punt", "pass", "run", "half"], hockey: ["goal", "save", "penalty", "period"],
    };
    for (const k of want[sport]) assert.ok(kinds.has(k), `${sport}: ${k}`);
    assert.ok(total > 0);
  }
});

test("simulator: the clock reads like a broadcast, and a stronger club wins more often", () => {
  const T = LEAGUES.basketball.teams, rng = mulberry32(3);
  const s = newSim("basketball", T[0], T[1], rng);
  assert.equal(clockText(s), "Q1 12:00");
  s.period = 3; s.pclock = 470;
  assert.equal(clockText(s), "Q3 4:10");
  assert.equal(clockText(s, 10), "Q3 4:20", "the broadcast lags the simulation a little so the clock ticks smoothly");
  const sc = newSim("soccer", LEAGUES.soccer.teams[0], LEAGUES.soccer.teams[1], rng);
  sc.pclock = 66 * 60; sc.period = 1; assert.match(clockText(sc), /^45\+\d+'$/);
  sc.period = 2; sc.pclock = 21 * 60; assert.equal(clockText(sc), "67'");
  assert.equal(RULES.hockey.periods, 3);
  // Metro Knights (88/82) at home to Desert Springs Vipers (79/80) win well over half the time
  let wins = 0;
  for (let g = 0; g < 200; g++) { const { s: f } = play("basketball", 900 + g, 0, 4); if (f.score[0] > f.score[1]) wins++; }
  assert.ok(wins > 120, `${wins}/200`);
  // cloning gives an independent future
  const a = newSim("hockey", LEAGUES.hockey.teams[0], LEAGUES.hockey.teams[1], rng);
  for (let i = 0; i < 20; i++) stepSim(a, rng);
  const b = cloneSim(a);
  simulateToEnd(b, rng);
  assert.equal(a.ended, false, "playing a clone out doesn't touch the real match");
});

test("sportsbook maths: half-point lines, margins, suspended long shots, settlement for every market type", () => {
  assert.equal(halfLine([3, 4, 5, 6, 7]), 5.5);
  assert.equal(halfLine([0, 0, 0]), 0.5);
  assert.equal(price(0.5), Math.floor((1 / (0.5 * (1 + SB.MARGIN))) * 100) / 100);
  assert.ok(price(0.25) > price(0.5) && price(0.5) > price(0.75), "less likely pays more");
  assert.equal(price(0.001), 0, "a near-impossible selection is suspended");
  assert.equal(price(0.999), 0, "and so is a near-certainty");
  assert.ok(price(SB.P_MIN) <= SB.MAX_ODDS && price(SB.P_MAX) >= SB.MIN_ODDS);
  assert.equal(comboOdds([2, 3]), 6);
  assert.equal(comboOdds([10, 10, 10]), SB.MAX_PARLAY_ODDS, "parlays are capped");
  assert.equal(payoutFor(25, 2.37), 59, "payouts round down to whole beans");
  assert.equal(comboOdds([1.14]), 1.14, "a single's locked odds are exactly the price shown (no floating-point slip)");
  assert.equal(payoutFor(100, 1.15), 115);
  assert.equal(comboOdds([1.1, 1.3]), 1.43);
  const f = { score: [3, 1] as [number, number], stats: { p1: { goals: 2 }, p2: { pts: 25 } } };
  assert.equal(legWon({ kind: "ml", sel: "home" }, f), true);
  assert.equal(legWon({ kind: "ml", sel: "draw" }, f), false);
  assert.equal(legWon({ kind: "spread", sel: "home", line: -1.5 }, f), true);
  assert.equal(legWon({ kind: "spread", sel: "away", line: -1.5 }, f), false);
  assert.equal(legWon({ kind: "spread", sel: "home", line: -2.5 }, f), false);
  assert.equal(legWon({ kind: "spread", sel: "away", line: -2.5 }, f), true);
  assert.equal(legWon({ kind: "total", sel: "over", line: 3.5 }, f), true);
  assert.equal(legWon({ kind: "total", sel: "under", line: 3.5 }, f), false);
  assert.equal(legWon({ kind: "anytime", sel: "yes", player: "p1", stat: "goals" }, f), true);
  assert.equal(legWon({ kind: "anytime", sel: "yes", player: "nobody", stat: "goals" }, f), false);
  assert.equal(legWon({ kind: "ou", sel: "over", player: "p2", stat: "pts", line: 24.5 }, f), true);
  assert.equal(legWon({ kind: "ou", sel: "under", player: "p2", stat: "pts", line: 24.5 }, f), false);
});

test("sportsbook maths: Monte Carlo prices favour the stronger side and every market is well-formed", () => {
  const T = LEAGUES.basketball.teams, rng = mulberry32(8);
  const s = newSim("basketball", T[0], T[4], rng);
  const props = propList("basketball", T[0], T[4]);
  assert.ok(props.length >= 8, "player points, rebounds and assists for both sides");
  const e = estimate(s, rng, 300, props);
  const lines = makeLines(e, props);
  assert.ok(lines.spread < 0, `the favourite at home gives points (${lines.spread})`);
  assert.equal(Math.abs(lines.total % 1), 0.5);
  const markets = buildMarkets("basketball", T[0], T[4], lines, e, props);
  const ml = markets.find((m) => m.id === "ml")!;
  assert.ok(ml.sels[0].odds < ml.sels[1].odds, "home is the favourite");
  const implied = 1 / ml.sels[0].odds + 1 / ml.sels[1].odds;
  assert.ok(implied > 1.02 && implied < 1.15, `margin ${implied}`);
  const spread = markets.find((m) => m.id === "spread")!;
  assert.ok(Math.abs(1 / spread.sels[0].odds - 1 / spread.sels[1].odds) < 0.3, "the spread roughly evens it up");
  for (const m of markets) {
    assert.ok(m.sels.length >= 1 && m.label.length > 0);
    if (m.kind === "ou") { assert.ok(m.player && m.stat && m.line! % 1 !== 0); assert.ok(playerById(m.player)); }
  }
  // soccer: a three-way result market and anytime goalscorers
  const S = LEAGUES.soccer.teams, ss = newSim("soccer", S[0], S[1], rng), sp = propList("soccer", S[0], S[1]);
  const se = estimate(ss, rng, 200, sp);
  const sm = buildMarkets("soccer", S[0], S[1], makeLines(se, sp), se, sp);
  assert.equal(sm.find((m) => m.id === "ml")!.sels.length, 3);
  assert.ok(sm.filter((m) => m.kind === "anytime").length >= 6);
});

test("live league: four channels on air, the next match kicks off after the break, finals update the table and form", () => {
  const now = { t: 1_000_000 };
  const L = new SportsLeague({ now: () => now.t, rng: mulberry32(5), matchMs: 30_000, breakMs: 5_000, markets: true, mcRuns: 40 });
  for (const sp of SPORTS) {
    assert.equal(L.slots[sp].live.status, "live", `${sp} is on air`);
    assert.ok(L.slots[sp].next.kickoffAt > now.t);
    assert.ok(L.slots[sp].next.markets.length > 0, "pre-match markets are priced");
  }
  const finals: string[] = [];
  L.onFinal = (m) => finals.push(m.sport);
  const firstIds = Object.fromEntries(SPORTS.map((sp) => [sp, L.slots[sp].live.id]));
  const before = Object.values(L.standings).reduce((n, r) => n + r.w + r.l + r.d, 0);
  for (let i = 0; i < 80; i++) { now.t += 1000; L.tick(); }
  for (const sp of SPORTS) assert.notEqual(L.slots[sp].live.id, firstIds[sp], `${sp}: a new match is on`);
  assert.ok(finals.length >= 4);
  assert.ok(Object.values(L.standings).reduce((n, r) => n + r.w + r.l + r.d, 0) > before, "results go in the table");
  const v = L.view(L.slots.football.live, now.t, true);
  assert.ok(v.clock.length > 0 && v.ticker.length <= 6);
  if (v.status === "live") assert.ok(v.field && v.field.yard >= 0 && v.field.yard <= 100 && v.field.down >= 1 && v.field.down <= 4);
  const old = L.find(firstIds.soccer)!;
  assert.equal(old.status, "final", "finished matches can still be found (for settlement)");
  assert.equal(L.isOpen(old, now.t), false);
  const scr = L.screen("hockey", now.t);
  assert.equal(scr.channel, "hockey");
  assert.equal(scr.match.markets, undefined, "the big screen never carries prices");
});

test("big screen feed: calls the headline moments of the channel that's on (not the history you tuned into)", () => {
  assert.equal(callFor("basketball", "score3", "x FROM DOWNTOWN!"), "FROM DOWNTOWN!");
  assert.equal(callFor("hockey", "goal", "HE SCORES! x"), "HE SCORES!");
  assert.equal(callFor("soccer", "goal", "GOAL! x"), "GOAL!");
  assert.equal(callFor("soccer", "goal", "HAT TRICK! x again"), "HAT TRICK!");
  assert.equal(callFor("football", "td", "TOUCHDOWN! x"), "TOUCHDOWN!");
  assert.equal(callFor("football", "final", ""), "THAT'S GAME!");
  assert.equal(callFor("basketball", "final", ""), "FINAL BUZZER!");
  assert.equal(callFor("basketball", "steal", ""), null);
  const feed = new SportsFeed(), heard: AnnounceLine[] = [];
  feed.onCall((l) => heard.push(l));
  const base = { channel: "soccer" as Sport, next: { home: "red", away: "nsu", kickoffAt: 0 }, now: 0 };
  const match = (ticker: { seq: number; text: string; big: boolean; team: 0 | 1; kind: string }[]) => ({
    id: "m1", sport: "soccer" as Sport, home: "red", away: "nsu", status: "live" as const, kickoffAt: 0, clock: "12'", score: [1, 0] as [number, number],
    progress: 0.1, open: true, poss: 0 as const, field: null, pp: null, shots: [1, 0] as [number, number], ticker, last: null,
  });
  feed.push({ ...base, match: match([{ seq: 3, text: "GOAL! old", big: true, team: 0, kind: "goal" }]) });
  assert.deepEqual(heard, [], "tuning in doesn't replay old goals");
  feed.push({ ...base, match: match([{ seq: 3, text: "GOAL! old", big: true, team: 0, kind: "goal" }, { seq: 9, text: "GOAL! new", big: true, team: 1, kind: "goal" }]) });
  assert.deepEqual(heard, ["GOAL!"]);
  feed.push({ ...base, match: match([{ seq: 9, text: "GOAL! new", big: true, team: 1, kind: "goal" }]) });
  assert.equal(heard.length, 1, "each moment is called once");
  assert.equal(feed.online, true);
  assert.equal(feed.channel, "soccer");
  assert.equal(feed.nextChannel("hockey"), "basketball", "the channel button cycles");
});

test("big screen broadcast: all four sports animate and draw for minutes without errors, the ball stays in play", () => {
  const calls = { fill: 0, text: 0 };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k) => (k in t ? t[k as string] : k === "measureText" ? (s: string) => ({ width: s.length * 5 }) : (k === "fillRect" ? () => { calls.fill++; } : k === "fillText" ? () => { calls.text++; } : () => {})),
    set: (t, k, v) => { t[k as string] = v; return true; },
  }) as unknown as Parameters<typeof drawBroadcast>[0];
  const now = { t: 5_000_000 };
  const L = new SportsLeague({ now: () => now.t, rng: mulberry32(12), matchMs: 40_000, breakMs: 4_000 });
  for (const sp of SPORTS) {
    const anim = newAnim();
    for (let f = 0; f < 12 * 60; f++) { // a minute of screen time at 12 frames a second
      if (f % 12 === 0) { now.t += 1000; L.tick(); }
      const s = L.screen(sp, now.t);
      stepAnim(anim, s);
      drawBroadcast(ctx, s, anim, 240, 78);
      assert.ok(anim.ball.x > -0.2 && anim.ball.x < 1.2 && anim.ball.y > -0.6 && anim.ball.y < 1.4, `${sp}: ball ${anim.ball.x},${anim.ball.y}`);
      for (const d of anim.dots) assert.ok(d.x >= 0 && d.x <= 1 && d.y >= 0 && d.y <= 1, `${sp}: players on the field`);
    }
    assert.equal(anim.sport, sp);
    assert.ok(anim.dots.length >= 10, `${sp}: two teams on screen`);
  }
  assert.ok(calls.fill > 1000 && calls.text > 100);
});

test("arena PA announcer: every line has a real recorded clip on disk, a show cue, and a clean fallback ladder", () => {
  const dir = new URL("../../public/audio/announcer/", import.meta.url);
  const lines = Object.keys(LINE_PRIORITY) as AnnounceLine[];
  assert.ok(lines.length >= 40);
  for (const line of lines) {
    const file = CLIP_FILES[line];
    assert.ok(file && /\.(mp3|wav)$/.test(file), line);
    const p = new URL(file, dir);
    assert.ok(existsSync(p), `${line}: ${file} exists`);
    assert.ok(statSync(p).size > 4000, `${line}: ${file} is a real clip`);
    assert.ok(PHRASING[line]?.length && SHOW_CUES[line], `${line}: a spoken fallback and a show cue`);
    for (const c of [...SHOW_CUES[line].pre, ...SHOW_CUES[line].hit]) assert.ok(SFX_NAMES.includes(c), `${line}: ${c}`);
  }
  for (const k of ["GOAL!", "FROM DOWNTOWN!", "TOUCHDOWN!", "HE SCORES!", "HALFTIME!", "THAT'S GAME!", "PARLAY WINNER!"] as AnnounceLine[]) assert.ok(lines.includes(k), k);
  assert.ok(SHOW_CUES["TOUCHDOWN!"].hit.includes("arenaHorn") && SHOW_CUES["GOAL!"].hit.includes("crowdRoar"), "big scores get the horn and the crowd");
  assert.ok(SHOW_CUES["HALFTIME!"].pre.includes("organHit"));
  // the fallback ladder: PA chain, then direct playback, then a deep browser voice, then stingers only
  assert.equal(chooseDelivery({ voiceOn: true, webAudio: true, clip: "ready", speech: true }), "pa");
  assert.equal(chooseDelivery({ voiceOn: true, webAudio: false, clip: "ready", speech: true }), "element", "no Web Audio: play the clip directly");
  assert.equal(chooseDelivery({ voiceOn: true, webAudio: true, clip: "undecodable", speech: true }), "element");
  assert.equal(chooseDelivery({ voiceOn: true, webAudio: true, clip: "missing", speech: true }), "speech", "a missing clip falls back to the voice");
  assert.equal(chooseDelivery({ voiceOn: true, webAudio: true, clip: "missing", speech: false }), "stingers");
  assert.equal(chooseDelivery({ voiceOn: false, webAudio: true, clip: "ready", speech: true }), "stingers", "Voice off: effects only");
  // the PA itself: low end boosted, slapback and reverb present, the impulse decays
  assert.ok(PA.lowShelfDb > 0 && PA.slapMs >= 80 && PA.slapMs <= 200 && PA.reverbWet > 0 && PA.slapFeedback < 0.6);
  const ir = [new Float32Array(48000), new Float32Array(48000)];
  fillImpulse(ir, 24000, 2, mulberry32(1));
  const energy = (a: Float32Array, from: number, to: number) => { let e = 0; for (let i = from; i < to; i++) e += a[i] * a[i]; return e; };
  assert.equal(ir[0][0], 0, "a short pre-delay");
  assert.ok(energy(ir[0], 1000, 6000) > energy(ir[0], 30000, 35000) * 5, "the reverb tail dies away");
  // the spoken fallback prefers a deep, natural male voice
  assert.equal(pickVoice([{ name: "Microsoft Aria Online (Natural)", lang: "en-US", localService: false }, { name: "Microsoft Christopher Online (Natural)", lang: "en-US", localService: false }])!.name, "Microsoft Christopher Online (Natural)");
  assert.equal(new Set(Object.values(CLIP_FILES)).size, lines.length, "one clip per line");
});
