"use client";
import { useEffect, useRef } from "react";
import type { NetClient } from "@/net/client";
import type { PartyKind } from "@/shared/party/common";
import type { SketchView } from "@/shared/party/sketch";
import type { SpellView } from "@/shared/party/spelling";
import type { TriviaView } from "@/shared/party/trivia";
import type { UnoView } from "@/shared/party/uno";
import type { BombView } from "@/shared/party/bomb";
import BombGame from "./BombGame";
import SketchGame from "./SketchGame";
import SpellingGame from "./SpellingGame";
import TriviaGame from "./TriviaGame";
import UnoGame from "./UnoGame";
import { Lobby, PartyFrame, ResultBar, usePartyView, type PartyProps } from "./ui";

/** The window for a Floor 4 party table: lobby -> the game itself -> the result. All state comes from the server (net.party). */
export default function PartyHost({ kind, net, onClose, onStand, sfx, announce }: { kind: PartyKind; onClose: () => void; onStand: () => void } & PartyProps) {
  const view = usePartyView(net);
  const said = useRef<string>("");
  // the arena PA calls the result of a game once
  useEffect(() => {
    if (view?.phase === "over" && view.result) {
      const key = `${view.kind}:${view.result.winners.join(",")}:${view.now}`;
      if (said.current.startsWith(`${view.kind}:${view.result.winners.join(",")}`)) return;
      said.current = key;
      if (view.result.won) { sfx("jackpot"); announce(view.result.pot >= 100 ? "BIG WIN!" : "YOU WIN!"); } else sfx("lose");
    }
    if (view?.phase === "lobby") said.current = "";
  }, [view, sfx, announce]);

  const stand = () => onStand(); // CafeGame stands the character up (which also tells the server)
  return (
    <PartyFrame kind={kind} net={net} onHide={onClose} onStand={stand}>
      {!view || view.kind !== kind ? <p className="text-xl text-latte">Joining the table…</p>
        : view.phase === "lobby" || !view.game ? <Lobby view={view} net={net} sfx={sfx} />
        : (
          <>
            <Game view={view} net={net} sfx={sfx} announce={announce} />
            {view.phase === "over" && <ResultBar view={view} net={net} sfx={sfx} />}
          </>
        )}
    </PartyFrame>
  );
}

function Game({ view, net, sfx, announce }: { view: NonNullable<ReturnType<typeof usePartyView>>; net: NetClient } & Omit<PartyProps, "net">) {
  const p = { view, net, sfx, announce };
  switch (view.game!.game) {
    case "spell": return <SpellingGame {...p} game={view.game as SpellView} />;
    case "uno": return <UnoGame {...p} game={view.game as UnoView} />;
    case "sketch": return <SketchGame {...p} game={view.game as SketchView} />;
    case "trivia": return <TriviaGame {...p} game={view.game as TriviaView} />;
    case "bomb": return <BombGame {...p} game={view.game as BombView} />;
  }
}
