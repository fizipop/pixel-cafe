// What the sports lounge's big screen is showing, for this browser. Online, the server sends the broadcast (the
// channel is shared by everyone on Floor 2). With no server (or if it goes quiet), a local copy of the league keeps
// the screen alive on its own: same leagues and simulator, no markets and no bets.
// It also spots the headline moments (a three, a goal, a touchdown, a power play, the final buzzer) so the page can
// hand them to the arena announcer.
import type { AnnounceLine } from "../lib/announcer.ts";
import { SPORTS, type Sport } from "../shared/sports.ts";
import { SportsLeague, type SbScreen } from "../shared/sportsLeague.ts";

/** The announcer call for a headline moment on the big screen (null = no call). Pure, so it is tested. */
export function callFor(sport: Sport, kind: string, text: string): AnnounceLine | null {
  if (/^HAT TRICK/.test(text)) return "HAT TRICK!";
  switch (kind) {
    case "score3": return "FROM DOWNTOWN!";
    case "dunk": return "SLAM DUNK!";
    case "goal": return sport === "hockey" ? "HE SCORES!" : "GOAL!";
    case "td": return "TOUCHDOWN!";
    case "fg": return "FIELD GOAL!";
    case "int": return "INTERCEPTION!";
    case "penalty": return "POWER PLAY!";
    case "save": return "WHAT A SAVE!";
    case "half": return "HALFTIME!";
    case "ot": return "OVERTIME!";
    case "final": return sport === "basketball" || sport === "hockey" ? "FINAL BUZZER!" : "THAT'S GAME!";
    default: return null;
  }
}

const STALE_MS = 6000;

export class SportsFeed {
  private server: SbScreen | null = null;
  private serverAt = 0;
  private local: SportsLeague | null = null;
  private localChannel: Sport = "basketball";
  private seen = new Map<string, number>(); // match id -> newest event seq already handled
  private listeners = new Set<(line: AnnounceLine, screen: SbScreen) => void>();
  /** Is the big screen in the camera's view right now (set by the lounge's draw loop)? */
  visible = false;

  /** A broadcast frame from the server. */
  push(screen: SbScreen) {
    this.server = screen;
    this.serverAt = Date.now();
    this.notice(screen);
  }

  get online() { return !!this.server && Date.now() - this.serverAt < STALE_MS; }
  get channel(): Sport { return this.online ? this.server!.channel : this.localChannel; }

  /** The frame to draw now. */
  current(): SbScreen {
    if (this.online) return this.server!;
    const L = (this.local ??= new SportsLeague({ now: () => Date.now(), rng: Math.random }));
    L.tick();
    const s = L.screen(this.localChannel);
    this.notice(s);
    return s;
  }

  /** Offline only: flip the local screen to another sport. */
  setLocalChannel(sport: Sport) { this.localChannel = sport; }
  nextChannel(from = this.channel): Sport { return SPORTS[(SPORTS.indexOf(from) + 1) % SPORTS.length]; }

  /** Hear about headline moments (announcer calls) on whatever channel is on. */
  onCall(fn: (line: AnnounceLine, screen: SbScreen) => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }

  private notice(s: SbScreen) {
    const m = s.match;
    const newest = m.ticker.reduce((n, e) => Math.max(n, e.seq), 0);
    const seen = this.seen.get(m.id);
    this.seen.set(m.id, Math.max(seen ?? 0, newest));
    if (this.seen.size > 32) this.seen.delete(this.seen.keys().next().value!);
    if (seen === undefined) return; // a match we just tuned into: don't call its history
    // only the newest headline in this frame gets a call (the announcer's queue would drop the rest anyway)
    const fresh = m.ticker.filter((e) => e.big && e.seq > seen);
    const top = fresh[fresh.length - 1];
    if (!top) return;
    const line = callFor(s.channel, top.kind, top.text);
    if (line) for (const fn of this.listeners) fn(line, s);
  }
}

/** The one feed the lounge and the page share. */
export const sportsFeed = new SportsFeed();
