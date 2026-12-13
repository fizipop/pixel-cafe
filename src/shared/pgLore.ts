// The Vault Circuit's cast and what they say. Pure text generators: given what the server reports about the tournament (callsigns, ranks, points),
// they return the lines for the cutscenes before the first round, between rounds and after the finale. All original lore; nothing here can
// contain a login name, an account id or anything about the cafe, because the only inputs are callsigns, numbers and the game catalogue.
import { PG_CHAMPION_PAYOUT, PG_ENTRY_FEE, PG_ROUNDS, PG_ROUND_POINTS, PG_TOTAL_POINTS, pgGame, type PgmView } from "./pixelgames.ts";

export type PgChar = "architect" | "vex" | "kora";
export type PgMood = "calm" | "stern" | "amused" | "glitch" | "shocked" | "wry" | "grave";
export type Beat = { who: PgChar; mood: PgMood; text: string };

export const PG_CAST: Record<PgChar, { name: string; role: string; color: string }> = {
  architect: { name: "THE ARCHITECT", role: "Overseer of the Vault Circuit", color: "#58e1ff" },
  vex: { name: "VEX-09", role: "Rogue circuit hacker", color: "#ff5a8a" },
  kora: { name: "KORA", role: "Veteran runner", color: "#ffd23f" },
};
export const PG_MOODS: readonly PgMood[] = ["calm", "stern", "amused", "glitch", "shocked", "wry", "grave"];

/** What the server tells everyone about how the standings just moved (callsigns and numbers only). */
export type PgFacts = {
  leader: string;
  leaderChanged: boolean;
  /** The runner who gained the most places this round, if anybody moved up. */
  climber: { cs: string; from: number; to: number } | null;
  faller: { cs: string; from: number; to: number } | null;
  /** Points between first and second. */
  gap: number;
  /** Who won the round, and whether they were in the bottom half of the standings before it. */
  winner: string;
  upset: boolean;
};

const fmt = (n: number) => n.toLocaleString("en-US");

/** Before Round 1: the descent and the lock-in. `n` is how many runners locked in. */
export function prologueBeats(n: number): Beat[] {
  return [
    { who: "architect", mood: "calm", text: `Welcome to the Vault Circuit. ${n} runners have locked in. Each paid ${PG_ENTRY_FEE} Beans to stand here.` },
    { who: "architect", mood: "stern", text: `Ten trials. ${PG_ROUND_POINTS} points are shared by rank every round: ${fmt(PG_TOTAL_POINTS)} in all. One runner opens the Vault and takes ${fmt(PG_CHAMPION_PAYOUT)} Beans.` },
    { who: "vex", mood: "glitch", text: "Heh. Every wall down here hums on my frequency. Nobody tells you the Circuit cheats. I'm just saying: read the tiles." },
    { who: "kora", mood: "grave", text: "I ran this circuit three seasons ago. The doors seal behind you, and the floor remembers who flinched. Stay sharp." },
    { who: "architect", mood: "amused", text: "Descend, runners. Round one begins on my mark." },
  ];
}

const TWISTS: Record<string, string> = {
  freeze: "Watch for my scans. Not every one is a verdict.",
  collapse: "The floor has a limited patience. So do I.",
  hotcore: "The core wants a host. Choose to be quick.",
  overclock: "Precision is its own multiplier. So is greed.",
  lasers: "The beams do not hate you. They simply do not care.",
  heist: "Cores are heavy. Greed is heavier.",
  mirror: "Memory is a mirror. Some reflections lie.",
  surge: "Plasma is patient. It strikes on the beat.",
  sabotage: "Every switch you flip is a favour or a trap.",
  core: "The last trial. Only the core remains, and it shrinks.",
};

/** The Architect's briefing for the round about to start. */
export function previewBeats(round: number): Beat[] {
  const g = pgGame(round);
  return [{ who: "architect", mood: round === PG_ROUNDS ? "grave" : "calm", text: `Round ${round} of ${PG_ROUNDS}: ${g.name}. ${TWISTS[g.id]}` }];
}

