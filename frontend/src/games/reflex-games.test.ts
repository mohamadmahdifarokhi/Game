/**
 * Shared smoke tests for the reflex GameModule chunks (Task 14.1).
 *
 * Each game is verified to:
 *  - default-export a GameModule whose `meta.id` matches its catalog gameId,
 *  - be tagged with the `reflex` category and a sane scoreRange,
 *  - call `ctx.onReady()` exactly once on mount,
 *  - drive the frame loop deterministically off `ctx.rng` and eventually report
 *    `onGameOver({ score })`, with the reported score inside `meta.scoreRange`,
 *  - clean up its canvas on `destroy()`.
 *
 * requestAnimationFrame is stubbed with a controllable clock so the loops run
 * headlessly under jsdom without a real 2D canvas context.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameContext, GameModule, GameResult } from '@tmg/shared-types';

import tapRush from './tap-rush';
import colorMatch from './color-match';
import reactionTime from './reaction-time';
import balloonPop from './balloon-pop';
import dodgeStorm from './dodge-storm';

interface RafHarness {
  step: (ms: number) => void;
  restore: () => void;
}

/** Drive requestAnimationFrame with a virtual clock advancing in fixed steps. */
function installRaf(): RafHarness {
  let now = 0;
  let nextHandle = 1;
  let cbs = new Map<number, FrameRequestCallback>();

  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback): number => {
    const h = nextHandle++;
    cbs.set(h, cb);
    return h;
  });
  vi.stubGlobal('cancelAnimationFrame', (h: number): void => {
    cbs.delete(h);
  });

  return {
    step: (ms: number) => {
      now += ms;
      const pending = cbs;
      cbs = new Map();
      for (const cb of pending.values()) cb(now);
    },
    restore: () => vi.unstubAllGlobals(),
  };
}

/** Seeded mulberry32 RNG so tests are deterministic. */
function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Built {
  ctx: GameContext;
  container: HTMLElement;
  ready: { count: number };
  scores: number[];
  results: GameResult[];
}

function buildContext(): Built {
  const container = document.createElement('div');
  Object.defineProperty(container, 'clientWidth', { value: 360, configurable: true });
  Object.defineProperty(container, 'clientHeight', { value: 640, configurable: true });
  document.body.appendChild(container);

  const ready = { count: 0 };
  const scores: number[] = [];
  const results: GameResult[] = [];

  const ctx: GameContext = {
    container,
    assets: { load: async () => undefined },
    rng: seededRng(12345),
    onReady: () => {
      ready.count += 1;
    },
    onScore: (current: number) => {
      scores.push(current);
    },
    onGameOver: (result: GameResult) => {
      results.push(result);
    },
  };

  return { ctx, container, ready, scores, results };
}

const GAMES: Array<{ id: string; module: GameModule }> = [
  { id: 'tap-rush', module: tapRush },
  { id: 'color-match', module: colorMatch },
  { id: 'reaction-time', module: reactionTime },
  { id: 'balloon-pop', module: balloonPop },
  { id: 'dodge-storm', module: dodgeStorm },
];

describe('reflex games (Task 14.1)', () => {
  let raf: RafHarness;

  beforeEach(() => {
    raf = installRaf();
  });

  afterEach(() => {
    raf.restore();
    document.body.innerHTML = '';
  });

  for (const { id, module } of GAMES) {
    describe(id, () => {
      it('default-exports a reflex GameModule whose meta.id matches the catalog id', () => {
        expect(module.meta.id).toBe(id);
        expect(module.meta.category).toBe('reflex');
        expect(module.meta.scoreRange.min).toBeLessThan(module.meta.scoreRange.max);
        expect(typeof module.mount).toBe('function');
      });

      it('calls onReady once on mount and renders a canvas into the container', () => {
        const { ctx, container, ready } = buildContext();
        const instance = module.mount(ctx);

        expect(ready.count).toBe(1);
        expect(container.querySelector('canvas')).not.toBeNull();

        instance.destroy();
        expect(container.querySelector('canvas')).toBeNull();
      });

      it('reports a final score within meta.scoreRange when the session ends', () => {
        const { ctx, container, results } = buildContext();
        const instance = module.mount(ctx);
        const canvas = container.querySelector('canvas') as HTMLCanvasElement;

        const tap = (): void => {
          canvas.dispatchEvent(
            new MouseEvent('mousedown', { clientX: 180, clientY: 320, bubbles: true }),
          );
        };

        // Advance the virtual clock generously; periodically tap so games that
        // only end on player input (color-match, reaction-time) also resolve.
        for (let i = 0; i < 6000 && results.length === 0; i++) {
          raf.step(16);
          if (i % 3 === 0) tap();
        }

        expect(results.length).toBeGreaterThanOrEqual(1);
        const { score } = results[0];
        expect(score).toBeGreaterThanOrEqual(module.meta.scoreRange.min);
        expect(score).toBeLessThanOrEqual(module.meta.scoreRange.max);

        instance.destroy();
      });
    });
  }
});
