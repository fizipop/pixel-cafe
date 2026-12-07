// The lane canvas of the Bowling mini-game: the aim arrow with its spin curve, the ball rolling (curving, or sliding into the gutter),
// pins scattering, the pinsetter sweep and re-rack, the follow camera, and the big STRIKE / SPARE / SPLIT / GUTTER callouts.
// Everything is a pure function of time since the throw, so the server's one roll result replays identically every time.
import { PINS, SPIN_HOOK, type BowlResultMsg } from "../shared/bowling.ts";

export const CW = 280, CH = 460, MID = CW / 2, HALF = 92, FOUL = 424, HEAD_Y = 130, PIN_DY = 42;
export const pinXY = (p: { x: number; y: number }) => ({ x: MID + p.x * HALF, y: HEAD_Y - p.y * PIN_DY * 1.05 });

export const ROLL_MS = 1300, FALL_MS = 620, PAUSE_MS = 350, SWEEP_MS = 850, RACK_MS = 650, SETDOWN_MS = 300, CALL_MS = 1900;
export type Kind = "strike" | "spare" | "split" | "gutter" | "miss" | null;
export type Anim = { t0: number; res: BowlResultMsg; before: number; reset: boolean };

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const smooth = (p: number) => { const q = clamp(p, 0, 1); return q * q * (3 - 2 * q); };
/** A small stable pseudo-random number for pin `id` (so every replay scatters the same way). */
const hash = (id: number, salt: number) => { const x = Math.sin(id * 127.1 + salt * 311.7) * 43758.5453; return x - Math.floor(x); };

/** When each phase of a throw ends, in ms after the throw. */
export function timeline(a: Pick<Anim, "res" | "reset">) {
  const fallEnd = ROLL_MS + Math.max(0, ...a.res.roll.delays) + FALL_MS;
  const sweepStart = fallEnd + PAUSE_MS, sweepEnd = sweepStart + SWEEP_MS;
  return { fallEnd, sweepStart, sweepEnd, end: sweepEnd + (a.reset ? RACK_MS : SETDOWN_MS) };
}
export const kindOf = (r: BowlResultMsg): Kind => (r.strike ? "strike" : r.spare ? "spare" : r.roll.gutter ? "gutter" : r.split ? "split" : r.roll.count === 0 ? "miss" : null);

/** Lane x (pixels) of the ball at fraction `q` of the way down: it leaves your hand on the aim line (offset by the spin you put on it),
 *  runs straight at the aim point, and the spin hooks it over in the last stretch to where it really ends up. */
export function ballX(q: number, aim: number, spin: number, endX: number) {
  const start = MID + (aim * 0.5 - spin * 0.22) * HALF, aimed = MID + aim * HALF;
  return start + (aimed - start) * q + (endX - aimed) * q * q * q;
}
export const previewEnd = (aim: number, spin: number) => MID + (aim + spin * SPIN_HOOK) * HALF;

type Cam = { s: number; fx: number; fy: number; shake: number };
function camera(t: number, a: Anim | null, bx: number): Cam {
  if (!a) return { s: 1, fx: MID, fy: CH / 2, shake: 0 };
  const tl = timeline(a);
  const big = a.res.strike ? 1.75 : 1.6;
  if (t < ROLL_MS) { const q = smooth(t / ROLL_MS); return { s: 1 + (big - 1) * q * 0.9, fx: MID + (bx - MID) * 0.5, fy: FOUL - 90 - (FOUL - 90 - (HEAD_Y + 40)) * q, shake: 0 }; }
  const impact = clamp(1 - (t - ROLL_MS) / 500, 0, 1);
  if (t < tl.fallEnd + 200) return { s: 1 + (big - 1) * 0.9, fx: MID, fy: HEAD_Y + 10, shake: (a.res.strike ? 7 : 3.5) * impact };
  const back = smooth((t - tl.fallEnd - 200) / (SWEEP_MS * 0.8));
  return { s: 1 + (big - 1) * 0.9 * (1 - back), fx: MID, fy: HEAD_Y + 10 + (CH / 2 - HEAD_Y - 10) * back, shake: 0 };
}

