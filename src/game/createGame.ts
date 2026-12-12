import * as Phaser from "phaser";
import { CafeScene, type CafeCallbacks } from "./CafeScene";
import type { DrinkKind, Rating } from "@/lib/drinks";
import type { WorldStore } from "./worldState";
import type { NetClient } from "@/net/client";
import type { LiveStore } from "@/net/live";
import type { HomeStore } from "@/net/home";
import type { Floor } from "@/shared/floors";
import { perfStore, renderSize } from "@/lib/perf";

export type { CafeCallbacks, DrinkKind, Rating };

export type CafeHandle = {
  setCharacter: (pixels: string[]) => void;
  /** Pause/resume keyboard control (used while a React modal is open). */
  setInputEnabled: (enabled: boolean) => void;
  /** Freeze the world camera (position, zoom, bounds) while a full-screen game such as bowling is up; unfreezing refits it. */
  lockView: (locked: boolean) => void;
  /** Where a named world object is on screen (see CafeScene.guideTarget), for the spy guide. */
  guideTarget: (name: string) => { left: number; top: number; right: number; bottom: number } | null;
  /** Pan the camera to a named world object for the spy guide (null gives the camera back to you). */
  guideFocus: (name: string | null) => void;
  serveDrink: (kind: DrinkKind, rating: Rating) => void;
  talkToBarista: () => void;
  /** Show a speech bubble over an NPC (the trader card's reply). */
  npcSay: (npcId: string, text: string) => void;
  /** Ride the elevator to another floor (from the floor picker). */
  travel: (floor: Floor) => void;
  /** Stand up from the table you are sitting at (used by the blackjack / roulette windows). */
  standUp: () => void;
  /** An announcer line went out: arcade NPCs near the player react to it. */
  crowdReact: (mood: "jackpot" | "big" | "win" | "lose" | "neutral") => void;
  /** A picture of the game world as it is right now (the canvas only: none of the page's buttons or panels). Null if it can't be taken. */
  snapshot: () => Promise<HTMLCanvasElement | null>;
  destroy: () => void;
};

/** Boots the Phaser game inside `parent`. Only ever import this from client-side code. */
export function createCafeGame(
  parent: HTMLElement,
  opts: { username: string; pixels: string[]; callbacks: CafeCallbacks; world: WorldStore; net: NetClient | null; home: HomeStore | null; live: LiveStore | null; livePos: ((x: number, y: number, flip: boolean) => void) | null },
): CafeHandle {
  // The canvas is sized by us (not Phaser's RESIZE mode) so Graphics / Performance mode can render into fewer pixels and stretch them up:
  // the game's size is the parent's size times the render scale, and the zoom stretches it back, so clicks still land where they should.
  const first = renderSize(parent.clientWidth || 1024, parent.clientHeight || 768, perfStore.profile.renderScale);
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    backgroundColor: "#1f140d",
    pixelArt: true,
    roundPixels: true,
    audio: { noAudio: true }, // music is handled by src/lib/lofi.ts
    fps: { limit: perfStore.profile.fpsCap < 60 ? perfStore.profile.fpsCap : 0 },
    scale: { mode: Phaser.Scale.NONE, width: first.w, height: first.h, zoom: first.zoom },
    physics: { default: "arcade", arcade: { debug: false } },
    scene: [CafeScene],
    callbacks: {
      preBoot: (g) => {
        g.registry.set("username", opts.username);
        g.registry.set("pixels", opts.pixels);
        g.registry.set("callbacks", opts.callbacks);
        g.registry.set("world", opts.world);
        g.registry.set("net", opts.net);
        g.registry.set("live", opts.live);
        g.registry.set("home", opts.home);
        g.registry.set("livePos", opts.livePos);
      },
    },
  });

  let destroyed = false;
  const fit = () => {
    if (destroyed || !game.scale || !game.canvas) return;
    try {
      const pw = parent.clientWidth, ph = parent.clientHeight;
      if (pw < 2 || ph < 2) return;
      const sz = renderSize(pw, ph, perfStore.profile.renderScale);
      game.scale.setZoom(sz.zoom);
      game.scale.resize(sz.w, sz.h);
      game.canvas.style.width = `${pw}px`; // (always the parent's size: what you see doesn't change, only how many pixels are drawn)
      game.canvas.style.height = `${ph}px`;
    } catch { /* the game is shutting down */ }
  };
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(fit) : null;
  ro?.observe(parent);
  const offPerf = perfStore.subscribe(fit);
  game.events.once(Phaser.Core.Events.READY, fit);
  const scene = () => (destroyed ? null : (game.scene.getScene("Cafe") as CafeScene | null));

  if (process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_EXPOSE_GAME === "1") { // opt-in for automated visual checks of a production build
    (window as unknown as { __cafe?: Phaser.Game }).__cafe = game; // handy for debugging
  }

  return {
    snapshot: () => new Promise((resolve) => {
      try {
        const r = game.renderer as Phaser.Renderer.WebGL.WebGLRenderer | Phaser.Renderer.Canvas.CanvasRenderer;
        const timer = window.setTimeout(() => resolve(null), 1500);
        r.snapshot((img: Phaser.Display.Color | HTMLImageElement) => {
          window.clearTimeout(timer);
          const el = img as HTMLImageElement;
          const done = () => { const c = document.createElement("canvas"); c.width = el.naturalWidth || el.width; c.height = el.naturalHeight || el.height; if (!c.width || !c.height) return resolve(null); c.getContext("2d")!.drawImage(el, 0, 0); resolve(c); };
          if (el.complete && el.naturalWidth) done(); else { el.onload = done; el.onerror = () => resolve(null); }
        });
      } catch { resolve(null); }
    }),
    setCharacter: (pixels) => game.registry.set("pixels", pixels),
    setInputEnabled: (enabled) => scene()?.setInputEnabled(enabled),
    lockView: (locked) => scene()?.lockView(locked),
    guideTarget: (name) => scene()?.guideTarget(name) ?? null,
    guideFocus: (name) => scene()?.guideFocus(name),
    serveDrink: (kind, rating) => scene()?.serveDrink(kind, rating),
    talkToBarista: () => scene()?.talkToBarista(),
    npcSay: (id, text) => scene()?.npcSay(id, text),
    travel: (floor) => void scene()?.travel(floor),
    standUp: () => scene()?.standUpFromHud(),
    crowdReact: (mood) => scene()?.crowdReact(mood),
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      ro?.disconnect();
      offPerf();
      game.destroy(true);
    },
  };
}
