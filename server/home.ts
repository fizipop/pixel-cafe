// Players' homes on the server: what each player owns from Yes Frills & Beyond, how their private room is laid out, and the
// rules for buying, placing, moving, storing and using decor. Every change is validated here (you must own it, have the beans,
// not exceed your stock, put it somewhere legal) and saved through the repository (server/data.json). Cafe Beans only: a
// fictional play currency, never bought with real money, cashed out or traded. (Who may be INSIDE a room is the Room's job.)
import {
  DECOR, DECOR_BY_ID, MAX_OWNED, STARTER_PACK, MAX_WINGS, decorDef, floorStyle, flipFields, flipOf, homeValue, isFlip, itemsOn, maxPlaced, placedCount, placementError, sceneryStyle, someoneInside, unplaced, wallStyle, wingError, wingPrice,
  type DecorDef, type Flip, type HomeRecord, type Placed,
} from "../src/shared/decor.ts";
import { FEED_COOLDOWN_MS, MAX_PETS_OUT, SECRET_PET, SNACK_MAX, XP_MAX, clampXp, completionist, levelOf, petDef, snackDef, stageOf, type Stage } from "../src/shared/pets.ts";
import { BOX_PRICE, DEV_RARE_BEANS, duplicateRefund, rollPrize, rollTier, type BoxPrize } from "../src/shared/mysterybox.ts";
import type { Money } from "./mart.ts";

export type HomesHost = {
  now: () => number;
  rng: () => number;
  money: Money;
  store: { get(clientId: string): HomeRecord; set(clientId: string, h: HomeRecord): void };
  touch: (clientId: string) => void;
  /** Beans spent at the store (the crown tracker does not count shopping as a loss). */
  spent?: (clientId: string, n: number) => void;
};
export type Fail = { ok: false; reason: string };
const fail = (reason: string): Fail => ({ ok: false, reason });
const FRIDGE_COOLDOWN_MS = 8000;
const HOOP_COOLDOWN_MS = 1200;

export type UseOutcome =
  | { ok: true; act: "cycle"; st: number }
  | { ok: true; act: "shoot"; make: boolean; streak: number }
  | { ok: true; act: "drink"; drink: "espresso" | "matcha" | "macchiato" | "cocoa"; label: string }
  | { ok: true; act: "play"; score: number }
  | { ok: true; act: "safe"; items: number; value: number }
  | { ok: true; act: "feed" };

/** Where the things on a desk end up when the desk moves to (x, y) and is flipped to `flip`: they keep their spot on it, mirrored along with it. */
export function carry(cur: Placed, riders: Placed[], x: number, y: number, flip: Flip): Placed[] {
  const change = flipOf(cur) ^ flip, dx = change & 1, dy = (change >> 1) & 1;
  const f = DECOR_BY_ID.get(cur.id)!;
  return riders.map((r) => {
    const rd = DECOR_BY_ID.get(r.id)!;
    let rx = r.x - cur.x, ry = r.y - cur.y;
    if (dx) rx = f.w - rx - rd.w;
    if (dy) ry = f.h - ry - rd.h;
    return withFlip({ ...r, x: x + rx, y: y + ry }, (flipOf(r) ^ change) as Flip);
  });
}
/** A copy of an item with exactly this flip saved on it. */
export function withFlip(p: Placed, flip: Flip): Placed { const { fx: _x, fy: _y, ...rest } = p; void _x; void _y; return { ...rest, ...flipFields(flip) }; }
/** Overwrite an item in place (so its flip flags are replaced, not merged). */
const assign = (to: Placed, from: Placed) => { delete to.fx; delete to.fy; Object.assign(to, from); };
/** The flip a request asks for (fx / fy booleans), or null if either is not a boolean. */
const askFlip = (d: { fx?: unknown; fy?: unknown }, cur: Flip): Flip | null => {
  if ((d.fx !== undefined && typeof d.fx !== "boolean") || (d.fy !== undefined && typeof d.fy !== "boolean")) return null;
  return (((d.fx === undefined ? cur & 1 : d.fx ? 1 : 0)) | ((d.fy === undefined ? cur & 2 : d.fy ? 2 : 0))) as Flip;
};

