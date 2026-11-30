// The five Party Games engines: pure rules, driven by a seeded generator and a fake clock.
import test from "node:test";
import assert from "node:assert/strict";
import { mulberry32 } from "../shared/arcade.ts";
import { BOT_NAMES, PARTY_INFO, PARTY_KINDS, partySeatId, partySeatInfo, potFor, type EngineInit, type PartyEngine } from "../shared/party/common.ts";
import { SPELL, SPELL_WORDS, SpellingEngine, misspell, spellCorrect, spellTier, spellTimer, type SpellView } from "../shared/party/spelling.ts";
import { UNO, UnoEngine, cardName, unoDeck, unoPlayable, type UnoCard, type UnoView } from "../shared/party/uno.ts";
import {
  BRUSHES, CANVAS, PALETTE, SKETCH, SKETCH_WORDS, SketchEngine, cleanStroke, drawingFor, editDistance, guessPoints, judgeGuess, maskWord, type SketchView,
} from "../shared/party/sketch.ts";
import { TRIVIA, TRIVIA_QUESTIONS, TriviaEngine, triviaPoints, type TriviaView } from "../shared/party/trivia.ts";
import { BOMB, BOMB_CATS, BombEngine, checkPrompt, makePrompt, type BombView } from "../shared/party/bomb.ts";

const mk = (names: string[], bots: boolean[], seed = 1, now = 0): EngineInit => ({ names, bot: bots, rng: mulberry32(seed), now });
/** Run an engine's clock forward until it ends (or `limit` ms), 100ms steps. Returns the time reached. */
function run(e: PartyEngine, from: number, limit = 600_000, step = 100, each?: (t: number) => void) {
  let t = from;
  while (!e.over && t < from + limit) { t += step; e.tick(t); each?.(t); }
  return t;
}

// ----------------------------------------------------------------------------------------- common

test("party games: five tables, sensible sizes, the pot math and seat ids", () => {
  assert.deepEqual([...PARTY_KINDS].sort(), ["bomb", "sketch", "spell", "trivia", "uno"]);
  assert.equal(PARTY_INFO.uno.min, 2); assert.equal(PARTY_INFO.uno.max, 4);
  for (const k of PARTY_KINDS) {
    assert.ok(PARTY_INFO[k].min >= 2 && PARTY_INFO[k].max <= PARTY_INFO[k].seats);
    assert.ok(BOT_NAMES[k].length >= PARTY_INFO[k].max - 1, `${k} has enough bot names to fill the table`);
  }
  assert.equal(potFor(0, 4), 0, "free play has no pot");
  assert.equal(potFor(25, 4), 90, "4 x 25 minus a 10% rake");
  assert.equal(potFor(10, 2), 18);
  assert.deepEqual(partySeatInfo(partySeatId("uno", 3)), { kind: "uno", index: 2 });
  assert.equal(partySeatInfo("f2-bj0-1"), null);
  assert.equal(partySeatInfo("f4-lounge-a-1"), null);
});

// ----------------------------------------------------------------------------------------- spelling bee

test("spelling: the word list is sane and gets harder; the timer shrinks to a floor", () => {
  assert.equal(new Set(SPELL_WORDS.map((w) => w.w)).size, SPELL_WORDS.length, "no duplicate words");
  for (const w of SPELL_WORDS) assert.match(w.w, /^[a-z]+$/, w.w);
  for (const t of [1, 2, 3, 4]) assert.ok(SPELL_WORDS.filter((w) => w.tier === t).length >= 10, `tier ${t}`);
  const avg = (t: number) => { const ws = SPELL_WORDS.filter((w) => w.tier === t); return ws.reduce((s, w) => s + w.w.length, 0) / ws.length; };
  assert.ok(avg(4) > avg(1) + 3, "later words are longer");
  assert.equal(spellTier(0), 1); assert.equal(spellTier(2), 2); assert.equal(spellTier(99), 4);
  assert.equal(spellTimer(0), SPELL.startMs);
  assert.ok(spellTimer(1) < spellTimer(0));
  assert.equal(spellTimer(50), SPELL.minMs);
  assert.ok(spellCorrect("coffee", "  Coffee ") && !spellCorrect("coffee", "cofee"));
  const rng = mulberry32(2);
  for (const w of SPELL_WORDS) assert.notEqual(misspell(w.w, rng), w.w, `${w.w} gets a real misspelling`);
});

