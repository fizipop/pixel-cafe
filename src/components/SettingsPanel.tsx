"use client";
import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { authApi, type Session } from "@/net/auth";
import { guides } from "@/lib/guides";
import { PERF_MODES, perfStore, type PerfMode } from "@/lib/perf";

// Settings: Graphics / Performance mode (Auto, Low, Medium, High) and your account (claim a guest, log out). A small gear, bottom left.
const BLURB: Record<PerfMode, string> = {
  auto: "Picks a level for your device and adjusts as you play.",
  low: "Smallest canvas, 30 frames a second, few effects: for older phones and laptops.",
  medium: "A sharper canvas and most effects.",
  high: "Full resolution, every effect, 60 frames a second.",
};

export default function SettingsPanel({ session, offline, onSession, onLoggedOut }: { session: Session | null; offline: boolean; onSession: (s: Session) => void; onLoggedOut: () => void }) {
  const [open, setOpen] = useState(false);
  useSyncExternalStore(perfStore.subscribe, perfStore.getVersion, () => "auto:high");
  const [, tick] = useState(0);
  useEffect(() => { if (!open) return; const t = window.setInterval(() => tick((n) => n + 1), 1000); return () => window.clearInterval(t); }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button data-guide="settings" className="px-btn fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-[max(0.75rem,env(safe-area-inset-left))] z-[26] !px-4 !py-2 !text-4xl leading-none shadow-[0_0_0_3px_#f5b942]" onClick={(e) => { setOpen((o) => !o); e.currentTarget.blur(); }} aria-label="Settings" aria-expanded={open} title="Settings: tutorials, graphics and account" data-testid="settings-button">⚙</button>
      {open && (
        <aside className="px-panel fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] left-[max(0.75rem,env(safe-area-inset-left))] z-[27] flex w-[min(22rem,94vw)] flex-col gap-3 p-4" role="dialog" aria-label="Settings" data-testid="settings-panel">
          <div className="flex items-center justify-between"><h2 className="font-pixel text-xs text-amber">⚙ SETTINGS</h2><button className="px-btn secondary !py-1" onClick={() => setOpen(false)}>Close</button></div>
          <section aria-label="Tutorials">
            <h3 className="text-xl text-cream">Tutorials</h3>
            <p className="text-sm text-latte">The little spy explains each floor and game the first time you visit. Want the tips again? Replay Tutorials brings back all of them; the Tips link by your name replays just this floor&apos;s.</p>
            <button className="px-btn secondary mt-1 !py-1" onClick={() => { guides.reset(); setOpen(false); }} data-testid="replay-tutorials">Replay Tutorials</button>
          </section>
          <section aria-labelledby="gfx-h">
            <h3 id="gfx-h" className="text-xl text-cream">Graphics / Performance</h3>
            <div className="mt-1 flex flex-wrap gap-1" role="radiogroup" aria-label="Graphics mode">
              {PERF_MODES.map((m) => <button key={m} role="radio" aria-checked={perfStore.mode === m} className={`px-btn !px-3 !py-1 capitalize ${perfStore.mode === m ? "" : "secondary"}`} onClick={() => perfStore.setMode(m)} data-testid={`gfx-${m}`}>{m}</button>)}
            </div>
            <p className="mt-1 text-base text-latte">{BLURB[perfStore.mode]}{perfStore.mode === "auto" && <> Right now: <b className="text-cream" data-testid="gfx-level">{perfStore.level}</b>.</>}</p>
            <p className="text-sm text-latte">{perfStore.fps ? `${perfStore.fps} fps` : "measuring…"} · canvas {Math.round(perfStore.profile.renderScale * 100)}% · cap {perfStore.profile.fpsCap} fps</p>
          </section>
          <section aria-labelledby="acct-h">
            <h3 id="acct-h" className="text-xl text-cream">Account</h3>
            {session ? <AccountBox session={session} onSession={onSession} onLoggedOut={onLoggedOut} /> : <p className="text-base text-latte">{offline ? "Playing solo: the cafe server isn't reachable. Reload to try again." : "Not logged in."}</p>}
          </section>
        </aside>
      )}
    </>
  );
}

function AccountBox({ session, onSession, onLoggedOut }: { session: Session; onSession: (s: Session) => void; onLoggedOut: () => void }) {
  const [claim, setClaim] = useState(false);
  const [user, setUser] = useState("");
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setMsg("");
    const r = await authApi.register(user.trim(), pw, session.token);
    setBusy(false); setPw("");
    if (r.ok) { onSession(r.session); setClaim(false); } else setMsg(r.reason);
  };
  return (
    <div className="flex flex-col gap-2 text-base text-latte">
      <p>Signed in. In the cafe you are <b className="text-cream" data-testid="whoami">{session.alias ?? "Anonymous"}</b>{session.guest ? " (guest)" : ""}. Your login name is never shown to anyone.</p>
      {session.guest && !claim && <button className="px-btn secondary !py-1" onClick={() => setClaim(true)}>Create an account to keep this progress</button>}
      {claim && (
        <form className="flex flex-col gap-2" onSubmit={submit}>
          <input className="border-2 border-latte bg-espresso px-2 py-1 text-lg text-cream" placeholder="username" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" maxLength={20} required />
          <input className="border-2 border-latte bg-espresso px-2 py-1 text-lg text-cream" placeholder="password (8+)" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" minLength={8} maxLength={128} required />
          {msg && <p role="alert" className="text-[#ff8a8a]">{msg}</p>}
          <button className="px-btn !py-1" disabled={busy}>Save account</button>
        </form>
      )}
      <button className="px-btn secondary !py-1" onClick={async () => { await authApi.logout(session.token); onLoggedOut(); }} data-testid="logout">Log out</button>
    </div>
  );
}
