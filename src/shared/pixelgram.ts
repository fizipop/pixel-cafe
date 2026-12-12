// Pixelgram: the anonymous photo app inside the Pocket Phone. These are the rules the browser follows and the server enforces (the server decides).
// Nothing in a public Pixelgram payload ever names, numbers or otherwise identifies who posted it.
export const PG_MIMES = ["image/webp", "image/jpeg", "image/png"] as const;
export type PgMime = (typeof PG_MIMES)[number];
export const PG_REACTIONS = ["❤️", "🔥", "😂", "😮"] as const;
export const PG_LIMITS = {
  imageBytes: 85 * 1024, // the decoded picture
  maxW: 360, maxH: 450, minSide: 16, // every picture is re-drawn by the browser inside this box (which also strips EXIF/GPS)
  caption: 120, comment: 100,
  maxPosts: 80, maxStories: 40, commentsPer: 40,
  storyTtlMs: 24 * 60 * 60 * 1000,
  postCooldownMs: 30_000, storyCooldownMs: 20_000, commentCooldownMs: 5_000,
  storiesPerPlayer: 5,
  reportNote: 160, // the optional note on a report
  maxReports: 100, // reports kept on one post (more are ignored: an admin already has plenty to act on)
};
/** Quick reasons on a report. Nothing is ever hidden or removed because of reports: an admin reviews them and decides. */
export const PG_REPORT_REASONS = ["spam", "rude", "unsafe", "personal", "other"] as const;
export type PgReportReason = (typeof PG_REPORT_REASONS)[number];
export const PG_REPORT_LABEL: Record<PgReportReason, string> = { spam: "Spam", rude: "Rude or mean", unsafe: "Unsafe", personal: "Personal info", other: "Something else" };
/** `data:image/webp;base64,....` and nothing else (no parameters, no other types, no SVG). */
export const PG_DATA_URL_RE = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/;
/** The longest data URL the server will even look at (85 KB of picture is ~113 KB of base64). */
export const PG_DATA_URL_MAX = Math.ceil((PG_LIMITS.imageBytes * 4) / 3) + 64;
export const PG_IMG_ID_RE = /^[a-z0-9]{8,40}$/;

export type PgSource = "camera" | "upload";
export type PgKind = "post" | "story";
export type PgCommentView = { id: string; text: string; at: number; mine: boolean };
/** A post or a story as a player sees it. Note what is NOT here: no name, no id of the poster. `img` is fetched from /pixelgram/<id>. */
export type PgItemView = {
  id: string; kind: PgKind; caption: string; loc: string; at: number; mine: boolean;
  likes: number; liked: boolean; comments: PgCommentView[];
  reactions: Record<string, number>; myReaction: string | null;
  /** You already reported this one (never who else did). */
  reported: boolean;
};
/** `queue` is only ever sent to an admin: how many posts and stories have reports waiting for review. */
export type PgFeed = { posts: PgItemView[]; stories: PgItemView[]; queue?: number };
/** What an admin sees in the moderation queue: the content, and each report's reason and note. Never who posted or who reported. */
export type PgQueueItem = { id: string; kind: PgKind; caption: string; loc: string; at: number; reports: { reason: PgReportReason; note: string; at: number }[] };

/** Trending = what people are engaging with, with newer posts getting a lift (so it is not frozen on the oldest hit). */
export const trendingScore = (p: Pick<PgItemView, "likes" | "comments" | "at">, now: number) =>
  p.likes * 2 + p.comments.length + Math.max(0, 6 - (now - p.at) / 3_600_000);
export const sortFeed = (posts: PgItemView[], mode: "latest" | "trending", now: number): PgItemView[] =>
  [...posts].sort(mode === "latest" ? (a, b) => b.at - a.at : (a, b) => trendingScore(b, now) - trendingScore(a, now) || b.at - a.at);

/** The tag under a picture. Decided by the server (never typed by the poster): where you were standing, or "Cafe Upload" for a device picture. */
export function locationTag(source: PgSource, floorName: string): string {
  return source === "upload" ? "Cafe Upload" : floorName.replace(" · ", " — ");
}
