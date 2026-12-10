"use client";
import { useCallback, useEffect, useState } from "react";
import type { BoardRow, BoardView } from "@/shared/protocol";
import { unescapeHtml } from "@/shared/text";
import { fmtTime } from "@/shared/racer";
import { ArcadeFrame, type ArcadeProps } from "./ui";

const REFRESH_MS = 6000;
const TOP = 10; // the server sends the top ten of each board
const MEDAL = ["🥇", "🥈", "🥉"]; // the same medals as the Outfit Board

function Column({ title, rows, fmt, emptyText, play }: { title: string; rows: BoardRow[]; fmt: (n: number) => string; emptyText: string; /** where to go to get on this board */ play: string }) {
  return (
    <section className="bg-espresso/70 p-3" aria-label={title}>
      <h3 className="mb-2 font-pixel text-[0.6rem] leading-relaxed text-amber">{title}</h3>
      {rows.length === 0 ? <p className="text-latte">{emptyText}</p> : (
        <ol className="space-y-1 text-lg">
          {rows.map((r, i) => (
            <li key={`${r.name}-${i}`} className={`flex items-center justify-between gap-2 ${r.mine ? "text-mint" : "text-cream"}`}>
              <span className="truncate"><span className="mr-1 text-latte">{i + 1}.</span>{MEDAL[i] ? `${MEDAL[i]} ` : ""}{unescapeHtml(r.name)}{r.mine ? " (you)" : ""}</span>
              <b>{fmt(r.value)}</b>
            </li>
          ))}
        </ol>
      )}
      {rows.length > 0 && !rows.some((r) => r.mine) && <p className="mt-2 text-sm text-latte" data-testid="not-ranked">{rows.length >= TOP ? `You are not in the top ${TOP} yet.` : "You are not on this board yet."} {play}</p>}
    </section>
  );
}

/** The Leaderboard Kiosk: Penguin Cross and To the Moon multipliers, Neon Drift GP fastest laps, Beat Battle scores, Pixel Fighter II win streaks, richest wallets. */
export default function ArcadeBoard({ net, onClose }: ArcadeProps) {
  const [view, setView] = useState<BoardView | null>(null);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    const r = await net.call<{ view: BoardView }>("arcade:board");
    if (r.ok) { setView(r.view); setError(""); } else setError(r.reason);
  }, [net]);
  useEffect(() => {
    queueMicrotask(() => void refresh());
    const t = setInterval(() => void refresh(), REFRESH_MS);
    return () => clearInterval(t);
  }, [refresh]);

  return (
    <ArcadeFrame title="Arcade Leaderboards" net={net} onClose={onClose} width="max-w-5xl" accent="text-[#ff9bd0]">
      {error && <p className="mb-2 text-ember">{error}</p>}
      {!view && !error && <p className="text-latte">Loading the scores…</p>}
      {view && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Column title="Penguin Cross · biggest cash-outs" rows={view.penguin} fmt={(n) => `×${n.toFixed(2)}`} emptyText="Nobody has crossed yet." play="Play Penguin Cross to get on." />
          <Column title="To the Moon · biggest multipliers" rows={view.moon} fmt={(n) => `×${n.toFixed(2)}`} emptyText="Nobody has cashed out yet." play="Cash out in To the Moon to get on." />
          <Column title="Neon Drift GP · fastest laps" rows={view.drift} fmt={fmtTime} emptyText="No laps yet. Hit the track!" play="Finish a Neon Drift GP race to get on." />
          <Column title="Beat Battle · high scores" rows={view.beat} fmt={(n) => n.toLocaleString()} emptyText="No songs played yet." play="Finish a Beat Battle song to get on." />
          <Column title="Pixel Fighter II · win streaks" rows={view.fighter} fmt={(n) => `${n} win${n === 1 ? "" : "s"}`} emptyText="No streaks yet. Step up!" play="Win a Pixel Fighter II bout to get on." />
          <Column title="Richest Cafe Beans" rows={view.rich} fmt={(n) => `🫘 ${n}`} emptyText="Nobody yet." play="Win some beans to climb." />
        </div>
      )}
      <p className="mt-3 text-sm text-latte">Top {TOP} of each game, saved on the server and shared by everyone. Updates every few seconds. Rank 1 gets the 🥇.</p>
    </ArcadeFrame>
  );
}
