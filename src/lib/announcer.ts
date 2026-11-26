import type { SfxName } from "./sfx";
// The arena PA announcer: one deep, booming voice for the whole arcade and the sports lounge.
//
// Delivery, best first (each line falls back on its own, so one bad file never silences the rest):
//   1. "pa"      a real recorded clip (public/audio/announcer/*.mp3, a deep male arena voice) played through a Web Audio
//                arena PA chain: a warm low-end boost, a little presence, a PA compressor, a stadium slapback echo and a
//                big-room reverb, so it rings out like an NBA public-address announcer
//   2. "element" the same clip played directly (an <audio> element, slightly slowed for depth) if Web Audio routing
//                isn't available or the clip can't be decoded
//   3. "speech"  the browser's own voice, the deepest natural English voice it has, pitched down, if a clip is missing
//   4. "stingers" no voice at all: the arena horn / organ / crowd show effects still play and the game carries on
// Around every line the shared Sfx engine plays show effects: an organ stab or a drumroll before, a deep brass arena
// horn and a crowd roar when it lands. Those follow the SFX switch; the voice follows the Voice switch.
// Rules: lines only come from real game events; one at a time by priority (a jackpot or a K.O. cuts off a minor
// "WINNER!", a minor line never interrupts a major one) and each line has a cooldown; the global mute silences voice
// and effects; stop() cuts everything (a window closing, a reset), dispose() releases the audio graph. Audio never
// blocks gameplay: every load and play is asynchronous and every failure is swallowed.

export type AnnounceLine =
  | "WINNER!" | "BIG WIN!" | "JACKPOT!" | "BETTER LUCK NEXT TIME!" | "SO CLOSE!" | "TRY AGAIN!"
  | "ROUND ONE! FIGHT!" | "ROUND TWO! FIGHT!" | "FINAL ROUND! FIGHT!" | "K.O.!" | "PERFECT!" | "YOU WIN!" | "YOU LOSE!"
  | "THREE, TWO, ONE! GO!" | "FINAL LAP!" | "NEW RECORD!" | "FIRST PLACE!"
  | "GET READY!" | "FULL COMBO!" | "INCREDIBLE!"
  | "HUFF AND PUFF BONUS!" | "BONUS!" | "LOTTERY WINNER!" | "PLACE YOUR BETS!"
  // the sports lounge
  | "GOAL!" | "FROM DOWNTOWN!" | "SLAM DUNK!" | "TOUCHDOWN!" | "FIELD GOAL!" | "INTERCEPTION!" | "HE SCORES!" | "POWER PLAY!"
  | "WHAT A SAVE!" | "HAT TRICK!" | "HALFTIME!" | "OVERTIME!" | "THAT'S GAME!" | "FINAL BUZZER!" | "KICKOFF!"
  | "PARLAY WINNER!" | "BIG PAYOUT!";

/** 1 = minor (small wins, gentle commiseration, routine plays), 2 = notable, 3 = major (jackpots, K.O.s, records, payouts). */
export const LINE_PRIORITY: Record<AnnounceLine, 1 | 2 | 3> = {
  "WINNER!": 1, "BETTER LUCK NEXT TIME!": 1, "TRY AGAIN!": 1, "SO CLOSE!": 2, "PLACE YOUR BETS!": 1,
  "BIG WIN!": 2, "JACKPOT!": 3, "LOTTERY WINNER!": 3,
  "ROUND ONE! FIGHT!": 2, "ROUND TWO! FIGHT!": 2, "FINAL ROUND! FIGHT!": 2, "K.O.!": 3, "PERFECT!": 3, "YOU WIN!": 3, "YOU LOSE!": 2,
  "THREE, TWO, ONE! GO!": 2, "FINAL LAP!": 2, "NEW RECORD!": 3, "FIRST PLACE!": 3,
  "GET READY!": 2, "FULL COMBO!": 3, "INCREDIBLE!": 3,
  "HUFF AND PUFF BONUS!": 3, "BONUS!": 3,
  "GOAL!": 2, "FROM DOWNTOWN!": 1, "SLAM DUNK!": 1, "TOUCHDOWN!": 2, "FIELD GOAL!": 1, "INTERCEPTION!": 2, "HE SCORES!": 2,
  "POWER PLAY!": 1, "WHAT A SAVE!": 1, "HAT TRICK!": 3, "HALFTIME!": 1, "OVERTIME!": 2, "THAT'S GAME!": 2, "FINAL BUZZER!": 2, "KICKOFF!": 1,
  "PARLAY WINNER!": 3, "BIG PAYOUT!": 3,
};

