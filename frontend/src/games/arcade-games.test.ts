/**
 * Smoke tests for the five arcade GameModules (flappy-dot, snake-classic,
 * brick-breaker, sky-jump, bubble-shoot).
 *
 * Each test verifies the uniform GameModule contract the Game Engine relies on
 * (design Game SDK / Req 5.1, 5.5, 3.1):
 *   - `meta.id` matches the catalog game id and category is 'arcade',
 *   - `mount` returns a GameInstance with pause/resume/destroy,
 *   - `ctx.onReady()` is invoked exactly once on mount,
 *   - the run eventually calls `ctx.onGameOver({ score })` with an in-range
 *     score, and every live `ctx.onScore` value stays within `meta.scoreRange`.
 *
 * The animation loop is driven through a mocked requestAnimationFrame so frames
 * advance deterministically with a fixed delta.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameContext, GameModule, GameResult } from '@tmg/shared-types';

import flappyDot from './flappy-dot';
import snakeClassic from './snake-classic';
import brickBreaker from './brick-breaker';
import skyJump from './sky-jump';
import bubbleShoot from './bubble-shoot';

// --- deterministic requestAnimationFrame harness ---------------------------

let pendingFrame: ((t: number) => void) | null = null;
let frameId = 0;

beforeEach(() => {
  pendingFrame = null;
  frameId = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void): number => {
    pendingFrame = cb;
    frameId += 1;
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (): void => {
    pendingFrame = null;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Advance the loop up to `maxFrames` frames (or until it stops). */
function runFrames(maxFrames: number, dtMs = 20): void {
  let t = 0;
  for (let i = 0; i < maxFrames; i += 1) {
    const cb = pendingFrame;
    if (!cb) break;
    pendingFrame = null;
    t += dtMs;
    cb(t);
  }
}

interface Harness {
  ctx: GameContext;
  container: HTMLElement;
  readyCount: number;
  scores: number[];
  result: GameResult | null;
}

/** Build a GameContext backed by a constant seeded RNG and a real container. */
function makeHarness(rngValue = 0): Harness {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const harness: Harness = {
    container,
    readyCount: 0,
    scores: [],
    result: null,
    // assigned below
    ctx: undefined as unknown as GameContext,
  };
  harness.ctx = {
    container,
    assets: { load: vi.fn(async () => undefined) },
    rng: () => rngValue,
    onReady: () => {
      harness.readyCount += 1;
    },
    onScore: (current: number) => {
      harness.scores.push(current);
    },
    onGameOver: (result: GameResult) => {
      harness.result = result;
    },
  };
  return harness;
}

function firePointer(target: EventTarget, type: string, clientX = 0, clientY = 0): void {
  target.dispatchEvent(new MouseEvent(type, { clientX, clientY, bubbles: true }));
}

type RunFrames = (frames: number) => void;

interface GameCase {
  module: GameModule;
  id: string;
  /**
   * Optional input to drive the game toward completion. Receives the harness
   * and a `run(frames)` helper so it can interleave input with frame advances.
   */
  drive?: (h: Harness, run: RunFrames) => void;
  frames: number;
}

const cases: GameCase[] = [
  // No input: the dot falls and hits the floor.
  { module: flappyDot, id: 'flappy-dot', frames: 400 },
  // No input: the snake runs straight into the wall.
  { module: snakeClassic, id: 'snake-classic', frames: 400 },
  // No input: the ball eventually drops past the fixed paddle.
  { module: brickBreaker, id: 'brick-breaker', frames: 8000 },
  {
    module: skyJump,
    id: 'sky-jump',
    frames: 1500,
    // Drift right off the starting platform, then release so the player falls
    // with no platform underneath (a guaranteed, deterministic game over).
    drive: (h, run) => {
      const canvas = h.container.querySelector('canvas');
      if (!canvas) return;
      firePointer(canvas, 'pointerdown', 9999, 0); // move right
      run(14);
      firePointer(canvas, 'pointerup', 9999, 0); // release
    },
  },
  {
    module: bubbleShoot,
    id: 'bubble-shoot',
    frames: 600,
    // Fire a single shot; with a constant RNG the grid is one color, so the
    // shot connects the whole group and clears the board.
    drive: (h) => {
      const canvas = h.container.querySelector('canvas');
      if (canvas) firePointer(canvas, 'pointerdown', 0, 0);
    },
  },
];

describe.each(cases)('arcade game $id', ({ module, id, drive, frames }) => {
  it('declares correct arcade meta', () => {
    expect(module.meta.id).toBe(id);
    expect(module.meta.category).toBe('arcade');
    expect(module.meta.higherIsBetter).toBe(true);
    expect(module.meta.scoreRange.max).toBeGreaterThan(module.meta.scoreRange.min);
  });

  it('mounts, signals ready, and exposes the instance lifecycle', () => {
    const h = makeHarness();
    const instance = module.mount(h.ctx);

    expect(h.readyCount).toBe(1);
    expect(typeof instance.pause).toBe('function');
    expect(typeof instance.resume).toBe('function');
    expect(typeof instance.destroy).toBe('function');
    // A canvas was mounted into the container.
    expect(h.container.querySelector('canvas')).not.toBeNull();

    instance.destroy();
    expect(h.container.querySelector('canvas')).toBeNull();
  });

  it('reaches game over with an in-range score', () => {
    const h = makeHarness();
    const instance = module.mount(h.ctx);
    drive?.(h, (n) => runFrames(n));
    runFrames(frames);

    expect(h.result).not.toBeNull();
    const score = (h.result as GameResult).score;
    expect(Number.isFinite(score)).toBe(true);
    expect(score).toBeGreaterThanOrEqual(module.meta.scoreRange.min);
    expect(score).toBeLessThanOrEqual(module.meta.scoreRange.max);

    // Every live score reported stays within declared bounds.
    for (const s of h.scores) {
      expect(s).toBeGreaterThanOrEqual(module.meta.scoreRange.min);
      expect(s).toBeLessThanOrEqual(module.meta.scoreRange.max);
    }

    instance.destroy();
  });

  it('pause halts loop scheduling and resume restarts it', () => {
    const h = makeHarness();
    const instance = module.mount(h.ctx);
    runFrames(3);
    instance.pause();
    // After pause the loop is no longer scheduling frames.
    expect(pendingFrame).toBeNull();
    instance.resume();
    expect(pendingFrame).not.toBeNull();
    instance.destroy();
  });
});
