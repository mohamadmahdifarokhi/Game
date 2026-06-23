/**
 * Unit tests for the pure feed navigation logic (Requirements 2.2, 2.3).
 *
 * These cover specific examples and boundary conditions for the bounded
 * advance/reverse math and the virtualized window. The universal round-trip
 * property is covered separately by the property test (task 13.2).
 */
import { describe, expect, it } from 'vitest';
import type { GamePreview } from '@tmg/shared-types';
import {
  clampPosition,
  createFeedState,
  feedReducer,
  isAtEnd,
  isAtStart,
  nextPosition,
  previousPosition,
  virtualWindow,
} from './feed-navigation';

function previews(n: number): GamePreview[] {
  return Array.from({ length: n }, (_, i) => ({
    gameId: `game-${i}`,
    name: `Game ${i}`,
    description: `Desc ${i}`,
    category: 'reflex',
    previewAssetUrl: `https://cdn.test/${i}.png`,
    personalBest: i % 2 === 0 ? i * 10 : null,
  }));
}

describe('clampPosition', () => {
  it('clamps below range to 0 and above range to length-1', () => {
    expect(clampPosition(-5, 4)).toBe(0);
    expect(clampPosition(10, 4)).toBe(3);
    expect(clampPosition(2, 4)).toBe(2);
  });

  it('returns 0 for an empty feed or non-finite input', () => {
    expect(clampPosition(3, 0)).toBe(0);
    expect(clampPosition(Number.NaN, 4)).toBe(0);
    expect(clampPosition(Number.POSITIVE_INFINITY, 4)).toBe(0);
  });
});

describe('nextPosition / previousPosition', () => {
  it('advances and reverses within bounds', () => {
    expect(nextPosition(0, 3)).toBe(1);
    expect(previousPosition(2, 3)).toBe(1);
  });

  it('is bounded at the last and first items (Req 2.2, 2.3)', () => {
    expect(nextPosition(2, 3)).toBe(2);
    expect(previousPosition(0, 3)).toBe(0);
  });
});

describe('isAtStart / isAtEnd', () => {
  it('detects boundaries', () => {
    expect(isAtStart(0, 3)).toBe(true);
    expect(isAtStart(1, 3)).toBe(false);
    expect(isAtEnd(2, 3)).toBe(true);
    expect(isAtEnd(1, 3)).toBe(false);
  });

  it('treats an empty feed as both start and end', () => {
    expect(isAtStart(0, 0)).toBe(true);
    expect(isAtEnd(0, 0)).toBe(true);
  });
});

describe('feedReducer', () => {
  it('advances and reverses bounded within [0, length-1]', () => {
    const initial = createFeedState(previews(3));
    const a1 = feedReducer(initial, { type: 'advance' });
    expect(a1.position).toBe(1);
    const a2 = feedReducer(a1, { type: 'advance' });
    expect(a2.position).toBe(2);
    const a3 = feedReducer(a2, { type: 'advance' });
    expect(a3.position).toBe(2); // bounded at the end

    const r1 = feedReducer(a3, { type: 'reverse' });
    expect(r1.position).toBe(1);
  });

  it('returns the same reference on a no-op transition', () => {
    const end = createFeedState(previews(2), { position: 1 });
    expect(feedReducer(end, { type: 'advance' })).toBe(end);
    const start = createFeedState(previews(2), { position: 0 });
    expect(feedReducer(start, { type: 'reverse' })).toBe(start);
  });

  it('goto clamps to the valid range', () => {
    const state = createFeedState(previews(3));
    expect(feedReducer(state, { type: 'goto', index: 99 }).position).toBe(2);
    expect(feedReducer(state, { type: 'goto', index: -3 }).position).toBe(0);
  });

  it('does not mutate items, cursor, or hasMore', () => {
    const state = createFeedState(previews(3), { cursor: 'c1', hasMore: true });
    const next = feedReducer(state, { type: 'advance' });
    expect(next.items).toBe(state.items);
    expect(next.cursor).toBe('c1');
    expect(next.hasMore).toBe(true);
  });
});

describe('virtualWindow', () => {
  it('renders current ± 1, clamped to range', () => {
    expect(virtualWindow(0, 5)).toEqual([0, 1]);
    expect(virtualWindow(2, 5)).toEqual([1, 2, 3]);
    expect(virtualWindow(4, 5)).toEqual([3, 4]);
  });

  it('returns an empty window for an empty feed', () => {
    expect(virtualWindow(0, 0)).toEqual([]);
  });
});
