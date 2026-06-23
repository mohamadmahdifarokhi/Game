/**
 * Property-based test for feed-position restoration (Task 13.7).
 *
 * Property 8: Feed position is restored after play. For any feed index,
 * entering a game from that position and then returning to the feed restores
 * the same index. Targets the pure `captureFeedPosition` / `restoreFeedPosition`
 * helpers so the capture-then-restore round-trip (clamped to range) is
 * exercised without React or the DOM.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { GamePreview } from '@tmg/shared-types';
import {
  captureFeedPosition,
  createFeedState,
  restoreFeedPosition,
} from './feed-navigation';

/** Build a feed of `n` distinct previews (content is irrelevant to restore). */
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

describe('Feed position is restored after play (Property 8)', () => {
  // Feature: telegram-mini-game-platform, Property 8: Feed position is restored after play
  it('capturing then restoring returns the same feed index for an unchanged feed (Req 3.5)', () => {
    // Validates: Requirements 3.5
    fc.assert(
      fc.property(
        fc
          .integer({ min: 1, max: 50 })
          .chain((length) =>
            fc.record({
              length: fc.constant(length),
              position: fc.integer({ min: 0, max: length - 1 }),
            }),
          ),
        ({ length, position }) => {
          const items = previews(length);
          const state = createFeedState(items, { position });

          // Enter a game: capture the current index. Return to the feed:
          // restore it against the (unchanged) feed length.
          const captured = captureFeedPosition(state);
          const restored = restoreFeedPosition(captured, items.length);

          // The player lands on exactly the index they left from.
          expect(restored).toBe(position);
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 8: Feed position is restored after play
  it('restoring clamps a captured index into the current feed range (Req 3.5)', () => {
    // Validates: Requirements 3.5
    fc.assert(
      fc.property(
        // An arbitrary (possibly out-of-range / negative) captured index and a
        // feed length the player returns to.
        fc.integer({ min: -20, max: 80 }),
        fc.integer({ min: 1, max: 50 }),
        (captured, length) => {
          const restored = restoreFeedPosition(captured, length);

          // The restored position is always a valid index in [0, length - 1].
          expect(restored).toBeGreaterThanOrEqual(0);
          expect(restored).toBeLessThanOrEqual(length - 1);

          // An in-range captured index is restored exactly.
          if (captured >= 0 && captured <= length - 1) {
            expect(restored).toBe(captured);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
