// How a companion pet follows its person around the whole cafe (pure logic, no Phaser, so it can be tested). The person leaves a trail
// of breadcrumbs as they walk, and the pet travels ALONG that trail, a short way behind the newest crumb. Because the pet only ever stands
// on a spot its person already walked, it can never cut a corner through furniture or a wall. It faces the way it moves, trots when it
// has ground to cover, idles with a breathing animation once it has caught up, and sits down when you stand still for a while.
export const FOLLOW_DIST = 42; // how far behind you it trots (along your trail, in world pixels)
const CRUMB = 3; // a new crumb every 3px of walking
const MAX_CRUMBS = 260;
const SIT_AFTER_MS = 3500;

type Crumb = { x: number; y: number; s: number }; // s = distance walked along the trail so far
export class Trail {
  pts: Crumb[] = [];
  reset(x: number, y: number) { this.pts = [{ x, y, s: 0 }]; }
  push(x: number, y: number) {
    const last = this.pts[this.pts.length - 1];
    if (!last) { this.pts.push({ x, y, s: 0 }); return; }
    const d = Math.hypot(x - last.x, y - last.y);
    if (d >= CRUMB) { this.pts.push({ x, y, s: last.s + d }); if (this.pts.length > MAX_CRUMBS) this.pts.shift(); }
  }
  /** How far along the trail the newest crumb is, and where the oldest one is. */
  get head() { return this.pts.length ? this.pts[this.pts.length - 1].s : 0; }
  get start() { return this.pts.length ? this.pts[0].s : 0; }
  /** The point at distance `s` along the trail (clamped to its ends). */
  at(s: number): { x: number; y: number } {
    const p = this.pts;
    if (p.length === 0) return { x: 0, y: 0 };
    if (s <= p[0].s) return { x: p[0].x, y: p[0].y };
    for (let i = p.length - 1; i > 0; i--) {
      if (s >= p[i - 1].s) { const a = p[i - 1], b = p[i], t = b.s === a.s ? 0 : Math.min(1, (s - a.s) / (b.s - a.s)); return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }
    }
    return { x: p[p.length - 1].x, y: p[p.length - 1].y };
  }
  /** The point `d` pixels back along the trail from the newest crumb (the oldest crumb if the trail is shorter than that). */
  back(d: number): { x: number; y: number } { return this.at(this.head - d); }
}

export type PetMode = "idle" | "walk" | "sit";
/** Which of the six sprite poses to show (see petArt.ts): 0/1 idle, 2/3 walk, 4/5 sit. */
export const poseOf = (mode: PetMode, now: number) => (mode === "walk" ? 2 + (Math.floor(now / 150) % 2) : mode === "sit" ? 4 + (Math.floor(now / 600) % 2) : Math.floor(now / 650) % 2) as 0 | 1 | 2 | 3 | 4 | 5;

export class PetBrain {
  x: number; y: number;
  face: 1 | -1 = 1;
  mode: PetMode = "idle";
  readonly trail = new Trail();
  private s = 0; // where the pet is along the trail
  private idleSince = 0;
  private free = false; // beside a seated person it walks straight over (the trail is not needed)
  constructor(x: number, y: number) { this.begin(x - FOLLOW_DIST * 0.6, y, x, y); this.x = x - FOLLOW_DIST * 0.6; this.y = y; }

  /** Start a fresh trail from where the pet stands to where its person is. */
  private begin(px: number, py: number, tx: number, ty: number) {
    this.trail.reset(px, py); this.trail.pts.push({ x: tx, y: ty, s: Math.max(CRUMB, Math.hypot(tx - px, ty - py)) });
    this.s = 0; this.x = px; this.y = py; this.free = false;
  }
  /** The person jumped (the elevator, a door): the pet arrives with them. */
  teleport(x: number, y: number) { this.begin(x - 24, y, x, y); this.mode = "idle"; }

  /** One frame. `now` in ms, `dt` in seconds, `seated` = the person is sitting down. Returns the pose to show. */
  update(tx: number, ty: number, now: number, dt: number, seated = false): 0 | 1 | 2 | 3 | 4 | 5 {
    if (Math.hypot(tx - this.x, ty - this.y) > 700) this.teleport(tx, ty);
    let moved = false;
    if (seated) { // settle beside the seat
      this.free = true;
      const gx = tx - 26, gy = ty + 3, dx = gx - this.x, dy = gy - this.y, dist = Math.hypot(dx, dy);
      if (dist > 3) { const step = Math.min(dist, Math.min(230, 55 + dist * 4.5) * dt); this.x += (dx / dist) * step; this.y += (dy / dist) * step; if (Math.abs(dx) > 1.5) this.face = dx > 0 ? 1 : -1; moved = true; }
    } else {
      if (this.free) this.begin(this.x, this.y, tx, ty); // got up: follow a trail from here to them again
      this.trail.push(tx, ty);
      this.s = Math.max(this.s, this.trail.start);
      const goal = Math.max(this.trail.start, this.trail.head - FOLLOW_DIST), dist = goal - this.s;
      if (dist > 0.5) {
        const before = { x: this.x, y: this.y };
        this.s += Math.min(dist, Math.min(230, 55 + dist * 4.5) * dt);
        const p = this.trail.at(this.s); this.x = p.x; this.y = p.y; moved = true;
        if (Math.abs(this.x - before.x) > 0.05) this.face = this.x > before.x ? 1 : -1;
      }
    }
    if (moved) { this.mode = "walk"; this.idleSince = now; }
    else {
      if (this.mode === "walk") { this.mode = "idle"; this.idleSince = now; }
      if (this.mode === "idle" && now - this.idleSince > SIT_AFTER_MS) this.mode = "sit";
      const toward = tx - this.x;
      if (Math.abs(toward) > 6) this.face = toward > 0 ? 1 : -1; // looks at its person
    }
    return poseOf(this.mode, now);
  }
}
