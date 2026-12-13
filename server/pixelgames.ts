// Pixel Games on the server: the Vault Circuit tournament (see src/shared/pixelgames.ts for the rules and lore).
//
// One tournament at a time, reached from the Pocket Phone (it is not a floor). The server owns everything that matters:
//   - the 100-Bean entry fee is taken when you enter the lobby, and held in an escrow record that is saved with the rest of the data;
//   - a lobby that cancels (too few runners for too long, or the server restarting) refunds every entry exactly once;
//   - round timers, every trial's simulation and the 500-point split per round run here; the browser only sends button names;
//   - the 10,000-Bean purse is paid by the server to whoever has the most points after Round 10.
// Nothing sent to a browser names a login, an account, a device or a socket: runners are callsigns and seat numbers.
import { mulberry32, type Rng } from "../src/shared/arcade.ts";
import { PG_CALLSIGNS, PG_CHAMPION_PAYOUT, PG_COLORS, PG_ENTRY_FEE, PG_MAX_PLAYERS, PG_MIN_PLAYERS, PG_ROUNDS, PG_ROUND_POINTS, PG_TOTAL_POINTS, awardRound, pgGame, pickChampion, rankGroups, type PgGameInfo, type PgPhase, type PgSeatView, type PgmView } from "../src/shared/pixelgames.ts";
import { ACT_RE, makeSim, type PgSim } from "../src/shared/pgSims.ts";
import { fail, type Fail } from "./arcadeTypes.ts";
import type { Repository } from "./repository.ts";
import type { Wallets } from "./wallet.ts";

export const PG_EVENTS_TIMING = { fillMs: 30_000, soloMs: 180_000, fullMs: 3_000, introMs: 5_000, resultMs: 6_000, finalMs: 12_000, offlineAbortMs: 60_000 };
export type PgTiming = typeof PG_EVENTS_TIMING;
const INPUT_GAP_MS = 30; // no runner can send buttons faster than this, whatever the trial says
const SEND_MS = 100; // live rounds are pushed ten times a second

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
type Seat = { clientId: string; pts: number; hist: number[]; forfeit: boolean; lastAct: number };

export class PixelGames {
  private host: PgHost;
  private tm: PgTiming;
  private phase: PgPhase = "lobby";
  private seats: Seat[] = [];
  private watchers = new Set<string>();
  private startAt: number | null = null;
  private soloSince: number | null = null;
  private round = 0;
  private phaseEnd = 0;
  private sim: PgSim | null = null;
  private game: PgGameInfo | null = null;
  private playStart = 0;
  private lastSend = 0;
  private result: { rank: number[]; label: string[]; gain: number[]; code?: string } | null = null;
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

  // ------------------------------------------------------------ requests
  private seatOf(sockId: string): number {
    const w = this.host.who(sockId);
    return w ? this.seats.findIndex((s) => s.clientId === w.clientId) : -1;
  }

  /** Open the app: you start receiving the tournament's state. */
  open(sockId: string): { ok: true; view: PgmView } | Fail {
    if (!this.host.who(sockId)) return fail("Not in the cafe.");
    this.watchers.add(sockId);
    return { ok: true, view: this.view(sockId) };
  }
  close(sockId: string) { this.watchers.delete(sockId); }

  /** Enter the lobby: takes the entry fee. */
  join(sockId: string): { ok: true; view: PgmView } | Fail {
    const w = this.host.who(sockId);
    if (!w) return fail("Not in the cafe.");
    if (this.phase !== "lobby") return this.seatOf(sockId) >= 0 ? fail("You are already in the Vault Circuit.") : fail("A tournament is underway. The next lobby opens when it ends.");
    if (this.seats.some((s) => s.clientId === w.clientId)) return fail("You are already in the lobby.");
    if (this.seats.length >= PG_MAX_PLAYERS) return fail("The lobby is full.");
    if (this.host.wallets.balance(w.clientId) < PG_ENTRY_FEE) return fail(`The entry fee is ${PG_ENTRY_FEE} Beans.`);
    if (!this.host.wallets.debit(w.clientId, PG_ENTRY_FEE, "pixelgames.entry")) return fail(`The entry fee is ${PG_ENTRY_FEE} Beans.`);
    this.host.repo.setPgEscrow(w.clientId, PG_ENTRY_FEE);
    this.seats.push({ clientId: w.clientId, pts: 0, hist: [], forfeit: false, lastAct: -1e9 });
    this.watchers.add(sockId);
    this.retime();
    this.host.pushWallet(w.clientId);
    this.broadcast();
    return { ok: true, view: this.view(sockId) };
  }

