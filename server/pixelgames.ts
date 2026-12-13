// Pixel Games on the server: the Vault Circuit tournament (see src/shared/pixelgames.ts for the rules and lore).
//
// One tournament at a time, reached from the Pocket Phone (it is not a floor). The server owns everything that matters:
//   - the 100-Bean entry fee is taken when you enter the lobby, and held in an escrow record that is saved with the rest of the data;
//   - a lobby that cancels (too few runners for too long, or the server restarting) refunds every entry exactly once;
//   - phase timers (cutscenes included), every trial's simulation and the 500-point split per round run here; the browser only sends button names;
//   - the 10,000-Bean purse is paid by the server to whoever has the most points after Round 10;
//   - when the finale ends (or everyone presses Return to Lobby) the whole tournament is torn down and a fresh lobby opens.
// Phases: lobby -> prologue (the descent) -> [intro (round preview) -> play -> result (tally + reaction)] x 10 -> final (champion) -> lobby.
// Nothing sent to a browser names a login, an account, a device or a socket: runners are callsigns and seat numbers.
import { mulberry32, type Rng } from "../src/shared/arcade.ts";
import { PG_CALLSIGNS, PG_CHAMPION_PAYOUT, PG_COLORS, PG_ENTRY_FEE, PG_MAX_PLAYERS, PG_MIN_PLAYERS, PG_ROUNDS, PG_ROUND_POINTS, PG_TOTAL_POINTS, awardRound, pgGame, pickChampion, rankGroups, type PgGameInfo, type PgPhase, type PgSeatView, type PgmView } from "../src/shared/pixelgames.ts";
import type { PgFacts } from "../src/shared/pgLore.ts";
import { ACT_RE, makeSim, type PgSim } from "../src/shared/pgSims.ts";
import { fail, type Fail } from "./arcadeTypes.ts";
import type { Repository } from "./repository.ts";
import type { Wallets } from "./wallet.ts";

export const PG_EVENTS_TIMING = { fillMs: 30_000, soloMs: 180_000, fullMs: 3_000, prologueMs: 16_000, introMs: 8_000, resultMs: 11_000, finalMs: 24_000, offlineAbortMs: 60_000 };
export type PgTiming = typeof PG_EVENTS_TIMING;
const INPUT_GAP_MS = 30; // no runner can send buttons faster than this, whatever the trial says
const SEND_MS = 100; // live rounds are pushed ten times a second
const CUTSCENES: PgPhase[] = ["prologue", "intro", "result", "final"];

export type PgHost = {
  now: () => number;
  rng: Rng;
  emitTo: (sockId: string, event: string, payload: unknown) => void;
  who: (sockId: string) => { clientId: string } | undefined;
  socketsOf: (clientId: string) => string[];
  wallets: Wallets;
  repo: Repository;
  pushWallet: (clientId: string) => void;
};
type Seat = { clientId: string; pts: number; hist: number[]; forfeit: boolean; lastAct: number; skip: boolean; returned: boolean };
const newSeat = (clientId: string): Seat => ({ clientId, pts: 0, hist: [], forfeit: false, lastAct: -1e9, skip: false, returned: false });
const ranks = (pts: number[]) => { const o = pts.map((_, i) => i).sort((a, b) => pts[b] - pts[a] || a - b), r = new Array<number>(pts.length).fill(0); o.forEach((i, k) => { r[i] = k + 1; }); return r; };

export class PixelGames {
  private host: PgHost;
  private tm: PgTiming;
  private phase: PgPhase = "lobby";
  private seats: Seat[] = [];
  /** Runners who entered while a finished tournament was still wrapping up: they open the next lobby (fee already taken). */
  private queue: Seat[] = [];
  private watchers = new Set<string>();
  private startAt: number | null = null;
  private soloSince: number | null = null;
  private round = 0;
  private phaseEnd = 0;
  private phaseLen = 0;
  private sim: PgSim | null = null;
  private game: PgGameInfo | null = null;
  private playStart = 0;
  private lastSend = 0;
  private result: Record<string, unknown> | null = null;
  private facts: PgFacts | null = null;
  private champion: { seat: number; payout: number } | null = null;
  private note: string | null = null;
  private offlineSince: number | null = null;

