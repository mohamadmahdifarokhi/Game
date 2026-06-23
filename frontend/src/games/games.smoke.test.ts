/**
 * Smoke tests for the memory/word/rhythm launch games (Task 14.5).
 *
 * Each game is its own code-split chunk that default-exports a `GameModule`
 * (Req 5.5). These tests assert the uniform SDK contract every game must honor
 * so the engine can drive them identically (Req 3.1, 4.4, 5.1):
 *   - meta.id matches the catalog gameId and category is correct,
 *   - mount renders into the provided container and calls onReady once,
 *   - the game eventually ends via onGameOver with a score inside scoreRange,
 *   - the returned instance's pause/resume/destroy are safe to call.
 *
 * Games are loaded via dynamic import so the test also exercises the
 * default-export + code-split shape the engine relies on.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameContext, GameModule, GameResult } from '@tmg/shared-types';

interface GameCase {
  gameId: string;
  category: string;
  importer: () => Promise<{ default: GameModule }>;
}

const cases: GameCase[] = [
  { gameId: 'memory-flip', category: 'memory', importer: () => import('./memory-flip') },
  { gameId: 'simon-says', category: 'memory', importer: () => import('./simon-says') },
  { gameId: 'word-chain', category: 'word', importer: () => import('./word-chain') },
  { gameId: 'rhythm-tap', category: 'rhythm', importer: () => import('./rhythm-tap') },
];

/** Deterministic RNG stand-in for the engine's seeded rng. */
function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeContext(): {
  ctx: GameContext;
  container: HTMLElement;
  onReady: ReturnType<typeof vi.fn>;
  onScore: ReturnType<typeof vi.fn>;
  results: GameResult[];
} {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const onReady = vi.fn();
  const onScore = vi.fn();
  const results: GameResult[] = [];
  const ctx: GameContext = {
    container,
    assets: { load: async () => ({}) },
    rng: makeRng(12345),
    onReady,
    onScore,
    onGameOver: (result) => {
      results.push(result);
    },
  };
  return { ctx, container, onReady, onScore, results };
}

describe('memory/word/rhythm launch games', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  for (const testCase of cases) {
    describe(testCase.gameId, () => {
      it('default-exports a GameModule with matching meta', async () => {
        const mod = (await testCase.importer()).default;
        expect(mod.meta.id).toBe(testCase.gameId);
        expect(mod.meta.category).toBe(testCase.category);
        expect(typeof mod.mount).toBe('function');
        expect(mod.meta.higherIsBetter).toBe(true);
        expect(mod.meta.scoreRange.max).toBeGreaterThan(mod.meta.scoreRange.min);
      });

      it('mounts, signals ready, and renders into the container', async () => {
        const mod = (await testCase.importer()).default;
        const { ctx, container, onReady } = makeContext();

        const instance = mod.mount(ctx);

        expect(onReady).toHaveBeenCalledTimes(1);
        expect(container.childElementCount).toBeGreaterThan(0);

        // pause/resume must be safe no-ops mid-session.
        expect(() => {
          instance.pause();
          instance.resume();
        }).not.toThrow();

        instance.destroy();
        expect(container.childElementCount).toBe(0);
      });

      it('ends the session via onGameOver with an in-range score', async () => {
        const mod = (await testCase.importer()).default;
        const { ctx, container, results } = makeContext();

        const instance = mod.mount(ctx);

        // Drive the session: advance time (memory/word time out, rhythm notes
        // expire) and tap controls between steps (Simon ends on a wrong tap).
        for (let i = 0; i < 250 && results.length === 0; i += 1) {
          vi.advanceTimersByTime(600);
          container.querySelectorAll('button').forEach((button) => {
            (button as HTMLButtonElement).click();
          });
        }

        expect(results.length).toBeGreaterThanOrEqual(1);
        const { score } = results[0];
        expect(score).toBeGreaterThanOrEqual(mod.meta.scoreRange.min);
        expect(score).toBeLessThanOrEqual(mod.meta.scoreRange.max);
        expect(Number.isFinite(score)).toBe(true);

        instance.destroy();
      });
    });
  }
});
