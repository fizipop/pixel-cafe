"use client";
/* Uploaded posters are user media served by the cafe server (and local blob previews), so plain <img> is right: next/image only optimises static assets. */
/* eslint-disable @next/next/no-img-element */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { NetClient } from "@/net/client";
import type { SfxName } from "@/lib/sfx";
import { POSTER_ACCEPT, POSTER_LIMITS, POSTER_TYPES, checkPosterFile, type PosterView } from "@/shared/posters";
import { unescapeHtml } from "@/shared/text";

const noop = () => () => {};
const ago = (t: number, now: number) => { const s = Math.max(0, Math.floor((now - t) / 1000)); return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`; };
const mb = (n: number) => `${(n / (1024 * 1024)).toFixed(n < 1024 * 1024 ? 2 : 1)} MB`;

/** The Poster Wall: pin a picture or video with a caption, then like and comment on what everyone has pinned. Live over Socket.IO. */
export default function PosterWall({ net, onClose, sfx }: { net: NetClient | null; onClose: () => void; sfx: (n: SfxName) => void }) {
  useSyncExternalStore(net ? net.subscribe : noop, () => (net ? net.posterList : null), () => null);
  const posters = net?.posterList ?? [];
  const [now, setNow] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ text: string; good: boolean } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { queueMicrotask(() => setNow(Date.now())); const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  useEffect(() => { void net?.posterOpen(); return () => net?.posterClose(); }, [net]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  useEffect(() => { if (!file) { queueMicrotask(() => setPreview(null)); return; } const u = URL.createObjectURL(file); queueMicrotask(() => setPreview(u)); return () => URL.revokeObjectURL(u); }, [file]);

  const mine = posters.filter((p) => p.mine).length;
  const pick = (f: File | null) => {
    if (!f) { setFile(null); return; }
    const bad = checkPosterFile(f);
    if (bad) { setFile(null); setMsg({ text: bad, good: false }); sfx("lose"); if (input.current) input.current.value = ""; return; }
    setMsg(null); setFile(f);
  };
  const pin = async () => {
    if (!net || !file || progress !== null) return;
    setProgress(0); setMsg(null);
    const r = await net.posterUpload(file, caption, setProgress);
    setProgress(null);
    if (r.ok) { sfx("place"); setMsg({ text: "Pinned to the wall!", good: true }); setFile(null); setCaption(""); if (input.current) input.current.value = ""; }
    else { sfx("lose"); setMsg({ text: r.reason, good: false }); }
  };

  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-black/65 p-3" role="dialog" aria-modal="true" aria-label="Poster Wall">
      <div className="px-panel flex max-h-[92vh] w-full max-w-4xl flex-col p-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="font-pixel text-xs text-[#ff9bd0] sm:text-sm">🖼️ Poster Wall <span className="text-latte">· next to the rumour board</span></h2>
          <button className="px-btn secondary" onClick={onClose}>Close (Esc)</button>
        </div>

        {!net ? <p className="text-xl text-latte">The Poster Wall needs the cafe server. Start it with <code>npm run dev:all</code>.</p> : (
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
            <section className="border-2 border-bark bg-espresso/70 p-3" aria-label="Pin a poster">
              <h3 className="mb-1 font-pixel text-[0.6rem] text-amber">Pin a poster ({mine}/{POSTER_LIMITS.perPlayer} up)</h3>
              <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-56 flex-1 space-y-2">
                  <input ref={input} type="file" accept={POSTER_ACCEPT} className="block w-full text-lg text-cream file:mr-2 file:border-2 file:border-bark file:bg-bark file:px-2 file:text-cream" aria-label="Choose a picture or video" onChange={(e) => pick(e.target.files?.[0] ?? null)} />
                  <p className="text-xs text-latte">PNG, JPEG, GIF or WebP up to {Math.floor(POSTER_LIMITS.imageBytes / (1024 * 1024))} MB. MP4 or WebM video up to {Math.floor(POSTER_LIMITS.videoBytes / (1024 * 1024))} MB.</p>
                  <input className="px-input w-full" maxLength={POSTER_LIMITS.caption} placeholder="Write a caption…" value={caption} onChange={(e) => setCaption(e.target.value)} aria-label="Caption" />
                  <div className="flex items-center gap-2">
                    <button className="px-btn" disabled={!file || !caption.trim() || progress !== null || mine >= POSTER_LIMITS.perPlayer} onClick={() => void pin()}>{progress !== null ? `Uploading ${Math.round(progress * 100)}%` : "Pin it"}</button>
                    <span className="text-sm text-latte">{caption.length}/{POSTER_LIMITS.caption}</span>
                  </div>
                  {progress !== null && <div className="h-2 w-full border border-bark bg-espresso"><div className="h-full bg-mint" style={{ width: `${Math.round(progress * 100)}%` }} /></div>}
                </div>
                {preview && file && (
                  <div className="w-40 shrink-0 border-2 border-bark bg-black/40 p-1" aria-label="Preview">
                    {POSTER_TYPES[file.type]?.kind === "video" ? <video src={preview} className="h-32 w-full object-cover" muted controls /> : <img src={preview} alt="Your poster preview" className="h-32 w-full object-cover" />}
                    <p className="truncate text-xs text-latte" title={file.name}>{file.name} · {mb(file.size)}</p>
                  </div>
                )}
              </div>
              <p className={`mt-1 min-h-6 text-xl ${msg?.good ? "text-mint" : "text-ember"}`} role="status">{msg?.text}</p>
            </section>

            {posters.length === 0 ? <p className="text-xl text-latte">Nothing pinned yet. Be the first!</p> : (
              <ul className="grid gap-3 sm:grid-cols-2" aria-label="Posters">
                {posters.map((p) => <PosterCard key={p.id} p={p} net={net} now={now} sfx={sfx} />)}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function PosterCard({ p, net, now, sfx }: { p: PosterView; net: NetClient; now: number; sfx: (n: SfxName) => void }) {
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const src = useMemo(() => net.mediaUrl(p.file), [net, p.file]);
  const like = async () => { sfx("click"); const r = await net.posterCall("poster:like", { id: p.id }); if (!r.ok) setErr(r.reason); };
  const send = async () => {
    const r = await net.posterCall("poster:comment", { id: p.id, text });
    if (r.ok) { setText(""); setErr(null); sfx("interact"); } else { setErr(r.reason); sfx("lose"); }
  };
  const remove = async () => { if (!confirm) { setConfirm(true); return; } const r = await net.posterCall("poster:delete", { id: p.id }); if (!r.ok) setErr(r.reason); else sfx("page"); };
  return (
    <li className="flex min-w-0 flex-col gap-2 border-2 border-bark bg-[#f4e4c1] p-2 text-espresso" data-testid="poster">
      <div className="grid max-h-72 place-items-center overflow-hidden bg-black/80">
        {p.kind === "video"
          ? <video src={src} controls preload="metadata" playsInline className="max-h-72 w-full object-contain" aria-label={`Video poster: ${unescapeHtml(p.caption)}`} />
          : <img src={src} alt={unescapeHtml(p.caption)} loading="lazy" className="max-h-72 w-full object-contain" />}
      </div>
      <p className="break-words text-xl leading-6">{unescapeHtml(p.caption)}</p>
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="min-w-0 truncate" title={unescapeHtml(p.author)}>by <b>{unescapeHtml(p.author)}</b> · {ago(p.at, now || p.at)}</span>
        <span className="flex shrink-0 items-center gap-1">
          <button className={`px-btn !px-2 !py-0 ${p.liked ? "" : "secondary"}`} aria-pressed={p.liked} aria-label={p.liked ? "Unlike" : "Like"} onClick={() => void like()}>♥ {p.likes}</button>
          {p.mine && <button className="px-btn danger !px-2 !py-0" onClick={() => void remove()}>{confirm ? "Really take down?" : "Take down"}</button>}
        </span>
      </div>
      <div className="min-h-0 border-t-2 border-bark/40 pt-1">
        <ul className="max-h-28 space-y-0.5 overflow-y-auto text-base" aria-label="Comments">
          {p.comments.length === 0 && <li className="text-espresso/60">No comments yet.</li>}
          {p.comments.map((c) => <li key={c.id} className="break-words"><b className={c.mine ? "text-[#a8431f]" : ""}>{unescapeHtml(c.name)}:</b> {unescapeHtml(c.text)}</li>)}
        </ul>
        <div className="mt-1 flex gap-1">
          <input className="px-input min-w-0 flex-1 !py-0" maxLength={POSTER_LIMITS.comment} placeholder="Add a comment…" value={text} aria-label="Comment" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter" && text.trim()) void send(); }} />
          <button className="px-btn !px-2 !py-0" disabled={!text.trim()} onClick={() => void send()}>Post</button>
        </div>
        {err && <p className="text-sm text-[#a8431f]" role="alert">{err}</p>}
      </div>
    </li>
  );
}
