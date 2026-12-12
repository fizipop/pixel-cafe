// The off-screen canvas work for Pixelgram (needs a real browser canvas, so it lives apart from the tested logic in pixelgramMedia.ts).
// Drawing a picture onto a fresh canvas and encoding THAT is what removes EXIF / GPS data: the new file only holds pixels.
import { PG_LIMITS } from "../shared/pixelgram.ts";
import { applyFilter, cropRect, encodeUnder, fitWithin, type Aspect, type FilterId } from "./pixelgramMedia.ts";

type Source = HTMLCanvasElement | HTMLImageElement;
const sizeOf = (s: Source) => (s instanceof HTMLImageElement ? { w: s.naturalWidth, h: s.naturalHeight } : { w: s.width, h: s.height });

/** Crop the source to the wanted shape, shrink it into the 360x450 box, and colour it, all onto `out`. */
export function renderPost(src: Source, out: HTMLCanvasElement, aspect: Aspect, filter: FilterId, pan = 0): void {
  const { w: sw, h: sh } = sizeOf(src);
  if (!sw || !sh) return;
  const crop = cropRect(sw, sh, aspect, pan), size = fitWithin(crop.w, crop.h);
  out.width = size.w; out.height = size.h;
  const ctx = out.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  ctx.clearRect(0, 0, size.w, size.h);
  ctx.drawImage(src, crop.x, crop.y, crop.w, crop.h, 0, 0, size.w, size.h);
  if (filter !== "normal") { const img = ctx.getImageData(0, 0, size.w, size.h); applyFilter(img.data, size.w, size.h, filter); ctx.putImageData(img, 0, 0); }
}

/** The data URL to send: WebP (or JPEG/PNG), within the server's byte limit, drawing a little smaller if it has to. Null if it never fits. */
export function encodePost(canvas: HTMLCanvasElement): string | null {
  let c = canvas;
  for (let i = 0; i < 5; i++) {
    const url = encodeUnder(c, PG_LIMITS.imageBytes);
    if (url) return url;
    const next = document.createElement("canvas");
    next.width = Math.max(PG_LIMITS.minSide, Math.round(c.width * 0.8)); next.height = Math.max(PG_LIMITS.minSide, Math.round(c.height * 0.8));
    next.getContext("2d")?.drawImage(c, 0, 0, next.width, next.height);
    c = next;
  }
  return null;
}

/** A picked file as a canvas (GIFs become their first frame; the browser applies the photo's rotation). Rejects anything that isn't a picture. */
export async function loadPicture(file: File, maxSide = 1280): Promise<HTMLCanvasElement> {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error("Pick a PNG, JPEG, WebP or GIF picture.");
  if (file.size > 20 * 1024 * 1024) throw new Error("That picture is too large to open.");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("That picture could not be opened.")); i.src = url; });
    const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}