test("spelling: a misspelling or a timeout costs a heart, three hearts and you're out, last one standing wins", () => {
  const e = new SpellingEngine(mk(["A", "B"], [false, false]));
  let t = 0;
  const v0 = e.view(0, t) as SpellView;
  assert.equal(v0.hearts.join(), "3,3");
  const first = v0.turn;
  assert.equal(e.act(1 - first, { answer: "x" }, t), "It's not your turn.");
  assert.equal(e.view(1 - first, t).say, null, "only the speller is sent the word");
  assert.ok((e.view(first, t) as SpellView).say, "the speller can hear it");
  assert.equal(e.act(first, { answer: "" }, t), "Type your spelling first.");
  assert.equal(e.act(first, { answer: "definitely-wrong" }, t), null);
  assert.equal((e.view(0, t) as SpellView).hearts[first], 2);
  assert.equal((e.view(0, t) as SpellView).last?.ok, false);
  assert.equal(e.act(1 - first, { answer: "x" }, t), "Wait for the next word.", "a pause shows the answer");
  // player `first` keeps timing out; the other spells correctly each time
  let turns = 0;
  while (!e.over && turns++ < 40) {
    const v = e.view(0, t) as SpellView;
    if (v.phase === "pause") { t = v.deadline! + 1; e.tick(t); continue; }
    if (v.turn === first) { t = v.deadline! + 1; e.tick(t); }
    else { const say = (e.view(v.turn, t) as SpellView).say!; assert.equal(e.act(v.turn, { answer: say }, t), null); }
  }
  assert.ok(e.over);
  assert.deepEqual(e.winners(), [1 - first]);
  assert.equal((e.view(0, t) as SpellView).hearts[first], 0);
});

test("spelling: all-bot games always finish with a winner, with the timer shrinking as rounds pass", () => {
  for (let seed = 1; seed <= 6; seed++) {
    const e = new SpellingEngine(mk(["W", "L", "Q", "Z"], [true, true, true, true], seed));
    const timers: number[] = [];
    run(e, 0, 900_000, 100, () => { const v = e.view(0, 0) as SpellView; if (v.phase === "turn") timers.push(v.timerMs); });
    assert.ok(e.over, `seed ${seed} finished`);
    assert.ok(e.winners().length >= 1);
    assert.ok(timers[0] >= timers.at(-1)!, "timer never grows");
  }
});

test("spelling: a player who leaves is replaced by a bot and the game goes on", () => {
  const e = new SpellingEngine(mk(["A", "B"], [false, false], 3));
  e.takeOver(0, 0); e.takeOver(1, 0);
  run(e, 0, 600_000);
  assert.ok(e.over);
});

// ----------------------------------------------------------------------------------------- uno

test("uno: a standard 108-card deck, and the matching rules", () => {
  const d = unoDeck();
  assert.equal(d.length, 108);
  assert.equal(d.filter((c) => c.v === "W").length, 4);
  assert.equal(d.filter((c) => c.v === "F").length, 4);
  assert.equal(d.filter((c) => c.v === "0").length, 4);
  assert.equal(d.filter((c) => c.c === "R" && c.v === "5").length, 2);
  for (const v of ["S", "R", "D"]) assert.equal(d.filter((c) => c.v === v).length, 8, v);
  const top: UnoCard = { c: "R", v: "5" };
  assert.ok(unoPlayable({ c: "R", v: "9" }, top, "R"), "same colour");
  assert.ok(unoPlayable({ c: "B", v: "5" }, top, "R"), "same number");
  assert.ok(!unoPlayable({ c: "B", v: "9" }, top, "R"));
  assert.ok(unoPlayable({ c: "W", v: "F" }, top, "R") && unoPlayable({ c: "W", v: "W" }, top, "R"));
  assert.ok(unoPlayable({ c: "B", v: "9" }, { c: "W", v: "W" }, "B"), "after a wild the called colour counts");
  assert.equal(cardName({ c: "Y", v: "D" }), "yellow Draw 2");
});

function cards(e: UnoEngine) { // total cards in the game: hands + deck + discard must always be 108
  const v = e.view(0, 0) as UnoView;
  return v.counts.reduce((a, b) => a + b, 0) + v.deck + 1 /* top */ + (e as unknown as { discard: UnoCard[] }).discard.length - 1;
}