const LORE_FRAGMENTS = [
  "The Architect did not build the Circuit alone. Something under the city taught it to count.",
  "Every champion hears the same hum when the Vault opens. None of them speak about it afterwards.",
  "The old runners carved callsigns into the third door. Mine is still there, scratched out by someone who feared it.",
  "The Circuit pays out because the Vault cannot spend. It only collects.",
];

/** Between rounds: a reaction to how the standings moved. `round` is the round that just ended (1 to 9; round 10 goes to the finale). */
export function betweenBeats(f: PgFacts, round: number): Beat[] {
  const out: Beat[] = [];
  if (f.upset) out.push({ who: "vex", mood: "shocked", text: `${f.winner} just took round ${round} from the bottom of the board. Somebody was sandbagging. I love it.` });
  else if (f.climber && f.climber.from - f.climber.to >= 2) out.push({ who: "vex", mood: "glitch", text: `${f.climber.cs} jumped from #${f.climber.from} to #${f.climber.to}. The leaderboard just glitched, and I didn't even touch it.` });
  else if (f.leaderChanged) out.push({ who: "vex", mood: "amused", text: `New leader: ${f.leader}. The crown never stays warm for long down here.` });
  else if (f.gap <= 25) out.push({ who: "vex", mood: "wry", text: `${f.gap} points between first and second. Nobody breathe.` });
  else out.push({ who: "vex", mood: "wry", text: `${f.leader} is pulling away. ${f.gap} points is a lot of daylight.` });
  out.push({ who: "architect", mood: f.gap <= 25 ? "amused" : "stern", text: `${f.leader} leads after round ${round}. ${PG_ROUNDS - round} trials remain. The Vault is still sealed.` });
  if (round % 3 === 0) out.push({ who: "kora", mood: "grave", text: LORE_FRAGMENTS[(round / 3 - 1) % LORE_FRAGMENTS.length] });
  else if (f.faller && f.faller.to - f.faller.from >= 2) out.push({ who: "kora", mood: "wry", text: `${f.faller.cs} slid to #${f.faller.to}. One bad round isn't the end. I came back from worse.` });
  return out;
}

/** After the finale. `youWon` is true for the champion's own screen. */
export function finaleBeats(champion: string | null, youWon: boolean, points: number): Beat[] {
  if (!champion) return [
    { who: "architect", mood: "grave", text: "The runners have left the Circuit. The Vault stays sealed." },
    { who: "kora", mood: "grave", text: "Not every descent ends in a champion. The Vault will wait." },
  ];
  return [
    { who: "architect", mood: "calm", text: `The Vault opens. ${champion} is the Vault Champion with ${fmt(points)} of ${fmt(PG_TOTAL_POINTS)} points.${youWon ? ` ${fmt(PG_CHAMPION_PAYOUT)} Beans are yours.` : ""}` },
    { who: "vex", mood: "glitch", text: youWon ? "You actually did it. I'll deny I said that." : `${champion} did it. I'll deny I said that.` },
    { who: "kora", mood: "grave", text: "Three seasons ago I stood where the champion stands. The hum you hear is the Vault keeping a record." },
    { who: "architect", mood: "amused", text: "The Circuit will open again. It always does." },
  ];
}

/** The script for the phase a runner's screen is in (empty when no cutscene is playing). */
export function beatsFor(v: PgmView, facts: PgFacts | null): Beat[] {
  if (v.phase === "prologue") return prologueBeats(v.seats.length);
  if (v.phase === "intro") return previewBeats(v.round);
  if (v.phase === "result" && facts && v.round < PG_ROUNDS) return betweenBeats(facts, v.round);
  if (v.phase === "result") return [{ who: "architect", mood: "grave", text: "The tenth trial is done. Let the Vault count its points." }];
  if (v.phase === "final") return finaleBeats(v.champion?.cs ?? null, !!v.champion?.you, v.champion ? Math.max(0, ...v.seats.map((s) => s.pts)) : 0);
  return [];
}
