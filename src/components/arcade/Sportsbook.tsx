"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SbMatchView, SbTicketView, SbView } from "@/shared/protocol";
import { LEAGUES, SPORTS, SPORT_ICON, SPORT_LABEL, STAT_LABEL, formStat, playerById, teamById, type Sport } from "@/shared/sports";
import { comboOdds, payoutFor, type Market } from "@/shared/sportsbook";
import { ArcadeFrame, BetPicker, useBeans, useCountdown, type ArcadeProps } from "./ui";

// The Pixel Sportsbook: four live fictional sports on the lounge's big screen, and Cafe Bean bets on them.
// Everything about a bet is decided by the server (prices, limits, when a market closes, settlement); this window
// only shows the board, builds a slip and sends it. Cafe Beans are a fictional play currency: never real money.

type SlipLeg = { m: string; k: string; s: string; o: number; label: string; match: string; sport: Sport };

const fmtOdds = (o: number) => (o > 0 ? o.toFixed(2) : "—");
const teamLabel = (id: string) => { const t = teamById(id); return t ? `${t.city} ${t.name}` : id; };

function Scoreline({ m, big }: { m: SbMatchView; big?: boolean }) {
  const H = teamById(m.home), A = teamById(m.away);
  const sz = big ? "text-2xl" : "text-lg";
  return (
    <div className={`flex items-center gap-2 ${sz}`}>
      <span className="inline-block h-3 w-3" style={{ background: H?.kit }} />
      <b className="text-cream">{H?.short}</b>
      <span className="text-amber">{m.status === "pre" ? "vs" : `${m.score[0]} - ${m.score[1]}`}</span>
      <b className="text-cream">{A?.short}</b>
      <span className="inline-block h-3 w-3" style={{ background: A?.kit }} />
    </div>
  );
}

