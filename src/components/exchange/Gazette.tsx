"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { NetClient } from "@/net/client";
import type { SfxName } from "@/lib/sfx";
import { GROUPS, SESSION_LABEL, TICKERS, equitySession, fmtBig, fmtPrice, quoteFor, sessionOf, type NewsKind } from "@/shared/exchange";
import {
  CYCLE_DAYS, REAL_DAYS_PER_YEAR, REPORT_LABEL, YEAR_DAYS, analystTargets, consensus, dailySwing, dateLabel, etaLabel, floatClass, marketCap, nextReport, outlookOf,
  pastReports, realWait, reportEstimate, reportKind, riskProfile, upcomingCatalysts, type GazettePage, type Report,
} from "@/shared/gazette";
import { LORE } from "@/shared/gazetteLore";
import { TIER_LABEL, effective } from "@/shared/tiers";
import BusinessArc from "./BusinessArc";
import { useExchange } from "./NewsWire";
import { TierBadge } from "./Terminal";

// The Bean Street Gazette, Ticker Ledger: a flippable broadsheet with one page for every ticker. Page through them (buttons, a jump box,
// or the left / right arrow keys). Every page: the company profile, live price and float intel, 12-year analyst targets, the earnings
// chart and the next report, past and upcoming catalysts, and this ticker's slice of the Bean Street Wire. All fictional, all Cafe Beans.
const INK = "#1b1710", PAPER = "#efe6cf", PAPER_D = "#e2d6b8", RULE = "#3a3226", GREEN = "#1f7a45", RED = "#a8261f", GOLD = "#8a6a1a";
const SERIF = 'Georgia, "Times New Roman", serif';
const pct = (x: number, d = 1) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(d)}%`;
const KIND_ICON: Partial<Record<NewsKind, string>> = { earnings: "📊", insider: "📝", dilution: "💧", sweep: "🧹", pump: "🚀", dump: "📉", rug: "🪤", breaker: "⏸", squeeze: "🔥", trial: "🧪", macro: "🌐", halt: "⏸", buyout: "💥" };

function Rule({ thick = false }: { thick?: boolean }) { return <div style={{ borderTop: `${thick ? 3 : 1}px solid ${RULE}`, borderBottom: thick ? `1px solid ${RULE}` : undefined, height: thick ? 6 : 0, margin: "6px 0" }} />; }
function H({ children }: { children: React.ReactNode }) { return <h3 className="mb-1 mt-2 text-base font-bold uppercase tracking-widest" style={{ fontFamily: SERIF, borderBottom: `2px solid ${INK}`, color: INK }}>{children}</h3>; }

/** Bars of estimate (outline) against the actual result (filled), with a beat / miss marker for every report. */
function EarningsChart({ reports, unit }: { reports: Report[]; unit: string }) {
  if (!reports.length) return <p className="text-sm italic">No reports yet.</p>;
  const W = 330, Hh = 120, pad = 18, top = 14;
  const max = Math.max(...reports.map((r) => Math.max(r.est, r.actual))) * 1.15 || 1;
  const bw = (W - pad * 2) / reports.length;
  const y = (v: number) => Hh - 22 - (v / max) * (Hh - 22 - top);
  return (
    <svg viewBox={`0 0 ${W} ${Hh + 14}`} className="w-full" role="img" aria-label={`${unit} history: ${reports.map((r) => `${r.beat ? "beat" : "miss"} ${pct(r.surprise)}`).join(", ")}`} data-testid="earn-chart">
      <line x1={pad} x2={W - pad} y1={Hh - 22} y2={Hh - 22} stroke={RULE} />
      {reports.map((r, i) => {
        const x = pad + i * bw + bw * 0.14, w = bw * 0.72;
        const col = r.beat ? GREEN : RED;
        return (
          <g key={r.cycle}>
            <rect x={x} y={y(r.est)} width={w} height={Hh - 22 - y(r.est)} fill="none" stroke={INK} strokeDasharray="2 2" />
            <rect x={x + w * 0.2} y={y(r.actual)} width={w * 0.6} height={Hh - 22 - y(r.actual)} fill={col} fillOpacity={0.85} />
            <text x={x + w / 2} y={Math.min(y(r.actual), y(r.est)) - 3} textAnchor="middle" fontSize="9" fill={col} fontWeight="bold">{r.beat ? "▲" : "▼"}</text>
            <text x={x + w / 2} y={Hh - 10} textAnchor="middle" fontSize="8" fill={INK}>{pct(r.surprise, 0)}</text>
            <text x={x + w / 2} y={Hh + 2} textAnchor="middle" fontSize="7" fill={RULE}>Q{(r.cycle % 4) + 1}</text>
          </g>
        );
      })}
      <text x={pad} y={9} fontSize="8" fill={RULE}>{unit} (Beans): dashed = estimate, filled = reported</text>
    </svg>
  );
}

/** The bear / base / bull fan over the 12-year horizon. */
function TargetFan({ rows, now }: { rows: ReturnType<typeof analystTargets>; now: number }) {
  const W = 330, Hh = 110, pad = 26;
  const maxY = rows[rows.length - 1].year;
  const hi = Math.max(now, ...rows.map((r) => r.bull)), lo = Math.min(now, ...rows.map((r) => r.bear));
  const ly = (v: number) => (Math.log(Math.max(v, 1e-6)) - Math.log(Math.max(lo, 1e-6))) / (Math.log(hi) - Math.log(Math.max(lo, 1e-6)) || 1);
  const X = (yr: number) => pad + (yr / maxY) * (W - pad * 2), Y = (v: number) => Hh - 14 - ly(v) * (Hh - 28);
  const line = (key: "bear" | "base" | "bull") => [`${X(0)},${Y(now)}`, ...rows.map((r) => `${X(r.year)},${Y(r[key])}`)].join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${Hh + 10}`} className="w-full" role="img" aria-label="12-year bull, base and bear price targets" data-testid="target-fan">
      <polygon points={`${line("bull")} ${[...rows].reverse().map((r) => `${X(r.year)},${Y(r.bear)}`).join(" ")} ${X(0)},${Y(now)}`} fill={GOLD} fillOpacity={0.12} />
      <polyline points={line("bull")} fill="none" stroke={GREEN} strokeWidth="1.6" />
      <polyline points={line("base")} fill="none" stroke={INK} strokeWidth="1.6" />
      <polyline points={line("bear")} fill="none" stroke={RED} strokeWidth="1.6" />
      {rows.map((r) => <text key={r.year} x={X(r.year)} y={Hh + 6} textAnchor="middle" fontSize="8" fill={RULE}>Y{r.year}</text>)}
      <text x={X(0)} y={Hh + 6} textAnchor="middle" fontSize="8" fill={RULE}>now</text>
    </svg>
  );
}

