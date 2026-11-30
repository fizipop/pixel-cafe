// Draws the sports lounge's big screen: a live TV broadcast of whichever of the four sports is on. The result of every
// play comes from the match feed (server or local league); this file only animates it: a court, pitch, gridiron or
// rink, the players drifting in shape around the ball, the ball / puck being worked toward goal, a scoring play
// flying in, a banner for the headline moments, the score bug with the clock, and a ticker of the play-by-play.
// Pure canvas 2D (no Phaser), so it can be tested with a stub context.
import { SPORT_LABEL, teamById, type Sport } from "../shared/sports.ts";
import type { SbScreen } from "../shared/sportsLeague.ts";

type Pt = { x: number; y: number };
type Dot = Pt & { team: 0 | 1; hx: number; hy: number; key: boolean };

export type BroadcastAnim = {
  matchId: string;
  sport: Sport | null;
  dots: Dot[];
  ball: Pt;
  carrier: number; // index into dots, -1 = in flight
  flight: { from: Pt; to: Pt; t: number; dur: number; arc: number } | null;
  lastSeq: number;
  banner: { text: string; until: number; team: 0 | 1 } | null;
  tick: number;
};

export function newAnim(): BroadcastAnim {
  return { matchId: "", sport: null, dots: [], ball: { x: 0.5, y: 0.5 }, carrier: -1, flight: null, lastSeq: 0, banner: null, tick: 0 };
}

