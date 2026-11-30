import type { LiveStore } from "@/net/live";
import type { SfxName } from "@/lib/sfx";
import { EFFECTS, MART, isEffect, type MartItem, type ScratchCard } from "@/shared/mart";

export type ItemHooks = { sfx: (n: SfxName) => void; toast: (t: string) => void; scratch: (c: ScratchCard) => void };

/** Use one backpack item (the server checks you own it and where you are). Shared by the Mart window and the hotbar. */
export async function consumeItem(live: LiveStore, item: MartItem, h: ItemHooks): Promise<void> {
  const r = await live.actions.use(item);
  if (!r.ok) { h.toast(r.reason); h.sfx("lose"); return; }
  switch (r.used) {
    case "effect": {
      h.sfx(item === "slushie" ? "sip" : "crunch");
      const k = isEffect(item) ? EFFECTS[item] : null;
      h.toast(`${MART[item].name}: ${k && k.speed > 1 ? `+${Math.round((k.speed - 1) * 100)}% speed, ` : ""}${Math.round((k?.ms ?? 0) / 1000)}s`);
      break;
    }
    case "toy": break; // the scene plays the sound for everyone nearby (including you)
    case "scratch": h.sfx("register"); h.scratch(r.card); break;
    case "bag": {
      h.sfx("register");
      const parts = [...new Set(r.loot.items)].map((i) => `${r.loot.items.filter((x) => x === i).length}× ${MART[i].name}`);
      h.toast(r.loot.kind === "beans" ? `🛍 The bag had a bonus: +${r.loot.beans} Cafe Beans!` : `🛍 Mystery bag: ${parts.join(", ")}${r.refund ? ` (pack full: +${r.refund} beans back)` : ""}`);
      if (r.loot.beans > 0) h.sfx("coin");
      break;
    }
  }
}
