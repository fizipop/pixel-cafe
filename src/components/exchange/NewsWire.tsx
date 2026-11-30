"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { exchangeFeed } from "@/net/exchangeFeed";
import { SESSION_LABEL, clockLabel, equitySession, type NewsItem, type NewsKind } from "@/shared/exchange";

// The bottom-right News button and the Bean Street Wire drawer: live market catalysts, insider selling (Form 4) filings,
// dilution alerts, liquidity sweep warnings, pump & dumps, circuit breakers and rug-pull bulletins. The market is fictional.

const KIND: Record<NewsKind, { label: string; color: string; icon: string }> = {
  earnings: { label: "EARNINGS", color: "#58e1ff", icon: "📊" },
  insider: { label: "FORM 4", color: "#ffb04a", icon: "📝" },
  dilution: { label: "DILUTION", color: "#ff8a3a", icon: "💧" },
  sweep: { label: "SWEEP", color: "#c06bff", icon: "🧹" },
  pump: { label: "PUMP", color: "#38e07a", icon: "🚀" },
  dump: { label: "DUMP", color: "#ff4a4a", icon: "📉" },
  rug: { label: "RUG PULL", color: "#ff2a2a", icon: "🪤" },
  breaker: { label: "CIRCUIT BREAKER", color: "#ff2a2a", icon: "⚡" },
  squeeze: { label: "SQUEEZE", color: "#38e07a", icon: "🔥" },
  trial: { label: "TRIAL", color: "#58e1ff", icon: "🧪" },
  macro: { label: "MACRO", color: "#f2c36b", icon: "🌐" },
  bell: { label: "BELL", color: "#f2c36b", icon: "🔔" },
  halt: { label: "HALT", color: "#ffb04a", icon: "⏸" },
  buyout: { label: "BUYOUT", color: "#38e07a", icon: "🚀" },
  tier: { label: "TIER CHANGE", color: "#f2c36b", icon: "🏛" },
};
const FILTERS: { id: string; label: string; kinds: NewsKind[] | null }[] = [
  { id: "all", label: "All", kinds: null },
  { id: "breaking", label: "Breaking", kinds: null },
  { id: "insider", label: "Insider", kinds: ["insider"] },
  { id: "dilution", label: "Dilution", kinds: ["dilution"] },
  { id: "sweep", label: "Sweeps", kinds: ["sweep"] },
  { id: "rug", label: "Rugs & halts", kinds: ["rug", "breaker", "halt"] },
  { id: "buyout", label: "Buyouts", kinds: ["buyout", "squeeze", "pump"] },
  { id: "tier", label: "Graduations", kinds: ["tier"] },
];

export function useExchange() {
  useSyncExternalStore(exchangeFeed.subscribe, exchangeFeed.getVersion, exchangeFeed.getVersion);
  return exchangeFeed;
}

/** The little market clock in the HUD: the in-game time and the equities session (the market syncs to this clock). */
export function MarketClock() {
  const f = useExchange();
  const [, tick] = useState(0);
  useEffect(() => { const t = window.setInterval(() => tick((n) => n + 1), 1000); return () => window.clearInterval(t); }, []);
  if (!f.ready) return null;
  const gm = f.nowGm(), s = equitySession(gm);
  const color = s === "open" ? "text-mint" : s === "closed" ? "text-latte" : "text-amber";
  return (
    <span className="whitespace-nowrap text-latte" title="The exchange runs on the cafe's fast clock: one real second is one in-game minute (a day is 24 real minutes)" data-testid="market-clock">
      🕘 <b className="text-cream">{clockLabel(gm)}</b> <span className={color}>{SESSION_LABEL[s]}</span>
    </span>
  );
}

export function NewsButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const f = useExchange();
  return (
    <button
      className={`px-btn absolute bottom-3 right-3 z-20 flex items-center gap-2 !px-4 !py-2 ${open ? "" : "secondary"}`}
      onClick={(e) => { onToggle(); e.currentTarget.blur(); }}
      aria-label={f.unread ? `News, ${f.unread} unread breaking headlines` : "News"}
      aria-expanded={open}
      title="Bean Street Wire: live market news"
      data-testid="news-button"
    >
      <span aria-hidden>📰</span> News
      {f.unread > 0 && (
        <span className="absolute -right-2 -top-3 grid h-6 min-w-6 place-items-center rounded-full border-2 border-espresso bg-[#ff2a2a] px-1 text-sm text-white" data-testid="news-badge" role="status">
          <span className="absolute inset-0 animate-ping rounded-full bg-[#ff2a2a] opacity-60" aria-hidden />
          <span className="relative">{f.unread > 9 ? "9+" : f.unread}</span>
        </span>
      )}
    </button>
  );
}

function Item({ n }: { n: NewsItem }) {
  const k = KIND[n.kind] ?? KIND.macro;
  return (
    <li className="border-l-4 bg-espresso/70 px-3 py-2" style={{ borderColor: k.color }} data-testid="news-item" data-kind={n.kind}>
      <div className="flex items-center gap-2 text-sm">
        <span aria-hidden>{k.icon}</span>
        <span className="font-pixel text-[0.6rem]" style={{ color: k.color }}>{k.label}</span>
        {n.sym && <b className="text-cream">${n.sym}</b>}
        {n.breaking && <span className="bg-[#ff2a2a] px-1 text-xs text-white">BREAKING</span>}
        <span className="ml-auto text-latte">{clockLabel(n.gm)}</span>
      </div>
      <p className="mt-1 text-lg leading-snug text-cream">{n.head}</p>
    </li>
  );
}

export function NewsDrawer({ onClose }: { onClose: () => void }) {
  const f = useExchange();
  const [filter, setFilter] = useState("all");
  useEffect(() => { f.setDrawer(true); return () => f.setDrawer(false); }, [f]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const def = FILTERS.find((x) => x.id === filter)!;
  const list = f.news.filter((n) => (filter === "breaking" ? n.breaking : def.kinds ? def.kinds.includes(n.kind) : true));
  return (
    <aside className="px-panel absolute bottom-16 right-3 top-16 z-30 flex w-[min(26rem,92vw)] flex-col gap-2 p-3" role="complementary" aria-label="Bean Street Wire" data-testid="news-drawer">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-pixel text-xs text-amber">📰 BEAN STREET WIRE</h2>
        <button className="px-btn secondary !py-1" onClick={onClose}>Close</button>
      </div>
      <p className="text-sm text-latte">Live from the exchange floor. Fictional companies, fictional coins, pretend Cafe Beans.</p>
      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Filter headlines">
        {FILTERS.map((x) => (
          <button key={x.id} role="tab" aria-selected={filter === x.id} className={`px-btn !px-2 !py-1 !text-[0.55rem] ${filter === x.id ? "" : "secondary"}`} onClick={() => setFilter(x.id)}>{x.label}</button>
        ))}
      </div>
      {!f.ready && <p className="text-latte">Connecting to the wire…</p>}
      <ul className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1" aria-live="polite">
        {list.map((n) => <Item key={n.id} n={n} />)}
        {f.ready && !list.length && <li className="text-latte">Nothing here yet. Markets are quiet… for now.</li>}
      </ul>
    </aside>
  );
}
