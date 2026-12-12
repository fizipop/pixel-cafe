// Tutorial lines are short, and the controls in them show as keycaps. Write a key as [[W]] and the spy's bubble draws it as a little key.
export type GuidePart = { kind: "text" | "key"; text: string };

/** Split a tutorial line into plain text and keycaps. An unclosed or empty [[ ]] is just text. */
export function guideParts(line: string): GuidePart[] {
  const out: GuidePart[] = [];
  const re = /\[\[([^\[\]]{1,12})\]\]/g;
  let last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    if (m.index > last) out.push({ kind: "text", text: line.slice(last, m.index) });
    out.push({ kind: "key", text: m[1] });
    last = m.index + m[0].length;
  }
  if (last < line.length) out.push({ kind: "text", text: line.slice(last) });
  return out;
}
/** The same line with the key markers taken off (for screen readers and tests). */
export const plainGuide = (line: string) => guideParts(line).map((p) => p.text).join("");

/** Where the spy's bubble sits: pinned to a fixed spot on the screen, never walking to the thing it explains. */
export type Dock = "bottom" | "top";
/** Bottom is the home position. Only if the highlighted thing sits where the bubble would cover it does the bubble sit at the top instead (chosen once per step). */
export function chooseDock(rect: { left: number; top: number; right: number; bottom: number } | null, vw: number, vh: number, dockH = 200): Dock {
  if (!rect) return "bottom";
  const bottomBand = { top: vh - dockH - 84, bottom: vh - 84 }; // above the chat bar
  const overlapsBottom = rect.bottom > bottomBand.top && rect.top < bottomBand.bottom + 84 && rect.right > 8 && rect.left < vw - 8;
  return overlapsBottom ? "top" : "bottom";
}
