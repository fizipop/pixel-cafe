"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { NetClient } from "@/net/client";
import { PG_LIMITS, PG_REPORT_LABEL, PG_REPORT_REASONS, type PgQueueItem, type PgReportReason } from "@/shared/pixelgram";
import { unescapeHtml } from "@/shared/text";
import { ago } from "@/lib/pixelgramMedia";

/** Report a post or story: a quick reason and an optional short note. Reporting never hides anything; an admin reviews it. */
export function ReportSheet({ net, id, noun, flash, onClose }: { net: NetClient; id: string; noun: "post" | "story"; flash: (t: string) => void; onClose: () => void }) {
  const [reason, setReason] = useState<PgReportReason | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!reason || busy) return;
    setBusy(true);
    const r = await net.pgCall("pg:report", { id, reason, note: note.trim() });
    setBusy(false);
    if (r.ok) { flash("Thanks. An admin will take a look."); onClose(); } else flash(r.reason);
  };
  return (
    <div className="absolute inset-0 z-30 flex items-end bg-black/70" role="dialog" aria-label={`Report this ${noun}`} data-testid="report-sheet">
      <div className="w-full border-t-4 border-[#05030c] bg-[#1a1426] p-3 text-cream">
        <h3 className="text-xl">Report this {noun}</h3>
        <p className="text-sm text-latte">It stays up until an admin reviews it. Your report is private.</p>
        <div className="mt-2 flex flex-wrap gap-1" role="radiogroup" aria-label="Reason">
          {PG_REPORT_REASONS.map((r) => <button key={r} role="radio" aria-checked={reason === r} className={`border-2 px-2 py-0.5 text-base ${reason === r ? "border-amber bg-[#3a2d4d]" : "border-[#05030c] bg-[#120c1f]"}`} onClick={() => setReason(r)} data-testid={`reason-${r}`}>{PG_REPORT_LABEL[r]}</button>)}
        </div>
        <textarea className="px-input mt-2 !py-1 text-lg" rows={2} maxLength={PG_LIMITS.reportNote} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a short note (optional)" aria-label="Note" data-testid="report-note" />
        <p className="text-right text-xs text-latte">{note.length}/{PG_LIMITS.reportNote}</p>
        <div className="mt-1 flex justify-end gap-2">
          <button className="px-btn secondary !px-3 !py-0.5" onClick={onClose}>Cancel</button>
          <button className="px-btn !px-3 !py-0.5" disabled={!reason || busy} onClick={() => void send()} data-testid="report-send">Send report</button>
        </div>
      </div>
    </div>
  );
}

/** Admins only (the server refuses anyone else): everything with reports, with the reasons, and Delete or Dismiss. */
export function AdminQueue({ net, now, flash, onClose }: { net: NetClient; now: number; flash: (t: string) => void; onClose: () => void }) {
  const [items, setItems] = useState<PgQueueItem[] | null>(null);
  const cb = useRef({ flash, onClose });
  useEffect(() => { cb.current = { flash, onClose }; });
  const load = useCallback(async () => { const r = await net.pgCall<{ items: PgQueueItem[] }>("pg:queue"); if (r.ok) setItems(r.items); else { cb.current.flash(r.reason); cb.current.onClose(); } }, [net]);
  useEffect(() => { queueMicrotask(() => void load()); }, [load]);
  const act = async (event: "pg:delete" | "pg:dismiss", id: string) => {
    const r = await net.pgCall(event, { id });
    flash(r.ok ? (event === "pg:delete" ? "Deleted." : "Dismissed.") : r.reason);
    void load();
  };
  return (
    <div className="absolute inset-0 z-20 flex flex-col bg-[#120c1f] text-cream" data-testid="admin-queue">
      <div className="flex items-center justify-between border-b-2 border-[#05030c] px-3 py-2"><span className="font-pixel text-xs text-amber">Reports to review</span><button className="px-btn secondary !px-3 !py-0.5" onClick={onClose}>Back</button></div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {items === null && <p className="p-4 text-center text-latte">Loading…</p>}
        {items?.length === 0 && <p className="p-6 text-center text-latte" data-testid="queue-empty">Nothing waiting. All clear.</p>}
        {items?.map((it) => (
          <article key={it.id} className="border-b-2 border-[#05030c] p-3" data-testid="queue-item">
            <div className="flex gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={net.pgImageUrl(it.id)} alt="" className="h-24 w-20 shrink-0 border-2 border-[#05030c] bg-black object-cover" />
              <div className="min-w-0 text-sm leading-tight text-latte"><div className="text-base text-cream">{it.kind === "story" ? "Story" : "Post"} · {it.loc} · {ago(it.at, now || it.at)}</div>{it.caption && <div className="mt-1">“{unescapeHtml(it.caption)}”</div>}</div>
            </div>
            <ul className="mt-2 text-base leading-tight">{it.reports.map((r, i) => <li key={i}><b className="text-[#ff6a7a]">{PG_REPORT_LABEL[r.reason] ?? r.reason}</b>{r.note ? <span className="text-latte"> — {unescapeHtml(r.note)}</span> : null}</li>)}</ul>
            <div className="mt-2 flex justify-end gap-2">
              <button className="px-btn secondary !px-3 !py-0.5" onClick={() => void act("pg:dismiss", it.id)} data-testid="queue-dismiss">Dismiss reports</button>
              <button className="px-btn !px-3 !py-0.5" style={{ background: "#d9304a" }} onClick={() => { if (window.confirm("Delete this for everyone?")) void act("pg:delete", it.id); }} data-testid="queue-delete">Delete</button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
