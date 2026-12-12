// Where the server keeps what players own (accounts, sprites, finished tutorials, wallets, portfolios, Pixelgram, reports, poster media, the
// economy log). It must live OUTSIDE anything a build, a git command or a deploy rewrites. Git never sees it (see .gitignore), `next build` only
// writes .next, and the server's own writes are atomic with a backup. This module resolves the paths and refuses the dangerous ones.
import { resolve, sep } from "node:path";

/** Folders that are rebuilt, cleaned or replaced by tooling: player data must never be kept in one. */
const VOLATILE = [".next", "build", "out", "dist", "node_modules", ".git", ".vercel", "coverage"];

/** Why a path is not a safe home for player data, or null when it is fine. */
export function unsafeDataPath(p: string): string | null {
  const parts = resolve(p).split(sep).map((s) => s.toLowerCase());
  const hit = VOLATILE.find((v) => parts.includes(v));
  return hit ? `it is inside "${hit}", which is rebuilt or deleted by tooling` : null;
}

export type DataPaths = { dataFile: string; economyFile: string; mediaDir: string };
/** The data file, economy log and media folder from the environment (DATA_FILE, ECONOMY_LOG_FILE, MEDIA_DIR), all absolute. Throws for an unsafe place. */
export function resolveDataPaths(env: Record<string, string | undefined>, defaults: { dataFile: string; mediaDir: string }): DataPaths {
  const dataFile = resolve(env.DATA_FILE || defaults.dataFile);
  const economyFile = resolve(env.ECONOMY_LOG_FILE || `${dataFile}.economy.json`);
  const mediaDir = resolve(env.MEDIA_DIR || defaults.mediaDir);
  for (const [what, p] of [["DATA_FILE", dataFile], ["ECONOMY_LOG_FILE", economyFile], ["MEDIA_DIR", mediaDir]] as const) {
    const why = unsafeDataPath(p);
    if (why) throw new Error(`${what} (${p}) is not a safe place for player data: ${why}. Point it at a folder outside the build output, for example DATA_FILE=/var/lib/pixel-cafe/data.json.`);
  }
  return { dataFile, economyFile, mediaDir };
}