test("uno: deal, turn order, draw/pass, Draw 2 / Skip / Reverse / Wild effects", () => {
  const e = new UnoEngine(mk(["A", "B", "C"], [false, false, false], 7));
  const priv = e as unknown as { hands: UnoCard[][]; turn: number; discard: UnoCard[]; color: string; dir: number; deck: UnoCard[] };
  const v = e.view(0, 0) as UnoView;
  assert.deepEqual(v.counts, [7, 7, 7]);
  assert.equal(cards(e), 108);
  assert.match(v.top.v, /^\d$/, "starts on a number card");
  // set up a controlled position
  priv.turn = 0; priv.discard.push({ c: "R", v: "5" }); priv.color = "R";
  priv.hands[0] = [{ c: "R", v: "D" }, { c: "B", v: "1" }, { c: "G", v: "S" }, { c: "R", v: "R" }, { c: "W", v: "W" }, { c: "Y", v: "9" }];
  assert.equal(e.act(1, { type: "draw" }, 0), "It's not your turn.");
  assert.equal(e.act(0, { type: "play", i: 1 }, 0), "That card doesn't match.");
  // Draw 2: next player draws two and is skipped
  const before1 = priv.hands[1].length;
  assert.equal(e.act(0, { type: "play", i: 0 }, 0), null);
  assert.equal(priv.hands[1].length, before1 + 2);
  assert.equal(priv.turn, 2, "player 1 is skipped");
  // reverse with three players flips direction: from 2, reverse goes back to 1
  priv.hands[2] = [{ c: "R", v: "R" }, { c: "B", v: "3" }, { c: "Y", v: "8" }];
  assert.equal(e.act(2, { type: "play", i: 0 }, 0), null);
  assert.equal(priv.dir, -1);
  assert.equal(priv.turn, 1);
  // wild picks a colour
  priv.hands[1] = [{ c: "W", v: "W" }, { c: "G", v: "2" }, { c: "G", v: "3" }];
  assert.equal(e.act(1, { type: "play", i: 0, color: "G" }, 0), null);
  assert.equal(priv.color, "G");
  // draw then pass when the drawn card does not fit
  priv.turn = 0; priv.hands[0] = [{ c: "B", v: "1" }]; priv.deck.push({ c: "Y", v: "0" }); priv.color = "G"; priv.discard.push({ c: "G", v: "4" });
  assert.equal(e.act(0, { type: "pass" }, 0), "Draw a card first.");
  assert.equal(e.act(0, { type: "draw" }, 0), null);
  assert.equal(priv.hands[0].length, 2);
  assert.notEqual(priv.turn, 0, "a card that does not fit ends the turn");
});

test("uno: two-player reverse acts as a skip; wild draw four skips; emptying your hand wins", () => {
  const e = new UnoEngine(mk(["A", "B"], [false, false], 3));
  const priv = e as unknown as { hands: UnoCard[][]; turn: number; discard: UnoCard[]; color: string };
  priv.turn = 0; priv.discard.push({ c: "B", v: "2" }); priv.color = "B";
  priv.hands[0] = [{ c: "B", v: "R" }, { c: "W", v: "F" }, { c: "R", v: "1" }];
  assert.equal(e.act(0, { type: "play", i: 0 }, 0), null);
  assert.equal(priv.turn, 0, "reverse with two players: you go again");
  const n = priv.hands[1].length;
  assert.equal(e.act(0, { type: "play", i: 0, color: "R" }, 0), null);
  assert.equal(priv.hands[1].length, n + 4);
  assert.equal(priv.turn, 0, "the draw-four victim is skipped");
  assert.equal(e.act(0, { type: "play", i: 0 }, 0), null);
  assert.ok(e.over);
  assert.deepEqual(e.winners(), [0]);
});

