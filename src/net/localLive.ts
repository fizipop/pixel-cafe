// Offline solo mode for the Pixel Mart and the flash events: the SAME rules that run on the server (server/mart.ts and
// server/flash.ts) run here in the browser against your on-device Cafe Beans, feeding the same LiveStore. So the store,
// snack trails, lobby toys, Golden Bean Rain, Happy Hour and the crown all work with no server.
import { Mart } from "../../server/mart.ts";
import { Flash } from "../../server/flash.ts";
import { floor1Solids } from "@/game/martLayout";
import { addBeans, loadProfile, spendBeans } from "@/lib/profile";
import { cleanInventory, type Inventory } from "@/shared/mart";
import { LiveStore } from "./live";

const INV_KEY = "pixelcafe.inv.v1";
const ME = "me";
const load = (): Inventory => { try { return cleanInventory(JSON.parse(localStorage.getItem(INV_KEY) ?? "{}")); } catch { return {}; } };
const save = (inv: Inventory) => { try { localStorage.setItem(INV_KEY, JSON.stringify(inv)); } catch { /* ignore */ } };

export type LocalLive = {
  live: LiveStore;
  mart: Mart;
  flash: Flash;
  /** Tell it where the player is (the scene calls this every frame). */
  setPos: (x: number, y: number, flip: boolean) => void;
  stop: () => void;
};

/** Build the solo backend. `onBeans` is called whenever your bean balance changed (so the HUD refreshes). */
export function createLocalLive(onBeans: () => void): LocalLive {
  const live = new LiveStore(ME);
  let pos = { x: 512, y: 400, flip: false };
  const money = {
    balance: () => loadProfile().beans,
    debit: (_id: string, n: number) => spendBeans(n),
    credit: (_id: string, n: number) => { addBeans(n); return loadProfile().beans; },
  };
  const rng = Math.random;
  const flash = new Flash({
    now: () => Date.now(), rng, money,
    online: () => [{ clientId: "solo", sock: ME, name: "You" }],
    pos: () => ({ ...pos, floor: 1 }),
    all: (event, payload) => live.apply(event, payload),
    touch: () => { onBeans(); flash.refreshKing(); },
    solids: () => floor1Solids(),
  });
  const mart = new Mart({
    now: () => Date.now(), rng, money,
    store: { get: () => load(), set: (_id, inv) => save(inv) },
    pos: () => ({ ...pos, floor: 1 }),
    inv: (_id, inv) => live.apply("mart:inv", inv),
    fx: (_id, fx) => live.apply("player:fx", { id: ME, fx }),
    toy: (ev) => live.apply("toy", { ...ev, id: ME }),
    touch: () => { onBeans(); flash.refreshKing(); },
    spent: (_id, n) => flash.spent("solo", n),
  });
  flash.join("solo");
  live.load({ ...flash.snapshot(), inv: mart.inventory("solo"), fx: [] });
  live.actions = {
    buy: async (item, count) => { const r = mart.buy("solo", item, count); return r as never; },
    use: async (item) => { const r = mart.use("solo", item); return r as never; },
    grab: async (id) => flash.grab("solo", id) as never,
    trigger: async (kind, venue) => flash.trigger(kind, venue),
    vialBuy: async () => ({ ok: false as const, reason: "Dr. Sketchy only deals on the cafe server." }),
    vialClear: async () => ({ ok: false, reason: "No vials offline." }),
  };
  const timer = window.setInterval(() => { mart.tick(); flash.tick(); }, 250);
  return { live, mart, flash, setPos: (x, y, flip) => { pos = { x, y, flip }; }, stop: () => window.clearInterval(timer) };
}