/** What the rest of the cafe can hear about a line (the arcade crowd reacts to wins and losses). */
export type LineMood = "jackpot" | "big" | "win" | "lose" | "neutral";
export function moodOf(line: AnnounceLine): LineMood {
  switch (line) {
    case "JACKPOT!": case "LOTTERY WINNER!": case "HUFF AND PUFF BONUS!": case "BONUS!": case "NEW RECORD!": case "PERFECT!":
    case "PARLAY WINNER!": case "BIG PAYOUT!": case "HAT TRICK!": return "jackpot";
    case "BIG WIN!": case "FIRST PLACE!": case "FULL COMBO!": case "INCREDIBLE!": case "GOAL!": case "TOUCHDOWN!": case "HE SCORES!": return "big";
    case "WINNER!": case "YOU WIN!": case "FROM DOWNTOWN!": case "SLAM DUNK!": case "FIELD GOAL!": return "win";
    case "BETTER LUCK NEXT TIME!": case "SO CLOSE!": case "TRY AGAIN!": case "YOU LOSE!": return "lose";
    default: return "neutral";
  }
}

const COOLDOWN_MS: Partial<Record<AnnounceLine, number>> = {
  "WINNER!": 5000, "BETTER LUCK NEXT TIME!": 9000, "TRY AGAIN!": 9000, "SO CLOSE!": 6000, "PLACE YOUR BETS!": 20000,
  // routine plays on the big screen would otherwise come every few seconds
  "FROM DOWNTOWN!": 9000, "SLAM DUNK!": 9000, "FIELD GOAL!": 6000, "WHAT A SAVE!": 8000, "POWER PLAY!": 8000, "KICKOFF!": 15000,
};
const DEFAULT_COOLDOWN = 1500;

/** Pure gatekeeping (no browser APIs), so it is unit-tested: may this line start now, given what is playing? */
export class AnnounceQueue {
  private speaking: { line: AnnounceLine; until: number } | null = null;
  private last = new Map<AnnounceLine, number>();

  /** Returns "start" (begin it), "interrupt" (cancel the current line, then begin) or "drop". */
  decide(line: AnnounceLine, now: number): "start" | "interrupt" | "drop" {
    const prio = LINE_PRIORITY[line];
    if (now - (this.last.get(line) ?? -Infinity) < (COOLDOWN_MS[line] ?? DEFAULT_COOLDOWN)) return "drop";
    const cur = this.speaking && this.speaking.until > now ? this.speaking : null;
    if (!cur) return "start";
    return prio > LINE_PRIORITY[cur.line] ? "interrupt" : "drop";
  }

  /** Record that `line` started and roughly how long it will take to say. */
  started(line: AnnounceLine, now: number, ms: number) {
    this.speaking = { line, until: now + ms };
    this.last.set(line, now);
  }

  /** The line finished (or was cut): the next one may start. Ignored if a newer line has taken over. */
  finished(line?: AnnounceLine) { if (!line || this.speaking?.line === line) this.speaking = null; }
}

// ------------------------------------------------------------------ the recorded clips

/** Where the clips live (served by Next from public/). */
export const CLIP_DIR = "/audio/announcer/";
/** One recorded clip per line (file names exactly as they are on disk: some carry capitals). */
export const CLIP_FILES: Record<AnnounceLine, string> = {
  "WINNER!": "wINNER.mp3", "BIG WIN!": "Big-win.mp3", "JACKPOT!": "Jackpot.mp3", "BETTER LUCK NEXT TIME!": "better-luck.mp3",
  "SO CLOSE!": "So-close.mp3", "TRY AGAIN!": "try-again.mp3",
  "ROUND ONE! FIGHT!": "round-one-fight.mp3", "ROUND TWO! FIGHT!": "round-two-fight.mp3", "FINAL ROUND! FIGHT!": "final-round-fight.mp3",
  "K.O.!": "ko.mp3", "PERFECT!": "perfect.mp3", "YOU WIN!": "you-win.mp3", "YOU LOSE!": "you-lose.mp3",
  "THREE, TWO, ONE! GO!": "countdown-go.mp3", "FINAL LAP!": "final-lap.mp3", "NEW RECORD!": "new-record.mp3", "FIRST PLACE!": "first-place.mp3",
  "GET READY!": "get-ready.mp3", "FULL COMBO!": "full-combo.mp3", "INCREDIBLE!": "incredible.mp3",
  "HUFF AND PUFF BONUS!": "huff-and-puff-bonus.mp3", "BONUS!": "bonus-round.mp3", "LOTTERY WINNER!": "lottery-winner.mp3", "PLACE YOUR BETS!": "place-your-bets.mp3",
  "GOAL!": "goal.mp3", "FROM DOWNTOWN!": "from-downtown.mp3", "SLAM DUNK!": "slam-dunk.mp3", "TOUCHDOWN!": "touchdown.mp3",
  "FIELD GOAL!": "field-goal.mp3", "INTERCEPTION!": "interception.mp3", "HE SCORES!": "he-scores.mp3", "POWER PLAY!": "power-play.mp3",
  "WHAT A SAVE!": "what-a-save.mp3", "HAT TRICK!": "hat-trick.mp3", "HALFTIME!": "halftime.mp3", "OVERTIME!": "overtime.mp3",
  "THAT'S GAME!": "thats-game.mp3", "FINAL BUZZER!": "final-buzzer.mp3", "KICKOFF!": "kickoff.mp3",
  "PARLAY WINNER!": "parlay-winner.mp3", "BIG PAYOUT!": "big-payout.mp3",
};
export const clipUrl = (line: AnnounceLine) => CLIP_DIR + encodeURIComponent(CLIP_FILES[line]);

