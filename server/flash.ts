// Room-wide flash events on the server (also used by the browser in offline solo mode): Golden Bean Rain, Happy Hour and
// the King of the Cafe crown. Pickups are validated here (the bean must exist, be untaken, and you must be next to it), so
// a bean can only be collected once and Cafe Beans never duplicate. Fictional play currency only.
import { HAPPY, KING_MIN_GAIN, RAIN, VENUES, beanSpots, beanValue, crownHolder, gap, happyBonus, isVenue, type KingEntry, type Rect, type Venue } from "../src/shared/flash.ts";
import type { Money, Pos } from "./mart.ts";

import type { Bean, KingMsg, RainEvent } from "../src/shared/live.ts";
export type { Bean, KingMsg, RainEvent };
export type LiveSnapshot = { king: KingMsg | null; happy: { venue: Venue; ms: number } | null; rain: { phase: "countdown" | "go"; ms: number; beans: Bean[] } | null };
/** Floor-1 NPCs that scramble for beans (purely visual: the beans they take are just gone). */
export const RAIN_NPCS = ["rosa", "ollie", "dex", "ivy"];

export type FlashHost = {
  now: () => number;
  rng: () => number;
  money: Money;
  /** Everyone online right now. */
  online: () => { clientId: string; sock: string; name: string }[];
  pos: (clientId: string) => Pos | undefined;
  /** Tell everyone (or, with a floor, everyone on it). */
  all: (event: string, payload: unknown, floor?: number) => void;
  touch: (clientId: string) => void;
  /** Furniture on Floor 1 that beans must keep away from. */
  solids: () => Rect[];
};

type Fail = { ok: false; reason: string };
const fail = (reason: string): Fail => ({ ok: false, reason });
export const TRIGGER_COOLDOWN_MS = 20_000;

export class Flash {
  private host: FlashHost;
  private nextRain: number;
  private nextHappy: number;
  private rain: { phase: "countdown" | "go"; startsAt: number; endsAt: number; beans: Bean[]; taken: Set<number>; npcAt: { at: number; id: number; npc: string }[] } | null = null;
  private happy: { venue: Venue; until: number } | null = null;
  private lastTrigger = -Infinity;
  private base = new Map<string, number>(); // client id -> balance when they joined (their session's starting point)
  private spentBy = new Map<string, number>();
  private kingId: string | null = null; // the crown holder's client id
  private lastKing: KingMsg | null = null;

  constructor(host: FlashHost) {
    this.host = host;
    const t = host.now();
    this.nextRain = t + gap(host.rng, RAIN.minGapMs, RAIN.maxGapMs);
    this.nextHappy = t + HAPPY.firstMs;
  }

  // ------------------------------------------------------------ the crown

  join(clientId: string) { if (!this.base.has(clientId)) this.base.set(clientId, this.host.money.balance(clientId)); this.refreshKing(); }
  spent(clientId: string, n: number) { this.spentBy.set(clientId, (this.spentBy.get(clientId) ?? 0) + n); }
  /** Net Cafe Bean gain this session. Shopping at the Pixel Mart is not counted as a loss. */
  gain(clientId: string) { return this.host.money.balance(clientId) - (this.base.get(clientId) ?? 0) + (this.spentBy.get(clientId) ?? 0); }
  leave(clientId: string) { this.refreshKing(clientId); }

  /** A wallet changed: does the crown change hands? */
  refreshKing(leaving?: string) {
    const entries: KingEntry[] = this.host.online().filter((o) => o.clientId !== leaving).map((o) => ({ id: o.clientId, name: o.name, gain: this.gain(o.clientId) }));
    const next = crownHolder(entries, this.kingId);
    const e = entries.find((x) => x.id === next);
    const prevName = this.lastKing && this.lastKing.sock ? this.lastKing.name : null;
    if (next === this.kingId) {
      if (e && this.lastKing && this.lastKing.gain !== e.gain) { this.lastKing = { ...this.lastKing, gain: e.gain, prev: this.lastKing.prev }; } // the lead moves quietly
      return;
    }
    this.kingId = next;
    const sock = next ? this.host.online().find((o) => o.clientId === next)?.sock ?? null : null;
    this.lastKing = { sock, name: e?.name ?? "", gain: e?.gain ?? 0, prev: prevName };
    this.host.all("flash:king", this.lastKing);
  }
  king() { return this.lastKing; }

  // ------------------------------------------------------------ happy hour

  startHappy(venue: Venue, now = this.host.now()) {
    this.happy = { venue, until: now + HAPPY.durationMs };
    this.nextHappy = now + gap(this.host.rng, HAPPY.minGapMs, HAPPY.maxGapMs);
    this.host.all("flash:happy", { venue, ms: HAPPY.durationMs });
  }
  happyNow(): { venue: Venue; ms: number } | null { return this.happy ? { venue: this.happy.venue, ms: this.happy.until - this.host.now() } : null; }
  /** Extra beans a payout earns right now: Happy Hour doubles your profit at the spotlight place. 0 when there is none. */
  bonus(venue: Venue, profit: number): number { return this.happy && this.happy.venue === venue && this.host.now() < this.happy.until ? happyBonus(profit) : 0; }

