"use client";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { AUTH_LOST_EVENT, authApi, clearSession, loadSession, type Session } from "@/net/auth";
import { setUsername as storeUsername } from "@/lib/characters";
import { restoreAccount, stopAccountSync } from "@/net/account";
import SettingsPanel from "./SettingsPanel";

// The front door of the multiplayer cafe: log in, create an account, or play as a guest. Your session (not anything the page says about
// itself) tells the server who you are, so nobody else can play as you. Without a server the game still runs solo, as before.
type Tab = "login" | "register" | "guest";
type Phase = "checking" | "form" | "ready";

export default function AuthGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>("checking");
  const [session, setSession] = useState<Session | null>(null);
  const [epoch, setEpoch] = useState(0); // remounts the game after a login or logout
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      const s0 = loadSession();
      if (!s0) { if (live) setPhase("form"); return; }
      const r = await authApi.me(s0.token);
      const s = loadSession() ?? s0; // (me() may have filled in the alias)
      if (!live) return;
      if (r === "expired") { clearSession(); setPhase("form"); return; }
      if (r === "offline") setOffline(true); else await restoreAccount(s); // the account's character and finished tutorials, before the game mounts
      if (!live) return;
      setSession(s); setPhase("ready");
    })();
    return () => { live = false; };
  }, []);

  useEffect(() => {
    const lost = () => { setSession(null); setPhase("form"); setEpoch((n) => n + 1); };
    window.addEventListener(AUTH_LOST_EVENT, lost);
    return () => window.removeEventListener(AUTH_LOST_EVENT, lost);
  }, []);

  useEffect(() => { if (session) storeUsername(session.alias ?? "Guest"); }, [session]); // the in-game name is the anonymous alias on every join, never the login username

  const entered = useCallback((s: Session) => { setSession(s); setOffline(false); setPhase("ready"); setEpoch((n) => n + 1); }, []);
  const playSolo = useCallback(() => { setSession(null); setOffline(true); setPhase("ready"); setEpoch((n) => n + 1); }, []);
  const loggedOut = useCallback(() => { stopAccountSync(); setSession(null); setPhase("form"); setEpoch((n) => n + 1); }, []);

  if (phase === "checking") return <div className="grid h-screen place-items-center bg-espresso text-xl text-latte" role="status">Opening the cafe door…</div>;
  if (phase === "form") return <LoginForm onDone={entered} onSolo={playSolo} />;
  return (
    <>
      <div key={epoch} className="contents">{children}</div>
      <SettingsPanel session={session} offline={offline} onSession={(s) => { void restoreAccount(s).then(() => { setSession(s); setEpoch((n) => n + 1); }); }} onLoggedOut={loggedOut} />
    </>
  );
}

function LoginForm({ onDone, onSolo }: { onDone: (s: Session) => void; onSolo: () => void }) {
  const [tab, setTab] = useState<Tab>("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; offline?: boolean } | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setMsg(null);
    const r = tab === "guest" ? await authApi.guest() : tab === "register" ? await authApi.register(username.trim(), password) : await authApi.login(username.trim(), password);
    setBusy(false);
    setPassword("");
    if (r.ok) { await restoreAccount(r.session); onDone(r.session); } else setMsg({ text: r.reason, offline: r.offline });
  };
  const tabBtn = (t: Tab, label: string) => <button type="button" role="tab" aria-selected={tab === t} className={`px-btn !px-3 !py-1 ${tab === t ? "" : "secondary"}`} onClick={() => { setTab(t); setMsg(null); }}>{label}</button>;

  return (
    <main className="grid min-h-screen place-items-center bg-espresso p-4" data-testid="auth-gate">
      <form className="px-panel flex w-[min(26rem,96vw)] flex-col gap-3 p-5" onSubmit={submit} aria-label="Log in to Pixel Cafe">
        <h1 className="font-pixel text-sm text-amber">☕ PIXEL CAFE</h1>
        <div className="flex gap-2" role="tablist" aria-label="How to enter">{tabBtn("login", "Log in")}{tabBtn("register", "Create account")}{tabBtn("guest", "Guest")}</div>
        {tab !== "guest" ? (
          <>
            <label className="flex flex-col gap-1 text-lg text-cream">Username
              <input className="border-2 border-latte bg-espresso px-2 py-1 text-xl text-cream" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" maxLength={20} required spellCheck={false} data-testid="auth-user" />
            </label>
            <label className="flex flex-col gap-1 text-lg text-cream">Password
              <input className="border-2 border-latte bg-espresso px-2 py-1 text-xl text-cream" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={tab === "register" ? "new-password" : "current-password"} minLength={tab === "register" ? 8 : undefined} maxLength={128} required data-testid="auth-pass" />
            </label>
            {tab === "register" && <p className="text-sm text-latte">3–20 letters, numbers or underscores. Passwords: at least 8 characters. Your password is stored only as a salted hash.</p>}
          </>
        ) : <p className="text-lg text-latte">Jump in without a password. Your Cafe Beans and progress are kept for this browser; create an account later to keep them everywhere.</p>}
        {msg && <p role="alert" className="text-lg text-[#ff8a8a]" data-testid="auth-error">{msg.text}</p>}
        <button className="px-btn" type="submit" disabled={busy} data-testid="auth-submit">{busy ? "…" : tab === "login" ? "Log in" : tab === "register" ? "Create account" : "Play as guest"}</button>
        {msg?.offline && <button type="button" className="px-btn secondary" onClick={onSolo}>Play solo (no server)</button>}
        <p className="text-sm text-latte">Cafe Beans are a play currency: they can&apos;t be bought with real money, cashed out or traded.</p>
      </form>
    </main>
  );
}
