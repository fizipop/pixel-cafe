// Turns a pet's pixel art into a Phaser texture the first time it is needed (every pose is cached by key).
import * as Phaser from "phaser";
import type { PetDef } from "@/shared/pets";
import { PET_H, PET_ORIGIN_Y, PET_W, drawPet, type PetPose } from "./petArt";
export { PET_ORIGIN_Y };

/** How big each pet is drawn in the world (the sprite is 56x42; bigger pets are scaled up more). */
export const PET_SCALE: Record<string, number> = { guinea: 0.72, bunny: 0.78, beagle: 0.8, gingerkit: 0.78, phoenix: 0.82, calico: 0.82, tabby: 0.86, axolotl: 0.84, corgi: 0.86, shiba: 0.86, redpanda: 0.86, penguin: 0.84, owl: 0.82, arcticfox: 0.88, babypanda: 0.84, retriever: 0.95, cyberhusky: 0.95, unicorn: 0.95, dragon: 0.92, astral: 1.15 };
/**
 * Compact companions: roughly the height of the player's knee-to-waist (a 40px sprite shown at 0.7-1.0x), growing only a touch with each
 * evolution stage so a Stage 3 pet is a little prouder but never oversized.
 */
export const petScale = (id: string, stage = 1) => (PET_SCALE[id] ?? 0.86) * (1 + 0.06 * (stage - 1));

export function petTexture(scene: Phaser.Scene, def: PetDef, pose: PetPose, stage: 1 | 2 | 3 = 1) {
  const key = `pet_${def.id}_${pose}_s${stage}`;
  if (!scene.textures.exists(key)) {
    const t = scene.textures.createCanvas(key, PET_W, PET_H)!;
    drawPet(t.getContext(), def, pose, stage); t.refresh();
  }
  return key;
}
