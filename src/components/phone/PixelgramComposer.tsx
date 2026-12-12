"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { NetClient } from "@/net/client";
import { PG_LIMITS, type PgKind, type PgSource } from "@/shared/pixelgram";
import { FILTERS, FILTER_LABEL, type Aspect, type FilterId } from "@/lib/pixelgramMedia";
import { encodePost, loadPicture, releaseCanvas, renderPost } from "@/lib/pixelgramRender";

type Mode = "camera" | "upload";

/** The "+" screen: take a snapshot of the cafe or pick a picture from the device, crop and colour it, then post it or add it to your story. */
export default function Composer({ net, snapshot, flash, onClose }: { net: NetClient; snapshot: () => Promise<HTMLCanvasElement | null>; flash: (t: string) => void; onClose: () => void }) {
  const [mode, setMode] = useState<Mode>("camera");
  const [aspect, setAspect] = useState<Aspect>("portrait");
  const [filter, setFilter] = useState<FilterId>("normal");
  const [caption, setCaption] = useState("");
  const [shot, setShot] = useState<HTMLCanvasElement | null>(null); // the frozen picture (camera shutter, or the uploaded file)
  const [live, setLive] = useState<HTMLCanvasElement | null>(null); // the viewfinder's latest frame
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const preview = useRef<HTMLCanvasElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const source = shot ?? (mode === "camera" ? live : null);

  useEffect(() => { // the viewfinder: a fresh look at the game world a few times a second, until the shutter is pressed
    if (mode !== "camera" || shot) return;
    let on = true, timer = 0;
    const loop = async () => {
      const f = document.hidden ? null : await snapshot(); // (nothing is captured while the app is in the background)
      if (!on) { releaseCanvas(f); return; }
      if (f) setLive((old) => { releaseCanvas(old); return f; }); // each frame replaces the last and gives its memory back
      timer = window.setTimeout(loop, 350);
    };
    void loop();
    return () => { on = false; window.clearTimeout(timer); };
  }, [mode, shot, snapshot]);

  const held = useRef<{ live: HTMLCanvasElement | null; shot: HTMLCanvasElement | null }>({ live: null, shot: null });
  useEffect(() => { held.current = { live, shot }; });
  useEffect(() => () => { releaseCanvas(held.current.live); releaseCanvas(held.current.shot); releaseCanvas(preview.current); }, []); // closing the composer frees every canvas

  useEffect(() => { if (source && preview.current) renderPost(source, preview.current, aspect, filter); }, [source, aspect, filter]);

  const shutter = useCallback(async () => {
    setErr("");
    const f = await snapshot();
    if (f) setShot(f); else setErr("The camera couldn't take a picture. Try again.");
  }, [snapshot]);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setErr("");
    try { setShot(await loadPicture(file)); } catch (e) { setErr(e instanceof Error ? e.message : "That picture could not be opened."); }
  };

  const submit = async (kind: PgKind) => {
    if (!source || !preview.current || busy) return;
    setBusy(true); setErr("");
    renderPost(source, preview.current, aspect, filter); // a fresh draw: this canvas holds only pixels, so no EXIF or GPS can travel with it
    const img = encodePost(preview.current);
    if (!img) { setBusy(false); return setErr("That picture is too detailed to send. Try another one."); }
    const r = await net.pgCall("pg:post", { img, caption, kind, source: (mode satisfies PgSource) });
    setBusy(false);
    if (!r.ok) return setErr(r.reason);
    flash(kind === "post" ? "Posted anonymously 📷" : "Added to your story for 24 hours");
    onClose();
  };

  const switchMode = (m: Mode) => { setMode(m); setShot(null); setErr(""); };
  return (
    <div className="absolute inset-0 z-10 flex flex-col bg-[#120c1f]" role="dialog" aria-label="New post" data-testid="pg-composer">
      <div className="flex items-center justify-between border-b-2 border-[#05030c] px-3 py-2">
        <button className="text-lg text-latte underline" onClick={onClose}>Cancel</button>
        <span className="font-pixel text-xs text-amber">New</span>
        <span className="w-12" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <div className="mb-2 flex gap-2" role="tablist" aria-label="Source">
          <button role="tab" aria-selected={mode === "camera"} className={`px-btn !px-3 !py-1 text-sm ${mode === "camera" ? "" : "secondary"}`} onClick={() => switchMode("camera")}>📷 In-Game Camera</button>
          <button role="tab" aria-selected={mode === "upload"} className={`px-btn !px-3 !py-1 text-sm ${mode === "upload" ? "" : "secondary"}`} onClick={() => switchMode("upload")}>🖼️ Upload Media</button>
        </div>
        <div className="relative mx-auto grid min-h-40 place-items-center border-2 border-[#05030c] bg-black" data-testid="pg-preview-box">
          <canvas ref={preview} className={`mx-auto block max-h-[46vh] max-w-full ${source ? "" : "hidden"}`} aria-label="Preview" />
          {!source && mode === "camera" && <p className="p-6 text-center text-latte">Opening the camera…</p>}
          {!source && mode === "upload" && (
            <div className="p-6 text-center"><button className="px-btn" onClick={() => picker.current?.click()}>Choose a picture</button><p className="mt-2 text-sm text-latte">PNG, JPEG, WebP or GIF. It is re-drawn and shrunk on your device, so location and camera details are removed.</p></div>
          )}
          {mode === "camera" && source && !shot && <span className="absolute left-2 top-2 bg-[#d9304a] px-1 text-xs text-white">● LIVE</span>}
        </div>
        <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} data-testid="pg-file" />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {mode === "camera" && !shot && <button className="px-btn" onClick={() => void shutter()} disabled={!live} data-testid="pg-shutter">📸 Take photo</button>}
          {shot && <button className="px-btn secondary !py-1 text-sm" onClick={() => { if (mode === "upload") picker.current?.click(); else setShot(null); }}>{mode === "upload" ? "Choose another" : "Retake"}</button>}
          <span className="ml-auto flex gap-1" role="group" aria-label="Crop">
            {(["portrait", "square"] as const).map((a) => <button key={a} className={`px-btn !px-2 !py-0.5 text-sm ${aspect === a ? "" : "secondary"}`} aria-pressed={aspect === a} onClick={() => setAspect(a)}>{a === "portrait" ? "4:5" : "1:1"}</button>)}
          </span>
        </div>
        <div className="mt-2 flex flex-wrap gap-1" role="group" aria-label="Filters">
          {FILTERS.map((f) => <button key={f} className={`px-btn !px-2 !py-0.5 text-sm ${filter === f ? "" : "secondary"}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>{FILTER_LABEL[f]}</button>)}
        </div>
        <label className="mt-3 block text-latte">Caption (optional)
          <input className="px-input mt-1" value={caption} maxLength={PG_LIMITS.caption} onChange={(e) => setCaption(e.target.value)} placeholder="Say something. It stays anonymous." data-testid="pg-caption" />
        </label>
        <p className="text-right text-xs text-latte">{caption.length}/{PG_LIMITS.caption}</p>
        {err && <p role="alert" className="mt-1 text-lg text-[#ff8a8a]" data-testid="pg-error">{err}</p>}
        <div className="mt-2 flex flex-col gap-2">
          <button className="px-btn" disabled={!source || busy} onClick={() => void submit("post")} data-testid="pg-post">{busy ? "Posting…" : "Post to Feed"}</button>
          <button className="px-btn secondary" disabled={!source || busy} onClick={() => void submit("story")} data-testid="pg-story">Add to 24h Story</button>
        </div>
        <p className="mt-2 text-xs text-latte">Posted as “Anonymous” with the place you are standing in{mode === "upload" ? " (device pictures say “Cafe Upload”)" : ""}.</p>
      </div>
    </div>
  );
}
