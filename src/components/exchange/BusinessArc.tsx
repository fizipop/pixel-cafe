"use client";
import { dateLabel, type GazettePage } from "@/shared/gazette";
import { TIER, TIER_LABEL, rankOf } from "@/shared/tiers";

// The Gazette's "Business arc": which tier the company is in, how long it has been there, the momentum meter toward graduation or
// demotion (reviewed daily at the closing bell) and the dated history of its tier moves.
const GREEN = "#1f7a45", RED = "#a8261f", INK = "#1b1710";
const pct = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;

export default function BusinessArc({ page, price, gm }: { page: GazettePage | null; price: number; gm: number }) {
  if (!page) return <p className="text-sm italic" data-testid="gz-arc">Loading the business arc…</p>;
  const ladder = rankOf(page.tier) >= 0;
  const days = Math.max(0, Math.floor((gm - page.since) / 1440));
  const m = page.merit, span = TIER.PROMOTE_MERIT;
  return (
    <div data-testid="gz-arc" className="text-sm">
      <p>Now: <b>{TIER_LABEL[page.tier]}</b>{page.since > 0 ? ` since ${dateLabel(page.since)} (${days} in-game days)` : " (since the listing)"}.</p>
      {ladder && (
        <div className="my-1" data-testid="gz-momentum">
          <div className="relative h-3 border" style={{ borderColor: INK }} role="img" aria-label={`Momentum ${m.toFixed(1)} of ${span}`}>
            <div className="absolute inset-y-0 left-1/2 w-px" style={{ background: INK }} />
            <div className="absolute inset-y-0" style={{ background: m >= 0 ? GREEN : RED, left: m >= 0 ? "50%" : `${50 + (Math.max(m, -span) / span) * 50}%`, width: `${Math.min(1, Math.abs(m) / span) * 50}%` }} />
          </div>
          <div className="flex justify-between text-[10px]"><span>demotion {TIER.DEMOTE_MERIT}</span><span>momentum {m.toFixed(1)}</span><span>graduation +{span}</span></div>
          <p className="text-xs">
            Price vs. tier entry: <b>{pct(price / page.entryP - 1)}</b> (graduating needs +{((TIER.UP_PRICE - 1) * 100).toFixed(0)}%, a demotion {((TIER.DOWN_PRICE - 1) * 100).toFixed(0)}%), after at least {TIER.MIN_DAYS} in-game days in a tier.
            Reviewed daily at the closing bell: earnings streaks, catalysts, price durability and share-count shifts.
          </p>
        </div>
      )}
      {page.arc.length > 0 ? (
        <ul className="space-y-1">
          {page.arc.map((mv) => {
            const up = rankOf(mv.to) > rankOf(mv.from);
            return (
              <li key={mv.gm} className="border-l-4 pl-2" style={{ borderColor: up ? GREEN : RED }}>
                <span className="text-xs">{dateLabel(mv.gm)} · {mv.how === "intraday" ? "INTRADAY RE-RATING" : "multi-day"}</span>
                <div>{up ? "▲ Graduated" : "▼ Demoted"}: {TIER_LABEL[mv.from]} → <b>{TIER_LABEL[mv.to]}</b> ({mv.why})</div>
              </li>
            );
          })}
        </ul>
      ) : <p className="italic">No tier changes yet: still {TIER_LABEL[page.tier]}.</p>}
    </div>
  );
}
