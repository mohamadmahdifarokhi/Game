/**
 * Property-based test for end-of-feed pagination (Task 13.5).
 *
 * Property 6: Feed pagination on reaching the end. For any loaded feed with a
 * non-null nextCursor, when the active index reaches the last loaded preview,
 * the controller issues exactly one request for additional previews using that
 * cursor. Targets the pure `shouldRequestNextPage` trigger plus the
 * `requestPage` reducer guard so the "exactly once per cursor" invariant is
 * exercised without React or the DOM.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { GamePreview } from '@tmg/shared-types';
import {
  createFeedState,
  feedReducer,
  shouldRequestNextPage,
} from './feed-navigation';

/** Build a feed of `n` distinct previews (content is irrelevant to paging). */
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
 * Arbitrary: a loaded feed (length >= 1) that has a non-null cursor / more
 * pages, plus an arbitrary in-range active index. The cursor is a non-empty
 * string so it is genuinely non-null.
 */
const pagedFeed = fc
  .integer({ min: 1, max: 50 })
  .chain((length) =>
    fc.record({
      length: fc.constant(length),
      position: fc.integer({ min: 0, max: length - 1 }),
      cursor: fc.string({ minLength: 1, maxLength: 16 }),
    }),
  );

describe('Feed pagination on reaching the end (Property 6)', () => {
  // Feature: telegram-mini-game-platform, Property 6: Feed pagination on reaching the end
  it('issues exactly one next-page request when the active index reaches the last loaded preview (Req 2.6)', () => {
    // Validates: Requirements 2.6
    fc.assert(
      fc.property(pagedFeed, ({ length, position, cursor }) => {
        const items = previews(length);
        const atEnd = createFeedState(items, { cursor, position: length - 1 });

        // At the last loaded preview with a non-null cursor, the trigger fires.
        expect(shouldRequestNextPage(atEnd)).toBe(true);

        // The reducer turns that trigger into an in-flight request exactly once:
        // the first requestPage transitions to loadingMore...
        const requested = feedReducer(atEnd, { type: 'requestPage' });
        expect(requested.loadingMore).toBe(true);
        expect(requested.cursor).toBe(cursor);

        // ...and the guard now suppresses both the trigger and any second
        // concurrent request for the same cursor (exactly one request).
        expect(shouldRequestNextPage(requested)).toBe(false);
        const requestedAgain = feedReducer(requested, { type: 'requestPage' });
        expect(requestedAgain).toBe(requested);

        // Before reaching the end (interior index), the trigger does NOT fire,
        // so no request is issued until the last preview is reached.
        const interior = createFeedState(items, { cursor, position });
        if (position < length - 1) {
          expect(shouldRequestNextPage(interior)).toBe(false);
        }
      }),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 6: Feed pagination on reaching the end
  it('does not request a next page when the cursor is null even at the last preview (Req 2.6)', () => {
    // Validates: Requirements 2.6
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 50 }), (length) => {
        const items = previews(length);
        // No cursor => no further pages, so the end-of-feed trigger stays off.
        const exhausted = createFeedState(items, {
          cursor: null,
          position: length - 1,
        });

        expect(shouldRequestNextPage(exhausted)).toBe(false);
        // requestPage is a no-op (same reference) with no cursor.
        expect(feedReducer(exhausted, { type: 'requestPage' })).toBe(exhausted);
      }),
      { numRuns: 100 },
    );
  });
});
