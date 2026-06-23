/**
 * Smoke tests for the precision games (stack-tower, precision-ring, tile-tap).
 *
 * Each verifies the GameModule contract the engine relies on:
 *   - the chunk default-exports a GameModule with the expected `meta.id`,
 *   - `mount` returns a GameInstance and invokes `ctx.onReady()`,
 *   - playing through to a loss invokes `ctx.onGameOver({ score })`,
 *   - `destroy()` tears the game down without leaking DOM.
 *
 * These are intentionally lightweight: they drive the public contract only and
 * run headlessly (jsdom provides no real 2D canvas context, which the games
 * tolerate by guarding every draw call).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameContext, GameResult } from '@tmg/shared-types';

import stackTower from './stack-tower';
import precisionRing from './precision-ring';
import tileTap from './tile-tap';

/** Build a GameContext backed by a real (jsdom) container and a fixed rng. */
function makeHarness(rngValues: number[] = [0]) {
  const container = document.createElement('div');
  document.body.appendChild(container);

  let i = 0;
  const rng = (): number => {
    const v = rngValues[i % rngValues.length];
    i += 1;
    return v;
  };

  const onReady = vi.fn();
  const onScore = vi.fn();
  const results: GameResult[] = [];
  const onGameOver = vi.fn((r: GameResult) => {
    results.push(r);
  });

  const ctx: GameContext = {
    container,
    assets: { load: async () => undefined },
    rng,
    onReady,
    onScore,
    onGameOver,
  };

  return { ctx, container, onReady, onScore, onGameOver, results };
}

/** Dispatch a pointer-like event at canvas coordinates. */
function tap(target: EventTarget, clientX = 0, clientY = 0): void {
  const event = new MouseEvent('pointerdown', {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
  });
  target.dispatchEvent(event);
}

const created: Array<{ destroy(): void }> = [];

afterEach(() => {
  while (created.length > 0) {
    created.pop()?.destroy();
  }
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('stack-tower', () => {
  it('exposes precision meta with the correct id', () => {
    expect(stackTower.meta.id).toBe('stack-tower');
    expect(stackTower.meta.category).toBe('precision');
    expect(stackTower.meta.higherIsBetter).toBe(true);
    expect(stackTower.meta.scoreRange.max).toBeGreaterThan(stackTower.meta.scoreRange.min);
  });

  it('mounts, signals ready, scores, and ends on a missed drop', () => {
    const h = makeHarness([0.9]); // rng>=0.5 keeps direction stable
    const instance = stackTower.mount(h.ctx);
    created.push(instance);

    expect(h.onReady).toHaveBeenCalledTimes(1);
    expect(h.container.querySelector('canvas')).not.toBeNull();

    const canvas = h.container.querySelector('canvas') as HTMLCanvasElement;
    // First drop overlaps and scores; the second drop (block re-entered at the
    // far edge) has zero overlap and ends the run.
    tap(canvas);
    tap(canvas);

    expect(h.onScore).toHaveBeenCalled();
    expect(h.onGameOver).toHaveBeenCalledTimes(1);
    expect(h.results[0].score).toBeGreaterThanOrEqual(1);
  });
});

describe('precision-ring', () => {
  it('exposes precision meta with the correct id', () => {
    expect(precisionRing.meta.id).toBe('precision-ring');
    expect(precisionRing.meta.category).toBe('precision');
  });

  it('mounts, signals ready, and ends when tapping off the gate', () => {
    const h = makeHarness([0]); // gate at angle 0, marker spawns opposite
    const instance = precisionRing.mount(h.ctx);
    created.push(instance);

    expect(h.onReady).toHaveBeenCalledTimes(1);
    const canvas = h.container.querySelector('canvas') as HTMLCanvasElement;

    // Marker starts opposite the gate, so an immediate tap is a miss.
    tap(canvas);

    expect(h.onGameOver).toHaveBeenCalledTimes(1);
    expect(h.results[0].score).toBe(0);
  });
});

describe('tile-tap', () => {
  it('exposes precision meta with the correct id', () => {
    expect(tileTap.meta.id).toBe('tile-tap');
    expect(tileTap.meta.category).toBe('precision');
  });

  it('mounts, signals ready, and ends when tapping a white tile', () => {
    const h = makeHarness([0]); // black tile always in column 0
    const instance = tileTap.mount(h.ctx);
    created.push(instance);

    expect(h.onReady).toHaveBeenCalledTimes(1);
    const canvas = h.container.querySelector('canvas') as HTMLCanvasElement;

    // Active (bottom) row spans y in [360, 480); tap a white column (col 3).
    tap(canvas, 250, 400);

    expect(h.onGameOver).toHaveBeenCalledTimes(1);
    expect(h.results[0].score).toBe(0);
  });

  it('destroy clears the container', () => {
    const h = makeHarness([0]);
    const instance = tileTap.mount(h.ctx);
    instance.destroy();
    expect(h.container.childElementCount).toBe(0);
  });
});