test("uno: calling UNO is required (an uncalled UNO costs two cards), catching works, bots call, timers move the game on", () => {
  const e = new UnoEngine(mk(["A", "B"], [false, false], 5));
  const priv = e as unknown as { hands: UnoCard[][]; turn: number; discard: UnoCard[]; color: string };
  priv.turn = 0; priv.discard.push({ c: "G", v: "2" }); priv.color = "G";
  priv.hands[0] = [{ c: "G", v: "9" }, { c: "B", v: "3" }];
  assert.equal(e.act(0, { type: "play", i: 0 }, 1000), null); // down to one card
  const v = e.view(0, 1000) as UnoView;
  assert.equal(v.uno?.who, 0);
  assert.equal(e.act(0, { type: "uno" }, 1500), null, "calling in time is safe");
  e.tick(1000 + UNO.unoMs + 10);
  assert.equal((e.view(0, 6000) as UnoView).counts[0], 1, "no penalty after a call");
  // forgetting: it costs 2
  const f = new UnoEngine(mk(["A", "B"], [false, false], 5));
  const p2 = f as unknown as typeof priv;
  p2.turn = 0; p2.discard.push({ c: "G", v: "2" }); p2.color = "G"; p2.hands[0] = [{ c: "G", v: "9" }, { c: "B", v: "3" }];
  f.act(0, { type: "play", i: 0 }, 1000);
  f.tick(1000 + UNO.unoMs + 10);
  assert.equal((f.view(0, 6000) as UnoView).counts[0], 3, "forgot to call: 1 + 2 cards");
  // being caught by the other player
  const g = new UnoEngine(mk(["A", "B"], [false, false], 5));
  const p3 = g as unknown as typeof priv;
  p3.turn = 0; p3.discard.push({ c: "G", v: "2" }); p3.color = "G"; p3.hands[0] = [{ c: "G", v: "9" }, { c: "B", v: "3" }];
  g.act(0, { type: "play", i: 0 }, 1000);
  assert.equal(g.act(1, { type: "uno" }, 1100), null);
  assert.equal((g.view(0, 1100) as UnoView).counts[0], 3, "caught: draws two");
  assert.equal(g.act(0, { type: "uno" }, 1200), "Nobody needs to call UNO right now.");
  // turn timer: out of time = draw a card and pass
  const h = new UnoEngine(mk(["A", "B"], [false, false], 9));
  const first = (h.view(0, 0) as UnoView).turn;
  h.tick(UNO.turnMs + 1);
  const hv = h.view(0, UNO.turnMs + 1) as UnoView;
  assert.notEqual(hv.turn, first);
  assert.equal(hv.counts[first], 8);
  assert.equal(h.view(0, 0).game, "uno");
});

test("uno: bot-only games (2, 3 and 4 players) always reach a winner and never lose a card", () => {
  for (const n of [2, 3, 4]) for (let seed = 1; seed <= 5; seed++) {
    const e = new UnoEngine(mk(Array.from({ length: n }, (_, i) => `B${i}`), new Array(n).fill(true), seed));
    run(e, 0, 1_800_000);
    assert.ok(e.over, `${n}p seed ${seed} finished`);
    assert.equal(e.winners().length, 1);
    assert.equal(cards(e), 108);
    assert.equal(((e.view(0, 0) as UnoView).counts[e.winners()[0]]), 0);
  }
});

// ----------------------------------------------------------------------------------------- sketch

test("sketch: guess judging, points scale with speed, the word mask reveals letters", () => {
  assert.equal(judgeGuess("umbrella", "Umbrella"), "right");
  assert.equal(judgeGuess("umbrella", " umbrela "), "close");
  assert.equal(judgeGuess("cat", "cot"), "wrong", "short words need an exact match");
  assert.equal(judgeGuess("house", "castle"), "wrong");
  assert.equal(judgeGuess("house", ""), "wrong");
  assert.equal(editDistance("kitten", "sitting"), 3);
  assert.equal(guessPoints(1), 500); assert.equal(guessPoints(0), 100);
  assert.ok(guessPoints(0.8) > guessPoints(0.3), "faster scores more");
  assert.equal(maskWord("star", 0), "_ _ _ _");
  assert.equal(maskWord("star", 4).replace(/ /g, ""), "star");
  assert.equal(maskWord("star", 1).replace(/[ _]/g, "").length, 1);
});

