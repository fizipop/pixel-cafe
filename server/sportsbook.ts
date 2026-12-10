// The Pixel Sportsbook (server-authoritative). Runs the live Pixel Sports World, prices its markets, takes Cafe Bean
// tickets (singles and parlays) and settles them when the matches finish. Cafe Beans are a fictional play currency:
// they can't be bought, cashed out or traded.
//
// Fairness guardrails, all enforced here (the browser is never trusted):
//   * stakes are whole beans inside the table limits, and are taken from the wallet when the ticket is placed
//   * a bet is checked against the price the server is offering right now (re-priced first if the score moved), and
//     the odds are locked on the ticket; a price that moved against you is refused with the fresh odds
//   * markets close at kick-off-plus-live-window (pre-match until kick-off, live until LIVE_CLOSE of regulation)
//   * one leg per match in a parlay (no correlated same-game combos), at most MAX_LEGS legs, odds capped
//   * every ticket settles exactly once: it leaves the open list in the same step that pays it
//   * a restart loses the matches in play, so tickets on them are voided and their stakes refunded (once)
import { LEAGUES, SPORTS, teamById, type Sport } from "../src/shared/sports.ts";
import { SportsLeague, type LeagueMatch, type SbMatchView, type SbScreen } from "../src/shared/sportsLeague.ts";
import { comboOdds, legWon, payoutFor, SB, type Leg } from "../src/shared/sportsbook.ts";
import type { SbTicketView, SbView } from "../src/shared/protocol.ts";
import { fail, type EngineCtx, type Fail, type Who } from "./arcadeTypes.ts";
import type { Repository, SbTicketRecord } from "./repository.ts";

const KEEP_HISTORY = 300;
const PUSH_MS = 1000;
const CHANNEL_COOLDOWN_MS = 2500;

export type SportsbookOut = {
  /** Send a subscriber their sportsbook view. */
  view: (sockId: string, view: SbView) => void;
  /** Send the big screen to everyone on Floor 2. */
  screen: (screen: SbScreen) => void;
  /** Tell a device one of its tickets was settled. */
  settled: (clientId: string, ticket: SbTicketView) => void;
};

export type BetLegReq = { m: string; k: string; s: string; o: number };
export type SportsbookOpts = { matchMs?: number; breakMs?: number; mcRuns?: number; rng?: () => number };

export class Sportsbook {
  readonly subs = new Map<string, { clientId: string; sport: Sport }>();
  channel: Sport = "basketball";
  private channelAt = -Infinity;
  private league_: SportsLeague | null = null;
  private lastPush = 0;
  private lastScreen = 0;
  private seq = 0;
  private ctx: EngineCtx;
  private repo: Repository;
  private out: SportsbookOut;
  private opts: SportsbookOpts;
  /** The sports world's own randomness, separate from the arcade games' (so neither can shift the other). */
  private rng: () => number;

  constructor(ctx: EngineCtx, repo: Repository, out: SportsbookOut, opts: SportsbookOpts = {}) {
    this.ctx = ctx;
    this.repo = repo;
    this.out = out;
    this.opts = opts;
    this.rng = opts.rng ?? Math.random;
    this.voidOrphans();
  }

  /** The league starts on first use (so a server that never opens the lounge pays nothing for it). */
  get league(): SportsLeague {
    if (!this.league_) {
      const { matchMs, breakMs, mcRuns } = this.opts;
      const l = new SportsLeague({ now: this.ctx.now, rng: this.rng, markets: true, ...(matchMs ? { matchMs } : {}), ...(breakMs ? { breakMs } : {}), ...(mcRuns ? { mcRuns } : {}) });
      l.onFinal = () => this.settleAll();
      l.onEvents = (m, evs) => { if (m.sport === this.channel && evs.some((e) => e.big)) this.pushScreen(true); };
      this.league_ = l;
    }
    return this.league_;
  }

  /** Tickets left open by a previous run reference matches that no longer exist: void them and refund the stake. */
  private voidOrphans() {
    const open = this.repo.listSbTickets();
    if (!open.length) return;
    const now = this.ctx.now();
    this.repo.setSbTickets([]);
    const voided = open.map((t) => ({ ...t, status: "void" as const, payout: t.stake, settledAt: now, results: t.legs.map(() => "void" as const) }));
    this.repo.addSbHistory(voided, KEEP_HISTORY);
    for (const t of voided) this.ctx.wallets.credit(t.clientId, t.stake, "sportsbook");
  }

  // ------------------------------------------------------------ subscribers

  join(w: Who, sport: unknown) {
    const sp = SPORTS.includes(sport as Sport) ? (sport as Sport) : this.channel;
    this.subs.set(w.sockId, { clientId: w.clientId, sport: sp });
    return { ok: true as const, view: this.view(w.clientId, sp) };
  }
  leave(sockId: string) { this.subs.delete(sockId); }

