// The Poster Wall next to the rumour board: players pin a picture or a short video with a caption, and everybody can like and comment.
// These are the rules the browser checks before uploading and the server checks again (the server is the one that decides).
export type PosterKind = "image" | "video";
export const POSTER_TYPES: Record<string, { kind: PosterKind; ext: string }> = {
  "image/png": { kind: "image", ext: "png" },
  "image/jpeg": { kind: "image", ext: "jpg" },
  "image/gif": { kind: "image", ext: "gif" },
  "image/webp": { kind: "image", ext: "webp" },
  "video/mp4": { kind: "video", ext: "mp4" },
  "video/webm": { kind: "video", ext: "webm" },
};
export const POSTER_ACCEPT = Object.keys(POSTER_TYPES).join(",");
export const POSTER_LIMITS = {
  imageBytes: 3 * 1024 * 1024, // 3 MB pictures
  videoBytes: 12 * 1024 * 1024, // 12 MB videos
  caption: 140, comment: 140,
  maxPosters: 36, // the wall holds this many: pinning another takes the oldest down (and deletes its file)
  perPlayer: 3, // posters one player can have up on the wall at a time
  commentsPer: 25, // comments one poster keeps
  uploadCooldownMs: 30_000, commentCooldownMs: 4_000,
  ticketMs: 2 * 60_000, // an upload ticket is good for two minutes, once
};
export const maxBytesFor = (mime: string) => { const t = POSTER_TYPES[mime]; return t ? (t.kind === "video" ? POSTER_LIMITS.videoBytes : POSTER_LIMITS.imageBytes) : 0; };
/** The file names the server hands out (random, never from the uploader), so nothing else can ever be requested from /media. */
export const MEDIA_FILE_RE = /^[a-z0-9]{10,40}\.(png|jpg|gif|webp|mp4|webm)$/;
export const mimeOfFile = (file: string) => { const ext = file.split(".").pop(); return Object.entries(POSTER_TYPES).find(([, t]) => t.ext === ext)?.[0] ?? null; };

const mb = (n: number) => `${(n / (1024 * 1024)).toFixed(n < 1024 * 1024 ? 2 : 1)} MB`;
/** The check the browser does before uploading (the server checks all of it again, and the real bytes): the right kind of file, not empty, not too big. */
export function checkPosterFile(f: { type: string; size: number }): string | null {
  if (!POSTER_TYPES[f.type]) return "Pictures (PNG, JPEG, GIF, WebP) and short videos (MP4, WebM) only.";
  if (f.size <= 0) return "That file looks empty.";
  const max = maxBytesFor(f.type);
  if (f.size > max) return `That ${POSTER_TYPES[f.type].kind} is ${mb(f.size)}: the limit is ${Math.floor(max / (1024 * 1024))} MB.`;
  return null;
}

export type PosterCommentView = { id: string; name: string; text: string; at: number; mine: boolean };
/** A poster as a player sees it. `file` is served from /media/<file> by the cafe server. */
export type PosterView = {
  id: string; kind: PosterKind; mime: string; file: string; caption: string; author: string; at: number;
  mine: boolean; likes: number; liked: boolean; comments: PosterCommentView[];
};
/** What the world's poster display shows: just the newest few. */
export type PosterLatest = { id: string; kind: PosterKind; file: string };
export type PosterTicket = { token: string; maxBytes: number };
