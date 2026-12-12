"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { NetClient } from "@/net/client";
import { PG_LIMITS, PG_REACTIONS, sortFeed, type PgFeed, type PgItemView } from "@/shared/pixelgram";
import { STORY_MS, ago, isDoubleTap, isTap, storyStep } from "@/lib/pixelgramMedia";
import { unescapeHtml } from "@/shared/text";
import Composer from "./PixelgramComposer";
import { AdminQueue, ReportSheet } from "./PixelgramReport";

const SEEN_KEY = "pixelcafe.pg.seenStories.v1";
const loadSeen = (): string[] => { try { const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } };
const noopSub = () => () => {};
const EMPTY: PgFeed = { posts: [], stories: [] };

/** The anonymous photo app. Everything it shows is "Anonymous" with a camera badge and a place tag: there is no name, avatar or profile anywhere. */
export default function Pixelgram({ net, snapshot, flash, registerBack }: {
  net: NetClient | null; snapshot: () => Promise<HTMLCanvasElement | null>; flash: (t: string) => void; registerBack: (fn: (() => boolean) | null) => void;
}) {
  const online = !!net && !net.closed;
  const feed = useSyncExternalStore(net ? net.subscribe : noopSub, () => (net && !net.closed ? net.pgFeed : EMPTY), () => EMPTY);
  const [mode, setMode] = useState<"latest" | "trending">("latest");
  const [composing, setComposing] = useState(false);
  const [viewer, setViewer] = useState<number | null>(null);
  const [reporting, setReporting] = useState<{ id: string; noun: "post" | "story" } | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [seen, setSeen] = useState<string[]>([]);
  const [now, setNow] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => { // open the feed (and receive live updates while the app is open)
    if (!net || net.closed) return;
    let live = true;
    void net.pgOpen().then(() => { if (live) setLoading(false); });
    queueMicrotask(() => { if (live) { setSeen(loadSeen()); setNow(Date.now()); } });
    const tick = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => { live = false; window.clearInterval(tick); net.pgClose(); };
  }, [net]);

  useEffect(() => { // Esc / the phone's back: close the story or the composer first
    registerBack(() => { if (reporting) { setReporting(null); return true; } if (reviewing) { setReviewing(false); return true; } if (viewer !== null) { setViewer(null); return true; } if (composing) { setComposing(false); return true; } return false; });
    return () => registerBack(null);
  }, [viewer, composing, reporting, reviewing, registerBack]);

  const markSeen = useCallback((id: string) => setSeen((s) => { if (s.includes(id)) return s; const n = [...s, id].slice(-300); try { localStorage.setItem(SEEN_KEY, JSON.stringify(n)); } catch { /* ignore */ } return n; }), []);
  const act = useCallback(async (event: "pg:like" | "pg:delete", id: string, ok?: string) => {
    if (!net) return;
    const r = await net.pgCall(event, { id });
    if (!r.ok) flash(r.reason); else if (ok) flash(ok);
  }, [net, flash]);

  if (!online) return <div className="grid h-full place-items-center p-4 text-center text-latte">Pixelgram needs the cafe server. Start it and rejoin to see the feed.</div>;
  const posts = sortFeed(feed.posts, mode, now || 0);
  const stories = [...feed.stories].sort((a, b) => b.at - a.at);
  const admin = feed.queue !== undefined; // only an admin's feed carries the review count

  return (
    <div className="relative flex h-full flex-col bg-[#120c1f] text-cream" data-testid="pixelgram">
      <div className="flex items-center justify-between border-b-2 border-[#05030c] px-3 py-2">
        <span className="font-pixel text-xs text-amber">Pixelgram</span>
        <span className="flex items-center gap-2">
          {admin && <button className="relative px-btn secondary !px-2 !py-1 text-base" onClick={() => setReviewing(true)} aria-label={`Review reports (${feed.queue})`} data-testid="pg-review">🛡 Review{feed.queue ? <span className="ml-1 rounded-full bg-[#d9304a] px-1.5 text-sm text-white" data-testid="pg-queue-badge">{feed.queue}</span> : null}</button>}
        <button className="px-btn !px-3 !py-1 text-lg" onClick={() => setComposing(true)} aria-label="New post or story" data-testid="pg-new">＋</button></span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="flex gap-3 overflow-x-auto border-b-2 border-[#05030c] px-3 py-2" aria-label="Stories" data-testid="pg-stories">
          {stories.length === 0 && <span className="py-3 text-sm text-latte">No stories right now. Add one with ＋ and it stays for 24 hours.</span>}
          {stories.map((s, i) => (
            <button key={s.id} className="flex w-14 shrink-0 flex-col items-center gap-1" onClick={() => setViewer(i)} aria-label={`Open anonymous story from ${s.loc}`}>
              <span className={`grid h-14 w-14 place-items-center rounded-full p-[3px] ${seen.includes(s.id) ? "bg-[#4a3d66]" : "bg-gradient-to-tr from-[#f2c36b] via-[#d9304a] to-[#c07aff]"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={net!.pgImageUrl(s.id)} alt="" className="h-full w-full rounded-full border-2 border-[#120c1f] object-cover" />
              </span>
              <span className="w-full truncate text-center text-xs text-latte">Anonymous</span>
            </button>
          ))}
        </div>
        <div className="flex gap-2 px-3 py-2" role="tablist" aria-label="Feed order">
          {(["latest", "trending"] as const).map((m) => <button key={m} role="tab" aria-selected={mode === m} className={`px-btn !px-3 !py-1 text-sm ${mode === m ? "" : "secondary"}`} onClick={() => setMode(m)}>{m === "latest" ? "Latest" : "Trending"}</button>)}
        </div>
        {loading && posts.length === 0 && <p className="p-4 text-center text-latte">Loading…</p>}
        {!loading && posts.length === 0 && <p className="p-6 text-center text-latte" data-testid="pg-empty">Nothing posted yet. Be the first: tap ＋ and share a snapshot of the cafe. Nobody will know it was you.</p>}
        {posts.map((p) => <Post key={p.id} p={p} net={net!} now={now} onLike={() => act("pg:like", p.id)} admin={admin} onReport={() => setReporting({ id: p.id, noun: "post" })} onDelete={() => { if (window.confirm("Delete your post?")) void act("pg:delete", p.id, "Deleted."); }} flash={flash} />)}
        <p className="px-3 pb-4 text-center text-xs text-latte">Everything here is anonymous. Posts show only a place, never a name.</p>
      </div>
      {composing && <Composer net={net!} snapshot={snapshot} flash={flash} onClose={() => setComposing(false)} />}
      {viewer !== null && stories[viewer] && <StoryViewer net={net!} stories={stories} start={viewer} now={now} onSeen={markSeen} onClose={() => setViewer(null)} flash={flash} paused={!!reporting} admin={admin} onReport={(id) => setReporting({ id, noun: "story" })} />}
      {reviewing && <AdminQueue net={net!} now={now} flash={flash} onClose={() => setReviewing(false)} />}
      {reporting && <ReportSheet net={net!} id={reporting.id} noun={reporting.noun} flash={flash} onClose={() => setReporting(null)} />}
      <style>{"@keyframes pgHeart{0%{transform:scale(.3);opacity:0}25%{transform:scale(1.25);opacity:1}60%{transform:scale(1);opacity:1}100%{transform:scale(1.1);opacity:0}}@keyframes pgFill{from{width:0}to{width:100%}}"}</style>
    </div>
  );
}

function Post({ p, net, now, admin, onLike, onReport, onDelete, flash }: { p: PgItemView; net: NetClient; now: number; admin: boolean; onLike: () => void; onReport: () => void; onDelete: () => void; flash: (t: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [heart, setHeart] = useState(false);
  const lastTap = useRef(0);
  const down = useRef<{ x: number; y: number; t: number } | null>(null);
  const tap = (e: React.PointerEvent) => { // double-tap (or double-click) the picture to heart it, but only a real tap: a scroll or swipe never counts
    const t = Date.now(), d = down.current; down.current = null;
    if (!d || !isTap(d, { x: e.clientX, y: e.clientY, t })) { lastTap.current = 0; return; }
    if (isDoubleTap(lastTap.current, t)) { lastTap.current = 0; if (!p.liked) onLike(); setHeart(true); window.setTimeout(() => setHeart(false), 700); } else lastTap.current = t;
  };
  const send = async () => {
    const r = await net.pgCall("pg:comment", { id: p.id, text });
    if (r.ok) setText(""); else flash(r.reason);
  };
  return (
    <article className="mb-3 border-y-2 border-[#05030c] bg-[#0a0716]" data-testid="pg-post">
      <header className="flex items-center gap-2 px-3 py-2">
        <span className="grid h-7 w-7 place-items-center rounded-full bg-[#2a2140] text-sm" aria-hidden>📷</span>
        <div className="min-w-0 leading-tight"><div className="text-lg">Anonymous</div><div className="truncate text-sm text-latte">{p.loc}</div></div>
        <span className="ml-auto text-sm text-latte">{ago(p.at, now || p.at)}</span>
      </header>
      <div className="relative select-none" style={{ touchAction: "manipulation" }} onPointerDown={(e) => { down.current = { x: e.clientX, y: e.clientY, t: Date.now() }; }} onPointerCancel={() => { down.current = null; lastTap.current = 0; }} onPointerUp={tap} onDoubleClick={(e) => e.preventDefault()}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={net.pgImageUrl(p.id)} alt={`Anonymous post from ${p.loc}`} className="block w-full bg-black" draggable={false} />
        {heart && <span className="pointer-events-none absolute inset-0 grid place-items-center text-7xl" style={{ animation: "pgHeart 700ms ease-out forwards" }} aria-hidden>❤️</span>}
      </div>
      <div className="flex items-center gap-3 px-3 pt-2 text-xl">
        <button onClick={onLike} aria-pressed={p.liked} aria-label={p.liked ? "Unlike" : "Like"} data-testid="pg-like">{p.liked ? "❤️" : "🤍"} <span className="text-lg">{p.likes}</span></button>
        <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Comments">💬 <span className="text-lg">{p.comments.length}</span></button>
        <span className="ml-auto flex gap-3 text-base">
          {p.mine || admin ? <button className="text-ember underline" onClick={onDelete}>Delete</button> : null}
          {!p.mine && (p.reported ? <span className="text-latte" data-testid="pg-reported">Reported ✓</span> : <button className="text-latte underline" onClick={onReport} data-testid="pg-report">Report</button>)}
        </span>
      </div>
      {p.caption && <p className="px-3 pt-1 text-lg leading-tight"><b className="text-amber">Anonymous</b> {unescapeHtml(p.caption)}</p>}
      {open && (
        <div className="px-3 pb-2 pt-1" data-testid="pg-comments">
          {p.comments.length === 0 && <p className="text-sm text-latte">No comments yet.</p>}
          {p.comments.map((c) => <p key={c.id} className="text-base leading-tight"><b className="text-latte">Anonymous</b> {unescapeHtml(c.text)}</p>)}
          <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
            <input className="px-input !py-1 text-lg" value={text} maxLength={PG_LIMITS.comment} onChange={(e) => setText(e.target.value)} placeholder="Add an anonymous comment…" aria-label="Comment" />
            <button className="px-btn !px-3 !py-1" disabled={!text.trim()}>Send</button>
          </form>
          <p className="mt-1 text-right text-xs text-latte">{text.length}/{PG_LIMITS.comment}</p>
        </div>
      )}
    </article>
  );
}

function StoryViewer({ net, stories, start, now, onSeen, onClose, flash, paused, admin, onReport }: { net: NetClient; stories: PgItemView[]; start: number; now: number; onSeen: (id: string) => void; onClose: () => void; flash: (t: string) => void; paused: boolean; admin: boolean; onReport: (id: string) => void }) {
  const [i, setI] = useState(start);
  const cur = stories[Math.min(i, stories.length - 1)];
  const go = useCallback((dir: 1 | -1) => { const n = storyStep(i, dir, stories.length); if (n === null) onClose(); else setI(n); }, [i, stories.length, onClose]);
  const goRef = useRef(go);
  useEffect(() => { goRef.current = go; });
  const curId = cur?.id;
  useEffect(() => { // one timer per story (a re-render of the feed must not restart it)
    if (!curId) return;
    onSeen(curId);
    if (paused) return; // a report sheet is open: hold the story
    const t = window.setTimeout(() => goRef.current(1), STORY_MS);
    return () => window.clearTimeout(t);
  }, [curId, onSeen, paused]);
  useEffect(() => { // arrow keys step through
    const k = (e: KeyboardEvent) => { if (e.key === "ArrowRight") { e.preventDefault(); go(1); } else if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); } };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [go]);
  if (!cur) return null;
  const react = async (emoji: string) => { const r = await net.pgCall("pg:react", { id: cur.id, emoji }); if (!r.ok) flash(r.reason); };
  return (
    <div className="absolute inset-0 z-20 flex flex-col bg-black" role="dialog" aria-label="Story" data-testid="story-viewer">
      <div className="flex gap-1 px-2 pt-2" aria-hidden>
        {stories.map((s, k) => <span key={s.id} className="h-1 flex-1 overflow-hidden bg-[#ffffff33]"><span className="block h-full bg-white" style={k < i ? { width: "100%" } : k === i ? { animation: `pgFill ${STORY_MS}ms linear forwards` } : { width: 0 }} /></span>)}
      </div>
      <div className="flex items-center gap-2 px-3 py-2">
        <span className="grid h-7 w-7 place-items-center rounded-full bg-[#2a2140] text-sm" aria-hidden>📷</span>
        <div className="min-w-0 leading-tight"><div className="text-lg">Anonymous</div><div className="truncate text-sm text-latte">{cur.loc} · {ago(cur.at, now || cur.at)}</div></div>
        <button className="ml-auto text-2xl" onClick={onClose} aria-label="Close story">✕</button>
      </div>
      <div className="relative min-h-0 flex-1">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={cur.id} src={net.pgImageUrl(cur.id)} alt={`Anonymous story from ${cur.loc}`} className="absolute inset-0 h-full w-full object-contain" />
        <button className="absolute inset-y-0 left-0 w-1/3" onClick={() => go(-1)} aria-label="Previous story" />
        <button className="absolute inset-y-0 right-0 w-2/3" onClick={() => go(1)} aria-label="Next story" />
        {(cur.mine || admin) && <button className="px-btn secondary absolute bottom-2 right-2 !px-2 !py-0.5 text-sm" onClick={async () => { const r = await net.pgCall("pg:delete", { id: cur.id }); flash(r.ok ? "Story deleted." : r.reason); onClose(); }}>Delete</button>}
        {!cur.mine && (cur.reported ? <span className="absolute bottom-2 left-2 text-sm text-latte">Reported ✓</span> : <button className="absolute bottom-2 left-2 text-sm text-latte underline" onClick={() => onReport(cur.id)} data-testid="story-report">Report</button>)}
      </div>
      {cur.caption && <p className="px-3 pt-2 text-lg leading-tight">{unescapeHtml(cur.caption)}</p>}
      <div className="flex justify-center gap-2 p-3" role="group" aria-label="React">
        {PG_REACTIONS.map((e) => <button key={e} className={`border-2 px-3 py-1 text-2xl ${cur.myReaction === e ? "border-amber bg-[#2a2140]" : "border-[#05030c] bg-[#120c1f]"}`} aria-pressed={cur.myReaction === e} aria-label={`React ${e}`} onClick={() => void react(e)}>{e}{cur.reactions[e] ? <span className="ml-1 text-base text-latte">{cur.reactions[e]}</span> : null}</button>)}
      </div>
    </div>
  );
}