/** How a clip stands: not asked for yet, on its way, decoded, missing (404 / network), or fetched but undecodable. */
export type ClipStatus = "unknown" | "loading" | "ready" | "missing" | "undecodable";
export type Delivery = "pa" | "element" | "speech" | "stingers";

/** Pick how to deliver a line (pure, so the fallback ladder is tested). */
export function chooseDelivery(o: { voiceOn: boolean; webAudio: boolean; clip: ClipStatus; speech: boolean }): Delivery {
  if (!o.voiceOn) return "stingers";
  if (o.clip === "ready" && o.webAudio) return "pa";
  if (o.clip === "ready" || o.clip === "undecodable" || o.clip === "unknown" || o.clip === "loading") return "element"; // the file is (probably) there: play it directly
  return o.speech ? "speech" : "stingers";
}

/** The arena PA chain's settings (shared by the live graph and the tests). */
export const PA = {
  highpassHz: 70, // rumble out
  lowShelfHz: 180, lowShelfDb: 7, // the warm, chesty low end of an arena announcer
  presenceHz: 2800, presenceDb: 3, // words cut through the crowd
  compThreshold: -20, compRatio: 4.5,
  slapMs: 120, slapFeedback: 0.28, slapWet: 0.32, slapLowpassHz: 2600, // the far wall answering back
  reverbSec: 2.3, reverbWet: 0.24, // the size of the arena
  playbackRate: 0.97, // a touch slower and deeper than the recording
  elementRate: 0.95, // the direct fallback can't EQ, so it is slowed a little more for depth
};

/** A stereo arena impulse response: decaying noise with a slight pre-delay (pure maths on any buffer-like object). */
export function fillImpulse(channels: Float32Array[], sampleRate: number, seconds = PA.reverbSec, rand: () => number = Math.random) {
  const pre = Math.floor(sampleRate * 0.025);
  for (const d of channels) for (let i = 0; i < d.length; i++) {
    const t = i / sampleRate;
    d[i] = i < pre ? 0 : (rand() * 2 - 1) * Math.pow(1 - Math.min(1, t / seconds), 3.2);
  }
}

// ------------------------------------------------------------------ the browser voice fallback

export type VoiceInfo = { name: string; lang: string; localService?: boolean };
const NOVELTY = /espeak|robot|compact|novelty|whisper|bad news|bells|boing|bubbles|cellos|zarvox|trinoids|albert|jester|organ|superstar|wobble|fred|ralph|junior|deranged|hysterical|pipe organ/i;
const DEEP_MALE = /christopher|steffan|guy|davis|roger|eric|andrew|brian|ryan|thomas|daniel|aaron|alex|tom|oliver|arthur|george|james|david/i;

/** How good a voice is for a deep arena announcer (higher is better; negative = avoid). Pure, so it is tested. */
export function voiceScore(v: VoiceInfo): number {
  const lang = v.lang.toLowerCase().replace("_", "-");
  if (!lang.startsWith("en")) return -100;
  let s = 0;
  if (/natural|neural/i.test(v.name)) s += 50; // e.g. Microsoft "... Online (Natural)" voices
  if (/online/i.test(v.name)) s += 25;
  if (/enhanced|premium/i.test(v.name)) s += 30; // macOS / iOS high-quality downloads
  if (/google/i.test(v.name)) s += 22; // Chrome's network voices sound far less robotic than the system defaults
  if (lang === "en-us" || lang === "en-gb") s += 10; else s += 4;
  if (DEEP_MALE.test(v.name)) s += 12; // a man's voice: the deep arena read
  if (/female|zira|aria|jenny|samantha|victoria|karen|susan|hazel|libby|sonia|michelle/i.test(v.name)) s -= 6;
  if (v.localService === false) s += 4; // network voices are usually the expressive ones
  if (NOVELTY.test(v.name)) s -= 80;
  return s;
}

/** The best announcer voice in a list (null when there is no English voice at all). */
export function pickVoice<V extends VoiceInfo>(voices: readonly V[]): V | null {
  let best: V | null = null, bs = -Infinity;
  for (const v of voices) { const sc = voiceScore(v); if (sc > bs) { bs = sc; best = v; } }
  return best && bs > -50 ? best : null;
}

/** Rough speaking time for some text at a rate. */
export const speechMs = (line: string, rate = 1.05) => (450 + line.length * 62) / rate;

