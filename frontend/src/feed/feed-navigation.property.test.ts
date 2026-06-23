/**
 * Property-based test for feed navigation round-trip (Task 13.2).
 *
 * Property 4: Feed navigation round-trip. For any feed list and current index
 * that is not at a boundary, advancing to the next preview and then reversing
 * returns to the original index, and advancing/reversing always stays within
 * [0, length-1]. Targets the pure navigation functions/reducer in
 * feed-navigation.ts so the invariant is exercised without React or the DOM.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { GamePreview } from '@tmg/shared-types';
import {
  createFeedState,
  feedReducer,
  nextPosition,
  previousPosition,
} from './feed-navigation';

/** Build a feed of `n` distinct previews (content is irrelevant to navigation). */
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

/**
 * Arbitrary: a feed length (>= 1) plus an interior position, i.e. a position
 * that is neither the first nor the last slide, so a forward-then-back move is
 * a genuine round-trip rather than a clamped no-op. Requires length >= 3 to
 * have at least one interior index.
 */
const interiorFeed = fc
  .integer({ min: 3, max: 50 })
  .chain((length) =>
    fc.record({
      length: fc.constant(length),
      // Interior index: strictly between the boundaries [1, length - 2].
      position: fc.integer({ min: 1, max: length - 2 }),
    }),
  );

/** Arbitrary: any feed length (>= 1) and any in-range position. */
const anyFeed = fc
  .integer({ min: 1, max: 50 })
  .chain((length) =>
    fc.record({
      length: fc.constant(length),
      position: fc.integer({ min: 0, max: length - 1 }),
    }),
  );

describe('Feed navigation round-trip (Property 4)', () => {
  // Feature: telegram-mini-game-platform, Property 4: Feed navigation round-trip
  it('advance then reverse returns to the original interior index (Req 2.2, 2.3)', () => {
    // Validates: Requirements 2.2, 2.3
    fc.assert(
      fc.property(interiorFeed, ({ length, position }) => {
        const start = createFeedState(previews(length), { position });

        // Advance to the next preview, then reverse back.
        const advanced = feedReducer(start, { type: 'advance' });
        const returned = feedReducer(advanced, { type: 'reverse' });

        // From an interior index the advance actually moved forward...
        expect(advanced.position).toBe(position + 1);
        // ...and reversing returns to exactly where we started.
        expect(returned.position).toBe(position);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 4: Feed navigation round-trip
  it('advancing and reversing always stay within [0, length-1] (Req 2.2, 2.3)', () => {
    // Validates: Requirements 2.2, 2.3
    fc.assert(
      fc.property(
        anyFeed,
        // A random sequence of forward/back moves from an arbitrary position.
        fc.array(fc.boolean(), { minLength: 1, maxLength: 60 }),
        ({ length, position }, moves) => {
          const items = previews(length);
          let state = createFeedState(items, { position });

          for (const advance of moves) {
            state = feedReducer(state, {
              type: advance ? 'advance' : 'reverse',
            });
            // The active index never escapes the loaded range.
            expect(state.position).toBeGreaterThanOrEqual(0);
            expect(state.position).toBeLessThanOrEqual(length - 1);
          }

          // The pure helpers honour the same bound directly.
          expect(nextPosition(state.position, length)).toBeLessThanOrEqual(
            length - 1,
          );
          expect(
            previousPosition(state.position, length),
          ).toBeGreaterThanOrEqual(0);
        },
      ),
      { numRuns: 100 },
    );
  });
});
