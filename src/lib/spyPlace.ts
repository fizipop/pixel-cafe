/** Where the spy stands and which way he points, given the target's box and the window. Pure, so it is tested. */
export function spyPlace(rect: { left: number; top: number; right: number; bottom: number } | null, vw: number, vh: number, spyW = 48, spyH = 64) {
  const clampX = (x: number) => Math.max(4, Math.min(vw - spyW - 4, x));
  const clampY = (y: number) => Math.max(4, Math.min(vh - spyH - 4, y));
  if (!rect) return { x: clampX(vw / 2 - 150), y: clampY(vh - spyH - 150), face: 1 as 1 | -1, side: "none" as const };
  const cx = (rect.left + rect.right) / 2, cy = (rect.top + rect.bottom) / 2;
  const roomLeft = rect.left, roomRight = vw - rect.right;
  if (roomLeft >= spyW + 14 && (cx > vw / 2 || roomLeft >= roomRight)) return { x: clampX(rect.left - spyW - 10), y: clampY(cy - spyH / 2), face: 1 as 1 | -1, side: "left" as const }; // stands on its left, pointing right
  if (roomRight >= spyW + 14) return { x: clampX(rect.right + 10), y: clampY(cy - spyH / 2), face: -1 as 1 | -1, side: "right" as const };
  return { x: clampX(cx - spyW / 2), y: clampY(rect.top - spyH - 8), face: 1 as 1 | -1, side: "above" as const }; // no room beside it: stand on top
}
