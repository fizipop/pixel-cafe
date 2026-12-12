// Pixel Cafe multiplayer server. Run with `npm run dev:server` (or `npm run dev:all`).
//   PORT=3001            port to listen on
//   CLIENT_ORIGIN=...    comma separated allowed web origins (default: any, handy for local testing; set it when you host this for real)
//   MEDIA_DIR=...        where Poster Wall pictures and videos are saved (default: server/media)
//   DATA_FILE=...        where accounts, rumours, guestbook, outfit votes, bean wallets, portfolios and scores are saved (default: server/data.json)
//   ADMIN_USERS=a,b      usernames allowed to use the test commands (/givebeans ...) even when PIXEL_CAFE_DEV_COMMANDS=off
//   PIXEL_CAFE_TRADERS=off   turn off the twelve live-trading NPCs on Bean Street Exchange (on by default)
//   PIXEL_CAFE_OPEN=1    skip logins and trust the id a page sends (old local-only behaviour; never use this on a public server)
//   ECONOMY_LOG_FILE=... where the daily Cafe Beans earn/spend totals per source are kept (default: <DATA_FILE>.economy.json). Read it with: node scripts/economy-report.mjs
//   TRUST_PROXY=1        read client addresses from x-forwarded-for (only behind a reverse proxy you run)
import { fileURLToPath } from "node:url";
import { createCafeServer } from "./app.ts";
import { JsonFileRepository } from "./repository.ts";
import { resolveDataPaths } from "./dataPaths.ts";

const PORT = Number(process.env.PORT ?? 3001);
const origins = process.env.CLIENT_ORIGIN?.split(",").map((s) => s.trim()).filter(Boolean);
const admins = process.env.ADMIN_USERS?.split(",").map((s) => s.trim()).filter(Boolean);
const open = process.env.PIXEL_CAFE_OPEN === "1";

const paths = (() => { try { return resolveDataPaths(process.env, { dataFile: fileURLToPath(new URL("./data.json", import.meta.url)), mediaDir: fileURLToPath(new URL("./media", import.meta.url)) }); } catch (err) { console.error((err as Error).message); process.exit(1); } })();
const dataFile = paths.dataFile;
const repo = new JsonFileRepository(dataFile);
try { repo.lock(); } catch (err) { console.error((err as Error).message); process.exit(1); }
console.log(`Saving game data (accounts, wallets, portfolios, Pixelgram) to ${dataFile}`);
console.log("It is not part of git or the build: pulls, commits, pushes, builds and restarts leave it alone. Back it up by copying that file (and its .bak).");

// poster pictures and videos live next to the data file (MEDIA_DIR overrides): they are cleaned up with the posters that use them
const mediaDir = paths.mediaDir;
// with ADMIN_USERS set, only those players get the test commands; otherwise they follow PIXEL_CAFE_DEV_COMMANDS (on by default, for friends testing)
const server = createCafeServer({ origins, admins, requireAuth: !open, trustProxy: process.env.TRUST_PROXY === "1", room: { repo, mediaDir, traders: process.env.PIXEL_CAFE_TRADERS !== "off", // the twelve live-trading NPCs on Bean Street Exchange
   ...(admins?.length ? { devCommands: false } : {}) } });
// Cafe Beans earn/spend telemetry: daily totals per source (no player ids). Observation only; the day's table is printed at midnight.
const economy = server.room.arcade.wallets.economy;
economy.attachFile(paths.economyFile);
economy.onRollover = (day) => console.log(economy.report(day));
if (open) console.warn("WARNING: PIXEL_CAFE_OPEN=1: logins are off and any page can claim any player id. Local testing only.");
if (!origins?.length) console.warn("Note: CLIENT_ORIGIN is not set, so any website may connect. Set it when you host this publicly.");

server.http.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") console.error(`Port ${PORT} is already in use. Stop the other server or set PORT=...`);
  else console.error(err);
  repo.unlock();
  process.exit(1);
});

server.http.listen(PORT, () => {
  console.log(`Pixel Cafe server listening on http://localhost:${PORT}  (health: /health)`);
});

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => { economy.flush(); void server.close().then(() => { repo.unlock(); process.exit(0); }); });
}