test("sketch: strokes are validated (size, bounds, palette), and every bot picture fits the canvas", () => {
  assert.ok(cleanStroke({ c: 0, w: 1, e: false, p: [1, 2, 3, 4] }));
  assert.equal(cleanStroke({ c: 99, w: 1, p: [1, 2] }), null);
  assert.equal(cleanStroke({ c: 0, w: 9, p: [1, 2] }), null);
  assert.equal(cleanStroke({ c: 0, w: 1, p: [1] }), null);
  assert.equal(cleanStroke({ c: 0, w: 1, p: [1, "x"] }), null);
  assert.equal(cleanStroke({ c: 0, w: 1, p: new Array(SKETCH.maxPoints * 2 + 2).fill(1) }), null);
  assert.equal(cleanStroke("nope"), null);
  assert.deepEqual(cleanStroke({ c: 0, w: 0, p: [-50, 9999] })!.p, [0, CANVAS.h]);
  assert.ok(SKETCH_WORDS.length >= 20);
  for (const { word } of SKETCH_WORDS) {
    const strokes = drawingFor(word);
    assert.ok(strokes.length >= 2, `${word} has a picture`);
    for (const s of strokes) {
      assert.ok(s.c < PALETTE.length && s.w < BRUSHES.length);
      assert.ok(cleanStroke(s), `${word}: valid stroke`);
      for (let i = 0; i < s.p.length; i += 2) assert.ok(s.p[i] >= 0 && s.p[i] <= CANVAS.w + 40 && s.p[i + 1] >= 0 && s.p[i + 1] <= CANVAS.h + 40, `${word} stays on the canvas`);
    }
  }
});

test("sketch: a human draws, bots guess (speed-scaled points); then a bot draws and the human guesses", () => {
  const e = new SketchEngine(mk(["Ann", "Doodle", "Pixie", "Skye"], [false, true, true, true], 4));
  let t = 0;
  let sawHumanDraw = false, sawBotDraw = false, humanGuessed = false;
  let guard = 0;
  while (!e.over && guard++ < 20000) {
    const v = e.view(0, t) as SketchView;
    if (v.phase === "pick" && v.drawer === 0) { sawHumanDraw = true; assert.equal(v.choices!.length, 3); assert.equal(e.act(0, { type: "pick", i: 0 }, t), null); }
    else if (v.phase === "draw" && v.drawer === 0) {
      assert.ok(v.word && !v.word.includes("_"), "the drawer sees the real word");
      const idx = e.ops.length;
      if (idx < 5) assert.equal(e.act(0, { type: "stroke", stroke: { c: 2, w: 1, e: false, p: [10, 10, 50, 50, 90, 20] } }, t), null);
      assert.equal(e.act(0, { type: "guess", text: "anything" }, t), "The drawer can't guess.");
    } else if (v.phase === "draw") {
      sawBotDraw = true;
      assert.ok(v.word!.includes("_") || humanGuessed, "guessers see a masked word");
      if (!v.correct[0] && v.drawN > 6 && !humanGuessed) {
        const word = (e as unknown as { word: string }).word;
        assert.equal(e.act(0, { type: "guess", text: word }, t), null);
        humanGuessed = true;
        assert.ok((e.view(0, t) as SketchView).scores[0] > 0);
        assert.equal(e.act(0, { type: "guess", text: word }, t), "You already got it!");
      }
    }
    t += 100; e.tick(t);
  }
  assert.ok(e.over);
  assert.ok(sawHumanDraw && sawBotDraw && humanGuessed);
  const scores = (e.view(0, t) as SketchView).scores;
  assert.ok(scores.every((s) => s >= 0) && Math.max(...scores) > 0);
  assert.ok(e.winners().every((i) => scores[i] === Math.max(...scores)));
});

