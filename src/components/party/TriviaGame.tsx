"use client";
import { useEffect } from "react";
import type { TriviaView } from "@/shared/party/trivia";
import { PlayerStrip, TimerBar, useRemaining, type GameProps } from "./ui";

const KEYS = ["A", "B", "C", "D"];

/** Rapid-Fire Trivia Showdown: four options, one clock; faster correct answers score more. */
export default function TriviaGame({ view, game, net, sfx }: GameProps<TriviaView>) {
  const left = useRemaining(view, game.deadline);
  const asking = game.phase === "ask";
  const locked = game.mine >= 0;
  const pick = async (i: number) => { if (!asking || locked) return; sfx("select"); const r = await net.pty("pty:act", { pick: i }); if (!r.ok) sfx("lose"); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.target instanceof HTMLInputElement) return; const n = Number(e.key); if (n >= 1 && n <= 4) void pick(n - 1); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const rev = game.reveal;
  useEffect(() => { if (rev && game.mine >= 0) sfx(game.mine === rev.correct ? "win" : "lose"); }, [rev?.correct, game.n]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      <PlayerStrip view={view} extra={(i) => <span><b>{game.scores[i]}</b>{asking && game.answered[i] ? " ✔" : ""}{rev && rev.gains[i] > 0 ? <span className="text-mint"> +{rev.gains[i]}</span> : ""}</span>} />
      <div className="mb-2 flex justify-between text-latte"><span>Question {game.n} / {game.total}</span><span className="bg-bark px-2 text-cream">{game.cat}</span><span>{asking ? `${Math.ceil((left ?? 0) / 1000)}s` : ""}</span></div>
      {asking && <TimerBar left={left} total={game.answerMs} />}
      <p className="my-4 bg-espresso/70 p-4 text-center text-2xl text-cream" aria-live="polite">{game.q}</p>
      <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label="Answers">
        {game.options.map((o, i) => {
          const isRight = rev?.correct === i;
          const mine = game.mine === i;
          const cls = rev ? (isRight ? "border-mint bg-[#1f4a35] text-cream" : mine ? "border-ember bg-[#4a1f1f] text-latte" : "border-bark bg-espresso/60 text-latte") : mine ? "border-amber bg-bark text-cream" : "border-bark bg-espresso text-cream hover:border-amber";
          return (
            <button key={i} className={`flex items-center gap-3 border-4 px-3 py-3 text-left text-xl ${cls}`} disabled={!asking || locked} onClick={() => void pick(i)} aria-label={`${KEYS[i]}: ${o}${rev && isRight ? " (correct)" : ""}`}>
              <span className="font-pixel text-xs text-amber">{KEYS[i]}</span><span>{o}</span>
              {rev && <span className="ml-auto text-sm">{rev.picks.map((p, k) => (p === i ? (view.roster[k]?.mine ? "you" : view.roster[k]?.name) : null)).filter(Boolean).join(", ")}</span>}
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-sm text-latte">{asking ? (locked ? "Locked in! Waiting for the others…" : "Press 1-4 or click. Faster correct answers score up to 1000.") : rev && game.mine === rev.correct ? "Correct!" : rev ? "Not this time." : ""}</p>
    </div>
  );
}
