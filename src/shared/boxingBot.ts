// Practice sparring bots for the Boxing Club. A bot is just a source of "held buttons" for one corner, so it plays by exactly the same rules
// as a person: it walks, jabs, throws heavies, blocks and dodges through stepBout, tires, gets hurt and can be knocked out. It decides a few
// times a second (its reaction time), so the stronger bots simply react faster, read your swings and block or dodge them more often.
import { BTN, MAX_ST, MOVES, type Bout } from "./boxing.ts";

export type BotLevel = "rookie" | "pro" | "champ";
export const BOT_LEVELS: BotLevel[] = ["rookie", "pro", "champ"];
export const isBotLevel = (v: unknown): v is BotLevel => v === "rookie" || v === "pro" || v === "champ";
export const BOT_NAMES: Record<BotLevel, string> = { rookie: "Rookie Bot", pro: "Pro Sparring Bot", champ: "Champ Bot" };

type Style = { react: number; jab: number; heavy: number; block: number; dodge: number; read: number; chase: number; mash: number };
/** react = ms between decisions; jab/heavy = how often it swings when in range; block/dodge = chance to defend a swing it sees; read = chance it spots a swing at all. */
export const STYLES: Record<BotLevel, Style> = {
  rookie: { react: 420, jab: 0.35, heavy: 0.06, block: 0.18, dodge: 0.06, read: 0.35, chase: 0.7, mash: 5 },
  pro: { react: 230, jab: 0.5, heavy: 0.16, block: 0.42, dodge: 0.2, read: 0.7, chase: 0.9, mash: 7 },
  champ: { react: 110, jab: 0.55, heavy: 0.26, block: 0.5, dodge: 0.34, read: 0.95, chase: 1, mash: 10 },
};

export type Brain = { level: BotLevel; seed: number; until: number; bits: number; mashT: number };
export function newBrain(level: BotLevel, seed = 1): Brain { return { level, seed: seed >>> 0 || 1, until: 0, bits: 0, mashT: 0 }; }
function rnd(br: Brain) { br.seed = (br.seed + 0x6d2b79f5) >>> 0; let t = br.seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }

/** The buttons the bot holds for the next `dt` ms, playing corner `side` of bout `b`. */
export function botBits(b: Bout, side: 0 | 1, br: Brain, dt: number): number {
  const me = b.f[side], foe = b.f[side === 0 ? 1 : 0], S = STYLES[br.level];
  if (b.phase !== "fight") return 0;
  if (me.act === "down") { // on the canvas: mash the punch buttons (alternating so every press counts)
    br.mashT += dt;
    return Math.floor(br.mashT / (1000 / S.mash)) % 2 ? BTN.JAB : 0;
  }
  br.mashT = 0;
  br.until -= dt;
  const swinging = foe.act === "jab" || foe.act === "heavy";
  const mv = swinging ? MOVES[foe.act as "jab" | "heavy"] : null;
  const dist = Math.abs(foe.x - me.x), toward = foe.x >= me.x ? BTN.RIGHT : BTN.LEFT, away = toward === BTN.RIGHT ? BTN.LEFT : BTN.RIGHT;
  // a swing is coming: the faster bots see it in time and cover up or slip it (even mid-decision)
  if (mv && foe.t < mv.hitAt && dist <= mv.reach + 8 && br.bits !== BTN.BLOCK && !(br.bits & BTN.DODGE) && me.act !== "hurt") {
    const seen = rnd(br) < S.read * Math.min(1, dt / 33 * 0.25 + 0.15);
    if (seen) {
      const r = rnd(br);
      if (r < S.dodge && me.st >= 14) { br.bits = BTN.DODGE; br.until = 60; return br.bits; }
      if (r < S.dodge + S.block) { br.bits = BTN.BLOCK; br.until = mv.dur - foe.t + 120; return br.bits; }
    }
  }
  if (br.until > 0) return br.bits;
  // decide what to do next
  br.until = S.react * (0.8 + rnd(br) * 0.5);
  if (swinging || me.act === "hurt") { br.bits = br.bits === BTN.BLOCK ? BTN.BLOCK : 0; return br.bits; }
  if (dist > 66) { br.bits = rnd(br) < S.chase ? toward : 0; return br.bits; } // close the gap
  const tired = me.st < 22, spent = me.st < MOVES.jab.cost;
  if (spent || (tired && rnd(br) < 0.7)) { br.bits = rnd(br) < 0.5 ? BTN.BLOCK : away; return br.bits; } // catch its breath
  const hurt = me.hp < 30 && br.level !== "rookie";
  const roll = rnd(br);
  if (hurt && roll < 0.45) { br.bits = BTN.BLOCK; br.until = S.react * 1.5; return br.bits; }
  const foeStunned = foe.act === "hurt" || foe.act === "idle" && foe.st < 24;
  if (roll < S.heavy * (foeStunned ? 2.2 : 1) && me.st >= MOVES.heavy.cost + 10) { br.bits = BTN.HEAVY; br.until = 50; return br.bits; }
  if (roll < S.heavy + S.jab) { br.bits = BTN.JAB; br.until = 50; return br.bits; }
  br.bits = rnd(br) < (br.level === "rookie" ? 0.2 : 0.35) ? away : rnd(br) < 0.5 ? BTN.BLOCK : 0; // circle back or guard
  if (me.st >= MAX_ST) br.bits = 0;
  return br.bits;
}