  constructor(host: PgHost, timing: Partial<PgTiming> = {}) {
    this.host = host;
    this.tm = { ...PG_EVENTS_TIMING, ...timing };
    // A server that stopped mid-tournament (or mid-lobby) still holds those entry fees: give every one back, once.
    for (const { clientId, beans } of host.repo.listPgEscrow()) this.refund(clientId, beans);
  }

  // ------------------------------------------------------------ money
  private refund(clientId: string, beans = this.host.repo.getPgEscrow(clientId)) {
    this.host.repo.setPgEscrow(clientId, 0); // cleared first, so a refund can never be paid twice
    if (beans > 0 && this.host.repo.getWallet(clientId)) { this.host.wallets.credit(clientId, beans, "pixelgames.refund"); this.host.pushWallet(clientId); }
  }

  // ------------------------------------------------------------ who is who
  private clientOf(sockId: string) { return this.host.who(sockId)?.clientId; }
  /** Your seat in the tournament that is on (a runner who already pressed Return to Lobby no longer has one). */
  private seatOf(sockId: string): number {
    const id = this.clientOf(sockId);
    return id ? this.seats.findIndex((s) => s.clientId === id && !s.returned) : -1;
  }
  private queuedIdx(sockId: string) { const id = this.clientOf(sockId); return id ? this.queue.findIndex((s) => s.clientId === id) : -1; }

  // ------------------------------------------------------------ requests
  /** Open the app: you start receiving the tournament's state. */
  open(sockId: string): { ok: true; view: PgmView } | Fail {
    if (!this.host.who(sockId)) return fail("Not in the cafe.");
    this.watchers.add(sockId);
    return { ok: true, view: this.view(sockId) };
  }
  close(sockId: string) { this.watchers.delete(sockId); }

  /** Enter the lobby (or, while the last tournament is wrapping up, the queue for the next one): takes the entry fee. */
  join(sockId: string): { ok: true; view: PgmView } | Fail {
    const id = this.clientOf(sockId);
    if (!id) return fail("Not in the cafe.");
    if (this.seats.some((s) => s.clientId === id && !s.returned)) return fail("You are already in the Vault Circuit.");
    const closing = this.phase === "final";
    if (this.phase !== "lobby" && !closing) return fail("A tournament is underway. The next lobby opens when it ends.");
    const into = closing ? this.queue : this.seats;
    if (into.some((s) => s.clientId === id)) return fail("You are already in the lobby.");
    if (into.length >= PG_MAX_PLAYERS) return fail("The lobby is full.");
    if (this.host.wallets.balance(id) < PG_ENTRY_FEE || !this.host.wallets.debit(id, PG_ENTRY_FEE, "pixelgames.entry")) return fail(`The entry fee is ${PG_ENTRY_FEE} Beans.`);
    // a leftover seat from the finished tournament (returned, waiting for the others) is released; the escrow is for THIS entry
    this.host.repo.setPgEscrow(id, PG_ENTRY_FEE);
    into.push(newSeat(id));
    this.watchers.add(sockId);
    if (!closing) this.retime();
    this.host.pushWallet(id);
    this.broadcast();
    return { ok: true, view: this.view(sockId) };
  }

  /** Leave the lobby or the queue (refund) or, once the first round has begun, forfeit (no refund, no purse). */
  leave(sockId: string): { ok: true } | Fail {
    const id = this.clientOf(sockId), q = this.queuedIdx(sockId);
    if (id && q >= 0) { this.queue.splice(q, 1); this.refund(id); this.broadcast(); return { ok: true }; }
    const i = this.seatOf(sockId);
    if (i < 0) return { ok: true };
    if (this.phase === "lobby") {
      const [s] = this.seats.splice(i, 1);
      this.refund(s.clientId);
      this.retime();
    } else if (this.phase === "final") this.seats[i].returned = true;
    else this.seats[i].forfeit = true;
    this.broadcast();
    return { ok: true };
  }

  /** Skip the cutscene: once every runner still here has pressed it, the phase ends early. (Play is never skippable.) */
  skip(sockId: string): { ok: true } | Fail {
    const i = this.seatOf(sockId);
    if (i < 0) return fail("You are not in the Vault Circuit.");
    if (!CUTSCENES.includes(this.phase)) return { ok: true };
    this.seats[i].skip = true;
    this.tick(this.host.now()); // if that was the last skip the scene ends right now, not on the next tick
    this.broadcast();
    return { ok: true };
  }

