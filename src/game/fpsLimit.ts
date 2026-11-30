import type * as Phaser from "phaser";

/** Change Phaser's frame-rate cap while the game runs (Phaser reads it only when the loop starts, so the loop's animation-frame hook is re-armed). 0 = no cap. */
export function setFpsLimit(game: Phaser.Game, fps: number) {
  const loop = game.loop as unknown as { fpsLimit: number; hasFpsLimit: boolean; _limitRate: number; running: boolean; raf: { stop: () => void; start: (cb: (t: number) => void, set: boolean, target: number) => void }; stepLimitFPS: (t: number) => void; step: (t: number) => void; forceSetTimeOut: boolean; _target: number };
  const want = fps > 0 && fps < 60 ? fps : 0;
  if (!loop || loop.fpsLimit === want) return;
  try {
    loop.fpsLimit = want; loop.hasFpsLimit = want > 0; loop._limitRate = want > 0 ? 1000 / want : 0;
    if (!loop.running) return; // it picks the new cap up when it wakes
    loop.raf.stop();
    loop.raf.start((want > 0 ? loop.stepLimitFPS : loop.step).bind(loop), loop.forceSetTimeOut, loop._target);
  } catch { /* a cap is only a nicety: never break the game over it */ }
}
