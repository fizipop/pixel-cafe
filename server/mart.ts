// Pixel Mart on the server (it also runs in the browser in offline solo mode: no sockets, no Node APIs in here).
// Everything is validated here: you must be at the store, have the beans, have room in your backpack and own an item to use it,
// so Cafe Beans can neither go negative nor be duplicated. Fictional play currency only.
import {
  EFFECTS, MART, STACK_MAX, TOY_COOLDOWN_MS, addItem, isEffect, isMartItem, isToy, refundFor, rollBag, rollScratch, takeItem,
  type EffectKind, type Inventory,
} from "../src/shared/mart.ts";

export type Money = { balance(id: string): number; debit(id: string, n: number, source?: string): boolean; credit(id: string, n: number, source?: string): number };
export type Pos = { x: number; y: number; floor: number; flip: boolean };

export type MartHost = {
  now: () => number;
  rng: () => number;
  money: Money;
  store: { get(id: string): Inventory; set(id: string, inv: Inventory): void };
  pos: (id: string) => Pos | undefined;
  /** A player's backpack changed. */
  inv: (id: string, inv: Inventory) => void;
  /** A player's active snack effects changed (everyone sees the trails). */
  fx: (id: string, fx: ActiveFx[]) => void;
  toy: (ev: ToyEvent) => void;
  /** The wallet changed (the room pushes the new balance). */
  touch: (id: string) => void;
  /** Beans spent at the store (the King of the Cafe tracker does not count shopping as a loss). */
  spent?: (id: string, n: number) => void;
};

import { STORE_FLOOR } from "../src/shared/floors.ts";
import type { ActiveFx, ToyEvent, UseResult as UseOk } from "../src/shared/live.ts";
export type { ActiveFx, ToyEvent };
export type UseResult = ({ ok: true } & UseOk);
export type Fail = { ok: false; reason: string };
const fail = (reason: string): Fail => ({ ok: false, reason });

export class Mart {
  private host: MartHost;
  private effects = new Map<string, { k: EffectKind; until: number }[]>();
  private lastToy = new Map<string, number>();

  constructor(host: MartHost) { this.host = host; }

  inventory(id: string): Inventory { return this.host.store.get(id); }

  private atStore(id: string): string | null {
    const p = this.host.pos(id);
    if (!p) return "You're not in the cafe.";
    if (p.floor !== STORE_FLOOR) return "Yes Frills & Beyond is on Floor 4 (or through the glass doors on Floor 1).";
    return null;
  }

  // ------------------------------------------------------------ buying

  buy(id: string, item: unknown, count: unknown = 1) {
    if (!isMartItem(item)) return fail("We don't sell that.");
    const n = count === undefined ? 1 : count;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > STACK_MAX) return fail(`Buy between 1 and ${STACK_MAX}.`);
    const where = this.atStore(id);
    if (where) return fail(where);
    const inv = { ...this.host.store.get(id) };
    if ((inv[item] ?? 0) + n > STACK_MAX) return fail(`Your backpack holds at most ${STACK_MAX} of each item.`);
    const cost = MART[item].price * n;
    if (!this.host.money.debit(id, cost, "mart.shop")) return fail("Not enough Cafe Beans.");
    addItem(inv, item, n);
    this.host.store.set(id, inv);
    this.host.spent?.(id, cost);
    this.host.inv(id, inv);
    this.host.touch(id);
    return { ok: true as const, inv, beans: this.host.money.balance(id), cost };
  }

  // ------------------------------------------------------------ using

  use(id: string, item: unknown): UseResult | Fail {
    if (!isMartItem(item)) return fail("No such item.");
    const inv = { ...this.host.store.get(id) };
    if ((inv[item] ?? 0) < 1) return fail("You don't have that.");
    const def = MART[item];
    const now = this.host.now();
    if (isEffect(item)) {
      takeItem(inv, item);
      const list = (this.effects.get(id) ?? []).filter((e) => e.until > now && e.k !== item);
      list.push({ k: item, until: now + EFFECTS[item].ms });
      this.effects.set(id, list);
      this.host.store.set(id, inv);
      this.host.inv(id, inv);
      const fx = this.active(id);
      this.host.fx(id, fx);
      return { ok: true, used: "effect", fx, inv };
    }
    if (isToy(item)) {
      if (now - (this.lastToy.get(id) ?? -Infinity) < TOY_COOLDOWN_MS) return fail("Easy there: one toy at a time.");
      const p = this.host.pos(id);
      if (!p) return fail("You're not in the cafe.");
      this.lastToy.set(id, now);
      takeItem(inv, item);
      this.host.store.set(id, inv);
      this.host.inv(id, inv);
      this.host.toy({ id, kind: item, x: p.x, y: p.y, flip: p.flip, floor: p.floor });
      return { ok: true, used: "toy", inv };
    }
    if (def.use === "scratch") {
      const where = this.atStore(id);
      if (where) return fail("Scratch your ticket at the register.");
      takeItem(inv, item);
      const card = rollScratch(this.host.rng); // rolled after the ticket is spent, from the server's generator
      this.host.store.set(id, inv);
      if (card.prize > 0) this.host.money.credit(id, card.prize, "mart.scratch");
      this.host.inv(id, inv);
      this.host.touch(id);
      return { ok: true, used: "scratch", card, beans: this.host.money.balance(id), inv };
    }
    // the mystery bag
    takeItem(inv, item);
    const loot = rollBag(this.host.rng);
    let overflow = 0, refund = 0;
    for (const it of loot.items) { const left = addItem(inv, it, 1); overflow += left; refund += refundFor(it, left); }
    this.host.store.set(id, inv);
    const pay = loot.beans + refund;
    if (pay > 0) this.host.money.credit(id, pay, "mart.bag");
    this.host.inv(id, inv);
    this.host.touch(id);
    return { ok: true, used: "bag", loot, overflow, refund, beans: this.host.money.balance(id), inv };
  }

  // ------------------------------------------------------------ effects

  active(id: string, now = this.host.now()): ActiveFx[] {
    return (this.effects.get(id) ?? []).filter((e) => e.until > now).map((e) => ({ k: e.k, ms: e.until - now }));
  }

  /** Expire finished effects (and tell everyone). */
  tick(now = this.host.now()) {
    for (const [id, list] of this.effects) {
      const live = list.filter((e) => e.until > now);
      if (live.length === list.length) continue;
      if (live.length) this.effects.set(id, live); else this.effects.delete(id);
      this.host.fx(id, live.map((e) => ({ k: e.k, ms: e.until - now })));
    }
  }

  leave(id: string) { this.effects.delete(id); this.lastToy.delete(id); }
}
