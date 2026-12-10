// Dr. Sketchy's vials on the server (the effects, their clocks and the payout multiplier). Everything is validated here: you must
// be inside the back room, have the beans, and the gamble is rolled by the server. Balances can never go negative.
import { ADRENALINE, CLEARABLE, VIALS, badTripLoss, inAlley, isVialId, type VialFx, type VialFxKind, type VialId } from "../src/shared/vials.ts";
import { BEANS_MAX } from "../src/shared/arcade.ts";
import type { Money, Pos } from "./mart.ts";

export type VialsHost = {
  now: () => number;
  rng: () => number;
  money: Money;
  pos: (clientId: string) => Pos | undefined;
  /** This player's active effects changed (only they see them). */
  fx: (clientId: string, fx: VialFx[]) => void;
  /** An effect ran out (or was cleared): the "wore off" toast. */
  ended: (clientId: string, kind: VialFxKind) => void;
  touch: (clientId: string) => void;
};
/** What a high-risk swing did to your beans (after the fact: the shop never says it can happen). */
export type SwingResult = { won: boolean; delta: number };
export type VialResult =
  | { ok: true; vial: Exclude<VialId, "adrenaline">; fx: VialFx[]; beans: number; swing?: SwingResult }
  | { ok: true; vial: "adrenaline"; outcome: "double"; fx: VialFx[]; beans: number }
  | { ok: true; vial: "adrenaline"; outcome: "bad"; lost: number; fx: VialFx[]; beans: number }
  | { ok: false; reason: string };

export class Vials {
  private host: VialsHost;
  private active = new Map<string, Map<VialFxKind, number>>(); // client id -> kind -> until

  constructor(host: VialsHost) { this.host = host; }

  /** The effects running on a player right now, with the milliseconds each has left. */
  list(id: string, now = this.host.now()): VialFx[] {
    return [...(this.active.get(id) ?? [])].filter(([, until]) => until > now).map(([k, until]) => ({ k, ms: until - now }));
  }
  private set(id: string, k: VialFxKind, ms: number) {
    let m = this.active.get(id);
    if (!m) this.active.set(id, (m = new Map()));
    m.set(k, this.host.now() + ms);
  }
  private push(id: string) { this.host.fx(id, this.list(id)); }

  buy(id: string, vial: unknown): VialResult {
    if (!isVialId(vial)) return { ok: false, reason: "Dr. Sketchy doesn't sell that." };
    const p = this.host.pos(id);
    if (!p || p.floor !== 5 || !inAlley(p.x, p.y)) return { ok: false, reason: "Dr. Sketchy only deals in the back room." };
    const def = VIALS[vial as VialId];
    if (!this.host.money.debit(id, def.price, "vials")) return { ok: false, reason: "Not enough Cafe Beans." };
    if (vial === "adrenaline") {
      if (this.host.rng() < ADRENALINE.winChance) { // the 20%: everything pays double for a minute
        this.set(id, "double", ADRENALINE.ms);
        this.push(id); this.host.touch(id);
        return { ok: true, vial, outcome: "double", fx: this.list(id), beans: this.host.money.balance(id) };
      }
      const lost = badTripLoss(this.host.money.balance(id)); // 10% of what you have left after paying
      if (lost > 0) this.host.money.debit(id, lost, "vials");
      this.host.touch(id);
      return { ok: true, vial, outcome: "bad", lost, fx: this.list(id), beans: this.host.money.balance(id) };
    }
    for (const k of def.fx) this.set(id, k, def.ms); // (drinking one again simply restarts its clocks)
    let swing: SwingResult | undefined;
    if (def.swing) { // a high-risk swing, rolled by the server: it costs more than it wins on average, and a balance can never go below zero or past the ceiling
      const bal = this.host.money.balance(id), s = def.swing;
      if (this.host.rng() < s.chance) {
        const gain = Math.max(0, Math.min(s.gainCap, Math.floor(bal * s.gainPct), BEANS_MAX - bal));
        if (gain > 0) this.host.money.credit(id, gain, "vials");
        swing = { won: true, delta: gain };
      } else {
        const lost = Math.max(0, Math.min(bal, Math.floor(bal * s.lossPct)));
        if (lost > 0) this.host.money.debit(id, lost, "vials");
        swing = { won: false, delta: -lost };
      }
    }
    this.push(id); this.host.touch(id);
    return { ok: true, vial, fx: this.list(id), beans: this.host.money.balance(id), ...(swing ? { swing } : {}) };
  }

  /** Clear the visual effects early. Returns what was cleared. */
  clear(id: string): VialFxKind[] {
    const m = this.active.get(id);
    const gone = [...(m?.keys() ?? [])].filter((k) => CLEARABLE.includes(k) && (m!.get(k) ?? 0) > this.host.now());
    for (const k of gone) m!.delete(k);
    if (gone.length) { this.push(id); for (const k of gone) this.host.ended(id, k); }
    return gone;
  }

  /** 2 while a lucky serum is active, else 1. */
  multiplier(id: string): number { return this.list(id).some((f) => f.k === "double") ? ADRENALINE.multiplier : 1; }

  /**
   * What a payout becomes: during the 2x window, a WIN (a payout bigger than the stake) pays double. Pushes (your stake back) and
   * losses are untouched. Capped at the wallet ceiling so it can never overflow.
   */
  boost(id: string, win: number, stake: number): number {
    if (win <= stake || this.multiplier(id) < 2) return win;
    return Math.min(BEANS_MAX, win * ADRENALINE.multiplier);
  }

  tick(now = this.host.now()) {
    for (const [id, m] of this.active) {
      let changed = false;
      for (const [k, until] of [...m]) if (until <= now) { m.delete(k); changed = true; this.host.ended(id, k); }
      if (changed) { this.push(id); if (!m.size) this.active.delete(id); }
    }
  }

  leave(id: string) { this.active.delete(id); }
}