function StatusChip({ m, now }: { m: SbMatchView; now: number }) {
  const left = useCountdown(m.status === "pre" ? m.kickoffAt : null, now);
  if (m.status === "live") return <span className="bg-[#d9304a] px-2 text-cream">● LIVE {m.clock}</span>;
  if (m.status === "final") return <span className="bg-espresso px-2 text-latte">{m.clock}</span>;
  return <span className="bg-[#1a3a2a] px-2 text-mint">Kick-off in {left === null ? "…" : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`}</span>;
}

/** A player card: number, position, rating, star, and the last five games of their key stat. */
function PlayerCard({ id, form }: { id: string; form: number[] | undefined }) {
  const info = playerById(id);
  if (!info) return null;
  const { player: p, team, sport } = info;
  const stat = STAT_LABEL[formStat(sport, p.pos)];
  const avg = form && form.length ? (form.reduce((a, b) => a + b, 0) / form.length).toFixed(1) : "–";
  return (
    <div className="flex flex-wrap items-center gap-x-2 text-base leading-tight text-latte">
      <span className="inline-block h-2 w-2" style={{ background: team.kit }} />
      <span className="text-cream">#{p.num} {p.name}{p.star ? " ★" : ""}</span>
      <span>{p.pos} · {team.short} · {p.rating} OVR</span>
      <span title={`Last 5 games, ${stat}`}>L5 {stat}: {form && form.length ? form.join(" ") : "–"} (avg {avg})</span>
    </div>
  );
}

function MarketRow({ market, match, inSlip, onPick, disabled, form }: {
  market: Market; match: SbMatchView; inSlip: (k: string, s: string) => boolean; onPick: (market: Market, sel: Market["sels"][number]) => void; disabled: boolean;
  form: SbView["form"];
}) {
  return (
    <div className="border-b border-[#2a1a3e] py-2 last:border-b-0">
      <div className="mb-1 text-base text-latte">{market.label}</div>
      {market.player && <PlayerCard id={market.player} form={form[market.player]} />}
      <div className="mt-1 flex flex-wrap gap-2">
        {market.sels.map((s) => {
          const on = inSlip(market.id, s.id);
          return (
            <button
              key={s.id}
              className={`px-btn !px-2 !py-1 ${on ? "active" : "secondary"}`}
              disabled={disabled || !(s.odds > 0)}
              aria-pressed={on}
              onClick={() => onPick(market, s)}
              title={s.odds > 0 ? `${s.label} @ ${fmtOdds(s.odds)} (${match.status === "live" ? "live" : "pre-match"})` : "Suspended"}
            >
              {s.label} <b className="text-amber">{fmtOdds(s.odds)}</b>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function MatchCard({ title, m, now, slip, onPick, form }: {
  title: string; m: SbMatchView; now: number; slip: SlipLeg[]; onPick: (m: SbMatchView, market: Market, sel: Market["sels"][number]) => void; form: SbView["form"];
}) {
  const [props, setProps] = useState(false);
  const inSlip = (k: string, s: string) => slip.some((l) => l.m === m.id && l.k === k && l.s === s);
  const markets = m.markets ?? [];
  const main = markets.filter((k) => k.kind === "ml" || k.kind === "spread" || k.kind === "total");
  const propsList = markets.filter((k) => k.kind === "ou" || k.kind === "anytime");
  return (
    <section className="mb-3 border-2 border-[#2a1a3e] bg-[#0b0718] p-3" aria-label={`${title}: ${teamLabel(m.home)} vs ${teamLabel(m.away)}`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm text-latte">{title}</div>
          <div className="text-xl text-cream">{teamLabel(m.home)} <span className="text-latte">vs</span> {teamLabel(m.away)}</div>
        </div>
        <div className="flex flex-col items-end gap-1"><Scoreline m={m} big /><StatusChip m={m} now={now} /></div>
      </div>
      {m.status === "live" && m.ticker.length > 0 && (
        <ul className="mb-2 max-h-24 overflow-y-auto bg-espresso/60 px-2 py-1 text-base" aria-label="Play by play">
          {[...m.ticker].reverse().map((e) => (
            <li key={e.seq} className={e.big ? "text-amber" : "text-latte"}>
              <span className="mr-1 inline-block h-2 w-2" style={{ background: teamById(e.team === 0 ? m.home : m.away)?.kit }} />{e.text}
            </li>
          ))}
        </ul>
      )}
      {m.status === "final" ? <p className="text-latte">Full time. Tickets on this match have been settled.</p>
        : !m.open ? <p className="text-latte">{m.status === "live" ? "Live betting has closed for this match." : "Betting has closed."}</p>
        : (
          <>
            {main.map((k) => <MarketRow key={k.id} market={k} match={m} inSlip={inSlip} onPick={(a, b) => onPick(m, a, b)} disabled={false} form={form} />)}
            {propsList.length > 0 && (
              <button className="px-btn secondary mt-2 !py-1" onClick={() => setProps((v) => !v)} aria-expanded={props}>
                {props ? "Hide" : "Show"} player props ({propsList.length})
              </button>
            )}
            {props && propsList.map((k) => <MarketRow key={k.id} market={k} match={m} inSlip={inSlip} onPick={(a, b) => onPick(m, a, b)} disabled={false} form={form} />)}
          </>
        )}
    </section>
  );
}

function TicketCard({ t }: { t: SbTicketView }) {
  const color = t.status === "won" ? "text-mint" : t.status === "lost" ? "text-[#ff7a8a]" : t.status === "void" ? "text-latte" : "text-amber";
  return (
    <li className="mb-2 border border-[#2a1a3e] bg-[#0b0718] p-2 text-base">
      <div className="flex justify-between"><span className={color}>{t.legs.length > 1 ? `${t.legs.length}-leg parlay` : "Single"} · {t.status.toUpperCase()}</span><span className="text-latte">@ {fmtOdds(t.odds)}</span></div>
      <ul>
        {t.legs.map((l, i) => (
          <li key={i} className={l.result === "won" ? "text-mint" : l.result === "lost" ? "text-[#ff7a8a]" : "text-cream"}>
            {SPORT_ICON[l.sport]} {l.label} <span className="text-latte">({l.match}, {fmtOdds(l.odds)})</span>{l.result !== "open" ? ` ${l.result === "won" ? "✓" : l.result === "lost" ? "✗" : "void"}` : ""}
          </li>
        ))}
      </ul>
      <div className="text-latte">Stake {t.stake} 🫘 · {t.status === "open" ? `to win ${t.potential}` : t.status === "won" ? `paid ${t.payout}` : t.status === "void" ? `refunded ${t.payout}` : "no payout"}</div>
    </li>
  );
}

export default function Sportsbook({ net, onClose, sfx }: ArcadeProps) {
  const [sport, setSport] = useState<Sport | null>(null);
  const [view, setView] = useState<SbView | null>(null);
  const [slip, setSlip] = useState<SlipLeg[]>([]);
  const [stake, setStake] = useState(10);
  const [mode, setMode] = useState<"parlay" | "singles">("parlay");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [tab, setTab] = useState<"tickets" | "results" | "standings">("tickets");
  const balance = useBeans(net);
  const sportRef = useRef<Sport | null>(null);

  const join = useCallback(async (sp: Sport | null) => {
    const r = await net.call<{ view: SbView }>("sb:join", sp ? { sport: sp } : {});
    if (r.ok) { setView(r.view); sportRef.current = r.view.sport; setSport(r.view.sport); } else setMsg(r.reason);
  }, [net]);

  // open: subscribe (the server pushes the board about once a second); close: unsubscribe
  useEffect(() => {
    queueMicrotask(() => void join(null));
    const off = net.on("sb:state", (v) => { if (!sportRef.current || v.sport === sportRef.current) setView(v); });
    return () => { off(); void net.call("sb:leave"); };
  }, [net, join]);

  const switchSport = (sp: Sport) => { sfx("select"); sportRef.current = sp; setSport(sp); void join(sp); };

  // keep the slip's prices in step with the board (the server checks them again when you place it)
  const shownSlip = useMemo(() => {
    if (!view) return slip;
    return slip.map((l) => {
      const slot = view.board[l.sport];
      const m = slot.live.id === l.m ? slot.live : slot.next.id === l.m ? slot.next : null;
      if (!m || l.sport !== view.sport) return l; // another sport's market: the server will tell us if it moved
      const sel = m.markets?.find((k) => k.id === l.k)?.sels.find((s) => s.id === l.s);
      return { ...l, o: m.open && sel ? sel.odds : 0 };
    });
  }, [slip, view]);

  const pick = (m: SbMatchView, market: Market, sel: Market["sels"][number]) => {
    sfx("chip");
    setMsg(null);
    setSlip((cur) => {
      if (cur.some((l) => l.m === m.id && l.k === market.id && l.s === sel.id)) return cur.filter((l) => !(l.m === m.id && l.k === market.id && l.s === sel.id));
      if (cur.length >= (view?.limits.maxLegs ?? 6)) { setMsg(`At most ${view?.limits.maxLegs ?? 6} selections on a slip.`); return cur; }
      const H = teamById(m.home), A = teamById(m.away);
      const label = market.kind === "ml" ? (sel.id === "draw" ? "Draw (90 min)" : `${sel.label} to win`) : market.kind === "total" || market.kind === "ou" ? `${market.label} ${sel.label}` : sel.label;
      return [...cur, { m: m.id, k: market.id, s: sel.id, o: sel.odds, label, match: `${H?.short} vs ${A?.short}`, sport: m.sport }];
    });
  };

  const sameMatch = new Set(shownSlip.map((l) => l.m)).size !== shownSlip.length;
  const effectiveMode = shownSlip.length < 2 ? "parlay" : mode;
  const parlayOdds = comboOdds(shownSlip.map((l) => l.o || 0));
  const cost = effectiveMode === "singles" ? stake * shownSlip.length : stake;
  const toWin = effectiveMode === "singles" ? shownSlip.reduce((n, l) => n + payoutFor(stake, l.o), 0) : payoutFor(stake, parlayOdds);
  const blocked = !shownSlip.length || shownSlip.some((l) => !(l.o > 0)) || (effectiveMode === "parlay" && sameMatch) || cost > balance || busy;

  const place = async () => {
    if (blocked) return;
    setBusy(true);
    setMsg(null);
    const r = await net.call<{ tickets: SbTicketView[]; view: SbView }>("sb:bet", { legs: shownSlip.map(({ m, k, s, o }) => ({ m, k, s, o })), stake, mode: effectiveMode });
    setBusy(false);
    if (r.ok) {
      sfx("coin");
      setSlip([]);
      setView(r.view);
      setMsg(`Ticket${r.tickets.length > 1 ? "s" : ""} placed. Good luck!`);
      setTab("tickets");
    } else {
      sfx("nearMiss");
      setMsg(r.reason);
      const v = (r as { view?: SbView }).view;
      if (v) setView(v);
    }
  };

  const putOnScreen = async (sp: Sport) => {
    const r = await net.call<{ channel: Sport }>("sb:channel", { sport: sp });
    if (r.ok) sfx("click"); else setMsg(r.reason);
  };

  const board = view?.board;
  const cur = sport && board ? board[sport] : null;
  return (
    <ArcadeFrame title="PIXEL SPORTSBOOK" net={net} onClose={onClose} width="max-w-6xl" accent="text-mint">
      {!view || !cur || !sport ? <p className="text-latte">Tuning in…</p> : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2" role="tablist" aria-label="Sports">
            {SPORTS.map((sp) => {
              const live = board![sp].live;
              return (
                <button key={sp} role="tab" aria-selected={sp === sport} className={`px-btn !py-1 ${sp === sport ? "active" : "secondary"}`} onClick={() => switchSport(sp)}>
                  {SPORT_ICON[sp]} {SPORT_LABEL[sp]} <span className="text-latte">{teamById(live.home)?.short} {live.score[0]}-{live.score[1]} {teamById(live.away)?.short}{live.status === "live" ? " ●" : ""}</span>
                </button>
              );
            })}
            <span className="ml-auto text-latte">📺 Big screen: <b className="text-cream">{SPORT_LABEL[view.channel]}</b></span>
            {view.channel !== sport && <button className="px-btn secondary !py-1" onClick={() => void putOnScreen(sport)}>Put {SPORT_LABEL[sport]} on the big screen</button>}
          </div>
          <p className="mb-2 text-base text-latte">{LEAGUES[sport].name} ({LEAGUES[sport].short}) · odds are decimal (a 10 bean stake at 2.50 returns 25) · live betting closes {Math.round(view.limits.liveClose * 100)}% of the way through regulation.</p>
          <div className="grid gap-3 lg:grid-cols-[2fr_1fr]">
            <div>
              <MatchCard title="ON AIR NOW" m={cur.live} now={view.now} slip={shownSlip} onPick={pick} form={view.form} />
              <MatchCard title="NEXT MATCH" m={cur.next} now={view.now} slip={shownSlip} onPick={pick} form={view.form} />
            </div>
            <aside>
              <section className="mb-3 border-2 border-mint/60 bg-[#0b0718] p-3" aria-label="Bet slip">
                <h3 className="mb-2 font-pixel text-xs text-mint">BET SLIP</h3>
                {shownSlip.length === 0 ? <p className="text-latte">Tap a price to add it.</p> : (
                  <ul className="mb-2">
                    {shownSlip.map((l) => (
                      <li key={`${l.m}|${l.k}|${l.s}`} className="flex items-start justify-between gap-2 border-b border-[#2a1a3e] py-1 text-base">
                        <span>{SPORT_ICON[l.sport]} {l.label} <span className="text-latte">({l.match})</span></span>
                        <span className="flex items-center gap-2">
                          <b className={l.o > 0 ? "text-amber" : "text-latte"}>{l.o > 0 ? fmtOdds(l.o) : "closed"}</b>
                          <button className="px-btn secondary !px-1 !py-0" aria-label={`Remove ${l.label}`} onClick={() => setSlip((s) => s.filter((x) => !(x.m === l.m && x.k === l.k && x.s === l.s)))}>×</button>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {shownSlip.length > 1 && (
                  <div className="mb-2 flex gap-2" role="group" aria-label="Bet type">
                    <button className={`px-btn !py-1 ${mode === "parlay" ? "active" : "secondary"}`} onClick={() => setMode("parlay")} aria-pressed={mode === "parlay"}>Parlay</button>
                    <button className={`px-btn !py-1 ${mode === "singles" ? "active" : "secondary"}`} onClick={() => setMode("singles")} aria-pressed={mode === "singles"}>Singles</button>
                  </div>
                )}
                {effectiveMode === "parlay" && sameMatch && <p className="mb-2 text-[#ff7a8a]">A parlay takes one selection per match. Remove one, or bet them as singles.</p>}
                <BetPicker value={stake} onChange={setStake} balance={balance} disabled={busy} label={effectiveMode === "singles" && shownSlip.length > 1 ? "Stake each" : "Stake"} />
                <div className="mt-2 text-base text-latte">
                  {shownSlip.length > 1 && effectiveMode === "parlay" && <>Parlay odds <b className="text-amber">{fmtOdds(parlayOdds)}</b> · </>}
                  Costs <b className="text-cream">{cost}</b> 🫘 · returns <b className="text-mint">{shownSlip.length ? toWin : 0}</b> 🫘 if it wins
                </div>
                <button className="px-btn mt-2 w-full" disabled={blocked} onClick={() => void place()}>{busy ? "Placing…" : `Place ${effectiveMode === "singles" && shownSlip.length > 1 ? `${shownSlip.length} singles` : shownSlip.length > 1 ? "parlay" : "bet"}`}</button>
                {msg && <p className="mt-2 text-amber" role="status">{msg}</p>}
              </section>
              <div className="mb-2 flex gap-2" role="tablist">
                {(["tickets", "results", "standings"] as const).map((t) => (
                  <button key={t} role="tab" aria-selected={tab === t} className={`px-btn !px-2 !py-1 ${tab === t ? "active" : "secondary"}`} onClick={() => setTab(t)}>
                    {t === "tickets" ? `Open (${view.tickets.length})` : t === "results" ? "Settled" : "Table"}
                  </button>
                ))}
              </div>
              {tab === "tickets" && (view.tickets.length ? <ul>{view.tickets.map((t) => <TicketCard key={t.id} t={t} />)}</ul> : <p className="text-latte">No open tickets.</p>)}
              {tab === "results" && (view.history.length ? <ul>{view.history.map((t) => <TicketCard key={t.id} t={t} />)}</ul> : <p className="text-latte">Nothing settled yet.</p>)}
              {tab === "standings" && (
                <table className="w-full text-base">
                  <thead><tr className="text-latte"><th className="text-left">Club</th><th>W</th><th>L</th>{sport === "soccer" && <th>D</th>}</tr></thead>
                  <tbody>
                    {LEAGUES[sport].teams.map((t) => ({ t, r: view.standings[t.id] })).filter((x) => x.r).sort((a, b) => b.r.w - a.r.w || a.r.l - b.r.l).map(({ t, r }) => (
                      <tr key={t.id}><td><span className="mr-1 inline-block h-2 w-2" style={{ background: t.kit }} />{t.city} {t.name}</td><td className="text-center">{r.w}</td><td className="text-center">{r.l}</td>{sport === "soccer" && <td className="text-center">{r.d}</td>}</tr>
                    ))}
                  </tbody>
                </table>
              )}
            </aside>
          </div>
        </>
      )}
    </ArcadeFrame>
  );
}
