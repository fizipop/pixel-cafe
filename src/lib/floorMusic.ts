// Ambient loops for the floors and rooms that had no music (Party Games, Yes Frills & Beyond, Bean Street Exchange, My Room), and
// the loops that placed music items play (DJ booth, record player, soundbar). Procedural Web Audio like the other music classes:
// no audio files, a 16-step bar sequencer, one chord per bar. Pure helpers (TRACKS, trackStep, itemTrack) are testable.

export type TrackId = "party" | "store" | "exchange" | "boxing" | "room" | "dj" | "record" | "soundbar";
type Wave = OscillatorType;
export type Track = {
  bpm: number;
  /** One chord per bar, as MIDI notes (the bass plays the first note an octave down). */
  chords: number[][];
  pad: Wave; arp: Wave | null; arpPattern: number[]; // arpPattern: chord-tone index per 16th step, -1 = rest
  kick: number[]; hat: number[]; snare: number[]; // step indices (0-15) that hit
  bass: boolean; gain: number;
};

const m = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
export const midiHz = m;

export const TRACKS: Record<TrackId, Track> = {
  // Floor 4: a bouncy, friendly game-show loop.
  party: { bpm: 112, chords: [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65]], pad: "triangle", arp: "square", arpPattern: [0, -1, 2, -1, 1, -1, 3, -1, 0, -1, 2, -1, 3, 2, 1, -1], kick: [0, 8], hat: [4, 12], snare: [], bass: true, gain: 0.9 },
  // Floor 5: warm, easy supermarket-hours muzak.
  store: { bpm: 84, chords: [[62, 66, 69, 73], [59, 62, 66, 69], [55, 59, 62, 66], [57, 61, 64, 68]], pad: "sine", arp: "triangle", arpPattern: [0, -1, -1, 1, -1, -1, 2, -1, 3, -1, -1, 2, -1, -1, 1, -1], kick: [], hat: [2, 6, 10, 14], snare: [], bass: true, gain: 0.85 },
  // Floor 7: a steady, slightly tense trading-floor pulse.
  exchange: { bpm: 100, chords: [[57, 60, 64, 67], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 67]], pad: "sawtooth", arp: "sawtooth", arpPattern: [0, 0, 2, 0, 0, 2, 3, 0, 0, 0, 2, 0, 1, 2, 3, 2], kick: [0, 6, 10], hat: [2, 6, 10, 14], snare: [4, 12], bass: true, gain: 0.7 },
  // Floor 8: a driving, gritty fight-night groove with a heavy kick and snare.
  boxing: { bpm: 108, chords: [[57, 60, 64], [57, 60, 64], [55, 58, 62], [53, 57, 60]], pad: "sawtooth", arp: "square", arpPattern: [0, -1, 0, -1, 2, -1, 0, 0, 1, -1, 0, -1, 2, -1, 1, -1], kick: [0, 4, 8, 11], hat: [2, 6, 10, 14], snare: [4, 12], bass: true, gain: 0.75 },
  // My Room (when nothing is playing): slow, dreamy and quiet.
  room: { bpm: 70, chords: [[60, 64, 67, 71], [62, 65, 69, 72], [59, 62, 65, 69], [64, 67, 71, 74]], pad: "sine", arp: "sine", arpPattern: [0, -1, -1, -1, 2, -1, -1, -1, 1, -1, -1, 3, -1, -1, -1, -1], kick: [], hat: [], snare: [], bass: false, gain: 0.95 },
  // Music items. The DJ booth is four-on-the-floor house.
  dj: { bpm: 124, chords: [[57, 60, 64, 67], [53, 57, 60, 64], [60, 64, 67, 71], [55, 59, 62, 65]], pad: "sawtooth", arp: "square", arpPattern: [0, -1, 2, 0, -1, 2, 3, -1, 0, -1, 2, 0, 3, -1, 2, -1], kick: [0, 4, 8, 12], hat: [2, 6, 10, 14], snare: [4, 12], bass: true, gain: 0.8 },
  record: { bpm: 76, chords: [[60, 63, 67, 70], [65, 68, 72, 75], [58, 62, 65, 69], [67, 70, 74, 77]], pad: "triangle", arp: "triangle", arpPattern: [0, -1, 1, -1, 2, -1, 3, -1, 2, -1, 1, -1, 0, -1, -1, -1], kick: [0, 10], hat: [4, 12], snare: [], bass: true, gain: 0.95 },
  soundbar: { bpm: 96, chords: [[57, 60, 64, 69], [55, 59, 62, 67], [53, 57, 60, 65], [55, 59, 62, 67]], pad: "triangle", arp: "square", arpPattern: [0, -1, 1, 2, -1, 3, -1, 2, 0, -1, 1, 2, -1, 3, 2, -1], kick: [0, 3, 8, 11], hat: [2, 6, 10, 14], snare: [4, 12], bass: true, gain: 0.8 },
};

export const stepSecondsOf = (t: Track) => 60 / t.bpm / 4;

