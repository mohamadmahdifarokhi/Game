/**
 * Property-based test for next-asset preloading (Task 13.6).
 *
 * Property 7: Next preview asset is preloaded. For any feed position that has a
 * successor, the successor's preview asset is requested for preload before the
 * player activates it. Targets the pure `nextPreviewAssetUrl` helper so the
 * "preload the next slide's asset" invariant is exercised without React or the
 * DOM.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { GamePreview } from '@tmg/shared-types';
import { nextPreviewAssetUrl } from './feed-navigation';

/** Build a feed of `n` distinct previews with distinct preview asset URLs. */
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

describe('Next preview asset is preloaded (Property 7)', () => {
  // Feature: telegram-mini-game-platform, Property 7: Next preview asset is preloaded
  it('returns the successor preview asset URL for any position that has a successor (Req 2.7)', () => {
    // Validates: Requirements 2.7
    fc.assert(
      fc.property(
        // length >= 2 guarantees at least one position has a successor.
        fc
          .integer({ min: 2, max: 50 })
          .chain((length) =>
            fc.record({
              length: fc.constant(length),
              // A position strictly before the last so a successor exists.
              position: fc.integer({ min: 0, max: length - 2 }),
            }),
          ),
        ({ length, position }) => {
          const items = previews(length);

          // The preload target is exactly the next slide's preview asset.
          expect(nextPreviewAssetUrl(items, position)).toBe(
            items[position + 1].previewAssetUrl,
          );
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 7: Next preview asset is preloaded
  it('returns null at the last preview (no successor to preload) (Req 2.7)', () => {
    // Validates: Requirements 2.7
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 50 }), (length) => {
        const items = previews(length);
        // At the last loaded preview there is no successor, so nothing to load.
        expect(nextPreviewAssetUrl(items, length - 1)).toBeNull();
      }),
      { numRuns: 100 },
    );
  });
});
