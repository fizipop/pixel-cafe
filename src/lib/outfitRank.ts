// Presentation helpers for the Outfit Board. The server decides votes and who is crowned (server/outfits.ts); this only turns
// the vote counts it sends into ranks, so ties read the same everywhere ("1, 1, 3": equal votes share a rank).

export type Ranked<T> = T & { rank: number };

/** Standard competition ranking over the entries with at least one vote, best first, capped at `limit`. Ties keep their given order. */
export function topRanked<T extends { votes: number }>(entries: readonly T[], limit = 3): Ranked<T>[] {
  const sorted = entries.filter((e) => e.votes > 0).sort((a, b) => b.votes - a.votes);
  const out: Ranked<T>[] = [];
  sorted.forEach((e, i) => { const rank = i > 0 && sorted[i - 1].votes === e.votes ? out[i - 1].rank : i + 1; if (rank <= limit) out.push({ ...e, rank }); });
  return out;
}

export const MEDAL: Record<number, string> = { 1: "🥇", 2: "🥈", 3: "🥉" };

/** "1 upvote" / "3 upvotes" */
export const upvotes = (n: number) => `${n} upvote${n === 1 ? "" : "s"}`;
