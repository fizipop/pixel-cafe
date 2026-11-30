"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { SPELL, type SpellView } from "@/shared/party/spelling";
import { PlayerStrip, TimerBar, useRemaining, type GameProps } from "./ui";

/** Speak a word with the browser's voice (if there is one). */
function speak(word: string) {
  try {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(word);
    u.rate = 0.85;
    window.speechSynthesis.speak(u);
  } catch { /* no voice available: the clue still works */ }
}

/** Spelling Bee (Last Word Standing): a clue, a pattern and a shrinking timer. */
export default function SpellingGame({ view, game, net, sfx }: GameProps<SpellView>) {
  const left = useRemaining(view, game.deadline);
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const turnKey = `${game.round}:${game.turn}:${game.clue}`;
  const spoken = useRef("");

  useEffect(() => {
    if (!game.mine || !game.say || spoken.current === turnKey) return;
    spoken.current = turnKey;
    speak(game.say);
    sfx("select");
    queueMicrotask(() => input.current?.focus());
  }, [game.mine, game.say, turnKey, sfx]);
  useEffect(() => { queueMicrotask(() => { setText(""); setErr(null); }); }, [turnKey]);
  const last = game.last;
  useEffect(() => { if (last) sfx(last.ok ? "win" : "lose"); }, [last, sfx]);

  const submit = useCallback(async () => {
    const r = await net.pty("pty:act", { answer: text });
    if (!r.ok) setErr(r.reason); else { setText(""); setErr(null); }
  }, [net, text]);

  const turnName = view.roster[game.turn]?.name ?? "";
  return (
    <div>
      <PlayerStrip view={view} highlight={game.phase === "turn" ? game.turn : undefined} extra={(i) => <span aria-label={`${game.hearts[i]} hearts`}>{game.alive[i] ? "❤️".repeat(game.hearts[i]) : "💀"}</span>} />
      <div className="mb-2 flex flex-wrap items-center justify-between text-latte">
        <span>Round {game.round + 1} · Level {game.tier}/4</span>
        <span>{game.phase === "turn" ? `${Math.ceil((left ?? 0) / 1000)}s` : ""}</span>
      </div>
      {game.phase === "turn" && <TimerBar left={left} total={game.timerMs} />}
      <div className="my-4 bg-espresso/70 p-4 text-center">
        <p className="mb-1 text-latte">{game.mine ? "Your turn! Spell the word:" : `${turnName} is spelling…`}</p>
        <p className="text-2xl text-cream">{game.clue}</p>
        <p className="my-2 font-pixel text-lg tracking-widest text-amber" aria-label={`${game.length} letters, starting with ${game.pattern[0]}`}>{game.pattern}</p>
        <p className="text-sm text-latte">{game.length} letters{game.mine && game.say ? " · " : ""}{game.mine && game.say && <button className="underline" onClick={() => speak(game.say!)}>🔊 hear it again</button>}</p>
      </div>
      {game.mine ? (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <input ref={input} className="px-input flex-1 !text-2xl" value={text} onChange={(e) => setText(e.target.value)} maxLength={40} autoComplete="off" autoCapitalize="off" spellCheck={false} aria-label="Your spelling" placeholder="type the spelling…" />
          <button className="px-btn" type="submit" disabled={!text.trim()}>Spell it</button>
        </form>
      ) : <p className="text-center text-latte">{game.phase === "pause" ? "Next word coming up…" : "Wait for your turn. Misses cost a heart."}</p>}
      {err && <p className="mt-1 text-ember" role="alert">{err}</p>}
      {last && game.phase !== "turn" || (last && !game.mine) ? (
        <p className={`mt-3 text-xl ${last?.ok ? "text-mint" : "text-latte"}`} role="status">
          {last?.timeout ? `${view.roster[last.who]?.name} ran out of time.` : last?.ok ? `${view.roster[last.who]?.name} spelled it right!` : `${view.roster[last!.who]?.name} wrote "${last?.answer}".`} The word was <b className="text-cream">{last?.word}</b>.
        </p>
      ) : null}
      <p className="mt-3 text-sm text-latte">Three hearts each · {Math.round(SPELL.startMs / 1000)}s on the first round, shrinking to {Math.round(SPELL.minMs / 1000)}s · words get harder every two rounds.</p>
    </div>
  );
}
