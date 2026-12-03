"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { NetClient } from "@/net/client";
import { exchangeFeed } from "@/net/exchangeFeed";
import { fmtPrice } from "@/shared/exchange";
import { TRADER_BY_ID, MOOD_COLOR, MOOD_ICON, TIER_LABEL, assess, fmtPct, fmtSigned, type NpcCard } from "@/shared/traderNpcs";
import { useExchange } from "./NewsWire";

// A live-trading NPC's portfolio card: cash, holdings with live open P&L, net worth, risk style, mood and the last few trades, next to a
// reply the server picked for how their book is doing right now. The numbers update with the market while the card is open; "Ask again"
// (or talking to them again) fetches a fresh line. Everything is Cafe Beans, a fictional play currency.
const SHOW_TRADES = 5;
const ago = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 90 ? `${s}s ago` : `${Math.round(s / 60)}m ago`; };

export default function TraderCard({ net, traderId, onClose, onSay }: { net: NetClient; traderId: string; onClose: () => void; onSay: (text: string) => void }) {
  const f = useExchange();
  const p = TRADER_BY_ID[traderId];
  const [line, setLine] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const say = useRef(onSay);
  useEffect(() => { say.current = onSay; }, [onSay]);

  const ask = useCallback(async () => {
    setBusy(true);
    const r = await net.ex<{ card: NpcCard }>("ex:npc", { id: traderId });
    setBusy(false);
    if (!r.ok) { setErr(r.reason); return; }
    setErr(null);
    exchangeFeed.applyNpcs([r.card.snap]);
    setLine(r.card.line);
    say.current(r.card.line);
  }, [net, traderId]);
  useEffect(() => { void Promise.resolve().then(ask); }, [ask]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const snap = f.npcs[traderId];
  if (!p) return null;
  const a = snap ? assess(snap, f.priceOf) : null;
  const now = f.serverNow();
  const up = (x: number) => (x >= 0 ? "text-mint" : "text-[#ff6a6a]");
  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-black/70 p-2" role="dialog" aria-modal="true" aria-label={`${p.name}'s portfolio`} data-testid="trader-card">
      <div className="px-panel flex max-h-[96vh] w-[min(40rem,98vw)] flex-col gap-3 overflow-y-auto p-4" style={{ overscrollBehavior: "contain" }} onWheel={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-pixel text-xs text-amber">{p.name.toUpperCase()} · {p.tag}</h2>
          <button className="px-btn secondary !py-1" onClick={onClose}>Close (Esc)</button>
        </div>
        <p className="border-l-4 border-amber bg-espresso/70 px-3 py-2 text-xl leading-snug text-cream" data-testid="trader-line">
          {line ? <>&ldquo;{line}&rdquo;</> : err ?? "..."}
        </p>
        {snap && a ? (
          <>
            <div className="flex flex-wrap items-center gap-2 text-lg">
              <span className="bg-espresso/70 px-2 py-1 text-cream" data-testid="trader-style">{TIER_LABEL[p.tier]}</span>
              <span className="bg-espresso/70 px-2 py-1" style={{ color: MOOD_COLOR[a.mood] }} data-testid="trader-mood">{MOOD_ICON[a.mood]} {a.mood}</span>
              <span className="text-latte">Realized P&amp;L <b className={up(snap.realized)}>{fmtSigned(snap.realized)}</b></span>
              {snap.blowups > 0 && <span className="text-latte">Blow-ups: {snap.blowups}</span>}
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="bg-espresso/70 p-2"><div className="text-sm text-latte">Cash beans</div><div className="font-pixel text-sm text-cream">{snap.cash.toLocaleString("en-US")}</div></div>
              <div className="bg-espresso/70 p-2"><div className="text-sm text-latte">Net worth</div><div className="font-pixel text-sm text-cream" data-testid="trader-net">{Math.round(a.net).toLocaleString("en-US")}</div></div>
              <div className="bg-espresso/70 p-2"><div className="text-sm text-latte">Open P&amp;L</div><div className={`font-pixel text-sm ${up(a.pnlPct)}`}>{a.cost > 0 ? `${fmtPct(a.pnlPct)} · ${fmtSigned(a.unreal)}` : "flat"}</div></div>
            </div>
            <div>
              <h3 className="mb-1 font-pixel text-[10px] text-latte">HOLDINGS</h3>
              {a.lines.length ? (
                <ul className="flex flex-col gap-1 text-lg">
                  {a.lines.map((l) => (
                    <li key={l.sym} className="flex flex-wrap items-center justify-between gap-2 bg-espresso/70 px-3 py-1">
                      <span className="text-cream"><b>{l.sym}</b> · {l.shares.toLocaleString("en-US")} @ {fmtPrice(l.avg)}</span>
                      <span className="text-latte">now {fmtPrice(l.px)}</span>
                      <span className={up(l.pct)}>{fmtPct(l.pct)} · {fmtSigned(l.beans)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-lg text-latte">All cash right now.</p>}
            </div>
            <div>
              <h3 className="mb-1 font-pixel text-[10px] text-latte">LAST TRADES</h3>
              {snap.trades.length ? (
                <ul className="flex flex-col gap-1 text-lg">
                  {snap.trades.slice(0, SHOW_TRADES).map((t, i) => (
                    <li key={`${t.at}-${i}`} className="flex flex-wrap items-center justify-between gap-2 bg-espresso/70 px-3 py-1">
                      <span className={t.side === "buy" ? "text-mint" : "text-[#ff9a5a]"}>{t.tag === "blowup" ? "BLOW-UP" : t.side.toUpperCase()}</span>
                      <span className="text-cream">{t.tag === "blowup" ? "wiped out, rebuilding from a stipend" : `${t.shares.toLocaleString("en-US")} ${t.sym} @ ${fmtPrice(t.price)}`}</span>
                      <span className="text-latte">{t.pnl !== undefined ? <b className={up(t.pnl)}>{fmtSigned(t.pnl)}</b> : t.tag} · {ago(now - t.at)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-lg text-latte">No trades yet today.</p>}
            </div>
          </>
        ) : <p className="text-lg text-latte">Loading their books...</p>}
        <div className="flex justify-end gap-2">
          <button className="px-btn" disabled={busy} onClick={() => void ask()} data-testid="trader-again">Ask again</button>
        </div>
        <p className="text-sm text-latte">Cafe Beans are play money. Nothing here is real finance or advice.</p>
      </div>
    </div>
  );
}
