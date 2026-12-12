// Earn / spend telemetry for Cafe Beans: how many beans flowed IN to wallets and OUT of them, per source, per day.
// Aggregates only (no player ids, no names), so it is safe to keep and to share. A source is a short label such as "slots", "mart.shop" or "drinks";
// stakes and payouts are both recorded, so (in - out) per source is that source's real net effect on the economy.
// This only OBSERVES: nothing here changes a balance, a price, a cap or a payout.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dayKey } from "../src/lib/guestbook.ts";

export type Flow = { in: number; out: number; nIn: number; nOut: number };
export type EconomyDays = Record<string, Record<string, Flow>>;
export const KEEP_DAYS = 60;
export const UNLABELED = "unlabeled"; // a debit/credit nobody tagged: it shows up in the report so the gap gets fixed
const MAX_SOURCES_PER_DAY = 120;
const SOURCE_RE = /^[a-z][a-z0-9_.]{0,31}$/;
const FLUSH_MS = 30_000;

const blank = (): Flow => ({ in: 0, out: 0, nIn: 0, nOut: 0 });

export class EconomyLog {
  days: EconomyDays = {};
  /** Called when the first movement of a new day arrives, with the day that just ended (the server prints its report). */
  onRollover: ((endedDay: string) => void) | null = null;
  private now: () => number;
  private file: string | null = null;
  private dirty = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastDay = "";

  constructor(now: () => number = Date.now) { this.now = now; }

  record(source: string | undefined, dir: "in" | "out", amount: number) {
    if (!Number.isInteger(amount) || amount <= 0) return;
    const day = dayKey(this.now());
    if (this.lastDay && day !== this.lastDay) { const ended = this.lastDay; this.lastDay = day; this.prune(); try { this.onRollover?.(ended); } catch { /* reporting must never break a payout */ } }
    this.lastDay = day;
    const d = (this.days[day] ??= {});
    const key = source && SOURCE_RE.test(source) ? source : UNLABELED;
    const f = (d[key] ??= Object.keys(d).length >= MAX_SOURCES_PER_DAY ? (d[UNLABELED] ??= blank()) : blank());
    if (dir === "in") { f.in += amount; f.nIn++; } else { f.out += amount; f.nOut++; }
    this.touch();
  }

  /** One day's sources, biggest movers first. */
  rows(day: string): { source: string; in: number; out: number; net: number; nIn: number; nOut: number }[] {
    return Object.entries(this.days[day] ?? {})
      .map(([source, f]) => ({ source, in: f.in, out: f.out, net: f.in - f.out, nIn: f.nIn, nOut: f.nOut }))
      .sort((a, b) => b.in + b.out - (a.in + a.out) || a.source.localeCompare(b.source));
  }

  /** A plain-text table for one day (what the server prints at midnight and the report script prints on demand). */
  report(day: string): string {
    const rows = this.rows(day);
    if (!rows.length) return `Cafe Beans flow ${day}: no movement recorded.`;
    const tin = rows.reduce((s, r) => s + r.in, 0), tout = rows.reduce((s, r) => s + r.out, 0);
    const pad = (s: string | number, n: number) => String(s).padStart(n);
    return [`Cafe Beans flow ${day}  (in = credited to wallets, out = taken from wallets)`,
      `${"source".padEnd(18)}${pad("in", 12)}${pad("out", 12)}${pad("net", 12)}${pad("events", 9)}`,
      ...rows.map((r) => `${r.source.padEnd(18)}${pad(r.in, 12)}${pad(r.out, 12)}${pad(r.net, 12)}${pad(r.nIn + r.nOut, 9)}`),
      `${"TOTAL".padEnd(18)}${pad(tin, 12)}${pad(tout, 12)}${pad(tin - tout, 12)}`].join("\n");
  }

  private prune() {
    const keep = Object.keys(this.days).sort().slice(-KEEP_DAYS);
    for (const d of Object.keys(this.days)) if (!keep.includes(d)) delete this.days[d];
  }

  /** Keep the log in a JSON file: loads what is there (so a restart continues the day) and saves a few seconds after each change. */
  attachFile(path: string) {
    this.file = path;
    try {
      if (existsSync(path)) {
        const v = JSON.parse(readFileSync(path, "utf8")) as { days?: EconomyDays };
        if (v && typeof v.days === "object" && v.days) {
          for (const [day, srcs] of Object.entries(v.days)) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !srcs || typeof srcs !== "object") continue;
            const d = (this.days[day] ??= {});
            for (const [s, f] of Object.entries(srcs)) {
              if (!SOURCE_RE.test(s) && s !== UNLABELED) continue;
              const n = (x: unknown) => (Number.isFinite(x) && (x as number) >= 0 ? Math.floor(x as number) : 0);
              const cur = (d[s] ??= blank()), o = f as Partial<Flow>;
              cur.in += n(o.in); cur.out += n(o.out); cur.nIn += n(o.nIn); cur.nOut += n(o.nOut);
            }
          }
        }
      }
    } catch (err) { // never overwrite what could not be read: keep it aside so nothing is lost, then start a fresh one
      let kept = "";
      try { kept = `${path}.corrupt-${Date.now()}`; renameSync(path, kept); } catch { kept = ""; }
      console.warn(`Economy log: could not read ${path} (${(err as Error).message}); ${kept ? `moved it to ${kept} and ` : ""}starting a fresh one.`);
    }
    this.lastDay = dayKey(this.now());
  }

  private touch() {
    this.dirty = true;
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, FLUSH_MS);
    this.timer.unref?.();
  }

  /** Write now (also called on shutdown). Atomic: a crash mid-write never leaves half a file. */
  flush() {
    if (!this.file || !this.dirty) return;
    this.dirty = false;
    try { const tmp = `${this.file}.tmp-${process.pid}`; writeFileSync(tmp, JSON.stringify({ version: 1, days: this.days })); renameSync(tmp, this.file); }
    catch (err) { console.warn(`Economy log: could not save (${(err as Error).message}).`); }
  }
}
