"use client";
import { guides } from "@/lib/guides";
import { useEffect, useMemo, useRef, useState } from "react";
import type { NetClient } from "@/net/client";
import type { SfxName } from "@/lib/sfx";
import {
  EXPIRIES, GROUPS, INTERVALS, STRIKE_OFFSETS, TICKERS, TICKER_INDEX,
  aggregateCandles, bookFor, fillPrice, isQty, clockLabel, contractSize, dayRange, expiryMinutes, fmtBig, fmtPrice, minuteOfDay, moneyness, optionBid, optionCost, optionFair, quoteFor,
  sessionOf, slippage, strikeFor, T_CLOSE, T_OPEN, type Account, type Candle, type ExpiryId, type Group, type IntervalId, type OrderSide, type OptionLot,
} from "@/shared/exchange";
import { TIER_SHORT, effective, rankOf } from "@/shared/tiers";
import { useExchange } from "./NewsWire";

/** A tier badge: the ticker's current tier, with an arrow when it has graduated (▲) or been demoted (▼) from where it started. */
export function TierBadge({ home, tier, small = false }: { home: Group; tier: Group; small?: boolean }) {
  const moved = tier !== home && rankOf(tier) >= 0 && rankOf(home) >= 0;
  const upMove = moved && rankOf(tier) > rankOf(home);
  return (
    <span className={`inline-block px-1 ${small ? "text-xs" : "text-sm"}`} style={{ background: moved ? (upMove ? "#1f7a45" : "#8a3a1f") : "#2a3050", color: "#f4efe0" }} data-testid="tier-badge" data-tier={tier} title={moved ? `${upMove ? "Graduated" : "Demoted"} from ${TIER_SHORT[home]}` : "Tier"}>
      {moved ? (upMove ? "▲ " : "▼ ") : ""}{TIER_SHORT[tier]}
    </span>
  );
}

// The Trading Terminal: a filterable ticker list, a live candlestick + volume chart on the in-game clock, the session badge,
// a depth-of-book preview, float and market-cap stats, spot long/short trading and Calls & Puts with ITM/ATM/OTM strikes.
// The server decides every price and fill; this window only shows the market and sends orders. Cafe Beans are pretend money.