  /** Return to the lobby after the finale. When everyone has, the tournament is torn down at once and the next lobby opens. */
  returnToLobby(sockId: string): { ok: true; view: PgmView } | Fail {
    const id = this.clientOf(sockId);
    if (!id) return fail("Not in the cafe.");
    if (this.phase !== "final") return this.seatOf(sockId) < 0 ? { ok: true, view: this.view(sockId) } : fail("The tournament isn't over yet.");
    const s = this.seats.find((x) => x.clientId === id);
    if (s) s.returned = true;
    this.tick(this.host.now()); // when every runner has returned the lobby reopens right now
    this.broadcast();
    return { ok: true, view: this.view(sockId) };
  }

  /** A button press from a runner. Fire and forget: anything not valid right now is simply dropped. */
  act(sockId: string, a: unknown) {
    if (this.phase !== "play" || !this.sim || !this.game || typeof a !== "string" || a.length > 8 || !ACT_RE[this.game.id].test(a)) return;
    const i = this.seatOf(sockId);
    if (i < 0 || this.seats[i].forfeit) return;
    const now = this.host.now(), s = this.seats[i];
    if (now - s.lastAct < INPUT_GAP_MS) return;
    s.lastAct = now;
    this.sim.input(i, a, Math.min(now - this.playStart, this.game.ms));
  }

  /** A socket went away. In the tournament its seat stays (the device may come back; leaving on purpose is `leave`). In the lobby or queue, a runner whose last tab closed gets the entry back. Call it before the socket leaves the room's player list. */
  dropped(sockId: string) {
    this.watchers.delete(sockId);
    const id = this.clientOf(sockId);
    if (!id || this.host.socketsOf(id).some((x) => x !== sockId)) return;
    const q = this.queue.findIndex((s) => s.clientId === id);
    if (q >= 0) { this.queue.splice(q, 1); this.refund(id); this.broadcast(); return; }
    if (this.phase !== "lobby") return;
    const i = this.seats.findIndex((s) => s.clientId === id);
    if (i < 0) return;
    this.seats.splice(i, 1);
    this.refund(id);
    this.retime();
    this.broadcast();
  }

  // ------------------------------------------------------------ phases
  private setPhase(p: PgPhase, ms: number) {
    this.phase = p; this.phaseLen = ms; this.phaseEnd = this.host.now() + ms;
    for (const s of this.seats) s.skip = false;
  }

  private retime() {
    const n = this.seats.length, now = this.host.now();
    if (n >= PG_MAX_PLAYERS) this.startAt = Math.min(this.startAt ?? Infinity, now + this.tm.fullMs);
    else if (n >= PG_MIN_PLAYERS) this.startAt ??= now + this.tm.fillMs;
    else this.startAt = null;
    this.soloSince = n > 0 && n < PG_MIN_PLAYERS ? (this.soloSince ?? now) : null;
  }

  private cancelLobby(why: string) {
    for (const s of this.seats) this.refund(s.clientId);
    this.seats = []; this.startAt = null; this.soloSince = null;
    this.note = why;
    this.broadcast();
  }

  private begin() { // lock-in: the descent cutscene, then Round 1
    this.round = 0; this.champion = null; this.note = null; this.offlineSince = null; this.facts = null; this.result = null;
    this.startAt = null; this.soloSince = null;
    this.setPhase("prologue", this.tm.prologueMs);
    this.broadcast();
  }
  private startRound() {
    this.round++;
    this.game = pgGame(this.round); this.sim = null; this.result = null;
    this.setPhase("intro", this.tm.introMs);
    this.broadcast();
  }
  private startPlay() {
    const now = this.host.now(), g = this.game!;
    this.sim = makeSim(g.id, this.seats.length, mulberry32(Math.floor(this.host.rng() * 0x1_0000_0000)), g.ms);
    this.setPhase("play", g.ms); this.playStart = now; this.lastSend = now;
    this.broadcast();
  }

