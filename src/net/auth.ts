// Browser side of the login system: register, log in, play as a guest, log out. The session token lives in this browser's storage
// and is sent only to the cafe server; the password is sent once, over the form's request, and never stored here.
import { socketUrl } from "./url.ts";

const SESSION_KEY = "pixelcafe.session.v1";
/** `username` is the login name: it is never shown in the game. `alias` is the anonymous name everyone (you included) sees in the cafe. */
export type Session = { token: string; username: string; guest: boolean; alias?: string };
export type AuthResult = { ok: true; session: Session } | { ok: false; reason: string; offline?: boolean };

export function loadSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) ?? "null");
    if (s && typeof s.token === "string" && /^[A-Za-z0-9_-]{43}$/.test(s.token) && typeof s.username === "string") return { token: s.token, username: s.username, guest: !!s.guest, ...(typeof s.alias === "string" && /^Anon-[A-Z0-9]{4}$/.test(s.alias) ? { alias: s.alias } : {}) };
  } catch { /* fall through */ }
  return null;
}
export function saveSession(s: Session) { try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch { /* private mode: the session lasts this page only */ } }
export function clearSession() { try { localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ } }

/** An id from before accounts, if this browser has one: sent once so a returning player keeps their wallet and progress. */
function legacyId(): string | undefined {
  try { const id = localStorage.getItem("pixelcafe.clientId"); return id && id.length >= 12 ? id : undefined; } catch { return undefined; }
}

async function call(path: string, init: RequestInit, ms = 7000): Promise<Record<string, unknown> | { ok: false; reason: string; offline: true }> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(socketUrl() + path, { ...init, signal: ctl.signal, cache: "no-store" });
    return (await r.json()) as Record<string, unknown>;
  } catch {
    return { ok: false, reason: "Can't reach the cafe server right now.", offline: true };
  } finally { clearTimeout(t); }
}
const post = (path: string, body: unknown, token?: string) => call(path, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });

function toResult(r: Record<string, unknown>): AuthResult {
  if (r.ok === true && typeof r.token === "string" && typeof r.username === "string") {
    const session: Session = { token: r.token, username: r.username, guest: !!r.guest, ...(typeof r.alias === "string" && /^Anon-[A-Z0-9]{4}$/.test(r.alias) ? { alias: r.alias } : {}) };
    saveSession(session);
    return { ok: true, session };
  }
  return { ok: false, reason: typeof r.reason === "string" ? r.reason : "Something went wrong.", offline: r.offline === true };
}

export const authApi = {
  register: async (username: string, password: string, guestToken?: string): Promise<AuthResult> => toResult(await post("/auth/register", { username, password, guestToken, legacyId: legacyId() })),
  login: async (username: string, password: string): Promise<AuthResult> => toResult(await post("/auth/login", { username, password })),
  guest: async (): Promise<AuthResult> => toResult(await post("/auth/guest", { legacyId: legacyId() })),
  /** Is the stored session still good? "offline" when the server can't be reached (the game then runs solo). */
  me: async (token: string): Promise<"ok" | "expired" | "offline"> => {
    const r = (await call("/auth/me", { headers: { authorization: `Bearer ${token}` } }, 4000)) as Record<string, unknown>;
    if (r.ok === true && typeof r.alias === "string" && /^Anon-[A-Z0-9]{4}$/.test(r.alias)) { const cur = loadSession(); if (cur && cur.token === token && cur.alias !== r.alias) saveSession({ ...cur, alias: r.alias }); } // sessions from before aliases pick theirs up here
    return r.ok === true ? "ok" : r.offline ? "offline" : "expired";
  },
  /** What the account has saved (its character, the tutorials it finished). Null when it can't be fetched: the game just carries on with this browser's own. */
  saved: async (token: string): Promise<{ pixels?: string[]; guides: string[] } | null> => {
    const r = (await call("/auth/me", { headers: { authorization: `Bearer ${token}` } }, 4000)) as Record<string, unknown>;
    return r.ok === true ? { pixels: Array.isArray(r.pixels) ? (r.pixels as string[]) : undefined, guides: Array.isArray(r.guides) ? (r.guides as unknown[]).filter((k): k is string => typeof k === "string") : [] } : null;
  },
  saveGuides: async (token: string, seen: string[], reset = false): Promise<void> => { await post("/auth/guides", { seen, reset }, token); },
  /** Keep this sprite as the account's character. False when it could not be saved (not logged in, server away): the browser copy still works. */
  saveCharacter: async (token: string, pixels: string[]): Promise<boolean> => (await post("/auth/character", { pixels }, token)).ok === true,
  logout: async (token: string): Promise<void> => { await post("/auth/logout", {}, token); clearSession(); },
};

/** The game dispatches this when the server turns a stored session away (it expired): the login screen comes back. */
export const AUTH_LOST_EVENT = "pixelcafe:auth-lost";
