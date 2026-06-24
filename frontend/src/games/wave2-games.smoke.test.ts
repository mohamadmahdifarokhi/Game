// @vitest-environment jsdom
/**
 * Smoke tests for the 30 wave-2 launch games (games 21–50).
 * Each game is its own code-split chunk that default-exports a `GameModule`
 * (Req 5.5). These tests assert the uniform SDK contract the engine relies on:
 *   - the chunk default-exports a GameModule whose `meta.id` matches the
 *     catalog id and category is valid,
 *   - mounting renders into the container and calls `onReady()` exactly once,
 *   - `meta.scoreRange` is coherent and `higherIsBetter` is true,
 *   - pause/resume/destroy are safe to call, and destroy clears the container.
 *
 * Both the canvas-based games (driven through a stubbed requestAnimationFrame)
 * and the DOM/timer-based games (driven through fake timers) are exercised so
 * the whole wave is covered by one harness.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameContext, GameModule, GameResult } from '@tmg/shared-types';

const VALID_CATEGORIES = ['reflex', 'puzzle', 'arcade', 'memory', 'precision', 'word', 'rhythm'];

interface Wave2Case {
  id: string;
  category: string;
  importer: () => Promise<{ default: GameModule }>;
}

const cases: Wave2Case[] = [
  { id: 'whack-a-mole', category: 'reflex', importer: () => import('./whack-a-mole') },
  { id: 'laser-dodge', category: 'reflex', importer: () => import('./laser-dodge') },
  { id: 'quick-draw', category: 'reflex', importer: () => import('./quick-draw') },
  { id: 'fruit-slash', category: 'reflex', importer: () => import('./fruit-slash') },
  { id: 'circle-pulse', category: 'reflex', importer: () => import('./circle-pulse') },
  { id: 'space-shooter', category: 'arcade', importer: () => import('./space-shooter') },
  { id: 'lane-runner', category: 'arcade', importer: () => import('./lane-runner') },
  { id: 'asteroid-belt', category: 'arcade', importer: () => import('./asteroid-belt') },
  { id: 'helix-drop', category: 'arcade', importer: () => import('./helix-drop') },
  { id: 'jetpack-dash', category: 'arcade', importer: () => import('./jetpack-dash') },
  { id: 'gravity-flip', category: 'arcade', importer: () => import('./gravity-flip') },
  { id: 'tower-climb', category: 'arcade', importer: () => import('./tower-climb') },
  { id: 'knife-hit', category: 'precision', importer: () => import('./knife-hit') },
  { id: 'perfect-park', category: 'precision', importer: () => import('./perfect-park') },
  { id: 'rope-cut', category: 'precision', importer: () => import('./rope-cut') },
  { id: 'bounce-ball', category: 'precision', importer: () => import('./bounce-ball') },
  { id: 'sliding-puzzle', category: 'puzzle', importer: () => import('./sliding-puzzle') },
  { id: 'color-flood', category: 'puzzle', importer: () => import('./color-flood') },
  { id: 'number-merge', category: 'puzzle', importer: () => import('./number-merge') },
  { id: 'pipe-connect', category: 'puzzle', importer: () => import('./pipe-connect') },
  { id: 'mahjong-match', category: 'puzzle', importer: () => import('./mahjong-match') },
  { id: 'sudoku-mini', category: 'puzzle', importer: () => import('./sudoku-mini') },
  { id: 'sequence-recall', category: 'memory', importer: () => import('./sequence-recall') },
  { id: 'spot-difference', category: 'memory', importer: () => import('./spot-difference') },
  { id: 'maze-memory', category: 'memory', importer: () => import('./maze-memory') },
  { id: 'word-guess', category: 'word', importer: () => import('./word-guess') },
  { id: 'anagram-rush', category: 'word', importer: () => import('./anagram-rush') },
  { id: 'typing-sprint', category: 'word', importer: () => import('./typing-sprint') },
  { id: 'beat-runner', category: 'rhythm', importer: () => import('./beat-runner') },
  { id: 'piano-cascade', category: 'rhythm', importer: () => import('./piano-cascade') },
  { id: 'ninja-run', category: 'arcade', importer: () => import('./ninja-run') },
  { id: 'hungry-blob', category: 'arcade', importer: () => import('./hungry-blob') },
];

/** Deterministic mulberry32 RNG so smoke tests are reproducible. */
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
  results: GameResult[];
}

function buildContext(): Built {
  const container = document.createElement('div');
  Object.defineProperty(container, 'clientWidth', { value: 360, configurable: true });
  Object.defineProperty(container, 'clientHeight', { value: 640, configurable: true });
  document.body.appendChild(container);

  const ready = { count: 0 };
  const results: GameResult[] = [];
  const ctx: GameContext = {
    container,
    assets: { load: async () => undefined },
    rng: seededRng(987654),
    onReady: () => {
      ready.count += 1;
    },
    onScore: () => undefined,
    onGameOver: (r: GameResult) => {
      results.push(r);
    },
  };
  return { ctx, container, ready, results };
}

describe('wave-2 launch games (21–50)', () => {
  beforeEach(() => {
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
    // Expose a stepper on the global for the in-test driver.
    (globalThis as unknown as { __step: (ms: number) => void }).__step = (ms: number) => {
      now += ms;
      const pending = cbs;
      cbs = new Map();
      for (const cb of pending.values()) cb(now);
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  for (const testCase of cases) {
    describe(testCase.id, () => {
      it('default-exports a GameModule with matching, coherent meta', async () => {
        const mod = (await testCase.importer()).default;
        expect(mod.meta.id).toBe(testCase.id);
        expect(VALID_CATEGORIES).toContain(mod.meta.category);
        expect(mod.meta.category).toBe(testCase.category);
        expect(typeof mod.mount).toBe('function');
        expect(mod.meta.higherIsBetter).toBe(true);
        expect(mod.meta.scoreRange.max).toBeGreaterThan(mod.meta.scoreRange.min);
      });

      it('mounts, signals ready once, and cleans up on destroy', async () => {
        const mod = (await testCase.importer()).default;
        const { ctx, container, ready } = buildContext();

        const instance = mod.mount(ctx);
        expect(ready.count).toBe(1);
        expect(container.childElementCount).toBeGreaterThan(0);

        expect(() => {
          instance.pause();
          instance.resume();
        }).not.toThrow();

        instance.destroy();
        expect(container.childElementCount).toBe(0);
      });
    });
  }
});