/** One phrase of a spoken (fallback) line: what to say and how (pitch 0..2, rate 0.1..10, volume 0..1). */
export type Phrase = { text: string; pitch: number; rate: number; volume?: number };
const P = (text: string, pitch: number, rate: number, volume = 1): Phrase => ({ text, pitch, rate, volume });
/** The fallback voice is pitched down by this much overall, keeping each line's rising contour. */
export const SPEECH_DEPTH = 0.62;

/** How each line is performed when it has to be spoken: build-up low and quick, the payoff higher, loud and stretched. */
export const PHRASING: Record<AnnounceLine, Phrase[]> = {
  "WINNER!": [P("We have a...", 1.05, 1.15, 0.85), P("WINNER!", 1.45, 0.9)],
  "BIG WIN!": [P("Oh, look at that!", 1.15, 1.2, 0.9), P("BIG... WIN!", 1.5, 0.85)],
  "JACKPOT!": [P("Ladies and gentlemen...", 0.95, 1.1, 0.85), P("it's a...", 1.15, 1.05, 0.9), P("JACKPOT!", 1.75, 0.78)],
  "BETTER LUCK NEXT TIME!": [P("Ooh, so close!", 1.2, 1.0, 0.8), P("Better luck next time!", 0.95, 0.95, 0.8)],
  "SO CLOSE!": [P("Ooooh...", 1.3, 0.8, 0.85), P("so close!", 1.0, 0.95, 0.85)],
  "TRY AGAIN!": [P("Don't give up!", 1.15, 1.1, 0.85), P("Try again!", 1.3, 0.95, 0.85)],
  "ROUND ONE! FIGHT!": [P("Round one...", 0.85, 0.85), P("FIGHT!", 1.6, 0.9)],
  "ROUND TWO! FIGHT!": [P("Round two...", 0.85, 0.85), P("FIGHT!", 1.6, 0.9)],
  "FINAL ROUND! FIGHT!": [P("Final round...", 0.8, 0.8), P("FIGHT!", 1.7, 0.88)],
  "K.O.!": [P("K... O!", 0.7, 0.75)],
  "PERFECT!": [P("PER-FECT!", 1.55, 0.8)],
  "YOU WIN!": [P("YOU...", 1.2, 0.9), P("WIN!", 1.65, 0.85)],
  "YOU LOSE!": [P("You lose...", 0.8, 0.85, 0.85)],
  "THREE, TWO, ONE! GO!": [P("Three!", 1.0, 0.9), P("Two!", 1.15, 0.9), P("One!", 1.3, 0.9), P("GO GO GO!", 1.7, 1.2)],
  "FINAL LAP!": [P("This is it...", 1.0, 1.1, 0.9), P("FINAL LAP!", 1.5, 0.9)],
  "NEW RECORD!": [P("Unbelievable!", 1.3, 1.1), P("A NEW... RECORD!", 1.6, 0.85)],
  "FIRST PLACE!": [P("Taking the checkered flag...", 1.05, 1.15, 0.9), P("FIRST PLACE!", 1.6, 0.85)],
  "GET READY!": [P("Get ready...", 1.1, 0.95), P("to DANCE!", 1.5, 1.0)],
  "FULL COMBO!": [P("FULL...", 1.3, 0.9), P("COMBO!", 1.75, 0.85)],
  "INCREDIBLE!": [P("IN-CRED-IBLE!", 1.6, 0.85)],
  "HUFF AND PUFF BONUS!": [P("Here comes the...", 1.0, 1.15, 0.9), P("HUFF...", 1.3, 0.85), P("and PUFF...", 1.45, 0.85), P("BONUS!", 1.8, 0.8)],
  "BONUS!": [P("BONUS... ROUND!", 1.6, 0.85)],
  "LOTTERY WINNER!": [P("The numbers match!", 1.2, 1.1), P("We have a LOTTERY... WINNER!", 1.65, 0.85)],
  "PLACE YOUR BETS!": [P("Place your bets!", 1.2, 1.05, 0.85)],
  "GOAL!": [P("He shoots...", 1.0, 1.1, 0.9), P("GOOOAL!", 1.7, 0.7)],
  "FROM DOWNTOWN!": [P("From downtown...", 1.0, 1.0), P("BANG!", 1.6, 0.9)],
  "SLAM DUNK!": [P("SLAM...", 1.2, 0.9), P("DUNK!", 1.6, 0.85)],
  "TOUCHDOWN!": [P("He's going all the way...", 1.05, 1.15, 0.9), P("TOUCHDOWN!", 1.65, 0.8)],
  "FIELD GOAL!": [P("The kick is...", 1.0, 1.0, 0.9), P("GOOD!", 1.5, 0.9)],
  "INTERCEPTION!": [P("Picked off!", 1.1, 1.1), P("INTERCEPTION!", 1.55, 0.85)],
  "HE SCORES!": [P("He shoots...", 1.0, 1.1, 0.9), P("HE SCORES!", 1.6, 0.85)],
  "POWER PLAY!": [P("We have a...", 0.95, 1.1, 0.85), P("POWER PLAY!", 1.4, 0.9)],
  "WHAT A SAVE!": [P("Oh!", 1.2, 1.0), P("WHAT A SAVE!", 1.5, 0.9)],
  "HAT TRICK!": [P("That's three!", 1.2, 1.1), P("HAT... TRICK!", 1.7, 0.8)],
  "HALFTIME!": [P("That's the half...", 0.95, 1.0, 0.85), P("HALFTIME!", 1.3, 0.9, 0.9)],
  "OVERTIME!": [P("We are going to...", 1.0, 1.05), P("OVERTIME!", 1.6, 0.8)],
  "THAT'S GAME!": [P("That's...", 0.95, 0.9), P("GAME!", 1.5, 0.8)],
  "FINAL BUZZER!": [P("There's the...", 0.95, 1.0), P("FINAL BUZZER!", 1.45, 0.85)],
  "KICKOFF!": [P("Here we go!", 1.1, 1.1, 0.85), P("KICKOFF!", 1.4, 0.9, 0.9)],
  "PARLAY WINNER!": [P("Every leg comes in...", 1.05, 1.1), P("the PARLAY... HITS!", 1.7, 0.8)],
  "BIG PAYOUT!": [P("Oh, what a ticket!", 1.15, 1.1), P("BIG... PAYOUT!", 1.65, 0.8)],
};

