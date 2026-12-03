// The twelve live-trading NPCs of Bean Street Exchange. Pure data and maths, shared by the server (which runs their wallets and
// trades, server/traderNpcs.ts) and the browser (which draws them, shows their mood badge and portfolio card). All fictional beans.
import type { DialogueCat } from "./npcDialogues.ts";

export type NpcTier = "safe" | "balanced" | "aggressive" | "degen";
export type NpcMood = "euphoric" | "confident" | "calm" | "nervous" | "tilted" | "rekt" | "recovering";
export type TradeTag = "entry" | "dip" | "fomo" | "profit" | "stop" | "rebalance" | "blowup";

export const TIER_LABEL: Record<NpcTier, string> = { safe: "Ultra-Safe Value", balanced: "Balanced Swing", aggressive: "Aggressive Momentum", degen: "Degen YOLO" };
export const MOOD_ICON: Record<NpcMood, string> = { euphoric: "🤩", confident: "😎", calm: "😌", nervous: "😬", tilted: "😤", rekt: "💀", recovering: "🩹" };
export const MOOD_COLOR: Record<NpcMood, string> = { euphoric: "#7dffb0", confident: "#9be37a", calm: "#d8d2b8", nervous: "#f2c36b", tilted: "#ff9a5a", rekt: "#ff5a5a", recovering: "#7fd4ff" };

export type TraderProfile = {
  id: string; // the dialogue key and the server key
  npc: string; // the Phaser NPC id (has pixel art)
  name: string;
  tier: NpcTier;
  tag: string;
  /** Opening wallet and the small stipend they rebuild from after a blow-up (Cafe Beans). */
  wallet: number; stipend: number;
  /** The tickers they watch (a degen's list is the wild stuff). */
  watch: string[];
  /** Partial profit target (balanced / safe: the gain at which they sell a slice). */
  target: number;
  /** Home desk index on the trading floor, and which other floor they visit now and then. */
  desk: number;
};

export const TRADERS: TraderProfile[] = [
  { id: "arthur", npc: "tn_arthur", name: "Arthur", tier: "safe", tag: "Retired Accountant", wallet: 240_000, stipend: 40_000, watch: ["BEAN", "FRIL", "AAPLB"], target: 0.07, desk: 0 },
  { id: "mabel", npc: "tn_mabel", name: "Mabel", tier: "safe", tag: "Knitting Investor", wallet: 200_000, stipend: 40_000, watch: ["FRIL", "AMZNX", "BEAN"], target: 0.06, desk: 1 },
  { id: "kenji", npc: "tn_kenji", name: "Kenji", tier: "safe", tag: "Value Investor", wallet: 260_000, stipend: 40_000, watch: ["AAPLB", "AMZNX", "FRIL"], target: 0.08, desk: 2 },
  { id: "priya", npc: "tn_priya", name: "Priya", tier: "balanced", tag: "Portfolio Analyst", wallet: 180_000, stipend: 30_000, watch: ["BEAN", "NVDAX", "BOWL", "AMZNX"], target: 0.15, desk: 3 },
  { id: "marcus", npc: "tn_marcus", name: "Marcus", tier: "balanced", tag: "Swing Trader", wallet: 170_000, stipend: 30_000, watch: ["NVDAX", "FRIL", "BOWL", "AAPLB"], target: 0.2, desk: 4 },
  { id: "elena", npc: "tn_elena", name: "Elena", tier: "balanced", tag: "Ex-Banker", wallet: 190_000, stipend: 30_000, watch: ["AAPLB", "NVDAX", "ROST", "AMZNX"], target: 0.25, desk: 5 },
  { id: "dex", npc: "tn_dex", name: "Dex", tier: "aggressive", tag: "Breakout Chaser", wallet: 120_000, stipend: 20_000, watch: ["NVDAX", "GAME", "CRDO", "BOWL", "BETH"], target: 0.12, desk: 6 },
  { id: "chloe", npc: "tn_chloe", name: "Chloe", tier: "aggressive", tag: "Momentum Quant", wallet: 130_000, stipend: 20_000, watch: ["GAME", "CRDO", "NVDAX", "SOLB", "PETS"], target: 0.1, desk: 7 },
  { id: "tariq", npc: "tn_tariq", name: "Tariq", tier: "aggressive", tag: "Stop-Loss Soldier", wallet: 140_000, stipend: 20_000, watch: ["NVDAX", "BBTC", "GAME", "ROST", "CRDO"], target: 0.1, desk: 9 },
  { id: "buster", npc: "tn_buster", name: "Buster", tier: "degen", tag: "Diamond Hands", wallet: 60_000, stipend: 8_000, watch: [], target: 1.5, desk: 10 },
  { id: "zoe", npc: "tn_zoe", name: "Zoe", tier: "degen", tag: "Meme Lord", wallet: 55_000, stipend: 8_000, watch: [], target: 1.2, desk: 11 },
  { id: "vinnie", npc: "tn_vinnie", name: "Vinnie", tier: "degen", tag: "Long-Shot Gambler", wallet: 65_000, stipend: 8_000, watch: [], target: 2, desk: 8 },
];
export const TRADER_BY_ID: Record<string, TraderProfile> = Object.fromEntries(TRADERS.map((t) => [t.id, t]));
export const TRADER_BY_NPC: Record<string, TraderProfile> = Object.fromEntries(TRADERS.map((t) => [t.npc, t]));

