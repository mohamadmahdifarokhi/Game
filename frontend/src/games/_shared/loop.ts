/**
 * Tiny requestAnimationFrame-driven game loop shared by the reflex games.
 *
 * The loop reports the RAF timestamp (`now`) and the delta since the previous
 * frame (`dtMs`) to the supplied frame callback. Games accumulate their own
 * elapsed time from `dtMs` so that pausing/resuming never produces a time jump
 * (the first frame after a (re)start reports `dtMs === 0`).
 *
 * Keeping all timing on the RAF timestamp means a game is fully deterministic
 * and testable by driving `requestAnimationFrame` with a controlled clock.
 */
export type FrameFn = (now: number, dtMs: number) => void;

export interface Loop {
  start(): void;
  stop(): void;
  readonly running: boolean;
}

export function createLoop(frame: FrameFn): Loop {
  let handle = 0;
  let running = false;
  let last = 0;
  let primed = false;

  const tick = (t: number): void => {
    if (!running) return;
    const dt = primed ? Math.max(0, t - last) : 0;
    primed = true;
    last = t;
    frame(t, dt);
    if (running) handle = requestAnimationFrame(tick);
  };

  return {
    start(): void {
      if (running) return;
      running = true;
      primed = false;
      handle = requestAnimationFrame(tick);
    },
    stop(): void {
      running = false;
      if (handle) cancelAnimationFrame(handle);
      handle = 0;
    },
    get running(): boolean {
      return running;
    },
  };
}
