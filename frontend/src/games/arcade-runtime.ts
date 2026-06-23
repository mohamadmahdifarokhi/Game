/**
 * Shared runtime helpers for the arcade mini-games (flappy-dot, snake-classic,
 * brick-breaker, sky-jump, bubble-shoot).
 *
 * These helpers keep each `GameModule` tiny and uniform (Req 5.1, 5.5): a game
 * supplies its per-frame `update(dt)` and `render()` logic and the helper owns
 * the canvas creation, the requestAnimationFrame loop, and the
 * pause/resume/destroy lifecycle the Game Engine drives (Req 3.1).
 *
 * The loop is scheduled through the global `requestAnimationFrame`, so it runs
 * in the browser and is fully drivable in tests via a fake scheduler. Rendering
 * is tolerant of a missing 2D context (e.g. jsdom), so game logic still
 * advances and reports its result even when drawing is unavailable.
 */

/** A canvas plus its (possibly unavailable) 2D drawing context. */
export interface CanvasHandles {
  canvas: HTMLCanvasElement;
  /** null when the environment cannot provide a 2D context (e.g. jsdom). */
  g: CanvasRenderingContext2D | null;
  width: number;
  height: number;
}

/**
 * Create a canvas sized to `width`x`height`, append it to `container`, and
 * resolve its 2D context defensively (returns null instead of throwing when
 * the context is unavailable).
 */
export function createCanvas(
  container: HTMLElement,
  width: number,
  height: number,
): CanvasHandles {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'none';
  container.appendChild(canvas);

  let g: CanvasRenderingContext2D | null = null;
  try {
    g = canvas.getContext('2d') ?? null;
  } catch {
    g = null;
  }

  return { canvas, g, width, height };
}

/** Controls the running state of an animation loop. */
export interface LoopController {
  readonly running: boolean;
  pause(): void;
  resume(): void;
  stop(): void;
}

/** The largest frame delta (ms) passed to `step`, to keep physics stable. */
const MAX_FRAME_MS = 64;

/**
 * Start a requestAnimationFrame loop that calls `step(dtMs)` then `render()`
 * each frame. The returned controller suspends, resumes, or permanently stops
 * the loop. A stopped or paused loop performs no further scheduling.
 */
export function startLoop(opts: {
  step: (dtMs: number) => void;
  render: () => void;
}): LoopController {
  let handle: number | null = null;
  let last: number | null = null;
  let running = true;

  const frame = (timestamp: number): void => {
    if (!running) {
      return;
    }
    const dt = last === null ? 16 : Math.min(MAX_FRAME_MS, Math.max(0, timestamp - last));
    last = timestamp;
    opts.step(dt);
    opts.render();
    if (running) {
      handle = requestAnimationFrame(frame);
    }
  };

  handle = requestAnimationFrame(frame);

  return {
    get running(): boolean {
      return running;
    },
    pause(): void {
      if (running) {
        running = false;
        if (handle !== null) {
          cancelAnimationFrame(handle);
          handle = null;
        }
      }
    },
    resume(): void {
      if (!running) {
        running = true;
        last = null;
        handle = requestAnimationFrame(frame);
      }
    },
    stop(): void {
      running = false;
      if (handle !== null) {
        cancelAnimationFrame(handle);
        handle = null;
      }
    },
  };
}

/** Clamp `value` into the inclusive range [min, max]. */
export function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}
