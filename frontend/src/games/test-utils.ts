/**
 * Shared helpers for the per-game smoke tests.
 *
 * Builds a minimal `GameContext` backed by spies so a game can be mounted in a
 * jsdom environment and its SDK callbacks (onReady/onScore/onGameOver) asserted.
 */
import { vi } from 'vitest';
import type { GameContext } from '@tmg/shared-types';

/** Deterministic mulberry32 RNG so smoke tests are reproducible. */
export function seededRng(seed = 12345): () => number {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface HarnessContext {
  ctx: GameContext;
  container: HTMLElement;
  onReady: ReturnType<typeof vi.fn>;
  onScore: ReturnType<typeof vi.fn>;
  onGameOver: ReturnType<typeof vi.fn>;
}

export function makeContext(seed = 12345): HarnessContext {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const onReady = vi.fn();
  const onScore = vi.fn();
  const onGameOver = vi.fn();
  const ctx: GameContext = {
    container,
    assets: { load: async () => undefined },
    rng: seededRng(seed),
    onReady,
    onScore,
    onGameOver,
  };
  return { ctx, container, onReady, onScore, onGameOver };
}