export type NpcHolding = { sym: string; shares: number; avg: number };
export type NpcTrade = { at: number; gm: number; side: "buy" | "sell"; sym: string; shares: number; price: number; pnl?: number; tag: TradeTag };
/** What the browser gets for each NPC (and what the server keeps, plus a little private state). */
export type NpcSnap = {
  id: string; cash: number; hold: NpcHolding[]; realized: number; trades: NpcTrade[]; // newest first, at most TRADE_KEEP
  flag: "rekt" | "recovering" | null; start: number; blowups: number;
};
export const TRADE_KEEP = 10;

export const freshSnap = (p: TraderProfile): NpcSnap => ({ id: p.id, cash: p.wallet, hold: [], realized: 0, trades: [], flag: null, start: p.wallet, blowups: 0 });

export type Assessment = {
  net: number; holdValue: number; cost: number; unreal: number;
  /** Open P&L over cost, or (no holdings) net worth against the opening wallet. */
  pnlPct: number;
  top: { sym: string; value: number } | null;
  mood: NpcMood;
  lines: { sym: string; shares: number; avg: number; px: number; pct: number; beans: number; value: number }[];
};

/** Net worth, open P&L, biggest position and the mood badge for an NPC at the given live prices. */
export function assess(s: NpcSnap, priceOf: (sym: string) => number | undefined): Assessment {
  let holdValue = 0, cost = 0, top: Assessment["top"] = null;
  const lines: Assessment["lines"] = [];
  for (const h of s.hold) {
    const px = priceOf(h.sym) ?? h.avg;
    const value = h.shares * px, c = h.shares * h.avg;
    holdValue += value; cost += c;
    lines.push({ sym: h.sym, shares: h.shares, avg: h.avg, px, pct: h.avg > 0 ? px / h.avg - 1 : 0, beans: Math.round(value - c), value });
    if (!top || value > top.value) top = { sym: h.sym, value };
  }
  const net = s.cash + holdValue;
  const unreal = holdValue - cost;
  const pnlPct = cost > 0 ? unreal / cost : s.start > 0 ? net / s.start - 1 : 0;
  const last = s.trades[0];
  const bigWin = !!last && last.side === "sell" && (last.pnl ?? 0) > 0 && (last.pnl ?? 0) / Math.max(1, last.shares * last.price - (last.pnl ?? 0)) >= 0.25;
  let mood: NpcMood;
  if (s.flag === "rekt") mood = "rekt";
  else if (s.flag === "recovering") mood = "recovering";
  else if (bigWin || pnlPct >= 0.25) mood = "euphoric";
  else if (pnlPct >= 0.05) mood = "confident";
  else if (pnlPct > -0.05) mood = "calm";
  else if (pnlPct > -0.25) mood = "nervous";
  else mood = "tilted";
  return { net, holdValue, cost, unreal, pnlPct, top, mood, lines };
}

/** The reply situation for an NPC: a fresh trade tag wins, otherwise how the portfolio is doing. */
export function situationOf(a: Assessment, s: NpcSnap, nowMs: number, freshMs = 60_000): DialogueCat {
  const last = s.trades[0];
  const bigLoss = !!last && last.side === "sell" && (last.pnl ?? 0) < 0 && -(last.pnl ?? 0) / Math.max(1, last.shares * last.price - (last.pnl ?? 0)) >= 0.25;
  if (s.flag === "rekt" || a.pnlPct <= -0.25 || (bigLoss && nowMs - last.at < freshMs)) return "rekt";
  if (last && nowMs - last.at < freshMs) {
    if (last.tag === "dip") return "dip";
    if (last.tag === "fomo") return "fomo";
    if (last.tag === "profit") return "profit";
  }
  if (a.pnlPct > 0.25) return "huge";
  if (a.pnlPct >= 0.05) return "green";
  if (a.pnlPct > -0.05) return "flat";
  return "red";
}

export const fmtSigned = (n: number) => `${n >= 0 ? "+" : "-"}${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
export const fmtPct = (x: number) => `${x >= 0 ? "+" : "-"}${Math.abs(x * 100).toFixed(1)}%`;

/** What the server sends back when you talk to a trader: the live card and a reply that fits it. */
export type NpcCard = { snap: NpcSnap; line: string; cat: DialogueCat };
