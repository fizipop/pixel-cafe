// What an account keeps for you across browsers, brought in when you log in: the character you last played as and the tutorials you finished.
// Without it both lived only in this browser's storage, so logging in from guest mode (or from a new device) looked like a fresh start.
import { authApi, type Session } from "./auth.ts";
import { adoptAccountCharacter } from "../lib/characters.ts";
import { guides } from "../lib/guides.ts";

/** Call before the game mounts (login, a restored session, or claiming a guest): the saved character and finished tutorials are in place when it starts. */
export async function restoreAccount(s: Session): Promise<void> {
  const saved = await authApi.saved(s.token);
  if (saved) {
    guides.adopt(saved.guides, s.alias ?? s.username);
    if (saved.pixels) adoptAccountCharacter(s.alias ?? s.username, saved.pixels);
    // tutorials this browser finished before the account kept any (or as a guest) belong to the account too, so they are not replayed
    const missing = guides.exportSeen().filter((k) => !saved.guides.includes(k));
    if (missing.length) void authApi.saveGuides(s.token, missing);
  }
  guides.setSync({ mark: (k) => void authApi.saveGuides(s.token, [k]), reset: () => void authApi.saveGuides(s.token, [], true) });
}

export const stopAccountSync = () => guides.setSync(null);