// ------------------------------------------------------------------ show cues

/** The show effects around a line: `pre` plays first (the voice waits `leadMs` for it), `hit` lands with the payoff. */
export type ShowCue = { pre: SfxName[]; leadMs: number; hit: SfxName[] };
const hype = (pre: SfxName): ShowCue => ({ pre: [pre], leadMs: pre === "drumroll" ? 1450 : 700, hit: ["fanfareBig", "crowdRoar"] });
const score = (pre: SfxName[] = []): ShowCue => ({ pre, leadMs: pre.length ? 260 : 0, hit: ["arenaHorn", "crowdRoar"] });
export const SHOW_CUES: Record<AnnounceLine, ShowCue> = {
  "WINNER!": { pre: ["organHit"], leadMs: 420, hit: ["fanfare", "crowdCheer"] },
  "BIG WIN!": hype("riser"),
  "JACKPOT!": hype("drumroll"),
  "LOTTERY WINNER!": hype("drumroll"),
  "HUFF AND PUFF BONUS!": hype("riser"),
  "BONUS!": hype("riser"),
  "NEW RECORD!": hype("riser"),
  "FIRST PLACE!": { pre: ["paEcho"], leadMs: 350, hit: ["arenaHorn", "crowdRoar"] },
  "FULL COMBO!": hype("riser"),
  "INCREDIBLE!": { pre: ["stingerBig"], leadMs: 380, hit: ["crowdRoar"] },
  "PERFECT!": { pre: ["paEcho"], leadMs: 320, hit: ["fanfareBig", "crowdRoar"] },
  "YOU WIN!": { pre: ["stingerBig"], leadMs: 380, hit: ["fanfare", "crowdCheer"] },
  "K.O.!": { pre: ["paEcho"], leadMs: 260, hit: ["crowdGasp", "crowdRoar"] },
  "ROUND ONE! FIGHT!": { pre: ["paEcho"], leadMs: 320, hit: ["arenaHorn"] },
  "ROUND TWO! FIGHT!": { pre: ["paEcho"], leadMs: 320, hit: ["arenaHorn"] },
  "FINAL ROUND! FIGHT!": { pre: ["drumroll"], leadMs: 1450, hit: ["fanfareBig"] },
  "THREE, TWO, ONE! GO!": { pre: ["paEcho"], leadMs: 300, hit: ["crowdCheer"] },
  "FINAL LAP!": { pre: ["paEcho"], leadMs: 300, hit: ["fanfare"] },
  "GET READY!": { pre: ["paEcho"], leadMs: 300, hit: [] },
  "YOU LOSE!": { pre: ["stinger"], leadMs: 200, hit: ["crowdAww"] },
  "BETTER LUCK NEXT TIME!": { pre: [], leadMs: 0, hit: ["crowdAww"] },
  "SO CLOSE!": { pre: [], leadMs: 0, hit: ["crowdGasp"] },
  "TRY AGAIN!": { pre: ["stinger"], leadMs: 200, hit: [] },
  "PLACE YOUR BETS!": { pre: ["organHit"], leadMs: 420, hit: [] },
  "GOAL!": score(),
  "FROM DOWNTOWN!": { pre: [], leadMs: 0, hit: ["organHit", "crowdRoar"] },
  "SLAM DUNK!": { pre: [], leadMs: 0, hit: ["crowdRoar"] },
  "TOUCHDOWN!": score(),
  "FIELD GOAL!": { pre: [], leadMs: 0, hit: ["organHit", "crowdCheer"] },
  "INTERCEPTION!": { pre: ["crowdGasp"], leadMs: 200, hit: ["crowdRoar"] },
  "HE SCORES!": score(),
  "POWER PLAY!": { pre: ["organHit"], leadMs: 420, hit: [] },
  "WHAT A SAVE!": { pre: [], leadMs: 0, hit: ["crowdGasp", "crowdCheer"] },
  "HAT TRICK!": score(["organHit"]),
  "HALFTIME!": { pre: ["organHit"], leadMs: 420, hit: ["crowdCheer"] },
  "OVERTIME!": { pre: ["drumroll"], leadMs: 1450, hit: ["arenaHorn", "crowdRoar"] },
  "THAT'S GAME!": { pre: [], leadMs: 0, hit: ["arenaHorn", "crowdRoar"] },
  "FINAL BUZZER!": { pre: ["arenaHorn"], leadMs: 500, hit: ["crowdRoar"] },
  "KICKOFF!": { pre: ["organHit"], leadMs: 420, hit: ["crowdCheer"] },
  "PARLAY WINNER!": hype("drumroll"),
  "BIG PAYOUT!": hype("riser"),
};