function drawPin(c: CanvasRenderingContext2D, x: number, y: number, ang: number, alpha: number, lying: boolean, lift = 0) {
  if (alpha <= 0) return;
  c.save(); c.globalAlpha = alpha;
  if (lift) { c.fillStyle = "#00000040"; c.beginPath(); c.ellipse(x + 2, y + 5, 7, 3, 0, 0, 7); c.fill(); }
  c.translate(x, y - lift); c.rotate(ang);
  if (lying) { // a pin on its side: a capsule with a red neck stripe
    c.fillStyle = "#0a0716"; c.beginPath(); c.ellipse(0, 0, 12, 6.5, 0, 0, 7); c.fill();
    c.fillStyle = "#f6f6fa"; c.beginPath(); c.ellipse(0, 0, 10.5, 5, 0, 0, 7); c.fill();
    c.fillStyle = "#d9304a"; c.fillRect(5, -4.5, 2.5, 9); c.fillRect(7.5, -4.5, 1.5, 9);
  } else {
    c.fillStyle = "#0a0716"; c.beginPath(); c.arc(0, 0, 8.5, 0, 7); c.fill();
    c.fillStyle = "#f6f6fa"; c.beginPath(); c.arc(0, 0, 7, 0, 7); c.fill();
    c.fillStyle = "#d9304a"; c.fillRect(-6.5, -1.5, 13, 2.5); c.fillStyle = "#ffffffaa"; c.fillRect(-3, -5, 2.5, 2.5);
  }
  c.restore();
}

const COLORS: Record<Exclude<Kind, null>, { text: string; fill: string; glow: string }> = {
  strike: { text: "STRIKE!", fill: "#ffd23a", glow: "#ff8a00" },
  spare: { text: "SPARE!", fill: "#7cff9a", glow: "#1fa84a" },
  split: { text: "SPLIT!", fill: "#ff9a3a", glow: "#d9304a" },
  gutter: { text: "GUTTER!", fill: "#aab0c0", glow: "#4a4f66" },
  miss: { text: "MISS", fill: "#aab0c0", glow: "#4a4f66" },
};