  /** End the round: rank by the trial's score, split the 500 points, work out how the standings moved, show the tally. Forfeited runners always rank last. */
  private settle(t: number) {
    const sim = this.sim!;
    sim.step(t);
    const scores = sim.scores(), live = this.seats.map((_, i) => i).filter((i) => !this.seats[i].forfeit), gone = this.seats.map((_, i) => i).filter((i) => this.seats[i].forfeit);
    const groups = rankGroups(live.map((i) => scores[i])).map((g) => g.map((k) => live[k]));
    if (gone.length) groups.push(gone);
    const gain = awardRound(groups);
    const rank = new Array<number>(this.seats.length).fill(0);
    groups.forEach((g, gi) => { const first = groups.slice(0, gi).reduce((a, x) => a + x.length, 0) + 1; for (const i of g) rank[i] = first; });
    const before = ranks(this.seats.map((s) => s.pts));
    this.seats.forEach((s, i) => { s.pts += gain[i]; s.hist.push(gain[i]); });
    const tot = this.seats.map((s) => s.pts), after = ranks(tot);
    const cs = (i: number) => PG_CALLSIGNS[i];
    let up = -1, down = -1;
    this.seats.forEach((_, i) => { if (before[i] - after[i] > (up < 0 ? 0 : before[up] - after[up])) up = i; if (after[i] - before[i] > (down < 0 ? 0 : after[down] - before[down])) down = i; });
    const top = after.indexOf(1), second = after.indexOf(2), winner = groups[0][0];
    this.facts = {
      leader: cs(top), leaderChanged: this.round > 1 && before.indexOf(1) !== top,
      climber: up >= 0 ? { cs: cs(up), from: before[up], to: after[up] } : null,
      faller: down >= 0 ? { cs: cs(down), from: before[down], to: after[down] } : null,
      gap: second >= 0 ? tot[top] - tot[second] : tot[top], winner: cs(winner), upset: this.round > 1 && before[winner] > Math.ceil(this.seats.length / 2),
    };
    const code = (sim.view(0, t) as { code?: string }).code;
    this.result = { rank, label: scores.map((x) => sim.label(x)), gain, before, after, tot, facts: this.facts, ...(code ? { code } : {}) };
    this.sim = null;
    this.setPhase("result", this.tm.resultMs);
    this.broadcast();
  }

  private finish() {
    const pts = this.seats.map((s) => s.pts), last = this.seats.map((s) => s.hist[s.hist.length - 1] ?? 0);
    const win = pickChampion(pts, last, this.seats.map((s) => !s.forfeit));
    if (win < 0) this.abort("Every runner left the Vault Circuit. No champion this time.");
    else {
      const id = this.seats[win].clientId;
      for (const s of this.seats) this.host.repo.setPgEscrow(s.clientId, 0);
      this.host.wallets.credit(id, PG_CHAMPION_PAYOUT, "pixelgames.win");
      this.host.pushWallet(id);
      this.champion = { seat: win, payout: PG_CHAMPION_PAYOUT };
      this.setPhase("final", this.tm.finalMs);
    }
    this.broadcast();
  }

  /** Nobody left to play: the entry fees stay spent (the tournament had started), the escrow records are cleared. */
  private abort(why: string) {
    for (const s of this.seats) this.host.repo.setPgEscrow(s.clientId, 0);
    this.note = why; this.champion = null; this.sim = null;
    this.setPhase("final", this.tm.finalMs);
  }

  /** Tear the finished tournament all the way down and open a clean lobby (anyone who queued during the finale is seated, entry already paid). */
  private reset() {
    this.phase = "lobby"; this.round = 0; this.game = null; this.sim = null; this.result = null; this.facts = null; this.champion = null; this.note = null;
    this.phaseEnd = 0; this.phaseLen = 0; this.startAt = null; this.soloSince = null; this.offlineSince = null;
    this.seats = this.queue; this.queue = [];
    this.retime();
    this.broadcast();
  }

  /** How many runners still here have pressed Skip (or Return), out of how many are here. */
  private skipState() {
    const here = this.seats.filter((s) => !s.forfeit && !s.returned && this.host.socketsOf(s.clientId).length > 0);
    return { need: here.length, have: here.filter((s) => s.skip).length };
  }