export type TrackStep = { bar: number; chord: number[]; arp: number | null; kick: boolean; hat: boolean; snare: boolean; bass: number | null; padStart: boolean };
/** What happens on 16th-note `step` of a track (pure). */
export function trackStep(t: Track, step: number): TrackStep {
  const bar = Math.floor(step / 16) % t.chords.length, i = step % 16, chord = t.chords[bar];
  const a = t.arpPattern[i];
  return {
    bar, chord, arp: t.arp && a >= 0 ? chord[a % chord.length] + 12 : null,
    kick: t.kick.includes(i), hat: t.hat.includes(i), snare: t.snare.includes(i),
    bass: t.bass && (i === 0 || i === 8 || (t.kick.includes(i) && i % 4 === 2)) ? chord[0] - 12 : null, padStart: i === 0,
  };
}

/** The music items, in the order they win when several are on at once. Each plays while its state is on (st > 0). */
export const MUSIC_ITEMS: { id: string; track: TrackId }[] = [{ id: "dj", track: "dj" }, { id: "recordplayer", track: "record" }, { id: "soundbar", track: "soundbar" }];
/** The track a room's placed music items should play right now (null = none is on). */
export function itemTrack(placed: readonly { id: string; st: number }[]): TrackId | null {
  for (const mi of MUSIC_ITEMS) if (placed.some((p) => p.id === mi.id && p.st > 0)) return mi.track;
  return null;
}
/** Which ambient track a floor gets when it has no music of its own (Floors 1-3 have theirs). */
export const floorTrack = (floor: number): TrackId | null => (floor === 4 ? "party" : floor === 5 ? "store" : floor === 7 ? "exchange" : floor === 8 ? "boxing" : floor === 6 ? "room" : null);

export class FloorMusic {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private timer: number | null = null;
  private nextTime = 0;
  private step = 0;
  private track: TrackId | null = null;
  private playing: TrackId | null = null;
  private volume = 0.5;
  private muted = false;

  /** Call inside a user gesture (browser autoplay rules), like the other audio classes. */
  start() {
    if (this.ctx) { this.ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC();
    const master = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass"; lp.frequency.value = 3600;
    const comp = ctx.createDynamicsCompressor();
    master.connect(lp); lp.connect(comp); comp.connect(ctx.destination);
    this.ctx = ctx; this.master = master;
    this.apply();
    if (this.track) this.run();
  }

  private level() { return this.muted || !this.track ? 0 : this.volume * this.volume * 0.5 * TRACKS[this.track].gain; }
  private apply() { if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.level(), this.ctx.currentTime, 0.12); }

  private tone(type: Wave, hz: number, t: number, dur: number, vol: number) {
    const ctx = this.ctx!, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = hz;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master!);
    o.start(t); o.stop(t + dur + 0.05);
  }
  private drum(kind: "kick" | "hat" | "snare", t: number) {
    const ctx = this.ctx!, g = ctx.createGain();
    g.connect(this.master!);
    if (kind === "kick") {
      const o = ctx.createOscillator(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
      g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      o.connect(g); o.start(t); o.stop(t + 0.22);
      return;
    }
    const len = kind === "hat" ? 0.04 : 0.14, buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * len), ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(), hp = ctx.createBiquadFilter();
    hp.type = "highpass"; hp.frequency.value = kind === "hat" ? 7000 : 1800;
    src.buffer = buf; src.connect(hp); hp.connect(g);
    g.gain.setValueAtTime(kind === "hat" ? 0.12 : 0.25, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.start(t);
  }

  private schedule(tr: Track, step: number, t: number) {
    const s = trackStep(tr, step), bar = stepSecondsOf(tr) * 16;
    if (s.padStart) for (const n of s.chord.slice(0, 3)) this.tone(tr.pad, midiHz(n), t, bar * 0.95, 0.05);
    if (s.bass !== null) this.tone("sine", midiHz(s.bass), t, stepSecondsOf(tr) * 3, 0.22);
    if (s.arp !== null && tr.arp) this.tone(tr.arp, midiHz(s.arp), t, stepSecondsOf(tr) * 1.6, 0.06);
    if (s.kick) this.drum("kick", t);
    if (s.hat) this.drum("hat", t);
    if (s.snare) this.drum("snare", t);
  }

  private run() {
    const ctx = this.ctx;
    if (!ctx || !this.track || this.timer !== null) return;
    this.playing = this.track;
    this.step = 0;
    this.nextTime = ctx.currentTime + 0.1;
    this.timer = window.setInterval(() => {
      if (ctx.state === "closed" || !this.playing) return;
      const tr = TRACKS[this.playing];
      if (this.nextTime < ctx.currentTime) this.nextTime = ctx.currentTime + 0.05; // recover after a stall
      while (this.nextTime < ctx.currentTime + 0.25) { this.schedule(tr, this.step++, this.nextTime); this.nextTime += stepSecondsOf(tr); }
    }, 30);
  }
  private halt() { if (this.timer !== null) { window.clearInterval(this.timer); this.timer = null; } this.playing = null; }

  /** Play a track (or null for silence). Changing track restarts the loop from the top. */
  setTrack(id: TrackId | null) {
    if (id === this.track) return;
    this.track = id;
    if (!this.ctx) return;
    this.halt();
    if (id) { this.ctx.resume().catch(() => {}); this.run(); }
    this.apply();
  }
  setVolume(v: number) { this.volume = Math.min(1, Math.max(0, v)); this.apply(); }
  setMuted(v: boolean) { this.muted = v; this.apply(); }
  get current() { return this.track; }
  stop() { this.halt(); this.ctx?.close().catch(() => {}); this.ctx = null; this.master = null; }
}
