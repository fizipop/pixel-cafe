"use client";
import { useEffect, useRef, useState } from "react";
import { COLOR_NAME, UNO_COLORS, cardName, type UnoCard, type UnoColor, type UnoView } from "@/shared/party/uno";
import { TimerBar, useRemaining, type GameProps } from "./ui";

const BG: Record<string, string> = { R: "#d9304a", Y: "#f2c36b", G: "#2f9e5b", B: "#2f6fa8", W: "#1f140d" };
const FG: Record<string, string> = { R: "#fff6e0", Y: "#1f140d", G: "#fff6e0", B: "#fff6e0", W: "#fff6e0" };
const GLYPH: Record<string, string> = { S: "⊘", R: "⇄", D: "+2", W: "★", F: "+4" };
const glyph = (v: string) => GLYPH[v] ?? v;

export function Card({ card, small, onClick, disabled, label, dim }: { card: UnoCard; small?: boolean; onClick?: () => void; disabled?: boolean; label?: string; dim?: boolean }) {
  const w = small ? "w-12 h-[4.2rem]" : "w-[4.2rem] h-[6rem]";
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      className={`${w} relative shrink-0 border-4 border-[#fff6e0] font-pixel ${onClick && !disabled ? "cursor-pointer hover:-translate-y-2" : ""} ${dim ? "opacity-45" : ""} transition-transform`}
      style={{ background: BG[card.c], color: FG[card.c] }}
      onClick={onClick} disabled={onClick ? disabled : undefined} aria-label={label ?? cardName(card)}
    >
      <span className="absolute left-1 top-0.5 text-[0.55rem]">{glyph(card.v)}</span>
      <span className="grid h-full place-items-center text-lg">{card.c === "W" ? <span className="text-sm" style={{ background: "conic-gradient(#d9304a,#f2c36b,#2f9e5b,#2f6fa8,#d9304a)", WebkitBackgroundClip: "text", color: "transparent" }}>{glyph(card.v)}</span> : glyph(card.v)}</span>
    </Tag>
  );
}

/** Pixel UNO: your hand, the discard pile, turn timer, the UNO call, and a colour picker for Wilds. */
export default function UnoGame({ view, game, net, sfx }: GameProps<UnoView>) {
  const left = useRemaining(view, game.deadline);
  const unoLeft = useRemaining(view, game.uno?.until);
  const [pickFor, setPickFor] = useState<number | null>(null); // a wild waiting for its colour
  const [err, setErr] = useState<string | null>(null);
  const myTurn = game.turn === view.mySeat && game.phase === "play";
  const lastMsg = useRef("");
  useEffect(() => { if (game.msg !== lastMsg.current) { lastMsg.current = game.msg; sfx("cardFlip"); } }, [game.msg, sfx]);
  useEffect(() => { queueMicrotask(() => setPickFor(null)); }, [game.turn]);

  const act = async (a: object) => { const r = await net.pty("pty:act", a); if (!r.ok) { setErr(r.reason); sfx("lose"); } else setErr(null); };
  const play = (i: number) => {
    if (!myTurn || !game.playable[i]) return;
    if (game.hand[i].c === "W") { setPickFor(i); return; }
    void act({ type: "play", i });
  };
  const call = game.uno && !game.uno.called ? game.uno : null;
  const iAmCaller = call && call.who === view.mySeat;

  return (
    <div>
      <ul className="mb-3 flex flex-wrap gap-2" aria-label="Players">
        {view.roster.map((r, i) => (
          <li key={i} className={`flex items-center gap-2 px-3 py-1 ${game.turn === i && game.phase === "play" ? "bg-amber text-espresso" : r.mine ? "bg-bark text-cream" : "bg-espresso/70 text-latte"}`}>
            <span>{r.bot ? "🤖" : "🙂"} {r.name}{r.mine ? " (you)" : ""}</span>
            <span className="font-pixel text-[0.6rem]" aria-label={`${game.counts[i]} cards`}>🂠 {game.counts[i]}</span>
            {game.uno?.who === i && <span className="font-pixel text-[0.55rem] text-ember">UNO{game.uno.called ? "!" : "?"}</span>}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-center gap-6 bg-espresso/60 p-4">
        <div className="text-center">
          <button className="relative h-[6rem] w-[4.2rem] border-4 border-[#fff6e0] bg-[#1f140d] font-pixel text-xs text-amber enabled:hover:-translate-y-2" disabled={!myTurn || game.drew} onClick={() => void act({ type: "draw" })} aria-label={`Draw a card (${game.deck} left)`}>DRAW<br /><span className="text-[0.55rem] text-latte">{game.deck}</span></button>
        </div>
        <div className="text-center">
          <Card card={game.top} label={`Top card: ${cardName(game.top)}`} />
          <div className="mt-1 flex items-center justify-center gap-1 text-latte"><span className="inline-block h-4 w-4 border-2 border-[#fff6e0]" style={{ background: BG[game.color] }} /> {COLOR_NAME[game.color]} {game.dir === 1 ? "↻" : "↺"}</div>
        </div>
        <div className="flex min-w-48 flex-col gap-2">
          <p className="text-lg text-cream" aria-live="polite">{game.msg}</p>
          {game.phase === "play" && <TimerBar left={left} total={25000} />}
          <p className={myTurn ? "text-xl text-amber" : "text-latte"}>{game.phase === "over" ? "Round over" : myTurn ? (game.drew ? "Play the card you drew, or pass." : "Your turn!") : `${view.roster[game.turn]?.name}'s turn`}</p>
          {myTurn && game.drew && <button className="px-btn" onClick={() => void act({ type: "pass" })}>Pass</button>}
        </div>
      </div>

      {pickFor !== null && (
        <div className="mt-3 flex items-center justify-center gap-2" role="group" aria-label="Pick a colour">
          <span className="text-latte">Choose a colour:</span>
          {UNO_COLORS.map((c: UnoColor) => <button key={c} className="h-10 w-14 border-4 border-[#fff6e0]" style={{ background: BG[c] }} aria-label={COLOR_NAME[c]} onClick={() => { const i = pickFor; setPickFor(null); void act({ type: "play", i, color: c }); }} />)}
          <button className="px-btn secondary" onClick={() => setPickFor(null)}>Cancel</button>
        </div>
      )}

      <div className="mt-4 flex items-end gap-3">
        <div className="flex min-h-28 flex-1 flex-wrap gap-2 pt-3" aria-label="Your hand">
          {game.hand.length === 0 && <p className="text-latte">{view.mySeat < 0 ? "You are watching this round." : "No cards."}</p>}
          {game.hand.map((c, i) => <Card key={i} card={c} onClick={() => play(i)} disabled={!game.playable[i]} dim={myTurn && !game.playable[i]} />)}
        </div>
        <button
          className={`px-btn !px-5 !py-4 ${call ? "animate-pulse" : "secondary"}`} disabled={!call}
          onClick={() => void act({ type: "uno" })} aria-label={iAmCaller ? "Call UNO" : "Catch a player who forgot UNO"}
        >
          {iAmCaller ? "UNO!" : call ? "Catch!" : "UNO"}
          {call && <div className="text-xs">{Math.ceil((unoLeft ?? 0) / 1000)}s</div>}
        </button>
      </div>
      {err && <p className="mt-1 text-ember" role="alert">{err}</p>}
      <p className="mt-2 text-sm text-latte">Match colour or number · Skip, Reverse, Draw 2, Wild and Wild Draw 4 · Call UNO when you play down to one card, or draw two!</p>
    </div>
  );
}