export class Homes {
  private host: HomesHost;
  private streak = new Map<string, number>();
  private last = new Map<string, number>(); // `${actor}:${kind}` -> time
  constructor(host: HomesHost) { this.host = host; }

  home(clientId: string): HomeRecord { return this.host.store.get(clientId); }
  private save(clientId: string, h: HomeRecord) { this.host.store.set(clientId, h); }
  /** The first time a player opens their room with nothing at all, they get the free starter pack (once, ever). Returns true if it was handed out. */
  grantStarter(clientId: string): boolean {
    const h = this.home(clientId);
    if (h.starter) return false;
    h.starter = true;
    const empty = Object.keys(h.owned).length === 0 && h.placed.length === 0;
    if (empty) for (const id of STARTER_PACK) h.owned[id] = 1;
    this.save(clientId, h);
    return empty;
  }
  /** Put the starter pack out in a new room (a rug, a beanbag, a lamp and a poster, away from the door). Anything that does not fit stays in storage. */
  furnishStarter(clientId: string) {
    const spots: { id: string; x: number; y: number; wr?: number }[] = [
      { id: "rug_checker", x: 8, y: 3 }, { id: "beanbag", x: 9, y: 4 }, { id: "lamp", x: 14, y: 2 }, { id: "poster", x: 9, y: 0, wr: 0 },
    ];
    for (const s of spots) this.place(clientId, s, []);
  }
  view(clientId: string) { const h = this.home(clientId); return { owned: h.owned, styles: h.styles, wall: h.wall, floor: h.floor, scenery: h.scenery, wings: h.wings, credits: h.credits, placed: h.placed, pets: h.pets, petsOut: h.petsOut, companion: h.companion, petXp: h.petXp, snacks: h.snacks }; }

  // ------------------------------------------------------------ buying (the caller has checked the buyer is in the store)