/** Spoken fallback: when (ms after the cue starts) the payoff phrase begins, so the fanfare / crowd lands with it. */
export function hitAtMs(line: AnnounceLine): number {
  const ph = PHRASING[line], cue = SHOW_CUES[line];
  return cue.leadMs + ph.slice(0, -1).reduce((n, p) => n + speechMs(p.text, p.rate), 0);
}
/** Spoken fallback: how long the whole performance takes (keeps the next line from talking over it). */
export function performanceMs(line: AnnounceLine): number {
  const ph = PHRASING[line];
  return SHOW_CUES[line].leadMs + ph.reduce((n, p) => n + speechMs(p.text, p.rate), 0) + 250;
}
/** A recorded clip: the payoff is near the end of the clip, and the line is over when the clip (and its echo) is. */
export const clipHitMs = (line: AnnounceLine, seconds: number) => SHOW_CUES[line].leadMs + Math.max(0, seconds * 1000 * 0.62 - 80);
export const clipPerformanceMs = (line: AnnounceLine, seconds: number) => SHOW_CUES[line].leadMs + (seconds * 1000) / PA.playbackRate + 350;

// ------------------------------------------------------------------ the live announcer

type Playing = { stop: () => void };

export class Announcer {
  private q = new AnnounceQueue();
  private volume = 0.5;
  private muted = false;
  private enabled = true;
  private ready = false;
  private voice: SpeechSynthesisVoice | null = null;
  private cue: (name: SfxName) => void;
  private listeners = new Set<(line: AnnounceLine) => void>();
  private timers: number[] = [];
  // Web Audio PA
  private ctx: AudioContext | null = null;
  private bus: GainNode | null = null; // the PA input
  private master: GainNode | null = null; // voice volume
  private paNodes: AudioNode[] = [];
  private webAudioOk = false;
  private clips = new Map<AnnounceLine, { status: ClipStatus; buffer?: AudioBuffer; seconds?: number; wait?: Promise<void> }>();
  private playing: Playing | null = null;

  /** `cue` plays a show effect through the shared Sfx engine (so it follows the SFX switch, volume and mute). */
  constructor(cue: (name: SfxName) => void) {
    this.cue = cue;
  }

  private get synth(): SpeechSynthesis | null {
    return typeof window !== "undefined" && "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance === "function" ? window.speechSynthesis : null;
  }

  /** Call from a user gesture (browser autoplay rules): unlocks the audio context, builds the PA and starts loading clips. */
  start() {
    if (typeof window === "undefined") return;
    if (this.ctx) { this.ctx.resume().catch(() => {}); }
    if (this.ready) return;
    this.ready = true;
    this.buildPa();
    const s = this.synth;
    if (s) {
      const pick = () => { try { this.voice = pickVoice(s.getVoices()); } catch { this.voice = null; } };
      pick();
      try { s.addEventListener?.("voiceschanged", pick); } catch { /* old browsers: fine */ }
      try { if (!s.addEventListener) s.onvoiceschanged = pick; } catch { /* ignore */ }
    }
    // preload every clip in the background, a few at a time, so the first big moment is instant
    const lines = Object.keys(CLIP_FILES) as AnnounceLine[];
    let i = 0;
    const next = (): Promise<void> => (i < lines.length ? this.load(lines[i++]).then(next) : Promise.resolve());
    for (let k = 0; k < 4; k++) void next();
  }

