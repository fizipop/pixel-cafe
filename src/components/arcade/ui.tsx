"use client";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import CharacterPreview from "../CharacterPreview";
import type { NetClient } from "@/net/client";
import { FREE_REWARD_CAP, FREE_REWARD_WINDOW_MS, MIN_BET, type SlotSymbol } from "@/shared/arcade";
import { QUICK_CHIPS, betFromText, commitBet, halfBet, maxBet, sanitizeBetText } from "@/shared/betInput";
import type { SfxName } from "@/lib/sfx";
import type { AnnounceLine } from "@/lib/announcer";

export type ArcadeProps = {
  net: NetClient;
  onClose: () => void;
  sfx: (n: SfxName) => void;
  /** The shared arcade announcer (voice + stinger). Only call it for real game events. */
  announce: (line: AnnounceLine) => void;
  /** Stand up from the table you are sitting at (blackjack / roulette). */
  onStand?: () => void;
};

/** Your Cafe Beans, live (frozen while a game animation plays, see NetClient.hold). */
export function useBeans(net: NetClient) {
  return useSyncExternalStore(net.subscribe, () => net.shownBeans, () => 0);
}

/** Modal frame shared by every Floor 2 game: title, live bean balance, Esc to close, the fictional-currency notice. */
export function ArcadeFrame({
  title, net, onClose, children, width = "max-w-3xl", accent = "text-amber", onEsc, howTo,
}: {
  title: string;
  net: NetClient;
  onClose: () => void;
  children: ReactNode;
  width?: string;
  accent?: string;
  onEsc?: () => void;
  /** Short rules for this game, shown as a collapsed "How to play" box (rules only: it never changes a rule or a payout). */
  howTo?: ReactNode;
}) {
  const beans = useBeans(net);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") (onEsc ?? onClose)(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onEsc]);
  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-black/65 p-3" role="dialog" aria-modal="true" aria-label={title}>
      <div className={`px-panel flex max-h-[94vh] w-full ${width} flex-col p-4`}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className={`font-pixel text-xs sm:text-sm ${accent}`}>{title}</h2>
          <div className="flex items-center gap-3">
            <span className="bg-espresso px-3 py-1 text-xl text-cream" aria-label="Cafe Beans balance">🫘 <b data-testid="beans">{beans}</b></span>
            <button className="px-btn secondary" onClick={onClose}>Close (Esc)</button>
          </div>
        </div>
        {howTo && (
          <details className="mb-2 bg-espresso/70 px-3 py-1 text-base text-latte" data-testid="how-to">
            <summary className="cursor-pointer text-cream">How to play</summary>
            <div className="py-1 leading-snug">{howTo}</div>
          </details>
        )}
        <div className="overflow-y-auto pr-1" data-guide="arcade-game">{children}</div>
        <p className="mt-3 text-sm text-latte">
          Cafe Beans are a fictional play currency: they can&apos;t be bought, cashed out or traded for anything. Just for fun. Bet any amount from {MIN_BET} up to the Cafe Beans you have: there is no table maximum.
        </p>
      </div>
    </div>
  );
}

/**
 * Quick-bet chips (10, 50, 100, 500, 1K, 5K, 1/2, MAX) and a number box you can type in freely: while it has focus it may be empty
 * or half-typed ("2", "20", "200"), and the bet is only settled when you leave the box (an empty box goes back to your last bet,
 * a number above your balance comes down to it). There is no table maximum: bet anything up to your Cafe Beans.
 */
export function BetPicker({
  value, onChange, balance, disabled, label = "Bet",
}: { value: number; onChange: (n: number) => void; balance: number; disabled?: boolean; label?: string }) {
  const [editing, setEditing] = useState<string | null>(null); // the text while the box has focus
  const shown = editing ?? String(value);
  const chip = (text: string, amount: number, off = false, active = false) => (
    <button key={text} className={`px-btn !px-2 !py-1 ${active ? "active" : "secondary"}`} disabled={disabled || off} onClick={() => onChange(amount)} aria-pressed={active} aria-label={`${label} ${text}`}>{text}</button>
  );
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={label}>
      <span className="text-latte">{label}:</span>
      {QUICK_CHIPS.map((p) => chip(p.label, p.amount, p.amount > balance, value === p.amount))}
      {chip("½", halfBet(value), balance < MIN_BET)}
      {chip("MAX", maxBet(balance), balance < MIN_BET, balance >= MIN_BET && value === maxBet(balance))}
      <input
        className={`px-input !w-32 !py-1 !text-lg ${value > balance ? "!text-ember" : ""}`}
        type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off"
        value={shown}
        disabled={disabled}
        onFocus={(e) => { setEditing(String(value)); e.currentTarget.select(); }}
        onChange={(e) => {
          const t = sanitizeBetText(e.target.value);
          setEditing(t);
          const n = betFromText(t);
          if (n !== null) onChange(n); // a valid number takes effect as you type; an empty box waits
        }}
        onBlur={() => { const v = commitBet(editing ?? "", value, balance); setEditing(null); if (v !== value) onChange(v); }}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        aria-label={`${label} amount`}
        aria-invalid={value > balance}
      />
    </div>
  );
}

