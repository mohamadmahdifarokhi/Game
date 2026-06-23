/**
 * Property-based test for cache-aware asset reuse (Task 12.4).
 *
 * Property 9: Cached assets are reused. For any sequence of game-asset
 * requests, a request for an asset already loaded in the current session
 * resolves from cache and triggers no additional network fetch — so the total
 * number of network fetches equals the number of DISTINCT URLs requested.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { SessionAssetLoader, type FetchLike } from './asset-loader';

/** A fake fetch that records every URL it is actually called with. */
function makeCountingFetch(): { fetchImpl: FetchLike; calls: string[] } {
  const calls: string[] = [];
  const fetchImpl: FetchLike = (url: string) => {
    calls.push(url);
    return Promise.resolve({
      ok: true,
      status: 200,
      blob: () => Promise.resolve(`blob:${url}`),
    });
  };
  return { fetchImpl, calls };
}

describe('SessionAssetLoader cached-asset reuse (Property 9)', () => {
  // Feature: telegram-mini-game-platform, Property 9: Cached assets are reused
  it('performs exactly one network fetch per distinct URL across any request sequence', async () => {
    // Validates: Requirements 4.4
    await fc.assert(
      fc.asyncProperty(
        // An arbitrary sequence of URL requests drawn from a small pool so
        // repeats (cache hits) occur frequently across the sequence.
        fc.array(
          fc.constantFrom('/a.png', '/b.png', '/c.png', '/d.png', '/e.png'),
          { minLength: 1, maxLength: 40 },
        ),
        async (requests) => {
          const { fetchImpl, calls } = makeCountingFetch();
          const loader = new SessionAssetLoader({ fetchImpl });

          // Requests resolve from cache once an asset is loaded; serialize them
          // so an earlier load is fully cached before a later identical request.
          const results: unknown[] = [];
          for (const url of requests) {
            // eslint-disable-next-line no-await-in-loop
            results.push(await loader.load(url));
          }

          const distinctUrls = new Set(requests);

          // No additional network fetch for already-loaded assets: the number
          // of network fetches equals the number of distinct URLs.
          expect(calls.length).toBe(distinctUrls.size);
          expect(loader.networkFetchCount).toBe(distinctUrls.size);

          // Every distinct URL was fetched exactly once.
          for (const url of distinctUrls) {
            expect(calls.filter((c) => c === url)).toHaveLength(1);
            expect(loader.has(url)).toBe(true);
          }

          // Each request resolved to that URL's asset (cache hits return the
          // same value as the original fetch).
          requests.forEach((url, i) => {
            expect(results[i]).toBe(`blob:${url}`);
          });
        },
      ),
      { numRuns: 100 },
    );
  });
});