  /** Leave the lobby (refund) or, once the first round has begun, forfeit (no refund, no purse). */
  leave(sockId: string): { ok: true } | Fail {
    const i = this.seatOf(sockId);
    if (i < 0) return { ok: true };
    if (this.phase === "lobby") {
      const [s] = this.seats.splice(i, 1);
      this.refund(s.clientId);
      this.retime();
    } else if (this.phase !== "final") this.seats[i].forfeit = true;
    this.broadcast();
    return { ok: true };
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

  /** A socket went away. In the tournament its seat stays (the device may come back; leaving on purpose is `leave`). In the lobby, a runner whose last tab closed gets the entry back. Call it before the socket leaves the room's player list. */
  dropped(sockId: string) {
    this.watchers.delete(sockId);
    if (this.phase !== "lobby") return;
    const w = this.host.who(sockId);
    if (!w || this.host.socketsOf(w.clientId).some((x) => x !== sockId)) return;
    const i = this.seats.findIndex((s) => s.clientId === w.clientId);
    if (i < 0) return;
    this.seats.splice(i, 1);
    this.refund(w.clientId);
    this.retime();
    this.broadcast();
  }

  // ------------------------------------------------------------ the lobby clock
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

  private begin() {
    this.round = 0; this.champion = null; this.note = null; this.offlineSince = null;
    this.startRound();
  }
  private startRound() {
    this.round++;
    this.game = pgGame(this.round); this.sim = null; this.result = null;
    this.phase = "intro"; this.phaseEnd = this.host.now() + this.tm.introMs;
    this.broadcast();
  }
  private startPlay() {
    const now = this.host.now(), g = this.game!;
    this.sim = makeSim(g.id, this.seats.length, mulberry32(Math.floor(this.host.rng() * 0x1_0000_0000)), g.ms);
    this.phase = "play"; this.playStart = now; this.phaseEnd = now + g.ms; this.lastSend = now;
    this.broadcast();
  }

  /** End the round: rank by the trial's score, split the 500 points, show the standings. Forfeited runners always rank last. */
  private settle(t: number) {
    const sim = this.sim!;
    sim.step(t);
    const scores = sim.scores(), live = this.seats.map((s, i) => i).filter((i) => !this.seats[i].forfeit), gone = this.seats.map((_, i) => i).filter((i) => this.seats[i].forfeit);
    const groups = rankGroups(live.map((i) => scores[i])).map((g) => g.map((k) => live[k]));
    if (gone.length) groups.push(gone);
    const gain = awardRound(groups);
    const rank = new Array<number>(this.seats.length).fill(0);
    groups.forEach((g, gi) => { const first = groups.slice(0, gi).reduce((a, x) => a + x.length, 0) + 1; for (const i of g) rank[i] = first; });
    this.seats.forEach((s, i) => { s.pts += gain[i]; s.hist.push(gain[i]); });
    const code = (sim.view(0, t) as { code?: string }).code;
    this.result = { rank, label: scores.map((x) => sim.label(x)), gain, ...(code ? { code } : {}) };
    this.sim = null;
    this.phase = "result"; this.phaseEnd = this.host.now() + this.tm.resultMs;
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
      this.phase = "final"; this.phaseEnd = this.host.now() + this.tm.finalMs;
    }
    this.broadcast();
  }

  /** Nobody left to play: the entry fees stay spent (the tournament had started), the escrow records are cleared. */
  private abort(why: string) {
    for (const s of this.seats) this.host.repo.setPgEscrow(s.clientId, 0);
    this.note = why; this.champion = null; this.sim = null;
    this.phase = "final"; this.phaseEnd = this.host.now() + this.tm.finalMs;
  }

  private reset() {
    this.phase = "lobby"; this.seats = []; this.round = 0; this.game = null; this.sim = null; this.result = null; this.champion = null;
    this.startAt = null; this.soloSince = null; this.offlineSince = null;
    this.broadcast();
  }

  /** Called ~30 times a second by the room. */
  tick(now: number) {
    switch (this.phase) {
      case "lobby":
        if (this.startAt !== null && now >= this.startAt) { if (this.seats.length >= PG_MIN_PLAYERS) this.begin(); else this.startAt = null; }
        else if (this.soloSince !== null && now - this.soloSince >= this.tm.soloMs) this.cancelLobby("The lobby closed: not enough runners joined. Your entry was refunded.");
        return;
      case "intro": if (now >= this.phaseEnd) this.startPlay(); break;
      case "play": {
        const t = now - this.playStart, g = this.game!;
        this.sim!.step(Math.min(t, g.ms));
        if (t >= g.ms || this.sim!.done()) this.settle(Math.min(t, g.ms));
        else if (now - this.lastSend >= SEND_MS) { this.lastSend = now; this.broadcast(); }
        break;
      }
      case "result": if (now >= this.phaseEnd) { if (this.round >= PG_ROUNDS) this.finish(); else this.startRound(); } break;
      case "final": if (now >= this.phaseEnd) this.reset(); return;
    }
    if (this.phase === "intro" || this.phase === "play" || this.phase === "result") this.watchOffline(now);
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
    const you = this.seatOf(sockId), now = this.host.now();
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
    return {
      phase: this.phase, fee: PG_ENTRY_FEE, payout: PG_CHAMPION_PAYOUT, rounds: PG_ROUNDS, roundPoints: PG_ROUND_POINTS, totalPoints: PG_TOTAL_POINTS, min: PG_MIN_PLAYERS, max: PG_MAX_PLAYERS,
      lobby: { count: this.phase === "lobby" ? this.seats.length : 0, startsInMs: this.phase === "lobby" && this.startAt !== null ? left : null, youIn: you >= 0, closed: this.phase !== "lobby" },
      you: you >= 0 ? you : null,
      seats: this.phase === "lobby" && you < 0 ? [] : seats,
      round: this.round, game: this.game, left, play,
      champion: this.champion ? { cs: PG_CALLSIGNS[this.champion.seat], you: this.champion.seat === you, payout: this.champion.payout } : null,
      note: this.note,
    };
  }

  /** Push the state to every runner's tabs and to every open app. */
  broadcast() {
    const to = new Set<string>(this.watchers);
    for (const s of this.seats) for (const id of this.host.socketsOf(s.clientId)) to.add(id);
    for (const id of to) this.host.emitTo(id, "pgm:state", this.view(id));
  }

  /** Test and diagnostics hook: how many are seated and whether a tournament is on. */
  get status() { return { phase: this.phase, seats: this.seats.length, round: this.round }; }
}

export type { Fail };