test("sketch: secrets stay secret - guessers never see the word, a close guess is private, and only the drawer can draw", () => {
  const e = new SketchEngine(mk(["Ann", "Bob", "Cy"], [false, false, false], 11));
  const d = (e.view(0, 0) as SketchView).drawer;
  const g = (d + 1) % 3;
  assert.equal(e.act(g, { type: "pick", i: 0 }, 0), "You're not picking a word.");
  assert.equal((e.view(g, 0) as SketchView).choices, null);
  assert.equal(e.act(d, { type: "pick", i: 7 }, 0), "Pick one of the three words.");
  assert.equal(e.act(d, { type: "pick", i: 1 }, 0), null);
  const word = (e as unknown as { word: string }).word;
  assert.equal((e.view(g, 0) as SketchView).word!.replace(/[ _]/g, "").length, 0, "nothing shown yet");
  assert.equal(JSON.stringify(e.view(g, 0)).includes(`"${word}"`), false, "the word is not in a guesser's view");
  assert.equal(e.act(g, { type: "stroke", stroke: { c: 0, w: 0, p: [1, 1, 2, 2] } }, 0), "Only the drawer can draw.");
  assert.equal(e.act(d, { type: "stroke", stroke: { c: 0, w: 0, p: [1, 1, 2, 2] } }, 0), null);
  assert.equal(e.act(d, { type: "stroke", stroke: { c: 55, w: 0, p: [1, 1, 2, 2] } }, 0), "Bad stroke.");
  // a close guess is only visible to its author
  const near = word.slice(0, -1);
  e.act(g, { type: "guess", text: near }, 0);
  const other = (g + 1) % 3 === d ? (g + 2) % 3 : (g + 1) % 3;
  const seen = (i: number) => (e.view(i, 0) as SketchView).feed.some((f) => f.kind === "close");
  assert.equal(seen(g), word.length >= 4);
  assert.equal(seen(other), false);
  // a wrong guess is public; a right one is announced without the word
  e.act(g, { type: "guess", text: "zzzz" }, 0);
  assert.ok((e.view(other, 0) as SketchView).feed.some((f) => f.text === "zzzz"));
  e.act(other === d ? g : other, { type: "guess", text: word }, 0);
  assert.ok((e.view(d, 0) as SketchView).feed.some((f) => f.kind === "correct" && !f.text.includes(word)));
});

// ----------------------------------------------------------------------------------------- trivia

test("trivia: every question is well formed, and every promised category is covered", () => {
  const cats = new Set(TRIVIA_QUESTIONS.map((q) => q.cat));
  assert.deepEqual([...cats].sort(), ["gaming", "general", "pop", "science", "sports"]);
  for (const c of cats) assert.ok(TRIVIA_QUESTIONS.filter((q) => q.cat === c).length >= 10, c);
  for (const q of TRIVIA_QUESTIONS) {
    const all = [q.right, ...q.wrong];
    assert.equal(new Set(all).size, 4, `${q.q}: four distinct options`);
    assert.ok(q.q.endsWith("?"));
  }
  assert.equal(new Set(TRIVIA_QUESTIONS.map((q) => q.q)).size, TRIVIA_QUESTIONS.length, "no duplicate questions");
});

test("trivia: faster correct answers score more, wrong answers score nothing, and the answer is hidden until the reveal", () => {
  assert.equal(triviaPoints(TRIVIA.answerMs), 1000);
  assert.equal(triviaPoints(0), 500);
  assert.ok(triviaPoints(9000) > triviaPoints(3000));
  const e = new TriviaEngine(mk(["A", "B"], [false, false], 5));
  const priv = e as unknown as { asks: { correct: number }[]; idx: number };
  const c = priv.asks[0].correct;
  const v0 = e.view(0, 0) as TriviaView;
  assert.equal(v0.options.length, 4);
  assert.equal(v0.reveal, null);
  assert.equal(JSON.stringify(v0).includes("correct"), false);
  assert.equal(e.act(0, { pick: 9 }, 1000), "Pick one of the four answers.");
  assert.equal(e.act(0, { pick: c }, 2000), null);           // fast and right
  assert.equal(e.act(0, { pick: c }, 2100), "You already locked in an answer.");
  assert.equal(e.act(1, { pick: (c + 1) % 4 }, 9000), null); // wrong
  const v = e.view(0, 9000) as TriviaView;
  assert.equal(v.phase, "reveal", "everyone answered: straight to the reveal");
  assert.equal(v.reveal!.correct, c);
  assert.equal(v.scores[0], triviaPoints(TRIVIA.answerMs - 2000));
  assert.equal(v.scores[1], 0);
  assert.equal(e.act(0, { pick: 0 }, 9001), "Wait for the next question.");
});