  /** Put a sport on the lounge's big screen (shared by everyone on the floor, with a short cooldown). */
  setChannel(_w: Who, sport: unknown): { ok: true; channel: Sport } | Fail {
    if (!SPORTS.includes(sport as Sport)) return fail("Pick basketball, soccer, football or hockey.");
    const now = this.ctx.now();
    if (sport === this.channel) return { ok: true, channel: this.channel };
    if (now - this.channelAt < CHANNEL_COOLDOWN_MS) return fail("Someone just changed the channel. Give it a second.");
    this.channel = sport as Sport;
    this.channelAt = now;
    this.pushScreen(true);
    return { ok: true, channel: this.channel };
  }

  // ------------------------------------------------------------ betting

  bet(w: Who, x: Record<string, unknown>): ({ ok: true; tickets: SbTicketView[]; view: SbView }) | (Fail & { view?: SbView }) {
    const now = this.ctx.now();
    const stake = x.stake;
    if (!Number.isInteger(stake) || (stake as number) < SB.MIN_STAKE || (stake as number) > SB.MAX_STAKE) return fail(`Stake a whole number of Cafe Beans: at least ${SB.MIN_STAKE}.`);
    const mode = x.mode === "singles" ? "singles" : "parlay";
    const raw = Array.isArray(x.legs) ? x.legs : [];
    if (raw.length < 1) return fail("Add a selection to your bet slip first.");
    if (raw.length > SB.MAX_LEGS) return fail(`At most ${SB.MAX_LEGS} selections on one slip.`);
    const reqs: BetLegReq[] = [];
    for (const l of raw) {
      const r = (l ?? {}) as Record<string, unknown>;
      if (typeof r.m !== "string" || typeof r.k !== "string" || typeof r.s !== "string" || typeof r.o !== "number" || !Number.isFinite(r.o)) return fail("That bet slip doesn't look right.");
      reqs.push({ m: r.m, k: r.k, s: r.s, o: r.o });
    }
    const keys = new Set(reqs.map((r) => `${r.m}|${r.k}|${r.s}`));
    if (keys.size !== reqs.length) return fail("The same selection is on your slip twice.");
    if (mode === "parlay" && new Set(reqs.map((r) => r.m)).size !== reqs.length) return fail("A parlay takes one selection per match. Bet the others as singles.");
    const legs: Leg[] = [];
    let moved = false;
    for (const r of reqs) {
      const m = this.league.find(r.m);
      if (!m || !this.league.isOpen(m, now)) return { ...fail("That market has closed."), view: this.view(w.clientId, m?.sport ?? this.channel) };
      this.league.ensureFresh(m, now);
      const market = m.markets.find((k) => k.id === r.k);
      const sel = market?.sels.find((s) => s.id === r.s);
      if (!market || !sel) return fail("That selection isn't on offer.");
      if (!(sel.odds > 0)) return { ...fail("That selection is suspended right now."), view: this.view(w.clientId, m.sport) };
      if (sel.odds + 1e-9 < r.o) moved = true; // a better price than you asked for is fine (you get the better one)
      legs.push(this.legOf(m, market, sel));
    }
    if (moved) return { ...fail("The odds moved. Check your slip and place it again."), view: this.view(w.clientId, legs[0].sport) };
    const tickets = mode === "singles" ? legs.map((l) => [l]) : [legs];
    const open = this.repo.listSbTickets();
    if (open.filter((t) => t.clientId === w.clientId).length + tickets.length > SB.MAX_OPEN_TICKETS) return fail(`You can hold ${SB.MAX_OPEN_TICKETS} open tickets at a time.`);
    const total = (stake as number) * tickets.length;
    if (!this.ctx.wallets.debit(w.clientId, total, "sportsbook")) return fail(`That slip needs ${total} Cafe Beans.`);
    const made: SbTicketRecord[] = tickets.map((ls) => ({
      id: `sb${now.toString(36)}-${(++this.seq).toString(36)}-${Math.floor(this.rng() * 1e9).toString(36)}`,
      clientId: w.clientId, name: w.name, stake: stake as number, odds: comboOdds(ls.map((l) => l.odds)), legs: ls, placedAt: now,
      status: "open", payout: 0, settledAt: 0, results: ls.map(() => "open"),
    }));
    this.repo.setSbTickets([...open, ...made]);
    this.ctx.touch(w.clientId);
    return { ok: true, tickets: made.map(ticketView), view: this.view(w.clientId, legs[0].sport) };
  }

  private legOf(m: LeagueMatch, market: LeagueMatch["markets"][number], sel: LeagueMatch["markets"][number]["sels"][number]): Leg {
    const label =
      market.kind === "ml" ? (sel.id === "draw" ? "Draw (90 min)" : `${sel.label} to win`)
      : market.kind === "total" ? `${market.label} ${sel.label}`
      : market.kind === "ou" ? `${market.label} ${sel.label}`
      : sel.label;
    return {
      matchId: m.id, sport: m.sport, market: market.id, kind: market.kind, sel: sel.id, odds: sel.odds, label, match: `${m.home.short} vs ${m.away.short}`,
      ...(market.line !== undefined ? { line: market.line } : {}), ...(market.player ? { player: market.player } : {}), ...(market.stat ? { stat: market.stat } : {}),
    };
  }

  // ------------------------------------------------------------ settlement