  buy(clientId: string, id: unknown, count: unknown = 1): { ok: true; cost: number; beans: number; owned: number } | Fail {
    const d = decorDef(id);
    if (!d) return fail("We don't sell that.");
    const n = count === undefined ? 1 : count;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > MAX_OWNED) return fail(`Buy between 1 and ${MAX_OWNED}.`);
    const h = this.home(clientId);
    if ((h.owned[d.id] ?? 0) + n > MAX_OWNED) return fail(`You can own at most ${MAX_OWNED} of any item.`);
    const cost = d.price * n;
    if (!this.host.money.debit(clientId, cost, "home.decor")) return fail("Not enough Cafe Beans.");
    h.owned[d.id] = (h.owned[d.id] ?? 0) + n;
    this.save(clientId, h);
    this.host.spent?.(clientId, cost);
    this.host.touch(clientId);
    return { ok: true, cost, beans: this.host.money.balance(clientId), owned: h.owned[d.id] };
  }

  /** Buy a pet (once each: they are companions, not stock). */
  // ------------------------------------------------------------ growing up: XP, snacks and evolution

  /** Give an owned pet XP (capped). Returns what changed, or null if it is not yours / already maxed. */
  addPetXp(clientId: string, petId: string, n: number): { pet: string; xp: number; gain: number; level: number; stage: Stage; evolved: boolean } | null {
    const h = this.home(clientId);
    if (!h.pets.includes(petId) || !Number.isFinite(n) || n <= 0) return null;
    const before = h.petXp[petId] ?? 0, after = clampXp(before + n);
    if (after === before) return null;
    h.petXp[petId] = after;
    this.save(clientId, h);
    return { pet: petId, xp: after, gain: after - before, level: levelOf(after), stage: stageOf(after), evolved: stageOf(after) > stageOf(before) };
  }

  /** Buy pet snacks at the store (Cafe Beans only). You can carry at most SNACK_MAX of each. */
  buySnack(clientId: string, id: unknown, count: unknown = 1): { ok: true; cost: number; beans: number } | Fail {
    const sn = snackDef(id);
    if (!sn) return fail("We don't sell that snack.");
    const n = count === undefined ? 1 : count;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > SNACK_MAX) return fail(`Buy between 1 and ${SNACK_MAX}.`);
    const h = this.home(clientId);
    if ((h.snacks[sn.id] ?? 0) + n > SNACK_MAX) return fail(`You can carry at most ${SNACK_MAX} ${sn.name}.`);
    const cost = sn.price * n;
    if (!this.host.money.debit(clientId, cost, "home.snacks")) return fail("Not enough Cafe Beans.");
    h.snacks[sn.id] = (h.snacks[sn.id] ?? 0) + n;
    this.save(clientId, h);
    this.host.spent?.(clientId, cost);
    this.host.touch(clientId);
    return { ok: true, cost, beans: this.host.money.balance(clientId) };
  }

  private fed = new Map<string, number>(); // `${clientId}:${pet}` -> when it was last fed
  /** Toss a snack to one of your pets: it uses up the snack, gives the pet a small XP bump, and (once per half minute per pet) can evolve it. */
  feed(clientId: string, petId: unknown, snackId: unknown): { ok: true; xp: { pet: string; xp: number; gain: number; level: number; stage: Stage; evolved: boolean } } | Fail {
    const pet = petDef(petId), sn = snackDef(snackId);
    if (!pet || !sn) return fail("No such pet or snack.");
    const h = this.home(clientId);
    if (!h.pets.includes(pet.id)) return fail("You don't own that pet.");
    if ((h.snacks[sn.id] ?? 0) < 1) return fail(`You have no ${sn.name}. Buy some at Yes Frills & Beyond.`);
    if ((h.petXp[pet.id] ?? 0) >= XP_MAX) return fail(`${pet.name} is completely full of XP and happy!`);
    const key = `${clientId}:${pet.id}`, last = this.fed.get(key) ?? -Infinity, t = this.host.now();
    if (t - last < FEED_COOLDOWN_MS) return fail(`${pet.name} is still munching. Try again in ${Math.ceil((FEED_COOLDOWN_MS - (t - last)) / 1000)}s.`);
    h.snacks[sn.id]--; if (h.snacks[sn.id] <= 0) delete h.snacks[sn.id];
    this.save(clientId, h);
    this.fed.set(key, t);
    const xp = this.addPetXp(clientId, pet.id, sn.xp);
    return { ok: true, xp: xp ?? { pet: pet.id, xp: h.petXp[pet.id] ?? 0, gain: 0, level: levelOf(h.petXp[pet.id] ?? 0), stage: stageOf(h.petXp[pet.id] ?? 0), evolved: false } };
  }

  /** The Secret Pet joins the collection the moment every pet in the shop is owned. Returns true if it just did. */
  private grantSecret(h: HomeRecord): boolean {
    if (!completionist(h.pets) || h.pets.includes(SECRET_PET.id)) return false;
    h.pets.push(SECRET_PET.id);
    return true;
  }

  buyPet(clientId: string, id: unknown): { ok: true; cost: number; beans: number; unlocked: boolean } | Fail {
    const pet = petDef(id);
    if (!pet || pet.rarity === "Secret") return fail("We don't sell that pet."); // (the Secret Pet can only be earned)
    const h = this.home(clientId);
    if (h.pets.includes(pet.id)) return fail("You already have that one.");
    if (!this.host.money.debit(clientId, pet.price, "home.pets")) return fail("Not enough Cafe Beans.");
    h.pets.push(pet.id);
    const unlocked = this.grantSecret(h);
    this.save(clientId, h);
    this.host.spent?.(clientId, pet.price);
    this.host.touch(clientId);
    return { ok: true, cost: pet.price, beans: this.host.money.balance(clientId), unlocked };
  }

  /** Choose the pet that walks around the cafe with you (null sends it home). It has to be one you own. */
  setCompanion(clientId: string, id: unknown): { ok: true; companion: string | null } | Fail {
    const h = this.home(clientId);
    if (id === null) h.companion = null;
    else { const pet = petDef(id); if (!pet || !h.pets.includes(pet.id)) return fail("You don't own that pet."); h.companion = pet.id; }
    this.save(clientId, h);
    return { ok: true, companion: h.companion };
  }

  /**
   * Open a Mystery Box: the server rolls a tier by weight (Basic ~70%, Rare ~25%, Exotic ~4%, Mythic ~0.9%, Dev Rare ~0.000001%), then a
   * prize from it. A duplicate pet (or an item you already own the maximum of) turns into a Cafe Bean refund instead.
   */
  openBox(clientId: string): { ok: true; prize: BoxPrize; duplicate: boolean; refund: number; unlocked: boolean; beans: number } | Fail {
    if (!this.host.money.debit(clientId, BOX_PRICE, "home.box")) return fail("Not enough Cafe Beans.");
    this.host.spent?.(clientId, BOX_PRICE);
    const h = this.home(clientId);
    const tier = rollTier(this.host.rng());
    const prize = rollPrize(tier, this.host.rng(), this.host.rng());
    let duplicate = false, refund = 0, unlocked = false;
    if (prize.kind === "item") {
      if ((h.owned[prize.id] ?? 0) >= MAX_OWNED) { duplicate = true; refund = duplicateRefund(prize.value); }
      else h.owned[prize.id] = (h.owned[prize.id] ?? 0) + 1;
    } else if (h.pets.includes(prize.id)) {
      duplicate = true;
      refund = prize.tier === "Dev Rare" ? DEV_RARE_BEANS : duplicateRefund(prize.value);
    } else {
      h.pets.push(prize.id);
      unlocked = this.grantSecret(h);
    }
    if (refund > 0) this.host.money.credit(clientId, refund, "home.box");
    this.save(clientId, h);
    this.host.touch(clientId);
    return { ok: true, prize, duplicate, refund, unlocked, beans: this.host.money.balance(clientId) };
  }

  /** Let an owned pet out into your room, or put it back (at most three out at once). */
  setPet(clientId: string, id: unknown, out: unknown): { ok: true } | Fail {
    const pet = petDef(id);
    if (!pet || typeof out !== "boolean") return fail("No such pet.");
    const h = this.home(clientId);
    if (!h.pets.includes(pet.id)) return fail("You don't own that pet.");
    const now = h.petsOut.includes(pet.id);
    if (out && !now) {
      if (h.petsOut.length >= MAX_PETS_OUT) return fail(`At most ${MAX_PETS_OUT} pets can be out at once.`);
      h.petsOut.push(pet.id);
    } else if (!out) h.petsOut = h.petsOut.filter((p) => p !== pet.id);
    this.save(clientId, h);
    return { ok: true };
  }

  /** Unlock a paid wall paint / wallpaper / floor / outdoor scenery. Free styles are always yours. */
  buyStyle(clientId: string, kind: unknown, id: unknown): { ok: true; cost: number; beans: number } | Fail {
    const s = kind === "wall" ? wallStyle(id) : kind === "floor" ? floorStyle(id) : kind === "scenery" ? sceneryStyle(id) : undefined;
    if (!s) return fail("We don't sell that.");
    const h = this.home(clientId);
    if (s.price === 0 || h.styles.includes(s.id)) return fail("You already have that one.");
    if (!this.host.money.debit(clientId, s.price, "home.styles")) return fail("Not enough Cafe Beans.");
    h.styles.push(s.id);
    this.save(clientId, h);
    this.host.spent?.(clientId, s.price);
    this.host.touch(clientId);
    return { ok: true, cost: s.price, beans: this.host.money.balance(clientId) };
  }

  // ------------------------------------------------------------ decorating (owner only; the caller has checked they are in their room)

  /** Buy a 9x9 wing "credit" at the store (placed later from the blueprint), or: the price of the next one. */
  buyWing(clientId: string): { ok: true; cost: number; beans: number } | Fail {
    const h = this.home(clientId);
    if (h.wings.length + h.credits >= MAX_WINGS) return fail(`You can build at most ${MAX_WINGS} extra wings.`);
    const cost = wingPrice(h.wings.length + h.credits);
    if (!this.host.money.debit(clientId, cost, "home.wings")) return fail("Not enough Cafe Beans.");
    h.credits++;
    this.save(clientId, h);
    this.host.spent?.(clientId, cost);
    this.host.touch(clientId);
    return { ok: true, cost, beans: this.host.money.balance(clientId) };
  }

  /** Attach a new 9x9 wing at chunk (cx, cy): uses a wing credit, or pays the price now. Everything already placed stays where it is. */
  expand(clientId: string, d: { cx?: unknown; cy?: unknown }): { ok: true; cost: number; beans: number } | Fail {
    const h = this.home(clientId);
    const bad = wingError(h.wings, d.cx, d.cy);
    if (bad) return fail(bad);
    let cost = 0;
    if (h.credits > 0) h.credits--;
    else {
      cost = wingPrice(h.wings.length);
      if (!this.host.money.debit(clientId, cost, "home.wings")) return fail("Not enough Cafe Beans.");
      this.host.spent?.(clientId, cost);
    }
    h.wings.push([d.cx as number, d.cy as number]);
    this.save(clientId, h);
    this.host.touch(clientId);
    return { ok: true, cost, beans: this.host.money.balance(clientId) };
  }

  setStyle(clientId: string, d: { wall?: unknown; floor?: unknown; scenery?: unknown }): { ok: true } | Fail {
    const h = this.home(clientId);
    if (d.wall !== undefined) {
      const s = wallStyle(d.wall);
      if (!s) return fail("No such wall.");
      if (s.price > 0 && !h.styles.includes(s.id)) return fail("Buy that wall at Yes Frills & Beyond first.");
      h.wall = s.id;
    }
    if (d.floor !== undefined) {
      const s = floorStyle(d.floor);
      if (!s) return fail("No such flooring.");
      if (s.price > 0 && !h.styles.includes(s.id)) return fail("Buy that flooring at Yes Frills & Beyond first.");
      h.floor = s.id;
    }
    if (d.scenery !== undefined) {
      const s = sceneryStyle(d.scenery);
      if (!s) return fail("No such scenery.");
      if (s.price > 0 && !h.styles.includes(s.id)) return fail("Buy that scenery at Yes Frills & Beyond first.");
      h.scenery = s.id;
    }
    this.save(clientId, h);
    return { ok: true };
  }

  place(clientId: string, d: { id?: unknown; x?: unknown; y?: unknown; fx?: unknown; fy?: unknown; wr?: unknown }, people: { x: number; y: number }[]): { ok: true; item: Placed } | Fail {
    const def = decorDef(d.id);
    if (!def) return fail("No such item.");
    const h = this.home(clientId);
    if (unplaced(h, def.id) < 1) return fail("You don't have one of those in your inventory.");
    if (h.placed.length >= maxPlaced(h.wings)) return fail(`Your room is full (${maxPlaced(h.wings)} items). Build a wing for more space.`);
    const rot = askFlip(d, 0);
    if (rot === null || !isFlip(rot) || typeof d.x !== "number" || typeof d.y !== "number") return fail("Bad position.");
    const wr = def.kind === "wall" ? (d.wr === undefined ? 0 : d.wr) : undefined;
    if (wr !== undefined && typeof wr !== "number") return fail("Bad position.");
    const err = placementError(h.placed, def, d.x, d.y, rot, undefined, { wings: h.wings, wr });
    if (err) return fail(err);
    const item: Placed = { uid: `u${(h.seq++).toString(36)}`, id: def.id, x: d.x, y: d.y, st: 0, ...flipFields(rot), ...(wr !== undefined ? { wr } : {}) };
    if (someoneInside(item, people, [...h.placed, item])) return fail("Someone is standing there.");
    h.placed.push(item);
    this.save(clientId, h);
    return { ok: true, item };
  }

  /** Move or flip an item. A desk, table or shelf takes everything resting on it along (they keep their spot on top). */
  move(clientId: string, d: { uid?: unknown; x?: unknown; y?: unknown; fx?: unknown; fy?: unknown; wr?: unknown }, people: { x: number; y: number }[]): { ok: true; item: Placed } | Fail {
    const h = this.home(clientId);
    const cur = h.placed.find((p) => p.uid === d.uid);
    if (!cur) return fail("No such item in your room.");
    const def = DECOR_BY_ID.get(cur.id)!;
    const rot = askFlip(d, flipOf(cur));
    if (rot === null || !isFlip(rot) || typeof d.x !== "number" || typeof d.y !== "number") return fail("Bad position.");
    const wr = def.kind === "wall" ? (d.wr === undefined ? cur.wr ?? 0 : d.wr) : undefined;
    if (wr !== undefined && typeof wr !== "number") return fail("Bad position.");
    const riders = def.kind === "floor" && def.surface ? itemsOn(h.placed, cur) : [];
    // check the surface alone first, then re-seat its riders in the new spot
    const rest = h.placed.filter((p) => p.uid !== cur.uid && !riders.some((r) => r.uid === p.uid));
    const err = placementError(rest, def, d.x, d.y, rot, undefined, { wings: h.wings, wr });
    if (err) return fail(err);
    const next: Placed = withFlip({ ...cur, x: d.x, y: d.y, ...(wr !== undefined ? { wr } : {}) }, rot);
    const moved = carry(cur, riders, d.x, d.y, rot);
    const placedNow = [...rest, next];
    for (const r of moved) {
      const e = placementError(placedNow, DECOR_BY_ID.get(r.id)!, r.x, r.y, flipOf(r), undefined, { wings: h.wings });
      if (e) return fail("Its things don't fit there.");
      placedNow.push(r);
    }
    if (someoneInside(next, people, placedNow)) return fail("Someone is standing there.");
    assign(cur, next);
    for (const r of riders) assign(r, moved.find((q) => q.uid === r.uid)!);
    this.save(clientId, h);
    return { ok: true, item: cur };
  }

  /** Put an item back in your inventory (anything resting on it comes down with it). */
  stow(clientId: string, uid: unknown): { ok: true; item: Placed; also: Placed[] } | Fail {
    const h = this.home(clientId);
    const i = h.placed.findIndex((p) => p.uid === uid);
    if (i < 0) return fail("No such item in your room.");
    const item = h.placed[i];
    const also = DECOR_BY_ID.get(item.id)!.kind === "floor" ? itemsOn(h.placed, item) : [];
    const gone = new Set([item.uid, ...also.map((a) => a.uid)]);
    h.placed = h.placed.filter((p) => !gone.has(p.uid));
    this.save(clientId, h);
    return { ok: true, item, also };
  }

  // ------------------------------------------------------------ using (owner and invited guests)

  use(owner: string, actor: string, uid: unknown): UseOutcome | Fail {
    const h = this.home(owner);
    const p = h.placed.find((x) => x.uid === uid);
    if (!p) return fail("No such item.");
    const d: DecorDef = DECOR_BY_ID.get(p.id)!;
    const now = this.host.now();
    const gate = (kind: string, ms: number) => { const k = `${actor}:${kind}`; if (now - (this.last.get(k) ?? -Infinity) < ms) return false; this.last.set(k, now); return true; };
    switch (d.act) {
      case "cycle": p.st = (p.st + 1) % Math.max(2, d.states); this.save(owner, h); return { ok: true, act: "cycle", st: p.st };
      case "shoot": {
        if (!gate("hoop", HOOP_COOLDOWN_MS)) return fail("Hold on, grab the ball first.");
        const make = this.host.rng() < 0.45;
        const streak = make ? (this.streak.get(actor) ?? 0) + 1 : 0;
        this.streak.set(actor, streak);
        return { ok: true, act: "shoot", make, streak };
      }
      case "drink": {
        if (!gate("fridge", FRIDGE_COOLDOWN_MS)) return fail("The fridge needs a moment to restock.");
        const cold = [["espresso", "an iced espresso"], ["matcha", "a cold matcha"], ["macchiato", "an iced caramel macchiato"], ["cocoa", "a chilled cocoa"]] as const;
        const hot = [["espresso", "a gold-plated espresso"], ["macchiato", "a golden caramel macchiato"], ["cocoa", "a rich hot cocoa"], ["matcha", "a frothy matcha latte"]] as const;
        const opts = p.id === "espressobar" ? hot : cold; // the espresso bar pours hot drinks, the fridge cold ones
        const [drink, label] = opts[Math.floor(this.host.rng() * opts.length)];
        return { ok: true, act: "drink", drink, label }; // free: nothing is charged and nothing is stored
      }
      case "play": return { ok: true, act: "play", score: 1000 * (1 + Math.floor(this.host.rng() * 90)) };
      case "safe": return { ok: true, act: "safe", items: h.placed.length, value: homeValue(h) };
      case "feed": return { ok: true, act: "feed" };
      default: return fail("Nothing to do with that.");
    }
  }

  catalogue() { return DECOR; }
  placedOf(clientId: string, id: string) { return placedCount(this.home(clientId), id); }
}