  /** The arena PA graph: highpass -> warm low shelf -> presence -> compressor -> (dry + slapback echo + arena reverb). */
  private buildPa() {
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const c = new AC();
      const bus = c.createGain();
      const hp = c.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = PA.highpassHz;
      const low = c.createBiquadFilter(); low.type = "lowshelf"; low.frequency.value = PA.lowShelfHz; low.gain.value = PA.lowShelfDb;
      const pres = c.createBiquadFilter(); pres.type = "peaking"; pres.frequency.value = PA.presenceHz; pres.Q.value = 1; pres.gain.value = PA.presenceDb;
      const comp = c.createDynamicsCompressor(); comp.threshold.value = PA.compThreshold; comp.ratio.value = PA.compRatio; comp.attack.value = 0.004; comp.release.value = 0.18;
      const master = c.createGain();
      const dry = c.createGain(); dry.gain.value = 0.92;
      const slap = c.createDelay(1); slap.delayTime.value = PA.slapMs / 1000;
      const slapLp = c.createBiquadFilter(); slapLp.type = "lowpass"; slapLp.frequency.value = PA.slapLowpassHz;
      const fb = c.createGain(); fb.gain.value = PA.slapFeedback;
      const slapWet = c.createGain(); slapWet.gain.value = PA.slapWet;
      const verb = c.createConvolver();
      const ir = c.createBuffer(2, Math.floor(c.sampleRate * PA.reverbSec), c.sampleRate);
      fillImpulse([ir.getChannelData(0), ir.getChannelData(1)], c.sampleRate);
      verb.buffer = ir;
      const verbWet = c.createGain(); verbWet.gain.value = PA.reverbWet;
      bus.connect(hp); hp.connect(low); low.connect(pres); pres.connect(comp);
      comp.connect(dry); dry.connect(master);
      comp.connect(slap); slap.connect(slapLp); slapLp.connect(fb); fb.connect(slap); slapLp.connect(slapWet); slapWet.connect(master);
      comp.connect(verb); verb.connect(verbWet); verbWet.connect(master);
      master.connect(c.destination);
      // iOS / Safari unlock: play one silent sample inside the gesture
      try { const b = c.createBuffer(1, 1, c.sampleRate), s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(); } catch { /* ignore */ }
      c.resume().catch(() => {});
      this.ctx = c; this.bus = bus; this.master = master;
      this.paNodes = [bus, hp, low, pres, comp, dry, slap, slapLp, fb, slapWet, verb, verbWet, master];
      this.webAudioOk = true;
      this.applyVolume();
    } catch {
      this.webAudioOk = false; // direct playback still works
    }
  }

  private load(line: AnnounceLine): Promise<void> {
    const cur = this.clips.get(line);
    if (cur?.wait) return cur.wait;
    if (cur && cur.status !== "unknown") return Promise.resolve();
    const entry: { status: ClipStatus; buffer?: AudioBuffer; seconds?: number; wait?: Promise<void> } = { status: "loading" };
    this.clips.set(line, entry);
    entry.wait = (async () => {
      try {
        const res = await fetch(clipUrl(line));
        if (!res.ok) { entry.status = "missing"; return; }
        const bytes = await res.arrayBuffer();
        if (bytes.byteLength < 256) { entry.status = "missing"; return; } // an empty file is as good as none
        if (!this.ctx) { entry.status = "undecodable"; return; }
        try {
          const buf = await this.ctx.decodeAudioData(bytes);
          entry.buffer = buf; entry.seconds = buf.duration; entry.status = "ready";
        } catch { entry.status = "undecodable"; }
      } catch { entry.status = "missing"; }
      finally { entry.wait = undefined; }
    })();
    return entry.wait;
  }

  private applyVolume() {
    if (!this.ctx || !this.master) return;
    const level = this.muted || !this.enabled ? 0 : Math.min(1.8, this.volume * this.volume * 2);
    try { this.master.gain.setTargetAtTime(level, this.ctx.currentTime, 0.03); } catch { /* ignore */ }
  }

  setVolume(v: number) { this.volume = Math.min(1, Math.max(0, v)); this.applyVolume(); }
  setMuted(m: boolean) { this.muted = m; this.applyVolume(); if (m) this.stop(); }
  setEnabled(on: boolean) { this.enabled = on; this.applyVolume(); if (!on) this.stopVoice(); }
  get isEnabled() { return this.enabled; }
  /** The fallback voice in use (null: none picked yet, or the browser has none). */
  get voiceName() { return this.voice?.name ?? null; }
  /** How a line would be delivered right now (for the settings tooltip and debugging). */
  deliveryFor(line: AnnounceLine): Delivery {
    return chooseDelivery({ voiceOn: this.enabled, webAudio: this.webAudioOk, clip: this.clips.get(line)?.status ?? "unknown", speech: !!this.synth });
  }

  /** Hear about every line that gets announced (the scene uses it to make nearby NPCs react). */
  subscribe(fn: (line: AnnounceLine) => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }

  private later(ms: number, fn: () => void) { this.timers.push(window.setTimeout(fn, ms)); }
  private clearTimers() { for (const t of this.timers) window.clearTimeout(t); this.timers = []; }

  say(line: AnnounceLine) {
    if (typeof window === "undefined") return;
    const now = performance.now();
    const d = this.q.decide(line, now);
    if (d === "drop") return;
    for (const fn of this.listeners) { try { fn(line); } catch { /* a listener never breaks the show */ } }
    if (this.muted || this.volume <= 0) { this.q.started(line, now, performanceMs(line)); return; }
    if (d === "interrupt") this.stop();
    if (this.ctx?.state === "suspended") this.ctx.resume().catch(() => {});
    const cue = SHOW_CUES[line];
    const clip = this.clips.get(line);
    const seconds = clip?.seconds ?? 1.6;
    this.q.started(line, now, clip?.seconds ? clipPerformanceMs(line, seconds) : performanceMs(line));
    for (const c of cue.pre) this.cue(c);
    const delivery = this.deliveryFor(line);
    const hit = delivery === "speech" ? hitAtMs(line) : delivery === "stingers" ? cue.leadMs : clipHitMs(line, seconds);
    for (const c of cue.hit) this.later(hit, () => this.cue(c));
    if (delivery === "stingers") { this.later(cue.leadMs + 600, () => this.q.finished(line)); return; }
    this.later(cue.leadMs, () => {
      if (this.muted || !this.enabled) return;
      // decide again at the moment of speaking: a clip may have finished loading during the lead-in
      const now2 = this.deliveryFor(line);
      if (now2 === "pa" && this.playBuffer(line)) return;
      if (now2 === "pa" || now2 === "element") { this.playElement(line); return; }
      if (now2 === "speech") this.speak(line);
      else this.q.finished(line);
    });
  }

  /** Through the arena PA. False if Web Audio refused (the caller falls back to direct playback). */
  private playBuffer(line: AnnounceLine): boolean {
    const clip = this.clips.get(line);
    if (!this.ctx || !this.bus || !clip?.buffer) return false;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = clip.buffer;
      src.playbackRate.value = PA.playbackRate;
      const g = this.ctx.createGain(); g.gain.value = 1;
      src.connect(g); g.connect(this.bus);
      const done = () => { try { src.disconnect(); g.disconnect(); } catch { /* gone */ } if (this.playing === p) this.playing = null; this.q.finished(line); };
      src.onended = done;
      const p: Playing = { stop: () => { src.onended = null; try { src.stop(); } catch { /* not started */ } done(); } };
      this.playing = p;
      src.start();
      return true;
    } catch { return false; }
  }

  /** Direct playback: no PA effects, but the real voice (slowed a touch, pitch allowed to drop, for depth). */
  private playElement(line: AnnounceLine) {
    try {
      const el = new Audio(clipUrl(line));
      el.volume = Math.min(1, this.volume * 1.2);
      el.playbackRate = PA.elementRate;
      (el as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = false;
      const done = () => { el.onended = null; el.onerror = null; if (this.playing === p) this.playing = null; this.q.finished(line); };
      const p: Playing = { stop: () => { try { el.pause(); el.removeAttribute("src"); el.load(); } catch { /* ignore */ } done(); } };
      el.onended = done;
      el.onerror = () => { done(); const c = this.clips.get(line); if (c) c.status = "missing"; this.speak(line); }; // the file is gone after all
      this.playing = p;
      el.play().catch(() => { done(); this.speak(line); });
    } catch { this.speak(line); }
  }

  /** The last-resort voice: the deepest natural voice the browser has, pitched down, phrase by phrase. */
  private speak(line: AnnounceLine) {
    const s = this.synth;
    if (!s || this.muted || !this.enabled) { this.q.finished(line); return; }
    const phrases = PHRASING[line];
    phrases.forEach((p, i) => {
      try {
        const u = new SpeechSynthesisUtterance(p.text.replace(/K\.O\./g, "K. O."));
        u.pitch = Math.min(2, Math.max(0, p.pitch * SPEECH_DEPTH));
        u.rate = Math.min(10, Math.max(0.1, p.rate * 0.92));
        u.volume = Math.min(1, this.volume * 1.6 * (p.volume ?? 1));
        if (this.voice) u.voice = this.voice;
        if (i === phrases.length - 1) { u.onend = () => this.q.finished(line); u.onerror = () => this.q.finished(line); }
        s.speak(u); // utterances queue up, so the phrases play back to back
      } catch { /* ignore */ }
    });
  }

  private stopVoice() {
    const p = this.playing;
    this.playing = null;
    try { p?.stop(); } catch { /* ignore */ }
    try { this.synth?.cancel(); } catch { /* ignore */ }
  }

  /** Silence everything that is speaking or queued, including pending show effects (game closed, muted, reset). */
  stop() {
    this.clearTimers();
    this.stopVoice();
    this.q.finished();
  }

  /** Tear the PA down (the page is leaving). */
  dispose() {
    this.stop();
    for (const n of this.paNodes) { try { n.disconnect(); } catch { /* ignore */ } }
    this.paNodes = [];
    this.ctx?.close().catch(() => {});
    this.ctx = null; this.bus = null; this.master = null; this.webAudioOk = false;
    this.clips.clear();
    this.ready = false;
  }
}