test("trivia: eight rounds then a winner; solo against bots works; ties split", () => {
  for (let seed = 1; seed <= 4; seed++) {
    const e = new TriviaEngine(mk(["Ann", "Quizzy", "Pop"], [false, true, true], seed));
    let asked = 0, lastN = 0;
    const end = run(e, 0, 400_000, 100, (t) => {
      const v = e.view(0, t) as TriviaView;
      if (v.phase === "ask" && v.n !== lastN) { lastN = v.n; asked++; }
      if (v.phase === "ask" && v.mine < 0 && t % 3000 < 100) e.act(0, { pick: 0 }, t);
    });
    assert.ok(e.over, `seed ${seed} over at ${end}`);
    assert.equal(asked, TRIVIA.questions);
    assert.ok(e.winners().length >= 1);
  }
});

// ----------------------------------------------------------------------------------------- bomb

test("bomb: every prompt kind is solvable, validated, and word prompts accept anything from the category", () => {
  const rng = mulberry32(8);
  const kinds = new Set<string>();
  for (let i = 0; i < 400; i++) {
    const p = makePrompt(rng, i % 12);
    kinds.add(p.kind);
    if (p.kind === "word") { assert.ok(BOMB_CATS[p.answer].length >= 20); assert.ok(checkPrompt(p, BOMB_CATS[p.answer][i % BOMB_CATS[p.answer].length].toUpperCase())); assert.ok(!checkPrompt(p, "zzzzz")); }
    else { assert.ok(checkPrompt(p, p.answer)); assert.ok(!checkPrompt(p, p.answer + "9")); assert.ok(!checkPrompt(p, "")); }
    if (p.kind === "math") assert.ok(Number(p.answer) >= 0);
  }
  assert.deepEqual([...kinds].sort(), ["keys", "math", "word"]);
});

test("bomb: solving passes it clockwise, a wrong answer shortens the fuse, the holder blows up, last one standing wins", () => {
  const e = new BombEngine(mk(["A", "B", "C"], [false, false, false], 2));
  const priv = e as unknown as { prompt: { kind: string; answer: string; text: string }; holder: number; fuseEnd: number };
  const v0 = e.view(0, 0) as BombView;
  assert.equal(v0.prompt!.kind, priv.prompt.kind);
  assert.equal(JSON.stringify(v0).includes(`"answer"`), false, "the answer is never sent");
  const h = priv.holder;
  assert.equal(e.act((h + 1) % 3, { answer: priv.prompt.answer }, 0), "You don't have the bomb.");
  const fuse0 = priv.fuseEnd;
  assert.equal(e.act(h, { answer: "definitely wrong" }, 100), "Wrong!");
  assert.equal(priv.fuseEnd, fuse0 - BOMB.wrongPenaltyMs);
  assert.equal(e.act(h, { answer: priv.prompt.answer }, 150), "Too fast: try again.", "a brief lock after a mistake");
  assert.equal(e.act(h, { answer: priv.prompt.answer.length ? priv.prompt.answer : "" }, 100 + BOMB.lockMs + 1), null);
  assert.equal(priv.holder, (h + 1) % 3, "passed to the next player");
  assert.equal((e.view(0, 0) as BombView).passes, 1);
  // let it burn: the holder is out, then a new bomb is lit
  const holder = priv.holder;
  let t = 1000;
  while ((e.view(0, t) as BombView).phase === "play") { t += 200; e.tick(t); }
  const bv = e.view(0, t) as BombView;
  assert.equal(bv.phase, "boom");
  assert.equal(bv.alive[holder], false);
  assert.equal(bv.boom, holder);
  assert.equal(e.act(holder, { answer: "1" }, t), "Hold on, the bomb just blew!");
  t += BOMB.boomMs + 10; e.tick(t);
  assert.equal((e.view(0, t) as BombView).phase, "play");
  assert.ok((e.view(0, t) as BombView).alive[priv.holder], "the new holder is still alive");
});

test("bomb: bot-only games always end with exactly one survivor; fuse stage rises as it burns", () => {
  for (let seed = 1; seed <= 6; seed++) {
    const n = 3 + (seed % 3);
    const e = new BombEngine(mk(Array.from({ length: n }, (_, i) => `B${i}`), new Array(n).fill(true), seed));
    const stages: number[] = [];
    run(e, 0, 1_200_000, 100, (t) => stages.push((e.view(0, t) as BombView).fuse));
    assert.ok(e.over, `seed ${seed}`);
    assert.equal(e.winners().length, 1);
    assert.ok(stages.includes(0) && stages.includes(3));
  }
});