  /** Settle every open ticket that can be settled now: any losing leg loses it, all legs won wins it. Idempotent. */
  settleAll(now = this.ctx.now()) {
    const open = this.repo.listSbTickets();
    if (!open.length) return [];
    const keep: SbTicketRecord[] = [], done: SbTicketRecord[] = [];
    for (const t of open) {
      const results = t.legs.map((l): SbTicketRecord["results"][number] => {
        const m = this.league.find(l.matchId);
        if (!m) return "void"; // the match is gone (should not happen within a run)
        if (m.status !== "final") return "open";
        return legWon(l, { score: m.sim.score, stats: m.sim.stats }) ? "won" : "lost";
      });
      const lost = results.includes("lost"), pending = results.includes("open");
      if (!lost && pending) { keep.push({ ...t, results }); continue; }
      if (lost) { done.push({ ...t, results, status: "lost", payout: 0, settledAt: now }); continue; }
      // every leg is won or void: void legs count at evens (a parlay of only voids refunds the stake)
      const odds = comboOdds(t.legs.filter((_, i) => results[i] === "won").map((l) => l.odds));
      const allVoid = results.every((r) => r === "void");
      done.push({ ...t, results, status: allVoid ? "void" : "won", payout: allVoid ? t.stake : payoutFor(t.stake, odds), settledAt: now });
    }
    if (!done.length) return [];
    // take them out of the open list first, then pay: a ticket can never be paid twice
    this.repo.setSbTickets(keep);
    this.repo.addSbHistory(done, KEEP_HISTORY);
    for (const t of done) {
      if (t.payout > 0) this.ctx.wallets.credit(t.clientId, t.payout, "sportsbook");
      const extra = t.status === "won" ? this.ctx.bonus?.("sports", t.payout - t.stake) ?? 0 : 0; // Happy Hour in the Sports Lounge
      if (extra > 0) this.ctx.wallets.credit(t.clientId, extra, "sportsbook");
      this.out.settled(t.clientId, ticketView(t));
    }
    for (const id of new Set(done.map((t) => t.clientId))) this.ctx.touch(id);
    return done;
  }

  // ------------------------------------------------------------ views

  view(clientId: string, sport: Sport): SbView {
    const now = this.ctx.now();
    const L = this.league;
    const board = {} as SbView["board"];
    for (const sp of SPORTS) {
      const slot = L.slots[sp];
      if (sp === sport) { L.price(slot.live, now); L.price(slot.next, now); }
      board[sp] = { live: L.view(slot.live, now, sp === sport), next: L.view(slot.next, now, sp === sport) };
    }
    const form: Record<string, number[]> = {};
    for (const m of [L.slots[sport].live, L.slots[sport].next]) for (const t of [m.home, m.away]) for (const p of t.roster) form[p.id] = L.form[p.id] ?? [];
    const standings: SbView["standings"] = {};
    for (const t of LEAGUES[sport].teams) standings[t.id] = L.standings[t.id];
    const mine = (t: SbTicketRecord) => t.clientId === clientId;
    return {
      now, channel: this.channel, sport, board, form, standings,
      tickets: this.repo.listSbTickets().filter(mine).map(ticketView).reverse(),
      history: this.repo.listSbHistory().filter(mine).slice(0, 20).map(ticketView),
      limits: { min: SB.MIN_STAKE, max: SB.MAX_STAKE, maxLegs: SB.MAX_LEGS, maxOdds: SB.MAX_PARLAY_ODDS, liveClose: SB.LIVE_CLOSE },
    };
  }

  screen(now = this.ctx.now()): SbScreen { return this.league.screen(this.channel, now); }

  private pushScreen(force = false) {
    const now = this.ctx.now();
    if (!force && now - this.lastScreen < PUSH_MS) return;
    this.lastScreen = now;
    this.out.screen(this.screen(now));
  }

  /** `watching`: is anyone on Floor 2 (the big screen) — otherwise the league only advances, nothing is sent. */
  tick(now: number, watching: boolean) {
    if (!this.league_ && !watching && !this.subs.size && !this.repo.listSbTickets().length) return; // nobody has ever looked: stay asleep
    this.league.tick(now);
    if (watching) this.pushScreen();
    if (this.subs.size && now - this.lastPush >= PUSH_MS) {
      this.lastPush = now;
      for (const [sockId, s] of this.subs) this.out.view(sockId, this.view(s.clientId, s.sport));
    }
  }
}

export function ticketView(t: SbTicketRecord): SbTicketView {
  return {
    id: t.id, stake: t.stake, odds: t.odds, potential: payoutFor(t.stake, t.odds), status: t.status, payout: t.payout, placedAt: t.placedAt, settledAt: t.settledAt,
    legs: t.legs.map((l, i) => ({ label: l.label, match: l.match, sport: l.sport, odds: l.odds, result: t.results[i] ?? "open" })),
  };
}

/** Team names for a view's ids (used by tests and logs). */
export const describe = (m: SbMatchView) => `${teamById(m.home)?.short} ${m.score[0]}-${m.score[1]} ${teamById(m.away)?.short}`;