/** Draw the whole lane. `now` and `a.t0` are performance.now() times; `mask` is the standing pins when no throw is playing. */
export function drawLane(c: CanvasRenderingContext2D, now: number, a: Anim | null, mask: number, aim: number, spin: number, aiming: boolean, callout: { kind: Kind; t0: number } | null) {
  c.clearRect(0, 0, CW, CH);
  const t = a ? now - a.t0 : 0;
  const tl = a ? timeline(a) : null;
  // where the ball is (the camera follows it)
  let bx = MID, by = FOUL, bs = 1, ballOn = false, inGutter = false;
  if (a && t < ROLL_MS + 500) {
    const q = clamp(t / ROLL_MS, 0, 1), gutter = a.res.roll.gutter, endX = MID + clamp(a.res.roll.x, -1.2, 1.2) * HALF;
    bx = ballX(q, a.res.aim, a.res.spin ?? 0, endX);
    const gx = MID + Math.sign(endX - MID) * (HALF + 7);
    if (gutter && Math.abs(bx - MID) > HALF - 4) { inGutter = true; bx = Math.abs(bx - MID) > HALF + 7 ? gx : bx + (gx - bx) * 0.5; }
    const e = 1 - (1 - q) * (1 - q) * 0.6, yEnd = gutter ? 40 : HEAD_Y + 8;
    by = FOUL - (FOUL - yEnd) * e + (t > ROLL_MS ? -(t - ROLL_MS) * 0.08 : 0);
    bs = 1 - 0.35 * q; ballOn = true;
  }
  const cam = camera(t, a, bx);
  const jx = cam.shake ? (Math.random() - 0.5) * cam.shake : 0, jy = cam.shake ? (Math.random() - 0.5) * cam.shake : 0;
  const hw = CW / 2 / cam.s, hh = CH / 2 / cam.s;
  const fx = clamp(cam.fx, hw, CW - hw), fy = clamp(cam.fy, hh, CH - hh);
  c.save();
  c.translate(CW / 2 + jx, CH / 2 + jy); c.scale(cam.s, cam.s); c.translate(-fx, -fy);

  // room, gutters, planks, arrows, foul line
  const g = c.createLinearGradient(0, 0, 0, CH); g.addColorStop(0, "#1a1236"); g.addColorStop(1, "#120d26"); c.fillStyle = g; c.fillRect(-CW, -CH, CW * 3, CH * 3);
  c.fillStyle = "#2a2a3a"; c.fillRect(MID - HALF - 14, 0, 14, CH); c.fillRect(MID + HALF, 0, 14, CH);
  c.fillStyle = "#15151f"; c.fillRect(MID - HALF - 9, 0, 4, CH); c.fillRect(MID + HALF + 5, 0, 4, CH);
  for (let x = 0; x < HALF * 2; x += 8) { c.fillStyle = ["#e6b46a", "#dcab60", "#d2a158", "#e0b066"][(x / 8) % 4]; c.fillRect(MID - HALF + x, 0, 8, CH); }
  c.fillStyle = "#ffffff18"; c.fillRect(MID - HALF, 0, 4, CH);
  c.fillStyle = "#3a2410"; c.fillRect(MID - HALF, HEAD_Y - 92, HALF * 2, 12); // the pin deck's back wall
  c.fillStyle = "#d9304a"; c.fillRect(MID - HALF, FOUL + 6, HALF * 2, 4);
  c.fillStyle = "#7a4a22"; for (let k = 0; k < 7; k++) { const ax = MID - 54 + k * 18, ay = 300 - Math.abs(k - 3) * 10; c.fillRect(ax - 1, ay, 3, 2); c.fillRect(ax, ay + 2, 1, 6); }

  // the aim arrow with the spin curve (only while you can still throw)
  if (!a && aiming) {
    c.save(); c.strokeStyle = "#58e1ff"; c.fillStyle = "#58e1ff"; c.lineWidth = 2.5; c.setLineDash([7, 5]);
    const end = previewEnd(aim, spin);
    c.beginPath();
    for (let i = 0; i <= 24; i++) { const q = i / 24, x = ballX(q, aim, spin, end), y = FOUL - (FOUL - (HEAD_Y + 14)) * q; if (i) c.lineTo(x, y); else c.moveTo(x, y); }
    c.stroke(); c.setLineDash([]);
    const x1 = ballX(1, aim, spin, end), x0 = ballX(0.9, aim, spin, end), y1 = HEAD_Y + 14, y0 = FOUL - (FOUL - y1) * 0.9, ang = Math.atan2(y1 - y0, x1 - x0);
    c.translate(x1, y1); c.rotate(ang); c.beginPath(); c.moveTo(9, 0); c.lineTo(-7, -7); c.lineTo(-7, 7); c.closePath(); c.fill(); // the arrowhead at the pins
    c.restore();
    c.fillStyle = "#58e1ff"; c.beginPath(); c.arc(ballX(0, aim, spin, end), FOUL - 2, 10, 0, 7); c.fill(); c.fillStyle = "#0a0716"; c.beginPath(); c.arc(ballX(0, aim, spin, end), FOUL - 2, 7.5, 0, 7); c.fill();
  }

  // the pins
  const sweepP = tl && t > tl.sweepStart ? clamp((t - tl.sweepStart) / SWEEP_MS, 0, 1) : 0;
  const barY = HEAD_Y + 34 - sweepP * 150; // the pinsetter's bar travels from the front of the deck to the back wall
  for (const p of PINS) {
    const { x, y } = pinXY(p), bit = 1 << p.id;
    if (!a) { if (mask & bit) drawPin(c, x, y, 0, 1, false); continue; }
    const k = a.res.roll.knocked.indexOf(p.id), wasUp = (a.before & bit) !== 0;
    if (!wasUp) { // already down before this ball: it is gone, but a fresh rack drops it back in
      if (a.reset && t > tl!.sweepEnd) { const q = smooth((t - tl!.sweepEnd) / RACK_MS); drawPin(c, x, y, 0, q, false, (1 - q) * 40); }
      continue;
    }
    if (k < 0) { // stays standing: lifted by the pinsetter during the sweep, then set down (or swapped for a fresh rack)
      let lift = 0, alpha = 1;
      if (t > tl!.sweepStart) { const up = smooth((t - tl!.sweepStart) / 200), dn = smooth((t - tl!.sweepEnd) / SETDOWN_MS); lift = 14 * up * (1 - dn); }
      if (a.reset && t > tl!.sweepEnd) { const q = smooth((t - tl!.sweepEnd) / RACK_MS); lift = (1 - q) * 40; alpha = 0.4 + 0.6 * q; }
      // wobble when the ball or a flying pin rattles past
      const hit = t > ROLL_MS && t < ROLL_MS + 600 ? Math.sin(t / 25 + p.id) * 0.12 * (1 - (t - ROLL_MS) / 600) : 0;
      drawPin(c, x, y, hit, alpha, false, lift);
      continue;
    }
    // knocked down: flies away from the ball's line, tumbles, skids to a stop, then gets swept off the deck
    const u = clamp((t - ROLL_MS - a.res.roll.delays[k]) / FALL_MS, 0, 1);
    if (u <= 0) { drawPin(c, x, y, 0, 1, false); continue; }
    const side = p.x + (hash(p.id, 1) - 0.5) * 0.7 - (bx - MID) / HALF * 0.35, dirX = side >= 0 ? 1 : -1;
    const ease = 1 - (1 - u) * (1 - u) * (1 - u), reach = 14 + hash(p.id, 2) * 30;
    const dx = dirX * ease * (reach * (0.6 + Math.abs(side))), dy = -ease * (10 + hash(p.id, 3) * 36);
    const ang = dirX * ease * (2.2 + hash(p.id, 4) * 3.2);
    let py = y + dy, alpha = 1;
    if (t > tl!.sweepStart && py > barY - 4) { /* not reached yet */ } else if (t > tl!.sweepStart) py = Math.min(py, barY - 4);
    if (py < HEAD_Y - 96) alpha = clamp(1 - (HEAD_Y - 96 - py) / 14, 0, 1);
    drawPin(c, x + dx, py, ang, alpha, u > 0.35);
    if (u < 0.5 && u > 0) { c.fillStyle = `rgba(255,255,255,${0.5 - u})`; c.fillRect(x + dx - 1, py - 1, 3, 3); } // a puff on impact
  }
  // the pinsetter bar
  if (tl && t > tl.sweepStart && t < tl.sweepEnd + 120) {
    c.fillStyle = "#6b7280"; c.fillRect(MID - HALF - 6, barY, HALF * 2 + 12, 6); c.fillStyle = "#cbd5e1"; c.fillRect(MID - HALF - 6, barY, HALF * 2 + 12, 2);
  }
  // the ball
  if (ballOn) {
    const gone = inGutter && by < 60;
    if (!gone) {
      const spinA = t / 55;
      c.fillStyle = "#00000050"; c.beginPath(); c.ellipse(bx + 3, by + 4, 9 * bs, 4 * bs, 0, 0, 7); c.fill();
      c.fillStyle = "#0a0716"; c.beginPath(); c.arc(bx, by, 11.5 * bs, 0, 7); c.fill();
      c.fillStyle = inGutter ? "#6a748f" : "#2f6fd9"; c.beginPath(); c.arc(bx, by, 10 * bs, 0, 7); c.fill();
      c.fillStyle = "#0a0716"; for (let i = 0; i < 3; i++) { const aa = spinA + i * 0.9; c.beginPath(); c.arc(bx + Math.cos(aa) * 4 * bs, by + Math.sin(aa) * 4 * bs, 1.6 * bs, 0, 7); c.fill(); } // finger holes turn with the roll
      c.fillStyle = "#8ac0ff"; c.beginPath(); c.arc(bx - 3.5 * bs, by - 3.5 * bs, 3.5 * bs, 0, 7); c.fill();
    }
  }
  c.restore();

  // the callout banner (screen space): pops in, holds, drops away. Strikes and spares throw confetti.
  if (callout?.kind) {
    const ct = now - callout.t0;
    if (ct > 0 && ct < CALL_MS) {
      const col = COLORS[callout.kind], pop = ct < 260 ? smooth(ct / 260) * 1.25 - 0.25 * smooth((ct - 160) / 100) : 1;
      const fade = ct > CALL_MS - 350 ? (CALL_MS - ct) / 350 : 1, fall = callout.kind === "gutter" || callout.kind === "miss" ? Math.max(0, ct - 700) * 0.05 : 0;
      if (callout.kind === "strike" && ct < 360) { c.fillStyle = `rgba(255,214,90,${0.5 * (1 - ct / 360)})`; c.fillRect(0, 0, CW, CH); }
      if (callout.kind === "strike" || callout.kind === "spare") {
        for (let i = 0; i < 34; i++) {
          const a0 = i * 2.399, sp = 60 + hash(i, 5) * 110, life = ct / 1000, x = CW / 2 + Math.cos(a0) * sp * life, y = CH * 0.32 + Math.sin(a0) * sp * life + 140 * life * life;
          c.fillStyle = ["#ffd23a", "#ff5fa8", "#58e1ff", "#7cff9a", "#ffffff"][i % 5]; c.globalAlpha = fade; c.fillRect(x, y, 5, 5);
        }
        c.globalAlpha = 1;
      }
      c.save(); c.globalAlpha = fade; c.translate(CW / 2, CH * 0.32 + fall); c.scale(pop, pop);
      if (callout.kind === "gutter") c.rotate(Math.sin(ct / 90) * 0.05);
      c.font = `bold ${callout.kind === "strike" ? 30 : 26}px "Press Start 2P", ui-monospace, monospace`; c.textAlign = "center"; c.textBaseline = "middle";
      c.lineWidth = 8; c.strokeStyle = "#0a0716"; c.strokeText(col.text, 0, 0);
      c.shadowColor = col.glow; c.shadowBlur = 18; c.fillStyle = col.fill; c.fillText(col.text, 0, 0);
      c.restore();
    }
  }
}
