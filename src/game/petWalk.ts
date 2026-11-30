// Where a pet may stand (pure, so it can be tested without a browser).
import { isSolid, placedBox, planOf, type Placed } from "../shared/decor.ts";

/** Free floor: inside the room, not under a solid piece of furniture, and not in the doorway. */
export function freeCell(cx: number, cy: number, wings: readonly [number, number][], placed: readonly Placed[]) {
  if (!planOf(wings).floorAt(cx, cy)) return false;
  if (cx >= 0 && cx < 3 && cy >= 3 && cy < 6) return false;
  return !placed.some((p) => { if (!isSolid(placed, p)) return false; const b = placedBox(p); return cx >= b.x && cx < b.x + b.w && cy >= b.y && cy < b.y + b.h; });
}