/** Seconds left until a server deadline (the server's clock, not yours), refreshed 5 times a second. */
export function useCountdown(deadline: number | null | undefined, serverNow: number | undefined) {
  const [offset, setOffset] = useState(0); // server time minus our time, learnt from each update
  const [now, setNow] = useState(0);
  useEffect(() => {
    queueMicrotask(() => { if (serverNow) setOffset(serverNow - Date.now()); });
  }, [serverNow]);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    queueMicrotask(tick);
    const t = setInterval(tick, 200);
    return () => clearInterval(t);
  }, []);
  if (!deadline || !now) return null;
  return Math.max(0, Math.ceil((deadline - (now + offset)) / 1000));
}

// ------------------------------------------------------------------ pixel sprites (ASCII -> pixels)

export function sprite(rows: string[], palette: Record<string, string>): { pixels: string[]; cols: number } {
  const cols = Math.max(...rows.map((r) => r.length));
  const pixels: string[] = [];
  for (const row of rows) for (let x = 0; x < cols; x++) pixels.push(palette[row[x] ?? "."] ?? "");
  return { pixels, cols };
}

const SPRITES: Record<SlotSymbol, ReturnType<typeof sprite>> = {
  cup: sprite([
    "............",
    "...s..s.....",
    "....s..s....",
    "..WWWWWWWW..",
    "..WCCCCCCWWW",
    "..WCCCCCCW.W",
    "..WCCCCCCW.W",
    "..WCCCCCCWWW",
    "...WCCCCWW..",
    "....WWWW....",
    "..WWWWWWWW..",
    "............",
  ], { W: "#f4e4c1", C: "#7a4a26", s: "#c9d6e8" }),
  croissant: sprite([
    "............",
    "............",
    "...oo..oo...",
    "..oOOo.oOOo.",
    ".oOoOOooOOOo",
    ".oOOoOOOoOOo",
    "oOoOOOOOOoOo",
    "oOOoOOOOoOOo",
    ".oOOOooOOOo.",
    "..ooo..ooo..",
    "............",
    "............",
  ], { o: "#8a4a1c", O: "#e0993f" }),
  bean: sprite([
    "............",
    "....gggg....",
    "...gGGGGg...",
    "..gGGGyGGg..",
    "..gGGyGGGg..",
    "..gGGGyGGg..",
    "..gGGyGGGg..",
    "..gGGGyGGg..",
    "...gGGGGg...",
    "....gggg....",
    "............",
    "............",
  ], { g: "#b07a10", G: "#f2c36b", y: "#8a5a10" }),
  cat: sprite([
    "............",
    ".o........o.",
    ".oo......oo.",
    ".oooooooooo.",
    ".oOoooooOoo.",
    ".oKooooKooo.",
    ".ooooPPoooo.",
    ".oooPooPooo.",
    "..oooooooo..",
    "...oooooo...",
    "............",
    "............",
  ], { o: "#e0884a", O: "#b8602a", K: "#1f140d", P: "#f28fad" }),
  seven: sprite([
    "............",
    ".RRRRRRRRRR.",
    ".RrrrrrrrRR.",
    ".RR.....RR..",
    "........RR..",
    ".......RR...",
    "......RR....",
    ".....RR.....",
    ".....RR.....",
    ".....RR.....",
    "............",
    "............",
  ], { R: "#d9304a", r: "#ff7a8a" }),
};

export function SlotSprite({ symbol, scale = 5 }: { symbol: SlotSymbol; scale?: number }) {
  const s = SPRITES[symbol];
  return <CharacterPreview pixels={s.pixels} cols={s.cols} scale={scale} />;
}

export const ROCKET = sprite([
  "....rr....",
  "...rwwr...",
  "..rwwwwr..",
  "..rwbbwr..",
  "..rwbbwr..",
  "..rwwwwr..",
  "..rwwwwr..",
  ".rrwwwwrr.",
  "rr.wwww.rr",
  "r..rrrr..r",
  "...rrrr...",
], { r: "#d9304a", w: "#f4e4c1", b: "#58a6e0" });
export const FLAME = sprite(["..yyyy..", "...yo...", "...oo...", "....o..."], { y: "#fff3a6", o: "#f2a93b" });
export const BOOM = sprite([
  "..y....y..",
  "y..oo.o..y",
  ".ooorrooo.",
  "..orrrro..",
  "yoorrrroo.",
  "..orrrro.y",
  ".ooorrooo.",
  "y..o.oo..y",
  "..y....y..",
], { y: "#fff3a6", o: "#f2a93b", r: "#d9304a" });

/** The limit on free cabinets, in words (Pixel Fighter II, Neon Drift GP and Beat Battle share it). */
export const FREE_CAP_TEXT = `Free games pay up to ${FREE_REWARD_CAP} beans every ${FREE_REWARD_WINDOW_MS / 60_000} minutes in total.`;

/** What a finished free-game round paid. Says plainly when the shared limit held a reward back, so "0" is never a mystery. */
export function FreeReward({ beans, capped, none }: { beans: number; capped?: boolean; none: string }) {
  if (capped) return <span data-testid="free-reward">{beans > 0 ? `+${beans} Cafe Beans (the free-play limit trimmed this reward)` : "Free-play bean limit reached for now"}</span>;
  return <span data-testid="free-reward">{beans > 0 ? `+${beans} Cafe Beans` : none}</span>;
}
