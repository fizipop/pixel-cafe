"use client";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { NetClient } from "@/net/client";
import { exchangeFeed } from "@/net/exchangeFeed";
import { TICKERS, fmtPrice, type Account, type OrderSide } from "@/shared/exchange";
import { EXCHANGE_FLOOR_NO } from "@/shared/floors";
import { QUICK_AMOUNTS, pctText, pnlText, quickQty, type QuickAmount } from "@/lib/phoneApps";

const noop = () => () => {};

/**
 * Quick trade on Bean Street Exchange. Every button sends the exchange's own `ex:order`: the server prices the fill, checks your Beans and the
 * market session, and pays out, exactly as at a trading desk (so it only goes through while you stand on the exchange floor).
 */
export default function StonksApp({ net, floor, flash, onWarp }: { net: NetClient | null; floor: number; flash: (t: string) => void; onWarp: () => void }) {
  const online = !!net && !net.closed;
  useSyncExternalStore(exchangeFeed.subscribe, exchangeFeed.getVersion, () => 0);
  const beans = useSyncExternalStore(net ? net.subscribe : noop, () => (net && !net.closed ? net.shownBeans : 0), () => 0);
  const [sel, setSel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const onFloor = floor === EXCHANGE_FLOOR_NO;

  useEffect(() => { // away from the exchange floor the live prices are not streamed: ask for them while this screen is open
    if (!net || net.closed || onFloor) return;
    void net.ex<{ view: Parameters<typeof exchangeFeed.applyView>[0] }>("ex:join").then((r) => { if (r.ok) exchangeFeed.applyView(r.view); });
    return () => { if (!net.closed) void net.ex("ex:leave"); };
  }, [net, onFloor]);

  const f = exchangeFeed;
  const held = (sym: string) => f.account.pos.find((p) => p.sym === sym && p.side === "long")?.qty ?? 0;
  const rows = TICKERS.map((t, i) => ({ t, i, price: f.prices[i] ?? t.price0, chg: f.day[i] ?? 0, qty: held(t.sym), halted: (f.halts[i] ?? 0) > f.gm }));
  const mine = rows.filter((r) => r.qty > 0);
  const order = useCallback(async (sym: string, side: OrderSide, qty: number) => {
    if (!net || qty < 1 || busy) return;
    setBusy(true);
    const r = await net.ex<{ fill: { price: number; beans: number; pnl?: number }; account: Account; beans: number }>("ex:order", { sym, side, qty });
    setBusy(false);
    if (r.ok) {
      f.applyAccount(r.account, r.beans);
      setMsg({ ok: true, text: `${side === "buy" ? "Bought" : "Sold"} ${qty.toLocaleString("en-US")} ${sym} @ ${fmtPrice(r.fill.price)}${r.fill.pnl !== undefined ? ` · P&L ${pnlText(r.fill.pnl)}` : ""}` });
    } else { setMsg({ ok: false, text: r.reason }); flash(r.reason); }
  }, [net, busy, f, flash]);

  if (!online) return <div className="grid h-full place-items-center bg-[#0b1220] p-4 text-center text-latte">Stonks needs the cafe server. Start it and rejoin.</div>;
  const row = (r: (typeof rows)[number]) => {
    const open = sel === r.t.sym;
    return (
      <li key={r.t.sym} className="border-b border-[#1f2c48]">
        <button className="flex w-full items-center gap-2 px-3 py-1.5 text-left" onClick={() => setSel(open ? null : r.t.sym)} aria-expanded={open} aria-label={`${r.t.sym} ${r.t.name}`} data-testid={`stonk-${r.t.sym}`}>
          <span className="w-14 shrink-0 font-pixel text-[10px] text-amber">{r.t.sym}</span>
          <span className="min-w-0 flex-1 truncate text-base text-latte">{r.qty > 0 ? `you hold ${r.qty.toLocaleString("en-US")}` : r.t.name}</span>
          <span className="text-lg text-cream">{fmtPrice(r.price)}</span>
          <span className={`w-16 text-right text-base ${r.chg > 0 ? "text-[#58e18a]" : r.chg < 0 ? "text-[#ff6a7a]" : "text-latte"}`}>{pctText(r.chg)}</span>
        </button>
        {open && (
          <div className="bg-[#0f1a2e] px-3 pb-2 pt-1" data-testid="stonk-trade">
            {r.halted && <p className="text-sm text-[#ff6a7a]">{r.t.sym} is halted right now.</p>}
            <div className="flex items-center gap-1"><span className="w-10 text-base text-[#58e18a]">Buy</span>
              {QUICK_AMOUNTS.map((a) => <QuickBtn key={`b${a}`} a={a} side="buy" qty={quickQty(a, "buy", { price: r.price, beans, held: r.qty })} disabled={busy || r.halted} onGo={(q) => order(r.t.sym, "buy", q)} />)}</div>
            <div className="mt-1 flex items-center gap-1"><span className="w-10 text-base text-[#ff6a7a]">Sell</span>
              {QUICK_AMOUNTS.map((a) => <QuickBtn key={`s${a}`} a={a} side="sell" qty={quickQty(a, "sell", { price: r.price, beans, held: r.qty })} disabled={busy || r.halted} onGo={(q) => order(r.t.sym, "sell", q)} />)}</div>
          </div>
        )}
      </li>
    );
  };
  return (
    <div className="flex h-full flex-col bg-[#0b1220] text-cream" data-testid="stonks-app">
      <div className="border-b-2 border-[#05030c] px-3 py-2">
        <div className="flex items-baseline justify-between"><span className="font-pixel text-xs text-[#58e18a]">Stonks</span><span className="text-lg" title="Fictional Cafe Beans">🫘 <b data-testid="stonks-beans">{beans.toLocaleString("en-US")}</b></span></div>
        <div className="mt-1 flex justify-between text-sm text-latte"><span>Index {f.ready ? Math.round(f.idx).toLocaleString("en-US") : "…"} <span className={f.idxChg >= 0 ? "text-[#58e18a]" : "text-[#ff6a7a]"}>{f.ready ? pctText(f.idxChg) : ""}</span></span><span>Mood: {f.mood}</span></div>
        {!onFloor && <div className="mt-2 border-2 border-amber bg-[#1b1530] p-2 text-sm"><p>Trades go through on the Bean Street Exchange floor. Prices below are live.</p><button className="px-btn mt-1 !px-3 !py-0.5 text-base" onClick={onWarp} data-testid="stonks-warp">Warp to the Exchange</button></div>}
        {msg && <p className={`mt-2 text-base leading-tight ${msg.ok ? "text-[#58e18a]" : "text-[#ff6a7a]"}`} role="status" data-testid="stonks-msg">{msg.text}</p>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {!f.ready && <p className="p-4 text-center text-latte">Loading the market…</p>}
        {mine.length > 0 && <><h3 className="bg-[#16213a] px-3 py-1 text-sm text-latte">Your holdings</h3><ul>{mine.map(row)}</ul></>}
        <h3 className="bg-[#16213a] px-3 py-1 text-sm text-latte">Market</h3>
        <ul data-testid="stonks-list">{rows.filter((r) => r.qty === 0).map(row)}</ul>
        <p className="p-3 text-center text-xs text-latte">Pretend Beans only. Same prices and rules as the trading desks.</p>
      </div>
    </div>
  );
}

function QuickBtn({ a, side, qty, disabled, onGo }: { a: QuickAmount; side: "buy" | "sell"; qty: number; disabled: boolean; onGo: (q: number) => void }) {
  const label = a === "max" ? (side === "buy" ? "Max" : "All") : `${a}x`;
  return (
    <button className={`px-btn !px-3 !py-0.5 text-base ${side === "sell" ? "secondary" : ""}`} disabled={disabled || qty < 1} onClick={() => onGo(qty)} aria-label={`${side === "buy" ? "Buy" : "Sell"} ${label}${qty > 0 ? ` (${qty})` : ""}`} title={qty > 0 ? `${qty.toLocaleString("en-US")} shares` : "Not available"}>
      {label}{a === "max" && qty > 0 ? <span className="ml-1 text-xs opacity-70">{qty.toLocaleString("en-US")}</span> : null}
    </button>
  );
}