  /** Called ~30 times a second by the room. */
  tick(now: number) {
    switch (this.phase) {
      case "lobby":
        if (this.startAt !== null && now >= this.startAt) { if (this.seats.length >= PG_MIN_PLAYERS) this.begin(); else this.startAt = null; }
        else if (this.soloSince !== null && now - this.soloSince >= this.tm.soloMs) this.cancelLobby("The lobby closed: not enough runners joined. Your entry was refunded.");
        return;
      case "play": {
        const t = now - this.playStart, g = this.game!;
        this.sim!.step(Math.min(t, g.ms));
        if (t >= g.ms || this.sim!.done()) this.settle(Math.min(t, g.ms));
        else if (now - this.lastSend >= SEND_MS) { this.lastSend = now; this.broadcast(); }
        break;
      }
      default: { // a cutscene: it ends on its timer, or early when everyone still here has skipped
        const sk = this.skipState();
        const early = sk.need > 0 && sk.have >= sk.need;
        const everyoneReturned = this.phase === "final" && this.seats.every((s) => s.returned || s.forfeit || this.host.socketsOf(s.clientId).length === 0);
        if (this.phase === "final" && (now >= this.phaseEnd || everyoneReturned)) { this.reset(); return; }
        if (now >= this.phaseEnd || early) {
          if (this.phase === "prologue" || this.phase === "result") { if (this.phase === "result" && this.round >= PG_ROUNDS) this.finish(); else this.startRound(); }
          else if (this.phase === "intro") this.startPlay();
        }
      }
    }
    if (this.phase !== "final") this.watchOffline(now);
  }

  /** If every runner who has not forfeited has been gone for a minute, call the tournament off. */
  private watchOffline(now: number) {
    const anyone = this.seats.some((s) => !s.forfeit && this.host.socketsOf(s.clientId).length > 0);
    if (anyone) { this.offlineSince = null; return; }
    this.offlineSince ??= now;
    if (now - this.offlineSince >= this.tm.offlineAbortMs) { this.abort("Every runner left the Vault Circuit. No champion this time."); this.broadcast(); }
  }

  // ------------------------------------------------------------ what everyone sees
  /** The tournament as seen by one socket. `you` is that socket's own seat; there are no names or ids in it. */
  view(sockId: string): PgmView {
    const you = this.seatOf(sockId), now = this.host.now(), queued = this.queuedIdx(sockId) >= 0;
    const seats: PgSeatView[] = this.seats.map((s, i) => ({
      cs: PG_CALLSIGNS[i], color: PG_COLORS[i], pts: s.pts, last: s.hist.length ? s.hist[s.hist.length - 1] : null, you: i === you,
      online: this.host.socketsOf(s.clientId).length > 0, out: s.forfeit, hist: [...s.hist],
    }));
    let play: Record<string, unknown> | null = null;
    if (this.phase === "play" && this.sim && you >= 0 && !this.seats[you].forfeit) {
      const t = Math.min(now - this.playStart, this.game!.ms);
      play = { id: this.game!.id, t: Math.round(t), ...this.sim.view(you, t) };
    } else if (this.phase === "result" && this.result) play = { ...this.result };
    const left = this.phase === "lobby" ? (this.startAt === null ? 0 : Math.max(0, this.startAt - now)) : Math.max(0, this.phaseEnd - now);
    const sk = this.skipState();
    const lobby = this.phase === "lobby";
    return {
      phase: this.phase, fee: PG_ENTRY_FEE, payout: PG_CHAMPION_PAYOUT, rounds: PG_ROUNDS, roundPoints: PG_ROUND_POINTS, totalPoints: PG_TOTAL_POINTS, min: PG_MIN_PLAYERS, max: PG_MAX_PLAYERS,
      lobby: { count: lobby ? this.seats.length : this.queue.length, startsInMs: lobby && this.startAt !== null ? left : null, youIn: lobby ? you >= 0 : queued, closed: !lobby, queued },
      you: you >= 0 ? you : null,
      seats: lobby && you < 0 ? [] : seats,
      round: this.round, game: this.game, left, phaseMs: this.phaseLen, skip: { have: sk.have, need: sk.need, you: you >= 0 && this.seats[you].skip }, play,
      champion: this.champion ? { cs: PG_CALLSIGNS[this.champion.seat], you: this.champion.seat === you, payout: this.champion.payout } : null,
      note: this.note,
    };
  }

  /** Push the state to every runner's tabs, every queued runner and every open app. */
  broadcast() {
    const to = new Set<string>(this.watchers);
    for (const s of [...this.seats, ...this.queue]) for (const id of this.host.socketsOf(s.clientId)) to.add(id);
    for (const id of to) this.host.emitTo(id, "pgm:state", this.view(id));
  }

  /** Test and diagnostics hook: how many are seated, who is queued and whether a tournament is on. */
  get status() { return { phase: this.phase, seats: this.seats.length, queued: this.queue.length, round: this.round, simLive: this.sim !== null }; }
}

export type { Fail };