  // ------------------------------------------------------------ golden bean rain

  startRain(now = this.host.now()) {
    if (this.rain) return;
    const spots = beanSpots(this.host.solids(), this.host.rng);
    const beans = spots.map((s, i): Bean => ({ id: i, x: s.x, y: s.y, v: beanValue(i) }));
    const startsAt = now + RAIN.countdownMs;
    const npcAt = Array.from({ length: Math.min(RAIN.npcTakes, beans.length) }, (_, k) => ({
      at: startsAt + 3000 + Math.floor((k + this.host.rng()) * (RAIN.durationMs - 6000) / RAIN.npcTakes),
      id: Math.floor(this.host.rng() * beans.length), npc: RAIN_NPCS[k % RAIN_NPCS.length],
    }));
    this.rain = { phase: "countdown", startsAt, endsAt: startsAt + RAIN.durationMs, beans, taken: new Set(), npcAt };
    this.nextRain = now + gap(this.host.rng, RAIN.minGapMs, RAIN.maxGapMs);
    this.host.all("flash:rain", { phase: "countdown", ms: RAIN.countdownMs } satisfies RainEvent);
  }

  grab(clientId: string, id: unknown) {
    const r = this.rain;
    if (!r || r.phase !== "go") return fail("No beans to grab right now.");
    if (typeof id !== "number" || !Number.isInteger(id)) return fail("Bad bean.");
    const b = r.beans.find((x) => x.id === id);
    if (!b || r.taken.has(id)) return fail("Too slow: somebody got it.");
    const p = this.host.pos(clientId);
    if (!p || p.floor !== 1) return fail("The beans are on Floor 1.");
    if (Math.hypot(p.x - b.x, p.y - b.y) > RAIN.reach + 40) return fail("Too far from that bean.");
    r.taken.add(id); // marked taken BEFORE paying: a bean can never be paid twice
    this.host.money.credit(clientId, b.v, "rain");
    this.host.touch(clientId);
    const who = this.host.online().find((o) => o.clientId === clientId);
    this.host.all("beans:taken", { id, by: who?.sock ?? "", v: b.v }, 1);
    return { ok: true as const, v: b.v, beans: this.host.money.balance(clientId) };
  }

  // ------------------------------------------------------------ manual trigger (host / test button)

  /** `force` is for the /triggerflash test command: it skips the cooldown (but never stacks a second rain on a running one). */
  trigger(kind: unknown, venue?: unknown, now = this.host.now(), force = false): { ok: true } | Fail {
    if (kind !== "rain" && kind !== "happy") return fail("Unknown event.");
    if (!force && now - this.lastTrigger < TRIGGER_COOLDOWN_MS) return fail(`Give it ${Math.ceil((TRIGGER_COOLDOWN_MS - (now - this.lastTrigger)) / 1000)}s: events were just triggered.`);
    if (kind === "rain") { if (this.rain) return fail("A bean rain is already going."); this.lastTrigger = now; this.startRain(now); return { ok: true }; }
    if (this.happy && now < this.happy.until) return fail("Happy Hour is already on.");
    this.lastTrigger = now;
    this.startHappy(isVenue(venue) ? venue : VENUES[Math.floor(this.host.rng() * VENUES.length)], now);
    return { ok: true };
  }

  // ------------------------------------------------------------ clock

  tick(now = this.host.now()) {
    if (!this.rain && now >= this.nextRain) this.startRain(now);
    const r = this.rain;
    if (r) {
      if (r.phase === "countdown" && now >= r.startsAt) {
        r.phase = "go";
        this.host.all("flash:rain", { phase: "go", ms: r.endsAt - now, beans: r.beans } satisfies RainEvent);
      }
      if (r.phase === "go") {
        for (const n of r.npcAt) {
          if (now < n.at || n.id < 0) continue;
          const b = r.beans.find((x) => x.id === n.id);
          if (b && !r.taken.has(b.id)) { r.taken.add(b.id); this.host.all("beans:taken", { id: b.id, by: `npc:${n.npc}`, v: 0 }, 1); }
          n.id = -1;
        }
        if (now >= r.endsAt) { this.rain = null; this.host.all("flash:rain", { phase: "end" } satisfies RainEvent); }
      }
    }
    if (this.happy && now >= this.happy.until) { this.happy = null; this.host.all("flash:happy", null); }
    else if (!this.happy && now >= this.nextHappy) this.startHappy(VENUES[Math.floor(this.host.rng() * VENUES.length)], now);
  }

  snapshot(): LiveSnapshot {
    const now = this.host.now(), r = this.rain;
    return {
      king: this.lastKing && this.lastKing.sock ? this.lastKing : null,
      happy: this.happyNow(),
      rain: r ? { phase: r.phase, ms: (r.phase === "countdown" ? r.startsAt : r.endsAt) - now, beans: r.phase === "go" ? r.beans.filter((b) => !r.taken.has(b.id)) : [] } : null,
    };
  }
}
export { KING_MIN_GAIN };