// Formations in field units (0..1 across, 0..1 down), for the home side attacking to the right. The away side mirrors.
const SHAPES: Record<Sport, [number, number][]> = {
  basketball: [[0.2, 0.5], [0.3, 0.25], [0.3, 0.75], [0.12, 0.3], [0.12, 0.7]],
  soccer: [[0.04, 0.5], [0.2, 0.15], [0.17, 0.38], [0.17, 0.62], [0.2, 0.85], [0.34, 0.3], [0.32, 0.5], [0.34, 0.7], [0.45, 0.18], [0.47, 0.5], [0.45, 0.82]],
  football: [[-0.02, 0.5], [-0.06, 0.5], [-0.01, 0.2], [-0.01, 0.8], [-0.01, 0.38], [-0.01, 0.62], [-0.04, 0.68]],
  hockey: [[0.05, 0.5], [0.2, 0.3], [0.2, 0.7], [0.33, 0.5], [0.36, 0.22], [0.36, 0.78]],
};
const SCORING = new Set(["score2", "score3", "dunk", "ft", "goal", "td", "fg", "safety", "shootout"]);
const HEADLINE: Record<string, string> = {
  score3: "FROM DOWNTOWN!", dunk: "SLAM DUNK!", goal: "GOAL!", td: "TOUCHDOWN!", fg: "FIELD GOAL!", int: "INTERCEPTION!", fumble: "FUMBLE!",
  safety: "SAFETY!", penalty: "POWER PLAY", save: "WHAT A SAVE!", half: "HALFTIME", ot: "OVERTIME!", final: "FINAL", shootout: "SHOOTOUT WIN!", sack: "SACK!",
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Deterministic wobble per dot, so the players look alive without any randomness. */
const wob = (i: number, t: number, k: number) => Math.sin(t * 0.07 * k + i * 1.7) * 0.5 + Math.sin(t * 0.031 * k + i * 4.1) * 0.5;

function setup(a: BroadcastAnim, s: SbScreen) {
  const sport = s.channel;
  a.matchId = s.match.id;
  a.sport = sport;
  a.dots = [];
  for (const team of [0, 1] as const) SHAPES[sport].forEach(([x, y], i) => {
    const hx = sport === "football" ? x : team === 0 ? x : 1 - x;
    const hy = team === 0 ? y : 1 - y;
    const x0 = sport === "football" ? 0.5 + (team === 0 ? hx : -hx) : hx; // football shapes are offsets from the line of scrimmage
    a.dots.push({ team, hx, hy, x: x0, y: hy, key: (sport === "soccer" || sport === "hockey") && i === 0 });
  });
  a.ball = { x: 0.5, y: 0.5 };
  a.carrier = -1;
  a.flight = null;
  a.lastSeq = s.match.last?.seq ?? 0;
  a.banner = null;
}

/** The goal (in field units) that `team` attacks: home attacks right. */
const goalOf = (sport: Sport, team: 0 | 1): Pt => ({ x: team === 0 ? (sport === "basketball" ? 0.94 : 0.995) : sport === "basketball" ? 0.06 : 0.005, y: 0.5 });

/** Advance the animation by one frame (about 12 a second). */
export function stepAnim(a: BroadcastAnim, s: SbScreen) {
  if (a.matchId !== s.match.id || a.sport !== s.channel) setup(a, s);
  a.tick++;
  const m = s.match, sport = s.channel, t = a.tick;
  const live = m.status === "live";
  // a new play came in
  const last = m.last;
  if (last && last.seq !== a.lastSeq) {
    a.lastSeq = last.seq;
    const head = HEADLINE[last.kind];
    if (head && (last.big || last.kind === "save" || last.kind === "penalty")) a.banner = { text: head, until: t + 30, team: last.team };
    if (SCORING.has(last.kind)) {
      const to = sport === "football" ? { x: last.team === 0 ? 0.97 : 0.03, y: 0.5 } : goalOf(sport, last.team);
      a.flight = { from: { ...a.ball }, to, t: 0, dur: sport === "basketball" ? 9 : 7, arc: sport === "basketball" || last.kind === "fg" ? 0.35 : 0.05 };
      a.carrier = -1;
    } else if (sport === "football" && m.field && (last.kind === "run" || last.kind === "pass")) {
      const to = { x: 0.04 + (m.field.yard / 100) * 0.92, y: 0.5 + wob(1, t, 2) * 0.2 };
      a.flight = { from: { ...a.ball }, to, t: 0, dur: 10, arc: last.kind === "pass" ? 0.25 : 0 };
      a.carrier = -1;
    }
  }
  // the players: in shape, shifted toward the end the team in possession attacks, drifting and chasing the ball
  const dir = m.poss === 0 ? 1 : -1;
  const shift = sport === "basketball" ? 0.32 : sport === "hockey" ? 0.22 : sport === "soccer" ? 0.16 : 0;
  const los = m.field ? 0.04 + (m.field.yard / 100) * 0.92 : 0.5;
  a.dots.forEach((d, i) => {
    let tx: number, ty: number;
    if (sport === "football") {
      // both lines set up at the line of scrimmage: the offence behind it, the defence across it
      const fdir = m.field?.dir ?? 1; // the way the offence is going
      tx = d.team === m.poss ? los - fdir * (0.012 + Math.abs(d.hx)) : los + fdir * (0.015 + Math.abs(d.hx) * 1.3);
      ty = d.hy + wob(i, t, 1) * 0.02;
    } else {
      tx = d.hx + dir * shift * (d.key ? 0.15 : 1) + wob(i, t, 1) * 0.025;
      ty = d.hy + (a.ball.y - 0.5) * (d.key ? 0.4 : 0.3) + wob(i + 3, t, 1) * 0.03;
      if (!d.key && live) { // the two nearest chase the ball a little
        const dx = a.ball.x - d.x, dy = a.ball.y - d.y;
        if (dx * dx + dy * dy < 0.02) { tx = lerp(tx, a.ball.x, 0.5); ty = lerp(ty, a.ball.y, 0.5); }
      }
    }
    if (!live) { tx = sport === "football" ? 0.5 + (d.team === 0 ? d.hx : -d.hx) * 4 : d.hx; ty = d.hy; }
    d.x = lerp(d.x, Math.min(0.99, Math.max(0.01, tx)), 0.12);
    d.y = lerp(d.y, Math.min(0.97, Math.max(0.03, ty)), 0.12);
  });
  // the ball
  if (a.flight) {
    const f = a.flight;
    f.t++;
    const k = Math.min(1, f.t / f.dur);
    a.ball = { x: lerp(f.from.x, f.to.x, k), y: lerp(f.from.y, f.to.y, k) - Math.sin(k * Math.PI) * f.arc };
    if (k >= 1) { a.flight = null; a.carrier = -1; }
  } else if (live) {
    // worked around by the team in possession: hand it on every so often
    const mates = a.dots.map((d, i) => ({ d, i })).filter((q) => q.d.team === m.poss && !q.d.key);
    if (a.carrier < 0 || a.dots[a.carrier]?.team !== m.poss || t % 26 === 0) {
      const pickI = mates.length ? mates[(Math.floor(t / 26) * 7 + m.score[0] * 3 + m.score[1]) % mates.length].i : -1;
      if (pickI >= 0 && a.carrier >= 0 && sport !== "football") a.flight = { from: { ...a.ball }, to: { x: a.dots[pickI].x, y: a.dots[pickI].y }, t: 0, dur: 5, arc: sport === "basketball" ? 0.06 : 0 };
      a.carrier = pickI;
    }
    if (!a.flight && a.carrier >= 0) {
      const c = a.dots[a.carrier];
      a.ball = sport === "football" ? { x: lerp(a.ball.x, los, 0.2), y: lerp(a.ball.y, 0.5, 0.2) } : { x: lerp(a.ball.x, c.x + dir * 0.012, 0.4), y: lerp(a.ball.y, c.y + 0.02, 0.4) };
    }
  } else {
    a.ball = { x: lerp(a.ball.x, 0.5, 0.2), y: lerp(a.ball.y, 0.5, 0.2) };
  }
  if (a.banner && t > a.banner.until) a.banner = null;
}

// ------------------------------------------------------------------ drawing

type C2D = Pick<CanvasRenderingContext2D, "fillRect" | "strokeRect" | "beginPath" | "moveTo" | "lineTo" | "arc" | "stroke" | "fill" | "fillText" | "measureText" | "save" | "restore" | "rect" | "clip"> & {
  fillStyle: string | CanvasGradient | CanvasPattern; strokeStyle: string | CanvasGradient | CanvasPattern; lineWidth: number; font: string;
  textAlign: CanvasTextAlign; textBaseline: CanvasTextBaseline; globalAlpha: number;
};

const TOP = 13, BOTTOM = 10;

function drawField(c: C2D, sport: Sport, x: number, y: number, w: number, h: number, s: SbScreen) {
  const line = "rgba(255,255,255,0.8)";
  c.lineWidth = 1;
  if (sport === "basketball") {
    for (let i = 0; i < 12; i++) { c.fillStyle = i % 2 ? "#c8904a" : "#d29a52"; c.fillRect(x + (i * w) / 12, y, w / 12 + 1, h); }
    c.strokeStyle = line; c.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    c.beginPath(); c.moveTo(x + w / 2, y); c.lineTo(x + w / 2, y + h); c.stroke();
    c.beginPath(); c.arc(x + w / 2, y + h / 2, h * 0.16, 0, Math.PI * 2); c.stroke();
    const home = teamById(s.match.home), away = teamById(s.match.away);
    for (const [side, team] of [[0, away], [1, home]] as const) {
      // the paint in the colours of the team defending that end
      const kx = side === 0 ? x : x + w - w * 0.17;
      c.fillStyle = team?.kit ?? "#8a3a2a"; c.globalAlpha = 0.55; c.fillRect(kx, y + h * 0.32, w * 0.17, h * 0.36); c.globalAlpha = 1;
      c.strokeRect(kx + 0.5, y + h * 0.32, w * 0.17, h * 0.36);
      c.beginPath(); c.arc(side === 0 ? x + w * 0.06 : x + w * 0.94, y + h / 2, h * 0.44, side === 0 ? -Math.PI / 2 : Math.PI / 2, side === 0 ? Math.PI / 2 : Math.PI * 1.5); c.stroke();
      c.fillStyle = "#ff7a3a"; c.fillRect(side === 0 ? x + w * 0.05 : x + w * 0.94, y + h / 2 - 2, 3, 3); // the rim
    }
  } else if (sport === "soccer") {
    for (let i = 0; i < 10; i++) { c.fillStyle = i % 2 ? "#2f8a3a" : "#348f40"; c.fillRect(x + (i * w) / 10, y, w / 10 + 1, h); }
    c.strokeStyle = line; c.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    c.beginPath(); c.moveTo(x + w / 2, y); c.lineTo(x + w / 2, y + h); c.stroke();
    c.beginPath(); c.arc(x + w / 2, y + h / 2, h * 0.17, 0, Math.PI * 2); c.stroke();
    c.strokeRect(x + 0.5, y + h * 0.25, w * 0.11, h * 0.5); c.strokeRect(x + w - w * 0.11 - 0.5, y + h * 0.25, w * 0.11, h * 0.5);
    c.fillStyle = "#fff6e0"; c.fillRect(x - 2, y + h * 0.4, 2, h * 0.2); c.fillRect(x + w, y + h * 0.4, 2, h * 0.2);
  } else if (sport === "football") {
    const ez = w * 0.04;
    for (let i = 0; i < 10; i++) { c.fillStyle = i % 2 ? "#2e7d34" : "#33873a"; c.fillRect(x + ez + (i * (w - 2 * ez)) / 10, y, (w - 2 * ez) / 10 + 1, h); }
    c.fillStyle = teamById(s.match.away)?.kit ?? "#555"; c.fillRect(x, y, ez, h); // each end zone in its defender's colour
    c.fillStyle = teamById(s.match.home)?.kit ?? "#555"; c.fillRect(x + w - ez, y, ez, h);
    c.strokeStyle = line;
    for (let i = 0; i <= 10; i++) { const lx = x + ez + (i * (w - 2 * ez)) / 10; c.beginPath(); c.moveTo(lx + 0.5, y); c.lineTo(lx + 0.5, y + h); c.stroke(); }
    const f = s.match.field;
    if (f && s.match.status === "live") {
      const los = x + ez + (f.yard / 100) * (w - 2 * ez);
      c.fillStyle = "#58a6ff"; c.fillRect(los, y, 1, h); // line of scrimmage
      const fd = x + ez + (Math.min(100, Math.max(0, f.yard + f.dir * f.togo)) / 100) * (w - 2 * ez);
      c.fillStyle = "#ffe040"; c.fillRect(fd, y, 1, h); // the line to gain
    }
  } else {
    c.fillStyle = "#eef4f8"; c.fillRect(x, y, w, h);
    c.fillStyle = "#dbe6ee"; c.fillRect(x, y + h * 0.5, w, h * 0.5);
    c.fillStyle = "#d9304a"; c.fillRect(x + w / 2 - 1, y, 2, h);
    c.fillStyle = "#3a6ad9"; c.fillRect(x + w * 0.33, y, 2, h); c.fillRect(x + w * 0.67 - 2, y, 2, h);
    c.strokeStyle = "#d9304a"; c.beginPath(); c.arc(x + w / 2, y + h / 2, h * 0.17, 0, Math.PI * 2); c.stroke();
    c.fillStyle = "#9fc8f0"; c.fillRect(x + w * 0.035, y + h * 0.42, 5, h * 0.16); c.fillRect(x + w * 0.965 - 5, y + h * 0.42, 5, h * 0.16); // creases
    c.fillStyle = "#d9304a"; c.fillRect(x + w * 0.035, y + h * 0.45, 2, h * 0.1); c.fillRect(x + w * 0.965 - 2, y + h * 0.45, 2, h * 0.1); // nets
    c.strokeStyle = "#7a8a9a"; c.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }
}

function ordinal(n: number) { return n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`; }

/** Draw a frame of the broadcast into a w x h canvas. */
export function drawBroadcast(c: C2D, s: SbScreen, a: BroadcastAnim, w: number, h: number) {
  const m = s.match, sport = s.channel, t = a.tick;
  const H = teamById(m.home), A = teamById(m.away);
  const fx = 3, fy = TOP + 1, fw = w - 6, fh = h - TOP - BOTTOM - 2;
  c.fillStyle = "#05030c"; c.fillRect(0, 0, w, h);
  drawField(c, sport, fx, fy, fw, fh, s);
  // players
  for (const d of a.dots) {
    const team = d.team === 0 ? H : A;
    const px = Math.round(fx + d.x * fw), py = Math.round(fy + d.y * fh);
    c.fillStyle = "rgba(0,0,0,0.3)"; c.fillRect(px - 2, py + 2, 5, 1);
    c.fillStyle = d.key ? "#f2c36b" : team?.kit ?? "#888"; c.fillRect(px - 2, py - 3, 4, 4);
    c.fillStyle = team?.trim ?? "#fff"; c.fillRect(px - 2, py - 3, 4, 1);
    c.fillStyle = "#e8b07d"; c.fillRect(px - 1, py - 5, 2, 2);
  }
  // ball / puck
  const bx = Math.round(fx + a.ball.x * fw), by = Math.round(fy + a.ball.y * fh);
  if (sport === "hockey") { c.fillStyle = "#05030c"; c.fillRect(bx - 1, by, 3, 2); }
  else if (sport === "basketball") { c.fillStyle = "#e8642a"; c.fillRect(bx - 1, by - 1, 3, 3); c.fillStyle = "#1f140d"; c.fillRect(bx, by - 1, 1, 3); }
  else if (sport === "football") { c.fillStyle = "#7a3a1a"; c.fillRect(bx - 2, by - 1, 4, 2); c.fillStyle = "#fff6e0"; c.fillRect(bx, by - 1, 1, 1); }
  else { c.fillStyle = "#ffffff"; c.fillRect(bx - 1, by - 1, 3, 3); c.fillStyle = "#1f140d"; c.fillRect(bx, by, 1, 1); }
  // the score bug
  c.fillStyle = "#05030c"; c.fillRect(0, 0, w, TOP);
  c.font = "bold 9px monospace"; c.textBaseline = "middle"; c.textAlign = "left";
  c.fillStyle = H?.kit ?? "#888"; c.fillRect(3, 3, 4, 7);
  c.fillStyle = "#fff6e0"; c.fillText(`${H?.short ?? "HOM"} ${m.score[0]}`, 9, 7);
  c.fillStyle = A?.kit ?? "#888"; c.fillRect(52, 3, 4, 7);
  c.fillStyle = "#fff6e0"; c.fillText(`${A?.short ?? "AWY"} ${m.score[1]}`, 58, 7);
  c.fillStyle = "#f2c36b"; c.fillText(m.clock, 104, 7);
  if (m.field && m.status === "live") { c.fillStyle = "#9fe8f0"; c.fillText(`${ordinal(m.field.down)}&${Math.min(m.field.togo, 99)}`, 160, 7); }
  if (m.pp !== null && m.status === "live") { c.fillStyle = "#ffe080"; c.fillText(`PP ${(m.pp === 0 ? H : A)?.short ?? ""}`, 160, 7); }
  c.textAlign = "right";
  if (m.status === "live") { if (t % 16 < 11) { c.fillStyle = "#ff3b3b"; c.fillRect(w - 27, 4, 4, 4); } c.fillStyle = "#fff6e0"; c.fillText("LIVE", w - 3, 7); }
  else { c.fillStyle = "#9a9aaa"; c.fillText(SPORT_LABEL[sport].toUpperCase(), w - 3, 7); }
  // the ticker
  c.fillStyle = "#120a22"; c.fillRect(0, h - BOTTOM, w, BOTTOM);
  c.fillStyle = "#f2c36b"; c.fillRect(0, h - BOTTOM, 2, BOTTOM);
  const next = teamById(s.next.home), nextAway = teamById(s.next.away);
  const items = m.status === "final"
    ? [`FINAL: ${H?.city} ${H?.name} ${m.score[0]}, ${A?.city} ${A?.name} ${m.score[1]}`, `NEXT UP: ${next?.city} ${next?.name} vs ${nextAway?.city} ${nextAway?.name} — bets open at the Sportsbook kiosk`]
    : m.ticker.length ? [...m.ticker].reverse().map((e) => e.text) : [`${H?.city} ${H?.name} vs ${A?.city} ${A?.name}`];
  const text = items.join("   •   ");
  c.font = "8px monospace"; c.textAlign = "left";
  const tw = c.measureText(text).width || text.length * 5;
  const off = (t * 1.6) % (tw + w);
  c.save(); c.beginPath(); c.rect(3, h - BOTTOM, w - 3, BOTTOM); c.clip();
  c.fillStyle = "#fff6e0"; c.fillText(text, w - off, h - BOTTOM / 2);
  c.restore();
  // headline banner
  const b = a.banner;
  if (b) {
    const team = b.team === 0 ? H : A;
    c.fillStyle = "rgba(5,3,12,0.8)"; c.fillRect(w / 2 - 66, fy + fh / 2 - 9, 132, 18);
    c.fillStyle = team?.kit ?? "#f2c36b"; c.fillRect(w / 2 - 66, fy + fh / 2 - 9, 3, 18); c.fillRect(w / 2 + 63, fy + fh / 2 - 9, 3, 18);
    c.font = "bold 11px monospace"; c.textAlign = "center";
    c.fillStyle = t % 6 < 3 ? "#ffe080" : "#fff6e0"; c.fillText(b.text, w / 2, fy + fh / 2);
  } else if (m.status === "final") {
    c.fillStyle = "rgba(5,3,12,0.78)"; c.fillRect(w / 2 - 70, fy + fh / 2 - 10, 140, 20);
    c.font = "bold 10px monospace"; c.textAlign = "center"; c.fillStyle = "#fff6e0";
    c.fillText(`${m.clock}  ${H?.short} ${m.score[0]} - ${m.score[1]} ${A?.short}`, w / 2, fy + fh / 2);
  }
}