export default function Gazette({ net, initialSym, onClose, sfx }: { net: NetClient; initialSym?: string | null; onClose: () => void; sfx: (n: SfxName) => void }) {
  const f = useExchange();
  const start = Math.max(0, TICKERS.findIndex((t) => t.sym === initialSym));
  const [idx, setIdx] = useState(start);
  const [dir, setDir] = useState<"next" | "prev">("next");
  const [jump, setJump] = useState("");
  const [pageData, setPage] = useState<GazettePage | null>(null);
  const [, tick] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const base = TICKERS[idx];
  const tier = f.tiers[idx] ?? base.group;
  const spec = effective(base, tier); // the ticker as it trades in its current tier
  const go = (to: number, d?: "next" | "prev") => {
    const n = ((to % TICKERS.length) + TICKERS.length) % TICKERS.length;
    if (n === idx) return;
    setDir(d ?? (to > idx ? "next" : "prev")); setIdx(n); sfx("click");
  };
  useEffect(() => { const t = window.setInterval(() => tick((n) => n + 1), 1000); return () => window.clearInterval(t); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.tagName === "INPUT" || e.target.tagName === "SELECT" || e.target.tagName === "TEXTAREA");
      if (e.key === "Escape") { e.stopPropagation(); onClose(); }
      else if (!typing && e.key === "ArrowRight") { e.preventDefault(); go(idx + 1, "next"); }
      else if (!typing && e.key === "ArrowLeft") { e.preventDefault(); go(idx - 1, "prev"); }
      else if (!typing && e.key === "Home") { e.preventDefault(); go(0, "prev"); }
      else if (!typing && e.key === "End") { e.preventDefault(); go(TICKERS.length - 1, "next"); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, onClose]);
  useEffect(() => {
    let live = true;
    net.ex<{ page: GazettePage }>("ex:gazette", { sym: spec.sym }).then((r) => { if (live && r.ok) setPage(r.page); });
    return () => { live = false; };
  }, [net, spec.sym]);

  const page = pageData && pageData.sym === spec.sym ? pageData : null; // (the old page is ignored while the new one loads)
  const gm = f.nowGm() || f.gm;
  const price = f.prices[idx] ?? spec.price0, floatM = f.floats[idx] ?? spec.floatM, dayChg = f.day[idx] ?? 0;
  const sess = sessionOf(spec, gm);
  const quote = quoteFor(spec, price, sess, floatM);
  const halted = (f.halts[idx] ?? 0) > gm;
  const lore = LORE[spec.sym];
  const fc = floatClass(spec, floatM);
  const risk = riskProfile(spec);
  const targets = useMemo(() => analystTargets(spec, price, gm), [spec, price, gm]);
  const cons = consensus(spec, price);
  const reports = useMemo(() => pastReports(spec, gm, 8), [spec, gm]);
  const rk = REPORT_LABEL[reportKind(spec)];
  const next = nextReport(spec, gm);
  const upcoming = upcomingCatalysts(spec, price, dayChg, gm, page);
  const wire = f.news.filter((n) => n.sym === spec.sym);
  const outlook = outlookOf(spec);
  const ratingColor = cons.rating === "STRONG BUY" || cons.rating === "BUY" ? GREEN : cons.rating === "HOLD" ? GOLD : RED;
  const match = (q: string) => { const u = q.trim().toUpperCase(); if (!u) return -1; const e = TICKERS.findIndex((t) => t.sym === u); return e >= 0 ? e : TICKERS.findIndex((t) => t.sym.startsWith(u) || t.name.toUpperCase().includes(u)); };

  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/75 p-2" role="dialog" aria-modal="true" aria-label="The Bean Street Gazette, Ticker Ledger" data-testid="gazette">
      <div className="flex max-h-[97vh] w-[min(1180px,99vw)] flex-col overflow-hidden shadow-2xl" style={{ background: PAPER, color: INK, fontFamily: SERIF, border: `3px solid ${INK}` }}>
        {/* masthead */}
        <header className="px-4 pt-2 text-center" style={{ background: PAPER_D, borderBottom: `3px double ${INK}` }}>
          <div className="flex items-center justify-between text-xs uppercase tracking-widest">
            <span>{dateLabel(gm)} · {SESSION_LABEL[equitySession(gm)]}</span>
            <span data-testid="gz-page">Page {idx + 1} of {TICKERS.length}</span>
            <button className="border px-2 py-0.5 hover:bg-black/10" style={{ borderColor: INK }} onClick={onClose} aria-label="Close the Gazette">Close (Esc)</button>
          </div>
          <h2 className="text-3xl font-black uppercase tracking-[0.18em] sm:text-4xl" style={{ fontFamily: SERIF }}>The Bean Street Gazette</h2>
          <p className="pb-1 text-sm italic">— Ticker Ledger · every ticker, one page · fictional companies, pretend Cafe Beans —</p>
        </header>
        {/* controls */}
        <div className="flex flex-wrap items-center gap-2 px-3 py-1.5" style={{ background: PAPER_D, borderBottom: `1px solid ${RULE}` }}>
          <button className="border px-3 py-1 font-bold hover:bg-black/10" style={{ borderColor: INK }} onClick={() => go(idx - 1, "prev")} aria-label="Previous page" data-testid="gz-prev">◀ Prev</button>
          <button className="border px-3 py-1 font-bold hover:bg-black/10" style={{ borderColor: INK }} onClick={() => go(idx + 1, "next")} aria-label="Next page" data-testid="gz-next">Next ▶</button>
          <label className="flex items-center gap-1 text-sm">Jump to
            <select className="border bg-transparent px-1 py-1" style={{ borderColor: INK }} value={spec.sym} onChange={(e) => go(TICKERS.findIndex((t) => t.sym === e.target.value))} data-testid="gz-select" aria-label="Jump to a ticker">
              {GROUPS.map((g) => <optgroup key={g.id} label={g.label}>{TICKERS.filter((t, ti) => (f.tiers[ti] ?? t.group) === g.id).map((t) => <option key={t.sym} value={t.sym}>${t.sym} · {t.name}</option>)}</optgroup>)}
            </select>
          </label>
          <form className="flex items-center gap-1 text-sm" onSubmit={(e) => { e.preventDefault(); const m = match(jump); if (m >= 0) { go(m); setJump(""); inputRef.current?.blur(); } }}>
            <input ref={inputRef} className="w-28 border bg-transparent px-2 py-1" style={{ borderColor: INK }} placeholder="type a ticker" value={jump} onChange={(e) => setJump(e.target.value)} aria-label="Type a ticker to jump to" data-testid="gz-jump" />
            <button className="border px-2 py-1 hover:bg-black/10" style={{ borderColor: INK }} type="submit">Go</button>
          </form>
          <span className="ml-auto text-xs italic">Tip: use the ← → arrow keys to flip pages</span>
        </div>
        {/* the page */}
        <div key={spec.sym} className={`min-h-0 flex-1 overflow-y-auto px-4 pb-3 ${dir === "next" ? "gz-flip-next" : "gz-flip-prev"}`} data-testid="gz-sheet" data-sym={spec.sym}>
          <div className="mt-2 flex flex-wrap items-end gap-3">
            <span className="px-3 py-1 text-3xl font-black tracking-wider" style={{ background: INK, color: PAPER }} data-testid="gz-badge">${spec.sym}</span>
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-black leading-tight sm:text-3xl">{spec.name}</h1>
              <p className="text-sm uppercase tracking-widest">{lore?.sector ?? spec.group} · {TIER_LABEL[tier]} <TierBadge home={base.group} tier={tier} /></p>
            </div>
            <div className="text-right">
              <div className="text-3xl font-black" data-testid="gz-price">{fmtPrice(price)} <span className="text-base">Beans</span></div>
              <div className="text-lg font-bold" style={{ color: dayChg >= 0 ? GREEN : RED }}>{dayChg >= 0 ? "▲" : "▼"} {pct(dayChg, 2)} {halted && <span style={{ color: GOLD }}>· HALTED</span>}</div>
            </div>
          </div>
          <Rule thick />
          <div className="grid gap-4 lg:grid-cols-3">
            {/* column 1: profile, intel, risk */}
            <section>
              <H>Company profile</H>
              <p className="text-base leading-snug">{lore?.profile ?? spec.blurb}</p>
              <p className="mt-1 text-sm italic">&ldquo;{spec.blurb}&rdquo;</p>
              <H>Business arc</H>
              <BusinessArc page={page} price={price} gm={gm} />
              <H>Price &amp; float intel</H>
              <table className="w-full text-sm" data-testid="gz-intel"><tbody>
                {([
                  ["Float", `${floatM >= 1000 ? fmtBig(floatM * 1e6) : floatM.toLocaleString("en-US", { maximumFractionDigits: 1 }) + "M"} ${spec.kind === "crypto" ? "coins" : "shares"}`],
                  ["Tier", TIER_LABEL[tier]],
                  ["Float class", fc.label],
                  ["Market cap", `${fmtBig(marketCap(price, floatM))} Beans`],
                  ["Session", spec.kind === "crypto" ? "24/7 crypto" : SESSION_LABEL[sess]],
                  ["Spread", `${quote.spreadBps.toFixed(0)} bps (${quote.tradable ? "trading" : "closed"})`],
                  ["Book depth", `~${fmtBig(quote.liqBeans)} Beans before slippage`],
                  ["Typical day", `±${(dailySwing(spec) * 100).toFixed(1)}%`],
                  ["Risk", risk.level],
                ] as [string, string][]).map(([k, v]) => <tr key={k} style={{ borderBottom: `1px dotted ${RULE}` }}><td className="py-0.5 pr-2 font-bold">{k}</td><td className="py-0.5 text-right">{v}</td></tr>)}
              </tbody></table>
              <ul className="mt-1 list-disc pl-5 text-sm" data-testid="gz-risk">{risk.notes.map((n) => <li key={n}>{n}</li>)}</ul>
            </section>
            {/* column 2: targets, earnings */}
            <section>
              <H>12-year analyst targets</H>
              <div className="flex items-center gap-2">
                <span className="px-2 py-1 text-sm font-black tracking-wider text-white" style={{ background: ratingColor }} data-testid="gz-rating">{cons.rating}{cons.speculative ? " · SPECULATIVE" : ""}</span>
                <span className="text-xs">{cons.analysts} analysts: {cons.buy} buy · {cons.hold} hold · {cons.sell} sell</span>
              </div>
              <TargetFan rows={targets} now={price} />
              <table className="w-full text-xs" data-testid="gz-targets">
                <thead><tr style={{ borderBottom: `2px solid ${INK}` }}><th className="text-left">Year</th><th className="text-right" style={{ color: RED }}>Bear</th><th className="text-right">Base</th><th className="text-right" style={{ color: GREEN }}>Bull</th></tr></thead>
                <tbody>
                  {targets.map((t) => (
                    <tr key={t.year} style={{ borderBottom: `1px dotted ${RULE}` }} data-year={t.year}>
                      <td className="py-0.5">Y{t.year}<span className="block text-[10px] opacity-70">Day {Math.round(t.gm / 1440).toLocaleString("en-US")} · ≈{(t.year * REAL_DAYS_PER_YEAR).toFixed(1)} real days</span></td>
                      <td className="text-right" style={{ color: RED }}>{fmtPrice(t.bear)}<span className="block text-[10px]">{pct(t.bear / price - 1, 0)}</span></td>
                      <td className="text-right font-bold">{fmtPrice(t.base)}<span className="block text-[10px]">{pct(t.base / price - 1, 0)}</span></td>
                      <td className="text-right" style={{ color: GREEN }}>{fmtPrice(t.bull)}<span className="block text-[10px]">{pct(t.bull / price - 1, 0)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-1 text-[11px] italic">Outlook: {outlook.note} ({(outlook.g * 100).toFixed(0)}% a year base case). One in-game year is {YEAR_DAYS} in-game days. Made-up numbers, not advice.</p>
              <H>{rk.title} history</H>
              <EarningsChart reports={reports} unit={rk.unit} />
              <div className="mt-1 border-2 px-2 py-1" style={{ borderColor: INK, background: PAPER_D }} data-testid="gz-next-report">
                <div className="text-xs font-bold uppercase tracking-widest">Next {rk.noun}</div>
                <div className="text-lg font-black">{dateLabel(next.gm)} · {next.session}</div>
                <div className="text-sm">In <b>{etaLabel(next.eta)}</b> in-game ({realWait(next.eta)}) · estimate {fmtPrice(reportEstimate(spec, next.cycle))} {rk.unit} · reports every {CYCLE_DAYS} in-game days</div>
              </div>
            </section>
            {/* column 3: catalysts and news */}
            <section>
              <H>Upcoming catalysts</H>
              <ul className="space-y-1 text-sm" data-testid="gz-upcoming">
                {upcoming.map((u, i) => (
                  <li key={i} className="border-l-4 pl-2" style={{ borderColor: u.kind === "scheduled" ? INK : u.kind === "live" ? RED : GOLD }}>
                    <b className="text-xs uppercase">{u.kind === "scheduled" ? "Scheduled" : u.kind === "live" ? "Right now" : "Watch"}</b>
                    {u.gm !== undefined && <span className="text-xs"> · {dateLabel(u.gm)} (in {etaLabel(Math.max(0, u.gm - gm))})</span>}
                    <div>{u.text}</div>
                  </li>
                ))}
              </ul>
              <H>Past catalysts</H>
              <ul className="space-y-1 text-sm" data-testid="gz-past">
                {!page && <li className="italic">Loading the morgue…</li>}
                {page && !page.cat.length && <li className="italic">Nothing logged yet: a quiet tape.</li>}
                {page?.cat.slice(0, 8).map((c, i) => (
                  <li key={`${c.gm}-${i}`} className="border-l-4 pl-2" style={{ borderColor: RULE }}>
                    <span className="text-xs">{KIND_ICON[c.kind] ?? "•"} {dateLabel(c.gm)}</span>
                    <div>{c.head}</div>
                  </li>
                ))}
              </ul>
              <H>On the Wire: ${spec.sym}</H>
              <ul className="space-y-1 text-sm" data-testid="gz-news">
                {!wire.length && <li className="italic">No headlines for ${spec.sym} on the Bean Street Wire right now.</li>}
                {wire.slice(0, 8).map((n) => (
                  <li key={n.id} className="border-l-4 pl-2" style={{ borderColor: n.breaking ? RED : RULE }}>
                    <span className="text-xs">{KIND_ICON[n.kind] ?? "•"} {dateLabel(n.gm)} {n.breaking && <b style={{ color: RED }}>BREAKING</b>}</span>
                    <div>{n.head}</div>
                  </li>
                ))}
              </ul>
            </section>
          </div>
          <Rule thick />
          <p className="text-center text-[11px] italic">The Bean Street Gazette is a work of fiction. Prices, targets and analysts are made up. Cafe Beans are play money: they can&apos;t be bought with real money, cashed out or traded.</p>
        </div>
      </div>
    </div>
  );
}
