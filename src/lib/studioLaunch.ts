// "Save & Take Train to Pixel Cafe": what the Character Studio does when the player is done drawing. The steps are injected so the rules
// are testable: nothing blank goes in, the browser copy must be saved before anyone leaves, and an account that can't be reached never blocks the trip.
import { isBlank, type Pixels } from "./editor.ts";
import type { SavedCharacter } from "./characters.ts";

export type LaunchDeps = {
  save: (c: { id?: string; name: string; pixels: Pixels }) => { ok: boolean; character: SavedCharacter };
  setActive: (id: string) => void;
  /** Keep the sprite with the logged-in account (omit when logged out). May fail or throw: the browser copy is enough to play. */
  pushToAccount?: (pixels: Pixels) => Promise<boolean>;
  armArrival: () => void;
};
export type LaunchResult = { ok: true; character: SavedCharacter; account: boolean } | { ok: false; reason: "blank" | "storage" };

export async function saveAndBoard(input: { id?: string; name: string; pixels: Pixels }, deps: LaunchDeps): Promise<LaunchResult> {
  if (isBlank(input.pixels)) return { ok: false, reason: "blank" };
  const { ok, character } = deps.save(input);
  if (!ok) return { ok: false, reason: "storage" }; // the cafe could not find this character, so do not send them there
  deps.setActive(character.id);
  let account = false;
  try { account = deps.pushToAccount ? await deps.pushToAccount(input.pixels) : false; } catch { account = false; }
  deps.armArrival();
  return { ok: true, character, account };
}