const GREEN = "#38e07a", RED = "#ff4a4a";
const up = (x: number) => (x >= 0 ? "text-[#38e07a]" : "text-[#ff4a4a]");
const pct = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(2)}%`;
const n0 = (x: number) => Math.round(x).toLocaleString("en-US");
const parseQty = (s: string) => { const v = Number(s.replace(/[, _]/g, "")); return isQty(v) ? v : 0; };

/** The session badge the chart header shows for a ticker. */
export function sessionBadge(s: ReturnType<typeof sessionOf>, gm: number) {
  const m = minuteOfDay(gm);
  const text = s === "crypto" ? "24/7 CRYPTO" : s === "pre" ? "04:00 PRE-MARKET" : s === "open" ? "09:30 MARKET OPEN" : s === "after" ? "16:00 AFTER-HOURS" : "20:00 OVERNIGHT";
  const color = s === "open" ? GREEN : s === "crypto" ? "#58e1ff" : s === "closed" ? "#7a86b8" : "#f2c36b";
  void m;
  return { text, color };
}

function Chart({ candles, interval, price, day }: { candles: Candle[]; interval: IntervalId; price: number; day: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const minutes = INTERVALS.find((x) => x.id === interval)!.min;
  const bars = useMemo(() => (day ? candles : aggregateCandles(candles, minutes)).slice(-64), [candles, minutes, day]);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const c = cv.getContext("2d")!;
    const W = cv.width, H = cv.height, R = 70, B = 22, volH = 54;
    c.fillStyle = "#070b1c"; c.fillRect(0, 0, W, H);
    if (bars.length < 2) { c.fillStyle = "#7a86b8"; c.font = "22px VT323, monospace"; c.fillText("Waiting for candles…", 20, 40); return; }
    const lo = Math.min(...bars.map((b) => b[3])), hi = Math.max(...bars.map((b) => b[2])), pad = (hi - lo) * 0.08 || hi * 0.01;
    const top = 8, bot = H - B - volH - 6, ph = bot - top;
    const y = (p: number) => bot - ((p - (lo - pad)) / (hi - lo + pad * 2)) * ph;
    const bw = (W - R - 8) / Math.max(bars.length, 24);
    // grid and price labels
    c.font = "16px VT323, monospace"; c.textAlign = "left";
    for (let g = 0; g <= 4; g++) {
      const p = lo - pad + ((hi - lo + pad * 2) * g) / 4, gy = Math.round(y(p));
      c.fillStyle = "#1a2142"; c.fillRect(0, gy, W - R, 1);
      c.fillStyle = "#7a86b8"; c.fillText(fmtPrice(p), W - R + 6, gy + 4);
    }
    const vmax = Math.max(...bars.map((b) => b[5]), 1);
    bars.forEach((b, i) => {
      const x = 4 + i * bw, upBar = b[4] >= b[1], col = upBar ? GREEN : RED;
      c.fillStyle = col;
      c.fillRect(Math.round(x + bw / 2), Math.round(y(b[2])), 1, Math.max(1, Math.round(y(b[3]) - y(b[2]))));
      c.fillRect(Math.round(x + 1), Math.round(Math.min(y(b[1]), y(b[4]))), Math.max(2, Math.floor(bw - 3)), Math.max(1, Math.round(Math.abs(y(b[1]) - y(b[4])))));
      const vh = Math.round((b[5] / vmax) * (volH - 4));
      c.fillStyle = col + "99"; c.fillRect(Math.round(x + 1), H - B - vh, Math.max(2, Math.floor(bw - 3)), vh);
      if (i % Math.ceil(bars.length / 8) === 0) { c.fillStyle = "#7a86b8"; c.fillText(day ? `D${Math.floor(b[0] / 1440) % 1000}` : clockLabel(b[0]), Math.round(x), H - 5); }
    });
    // the live price line
    const py = Math.round(y(price));
    c.strokeStyle = "#f2c36b"; c.setLineDash([4, 4]); c.beginPath(); c.moveTo(0, py); c.lineTo(W - R, py); c.stroke(); c.setLineDash([]);
    c.fillStyle = "#f2c36b"; c.fillRect(W - R, py - 9, R, 18); c.fillStyle = "#06081a"; c.fillText(fmtPrice(price), W - R + 6, py + 4);
  }, [bars, price, day]);
  return <canvas ref={ref} width={760} height={330} className="w-full bg-[#070b1c]" role="img" aria-label="Candlestick and volume chart" style={{ imageRendering: "pixelated" }} data-testid="ex-chart" />;
}

function Book({ spec, price, sess, gm, floatM }: { spec: (typeof TICKERS)[number]; price: number; sess: ReturnType<typeof sessionOf>; gm: number; floatM: number }) {
  const { bids, asks } = bookFor(spec, price, sess, Math.floor(gm / 2), floatM);
  const max = Math.max(...bids.map((b) => b.size), ...asks.map((a) => a.size), 1);
  const row = (l: { price: number; size: number }, color: string, k: string) => (
    <div key={k} className="relative flex justify-between px-2 text-base leading-5">
      <span className="absolute inset-y-0 right-0 opacity-30" style={{ width: `${(l.size / max) * 100}%`, background: color }} aria-hidden />
      <span className="relative" style={{ color }}>{fmtPrice(l.price)}</span><span className="relative text-cream">{fmtBig(l.size)}</span>
    </div>
  );
  return (
    <div className="bg-[#070b1c] py-1" aria-label="Order book depth preview" data-testid="ex-book">
      <div className="px-2 text-xs text-latte">DEPTH (preview)</div>
      {[...asks].reverse().map((a, i) => row(a, RED, `a${i}`))}
      <div className="my-0.5 border-y border-[#1a2142] px-2 text-center text-lg text-amber">{fmtPrice(price)}</div>
      {bids.map((b, i) => row(b, GREEN, `b${i}`))}
    </div>
  );
}

export default function Terminal({ net, onClose, sfx, onGazette }: { net: NetClient; onClose: () => void; sfx: (n: SfxName) => void; onGazette?: (sym: string) => void }) {
  useEffect(() => { guides.request("exchange"); }, []);
  const f = useExchange();
  const [, tick] = useState(0);
  useEffect(() => { const t = window.setInterval(() => tick((n) => n + 1), 1000); return () => window.clearInterval(t); }, []);
  const [sym, setSym] = useState("BEAN");
  const [group, setGroup] = useState<Group | "all">("all");
  const [q, setQ] = useState("");
  const [interval, setIntervalId] = useState<IntervalId>("15m");
  const [tab, setTab] = useState<"spot" | "options" | "portfolio">("spot");
  const [qty, setQty] = useState("10");
  const [stopPx, setStopPx] = useState("");
  const [call, setCall] = useState(true);
  const [expiry, setExpiry] = useState<ExpiryId>("1h");
  const [k, setK] = useState<number>(0);
  const [oq, setOq] = useState("1");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const i = TICKER_INDEX[sym], base = TICKERS[i], tier: Group = f.tiers[i] ?? base.group, spec = effective(base, tier);
  const gm = f.nowGm() || f.gm;
  const price = f.prices[i] ?? spec.price0, floatM = f.floats[i] ?? spec.floatM, dayChg = f.day[i] ?? 0;
  const sess = sessionOf(spec, gm);
  const halted = (f.halts[i] ?? 0) > gm;
  const quote = quoteFor(spec, price, sess, floatM);
  const tradable = quote.tradable && !halted && f.ready;
  const badge = sessionBadge(sess, gm);
  const acct: Account = f.account;
  const pos = acct.pos.find((p) => p.sym === sym);
  const candles15 = f.candles[i] ?? [];
  const range = dayRange(candles15, gm);
  const list = TICKERS.filter((t) => (group === "all" || (f.tiers[TICKER_INDEX[t.sym]] ?? t.group) === group) && (!q || t.sym.toLowerCase().includes(q.toLowerCase()) || t.name.toLowerCase().includes(q.toLowerCase())));

  const run = async (label: string, p: Promise<{ ok: true; account?: Account; beans?: number } & Record<string, unknown> | { ok: false; reason: string }>, good: SfxName) => {
    setBusy(true);
    const r = await p;
    setBusy(false);
    if (r.ok) { if (r.account) f.applyAccount(r.account, r.beans); setMsg({ ok: true, text: label }); sfx(good); return r; }
    setMsg({ ok: false, text: r.reason }); sfx("lose");
    return null;
  };

  const n = parseQty(qty);
  const slip = slippage(quote.spreadBps, price * Math.max(n, 1), quote.liqBeans);
  const buyPx = fillPrice(price, slip.fill, true), sellPx = fillPrice(price, slip.fill, false);
  const maxBuy = Math.max(0, Math.floor(f.beans / Math.max(buyPx, 1e-9)));
  const order = async (side: OrderSide) => {
    if (!n) { setMsg({ ok: false, text: "Enter a whole number of shares." }); return; }
    const r = await run("", net.ex<{ fill: { price: number; beans: number; pnl?: number }; account: Account; beans: number }>("ex:order", { sym, side, qty: n }), side === "buy" || side === "cover" ? "chip" : "coin");
    if (r && r.ok && "fill" in r) {
      const fl = r.fill as { price: number; beans: number; pnl?: number };
      setMsg({ ok: true, text: `${side.toUpperCase()} ${n.toLocaleString("en-US")} ${sym} @ ${fmtPrice(fl.price)} · ${fl.beans < 0 ? "paid" : "received"} ${n0(Math.abs(fl.beans))} Beans${fl.pnl !== undefined ? ` · P&L ${fl.pnl >= 0 ? "+" : ""}${n0(fl.pnl)}` : ""}` });
    }
  };
  const setStop = async (price: number | null) => { await run(price === null ? "Stop cleared." : `Stop set at ${fmtPrice(price)}.`, net.ex<{ account: Account }>("ex:stop", { sym, price }), "click"); };

  // options
  const expMin = expiryMinutes(expiry, spec, gm);
  const size = contractSize(spec);
  const chain = [...STRIKE_OFFSETS].reverse().map((kk) => {
    const strike = strikeFor(spec, price, kk);
    const fair = optionFair(spec, price, strike, call, gm, gm + expMin);
    return { kk, strike, mny: moneyness(call, price, strike, kk), perContract: optionCost(fair, size, 1) };
  });
  const sel = chain.find((c) => c.kk === k) ?? chain[3];
  const oqn = parseQty(oq);
  const selFair = optionFair(spec, price, sel.strike, call, gm, gm + expMin);
  const oCost = oqn ? optionCost(selFair, size, oqn) : 0;
  const buyOption = async () => {
    if (!oqn) { setMsg({ ok: false, text: "Enter a whole number of contracts." }); return; }
    const r = await run("", net.ex<{ lot: OptionLot; cost: number; account: Account; beans: number }>("ex:optbuy", { sym, call, k: sel.kk, expiry, qty: oqn, max: Math.ceil(oCost * 1.03) }), "chip");
    if (r && r.ok && "cost" in r) setMsg({ ok: true, text: `Bought ${oqn} ${sym} ${fmtPrice(sel.strike)} ${call ? "CALL" : "PUT"} for ${n0(r.cost as number)} Beans. Expires in ${expMin} in-game minutes.` });
  };
  const sellOption = async (lot: OptionLot) => {
    const r = await run("", net.ex<{ payout: number; account: Account; beans: number }>("ex:optsell", { id: lot.id }), "coin");
    if (r && r.ok && "payout" in r) setMsg({ ok: true, text: `Sold ${lot.sym} ${fmtPrice(lot.strike)} ${lot.call ? "CALL" : "PUT"} for ${n0(r.payout as number)} Beans.` });
  };

  const mark = (p: (typeof acct.pos)[number]) => { const px = f.prices[TICKER_INDEX[p.sym]] ?? 0; return p.side === "long" ? Math.floor(p.qty * px) : Math.max(0, 2 * p.cost - Math.ceil(p.qty * px)); };
  const optValue = (o: OptionLot) => { const s = TICKERS[TICKER_INDEX[o.sym]]; return optionBid(optionFair(s, f.prices[TICKER_INDEX[o.sym]] ?? s.price0, o.strike, o.call, gm, o.expiry), o.size, o.qty); };
  const totalPnL = acct.pos.reduce((a, p) => a + mark(p) - p.cost, 0) + acct.opts.reduce((a, o) => a + optValue(o) - o.paid, 0);

  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-black/70 p-2" role="dialog" aria-modal="true" aria-label="Trading Terminal" data-testid="terminal">
      <div className="px-panel flex max-h-[96vh] w-[min(1280px,98vw)] flex-col gap-2 overflow-hidden p-3">
        {/* header */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <h2 className="font-pixel text-xs text-amber">📈 BEAN STREET TERMINAL</h2>
          <span className="text-2xl text-cream" data-testid="ex-clock" title="In-game clock: one real second is one in-game minute">🕘 {clockLabel(gm)}</span>
          <span className="px-2 text-lg text-[#06081a]" style={{ background: badge.color }} data-testid="ex-session">{badge.text}</span>
          <span className="text-lg text-latte">BEAN 500 <b className={up(f.idxChg)}>{f.idx.toFixed(1)} {pct(f.idxChg)}</b></span>
          <span className="ml-auto text-lg text-latte">Beans <b className="text-cream" data-testid="ex-beans">{n0(f.beans)}</b></span>
          {onGazette && <button className="px-btn secondary !py-1" onClick={() => onGazette(sym)} title="The Bean Street Gazette: a newspaper page for every ticker" data-testid="open-gazette">📰 Gazette ${sym}</button>}
          <button className="px-btn secondary !py-1" onClick={onClose}>Close (Esc)</button>
        </div>
        {f.breaker && f.breaker.until > gm && (
          <div className="animate-pulse bg-[#7a0a0a] px-3 py-1 text-center text-xl text-white" role="alert" data-testid="ex-breaker">
            ⚡ CIRCUIT BREAKER: {f.breaker.sym === "MARKET" ? "ALL EQUITIES" : `$${f.breaker.sym}`} HALTED {f.breaker.rug ? "(RUG PULL) " : ""}· resumes {clockLabel(f.breaker.until)} ⚡
          </div>
        )}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 overflow-y-auto lg:grid-cols-[17rem_minmax(0,1fr)_21rem] lg:overflow-hidden">
          {/* tickers */}
          <section className="flex min-h-0 flex-col gap-1" aria-label="Tickers">
            <input className="px-input !py-1" placeholder="Search ticker or name" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search tickers" />
            <div className="flex flex-wrap gap-1" role="tablist" aria-label="Ticker groups">
              {[{ id: "all" as const, label: "All" }, ...GROUPS].map((g) => (
                <button key={g.id} role="tab" aria-selected={group === g.id} className={`px-btn !px-2 !py-1 !text-[0.5rem] ${group === g.id ? "" : "secondary"}`} onClick={() => setGroup(g.id)}>{g.label}</button>
              ))}
            </div>
            <ul className="min-h-0 flex-1 overflow-y-auto" data-testid="ex-list" data-guide="ex-list">
              {list.map((t) => {
                const ti = TICKER_INDEX[t.sym], d = f.day[ti] ?? 0, h = (f.halts[ti] ?? 0) > gm, closed = !quoteFor(t, 1, sessionOf(t, gm)).tradable;
                const held = acct.pos.some((p) => p.sym === t.sym) || acct.opts.some((o) => o.sym === t.sym);
                return (
                  <li key={t.sym}>
                    <button className={`flex w-full items-center justify-between gap-1 border-b border-[#1a2142] px-2 py-1 text-left ${t.sym === sym ? "bg-[#1d2748]" : "hover:bg-[#121833]"}`} onClick={() => setSym(t.sym)} aria-current={t.sym === sym} data-testid={`tk-${t.sym}`}>
                      <span className="min-w-0"><b className="text-cream">${t.sym}</b>{held && <span className="ml-1 text-amber" title="You hold this">●</span>}<span className="block truncate text-sm text-latte">{t.name}{(f.tiers[ti] ?? t.group) !== t.group && <span className="ml-1"><TierBadge home={t.group} tier={f.tiers[ti]} small /></span>}</span></span>
                      <span className="text-right"><span className="block text-cream">{fmtPrice(f.prices[ti] ?? t.price0)}</span><span className={`block text-sm ${h ? "text-[#ffb04a]" : closed ? "text-latte" : up(d)}`}>{h ? "HALT" : closed ? "CLOSED" : pct(d)}</span></span>
                    </button>
                  </li>
                );
              })}
              {!list.length && <li className="p-2 text-latte">No match.</li>}
            </ul>
          </section>

          {/* chart */}
          <section className="flex min-h-0 flex-col gap-2 overflow-y-auto" aria-label="Chart">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <h3 className="text-2xl text-cream">${spec.sym} <span className="text-lg text-latte">{spec.name}</span> <TierBadge home={base.group} tier={tier} /></h3>
              <span className="text-3xl text-cream" data-testid="ex-price">{fmtPrice(price)}</span>
              <span className={`text-xl ${up(dayChg)}`}>{pct(dayChg)}</span>
              {halted && <span className="bg-[#ffb04a] px-2 text-lg text-[#06081a]">HALTED until {clockLabel(f.halts[i])}</span>}
              {!halted && !quote.tradable && <span className="bg-[#2a3050] px-2 text-lg text-cream">CLOSED · equities reopen 04:00</span>}
              <span className="ml-auto flex gap-1" role="tablist" aria-label="Candle interval">
                {INTERVALS.map((v) => <button key={v.id} role="tab" aria-selected={interval === v.id} className={`px-btn !px-2 !py-1 !text-[0.55rem] ${interval === v.id ? "" : "secondary"}`} onClick={() => setIntervalId(v.id)} title={v.id === "1D" ? "One in-game day (24 real minutes)" : `${v.min} in-game minutes = ${v.min} real seconds`}>{v.id}</button>)}
              </span>
            </div>
            <Chart candles={interval === "1D" ? (f.days[i] ?? []) : candles15} interval={interval} price={price} day={interval === "1D"} />
            <div className="grid grid-cols-2 gap-x-4 text-lg text-latte sm:grid-cols-4" data-testid="ex-stats">
              <span>Float <b className="text-cream">{fmtBig(floatM * 1e6)}</b></span>
              <span>Mkt cap <b className="text-cream">{fmtBig(price * floatM * 1e6)}</b></span>
              <span>Day volume <b className="text-cream">{fmtBig(f.vol[i] ?? 0)}</b></span>
              <span>Spread <b className="text-cream">{(quote.spreadBps / 100).toFixed(2)}%</b></span>
              <span>Day high <b className="text-cream">{range ? fmtPrice(range.hi) : "–"}</b></span>
              <span>Day low <b className="text-cream">{range ? fmtPrice(range.lo) : "–"}</b></span>
              <span>Bid <b className="text-[#38e07a]">{fmtPrice(quote.bid)}</b></span>
              <span>Ask <b className="text-[#ff4a4a]">{fmtPrice(quote.ask)}</b></span>
            </div>
            <p className="text-sm text-latte">{spec.blurb} {sess === "pre" && "Pre-market: thin liquidity, wide spreads, gap risk."}{sess === "after" && " After-hours: low volume, knee-jerk moves, more slippage."}{sess === "open" && T_OPEN > 0 && ` Regular session ${clockLabel(T_OPEN)}-${clockLabel(T_CLOSE)}.`}</p>
            <Book spec={spec} price={price} sess={sess} gm={gm} floatM={floatM} />
          </section>

          {/* trading */}
          <section className="flex min-h-0 flex-col gap-2 overflow-y-auto" aria-label="Trade">
            <div className="flex gap-1" role="tablist">
              {([["spot", "Spot"], ["options", "Options"], ["portfolio", "Portfolio"]] as const).map(([id, label]) => (
                <button key={id} role="tab" aria-selected={tab === id} className={`px-btn flex-1 !px-1 !py-2 !text-[0.6rem] ${tab === id ? "" : "secondary"}`} onClick={() => setTab(id)}>{label}</button>
              ))}
            </div>
            {tab === "spot" && (
              <div className="flex flex-col gap-2" data-testid="ex-spot">
                {pos && <p className="bg-[#121833] px-2 py-1 text-lg text-cream">You are <b className={pos.side === "long" ? "text-[#38e07a]" : "text-[#ff4a4a]"}>{pos.side.toUpperCase()}</b> {n0(pos.qty)} {sym} · avg {fmtPrice(pos.cost / pos.qty)} · P&L <b className={up(mark(pos) - pos.cost)}>{n0(mark(pos) - pos.cost)}</b></p>}
                <label className="text-latte">Shares
                  <input className="px-input mt-1" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} aria-label="Shares" data-testid="ex-qty" />
                </label>
                <div className="flex flex-wrap gap-1">
                  {[1, 10, 100, 1000].map((v) => <button key={v} className="px-btn secondary !px-2 !py-1 !text-[0.55rem]" onClick={() => setQty(String(v))}>{v.toLocaleString("en-US")}</button>)}
                  <button className="px-btn secondary !px-2 !py-1 !text-[0.55rem]" onClick={() => setQty(String(maxBuy))} title="The most you can afford">Max</button>
                  {pos && <button className="px-btn secondary !px-2 !py-1 !text-[0.55rem]" onClick={() => setQty(String(pos.qty))}>All</button>}
                </div>
                <p className="text-base text-latte">Est. buy ≈ <b className="text-cream">{n ? n0(Math.max(1, Math.ceil(n * buyPx))) : 0}</b> Beans · sell ≈ <b className="text-cream">{n ? n0(Math.floor(n * sellPx)) : 0}</b> · slippage {(slip.fill * 100).toFixed(2)}%. No order limit: big orders just slip and move the price.</p>
                <div className="grid grid-cols-2 gap-2">
                  <button className="px-btn !py-3" style={{ background: GREEN }} disabled={!tradable || busy || pos?.side === "short"} onClick={() => order("buy")} data-testid="ex-buy">Buy (long)</button>
                  <button className="px-btn !py-3" style={{ background: RED, color: "#fff" }} disabled={!tradable || busy || pos?.side !== "long"} onClick={() => order("sell")} data-testid="ex-sell">Sell</button>
                  <button className="px-btn secondary !py-3" disabled={!tradable || busy || pos?.side === "long"} onClick={() => order("short")} data-testid="ex-short" title="Escrows the full value; a squeeze can wipe it out">Short</button>
                  <button className="px-btn secondary !py-3" disabled={!tradable || busy || pos?.side !== "short"} onClick={() => order("cover")} data-testid="ex-cover">Cover</button>
                </div>
                {pos && (
                  <div className="flex items-end gap-1">
                    <label className="flex-1 text-latte">{pos.side === "long" ? "Stop-loss (below)" : "Stop (above)"}
                      <input className="px-input mt-1" inputMode="decimal" placeholder={pos.stop ? fmtPrice(pos.stop) : fmtPrice(price * (pos.side === "long" ? 0.95 : 1.05))} value={stopPx} onChange={(e) => setStopPx(e.target.value)} aria-label="Stop price" />
                    </label>
                    <button className="px-btn secondary !px-2 !py-2 !text-[0.55rem]" disabled={busy} onClick={() => { const v = Number(stopPx); if (v > 0) void setStop(v); else setMsg({ ok: false, text: "Enter a stop price." }); }}>Set</button>
                    <button className="px-btn secondary !px-2 !py-2 !text-[0.55rem]" disabled={busy || !pos.stop} onClick={() => void setStop(null)}>Clear</button>
                  </div>
                )}
                {pos?.stop && <p className="text-sm text-latte">Stop at <b className="text-cream">{fmtPrice(pos.stop)}</b>. A liquidity sweep can wick through it.</p>}
              </div>
            )}
            {tab === "options" && (
              <div className="flex flex-col gap-2" data-testid="ex-options">
                <div className="grid grid-cols-2 gap-2">
                  <button className={`px-btn !py-2 ${call ? "" : "secondary"}`} onClick={() => setCall(true)} aria-pressed={call}>Calls ▲</button>
                  <button className={`px-btn !py-2 ${call ? "secondary" : ""}`} onClick={() => setCall(false)} aria-pressed={!call}>Puts ▼</button>
                </div>
                <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Expiry">
                  {EXPIRIES.map((e) => {
                    const m = expiryMinutes(e.id, spec, gm);
                    return <button key={e.id} role="radio" aria-checked={expiry === e.id} className={`px-btn !px-2 !py-1 !text-[0.55rem] ${expiry === e.id ? "" : "secondary"}`} onClick={() => setExpiry(e.id)} title={`${m} in-game minutes = ${m} real seconds`}>{e.id === "close" ? (spec.kind === "crypto" ? "00:00 close" : "16:00 close") : e.id}<span className="ml-1 opacity-70">{m < 600 ? `${m}s` : `${Math.round(m / 60)}m`}</span></button>;
                  })}
                </div>
                <p className="text-sm text-latte">Expires at {clockLabel(gm + expMin)} in-game ({expMin >= 600 ? `${(expMin / 60).toFixed(1)} real minutes` : `${expMin} real seconds`}). 1 contract = {size.toLocaleString("en-US")} share{size > 1 ? "s" : ""}. You can only lose the premium.</p>
                <table className="w-full text-lg" aria-label="Strikes">
                  <thead><tr className="text-left text-sm text-latte"><th></th><th>Strike</th><th>Type</th><th className="text-right">Premium</th></tr></thead>
                  <tbody>
                    {chain.map((c) => (
                      <tr key={c.kk} className={`cursor-pointer ${c.kk === sel.kk ? "bg-[#1d2748]" : "hover:bg-[#121833]"}`} onClick={() => setK(c.kk)} data-testid={`strike-${c.kk}`}>
                        <td><input type="radio" name="strike" checked={c.kk === sel.kk} onChange={() => setK(c.kk)} aria-label={`Strike ${fmtPrice(c.strike)}`} /></td>
                        <td className="text-cream">{fmtPrice(c.strike)}</td>
                        <td><span className={c.mny === "ITM" ? "text-[#38e07a]" : c.mny === "ATM" ? "text-amber" : "text-latte"}>{c.mny}</span></td>
                        <td className="text-right text-cream">{n0(c.perContract)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <label className="text-latte">Contracts
                  <input className="px-input mt-1" inputMode="numeric" value={oq} onChange={(e) => setOq(e.target.value)} aria-label="Contracts" data-testid="ex-oqty" />
                </label>
                <button className="px-btn !py-3" disabled={!tradable || busy || !oqn} onClick={buyOption} data-testid="ex-optbuy">Buy {call ? "call" : "put"} · {n0(oCost)} Beans</button>
                <h4 className="text-amber">Open options</h4>
                <ul className="flex flex-col gap-1">
                  {acct.opts.map((o) => {
                    const left = o.expiry - gm, os = TICKERS[TICKER_INDEX[o.sym]], px = f.prices[TICKER_INDEX[o.sym]] ?? 0;
                    return (
                      <li key={o.id} className="flex items-center justify-between gap-1 bg-[#121833] px-2 py-1 text-base" data-testid="ex-lot">
                        <span><b className="text-cream">{o.qty}× {o.sym} {fmtPrice(o.strike)} {o.call ? "C" : "P"}</b> <span className={moneyness(o.call, px, o.strike) === "ITM" ? "text-[#38e07a]" : "text-latte"}>{moneyness(o.call, px, o.strike)}</span><br /><span className="text-latte">{Math.max(0, left)}s left · worth {n0(optValue(o))} (paid {n0(o.paid)})</span></span>
                        <button className="px-btn secondary !px-2 !py-1 !text-[0.5rem]" disabled={busy || !quoteFor(os, 1, sessionOf(os, gm)).tradable} onClick={() => void sellOption(o)}>Sell</button>
                      </li>
                    );
                  })}
                  {!acct.opts.length && <li className="text-latte">None. Calls win when the price rises, puts when it falls.</li>}
                </ul>
              </div>
            )}
            {tab === "portfolio" && (
              <div className="flex flex-col gap-2" data-testid="ex-portfolio">
                <p className="text-lg text-latte">Open P&L <b className={up(totalPnL)}>{totalPnL >= 0 ? "+" : ""}{n0(totalPnL)}</b> · Realized <b className={up(acct.realized)}>{acct.realized >= 0 ? "+" : ""}{n0(acct.realized)}</b> · {acct.trades} trades</p>
                <h4 className="text-amber">Positions</h4>
                <ul className="flex flex-col gap-1">
                  {acct.pos.map((p) => (
                    <li key={p.sym}><button className="flex w-full justify-between bg-[#121833] px-2 py-1 text-left text-base hover:bg-[#1d2748]" onClick={() => { setSym(p.sym); setTab("spot"); }}>
                      <span><b className="text-cream">{p.sym}</b> <span className={p.side === "long" ? "text-[#38e07a]" : "text-[#ff4a4a]"}>{p.side}</span> {n0(p.qty)}{p.stop ? ` · stop ${fmtPrice(p.stop)}` : ""}</span>
                      <b className={up(mark(p) - p.cost)}>{mark(p) - p.cost >= 0 ? "+" : ""}{n0(mark(p) - p.cost)}</b>
                    </button></li>
                  ))}
                  {!acct.pos.length && <li className="text-latte">No open positions.</li>}
                </ul>
                <h4 className="text-amber">Settled options</h4>
                <ul className="flex flex-col gap-1">
                  {acct.history.slice(0, 8).map((h) => (
                    <li key={h.id} className="flex justify-between bg-[#121833] px-2 py-1 text-base"><span>{h.qty}× {h.sym} {fmtPrice(h.strike)} {h.call ? "C" : "P"} <span className="text-latte">({h.how})</span></span><b className={up(h.payout - h.paid)}>{h.payout - h.paid >= 0 ? "+" : ""}{n0(h.payout - h.paid)}</b></li>
                  ))}
                  {!acct.history.length && <li className="text-latte">Nothing settled yet.</li>}
                </ul>
              </div>
            )}
            <p className={`min-h-[3.2rem] text-lg ${msg ? (msg.ok ? "text-mint" : "text-ember") : "text-latte"}`} role="status" aria-live="polite" data-testid="ex-msg">{msg ? msg.text : "Fictional Cafe Beans only: no real money, no cash-outs, no trading with other players."}</p>
          </section>
        </div>
      </div>
    </div>
  );
}
