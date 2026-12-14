// The pixel art for the Vault Circuit cast: one rect per art pixel on a 16 x 16 grid. Pure data so it can be tested (and drawn by Cast.tsx).
import type { PgChar, PgMood } from "./pgLore.ts";

export type Px = [number, number, number, number, string]; // x, y, w, h, colour (16 x 16 grid)

function eyes(mood: PgMood, y: number, c: string): Px[] {
  switch (mood) {
    case "stern": return [[4, y, 3, 1, c], [9, y, 3, 1, c], [4, y - 1, 1, 1, c], [11, y - 1, 1, 1, c]]; // brows slanting in
    case "amused": return [[4, y, 3, 1, c], [9, y, 3, 1, c], [4, y + 1, 1, 1, c], [11, y + 1, 1, 1, c]]; // smiling eyes
    case "shocked": return [[4, y - 1, 3, 3, c], [9, y - 1, 3, 3, c]];
    case "wry": return [[4, y, 3, 1, c], [9, y - 1, 3, 2, c]];
    case "grave": return [[4, y + 1, 3, 1, c + "99"], [9, y + 1, 3, 1, c + "99"]];
    case "glitch": return [[4, y, 3, 1, c], [10, y, 3, 1, c], [3, y - 1, 2, 1, "#ffffff"]];
    default: return [[4, y, 3, 1, c], [9, y, 3, 1, c]];
  }
}
function mouth(mood: PgMood, open: boolean, y: number, c: string): Px[] {
  if (open) return [[6, y, 4, 2, c]];
  if (mood === "amused") return [[5, y, 6, 1, c], [4, y - 1, 1, 1, c], [11, y - 1, 1, 1, c]];
  if (mood === "shocked") return [[7, y, 2, 2, c]];
  if (mood === "grave" || mood === "stern") return [[5, y + 1, 6, 1, c]];
  return [[6, y, 4, 1, c]];
}

/** The pixel art for a character in a mood. `talk` opens the mouth; `blink` closes the eyes for a frame. */
export function portraitRects(who: PgChar, mood: PgMood, talk: boolean, blink: boolean): Px[] {
  const r: Px[] = [];
  if (who === "architect") { // a wireframe mask over a dark shape, cyan light behind it
    r.push([3, 1, 10, 13, "#0b1020"], [3, 1, 10, 1, "#58e1ff"], [3, 13, 10, 1, "#58e1ff"], [3, 1, 1, 13, "#58e1ff"], [12, 1, 1, 13, "#58e1ff"]);
    r.push([4, 4, 8, 1, "#58e1ff55"], [4, 8, 8, 1, "#58e1ff55"], [4, 11, 8, 1, "#58e1ff55"], [7, 2, 2, 11, "#58e1ff33"]);
    r.push([2, 14, 12, 2, "#16203a"], [6, 14, 4, 2, "#58e1ff"]);
    if (!blink) r.push(...eyes(mood, 6, "#9ff4ff"));
    r.push(...mouth(mood, talk, 10, talk ? "#58e1ff" : "#58e1ff88").map((m) => [m[0], m[1], m[2], m[3], m[4]] as Px));
  } else if (who === "vex") { // a hood, a pink visor, noise
    r.push([2, 1, 12, 14, "#2a1030"], [3, 0, 10, 1, "#2a1030"], [4, 3, 8, 9, "#4a2050"]);
    r.push([3, 5, 10, 3, "#ff5a8a"], [3, 5, 10, 1, "#ffd0e0"]);
    if (!blink) r.push(...eyes(mood, 6, "#2a0a20").map((e) => [e[0], e[1], e[2], e[3], e[4]] as Px));
    r.push([2, 12, 12, 3, "#1c0a22"], [5, 13, 6, 1, "#ff5a8a"]);
    r.push([12, 2, 2, 1, "#58e1ff"], [2, 9, 1, 2, "#58e1ff"], [13, 10, 2, 1, "#ff5a8a"]);
    r.push(...mouth(mood, talk, 10, "#ffd0e0"));
  } else { // Kora: a worn hood, a scar, a gold scarf
    r.push([2, 1, 12, 14, "#4a3a1e"], [3, 0, 10, 1, "#4a3a1e"], [4, 3, 8, 10, "#c88c60"], [4, 3, 8, 1, "#5a4a2a"]);
    r.push([5, 4, 1, 4, "#e8b890"]); // the scar
    r.push([2, 12, 12, 3, "#ffd23f"], [2, 12, 12, 1, "#fff0a0"]);
    if (!blink) r.push(...eyes(mood, 6, "#1a1208"));
    r.push(...mouth(mood, talk, 10, "#5a2a1a"));
  }
  return r;
}

