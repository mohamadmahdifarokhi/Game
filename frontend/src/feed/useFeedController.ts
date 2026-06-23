/**
 * useFeedController — side-effecting glue for feed pagination, preloading, and
 * feed-position restore (Requirements 2.6, 2.7, 3.5).
 *
 * The controller owns the `FeedState` reducer and layers three behaviours on
 * top of the pure helpers in `feed-navigation.ts`:
 *
 *   1. Pagination (Req 2.6): when the active index reaches the last loaded
 *      preview and a next-page cursor exists, it issues *exactly one* request
 *      for the next page (guarded by `loadingMore`) and appends the results.
 *   2. Preloading (Req 2.7): whenever the position changes, it preloads the
 *      successor preview's asset and prefetches its `GameModule` chunk before
 *      the player reaches it.
 *   3. Position restore (Req 3.5): it exposes capture/restore helpers so a host
 *      can persist the index on entering a game and re-apply it on return.
 *
 * All decision logic lives in the pure functions; this hook only fires the
 * effects, which keeps the property tests (13.5/13.6/13.7) targeting the pure
 * seam while the hook stays thin.
 */
import { useCallback, useEffect, useReducer, useRef } from 'react';
import type { CatalogPage, GamePreview } from '@tmg/shared-types';
import {
  captureFeedPosition,
  createFeedState,
  feedReducer,
  nextPreviewAssetUrl,
  nextPreviewGameId,
  restoreFeedPosition,
  shouldRequestNextPage,
  type FeedState,
} from './feed-navigation';

/** Fetches the next catalog page for a given cursor (Req 2.6). */
export type FetchNextPage = (cursor: string) => Promise<CatalogPage>;

/** Preloads a preview asset by URL ahead of the player reaching it (Req 2.7). */
export type PreloadAsset = (url: string) => void;

/** Prefetches the next game's code-split `GameModule` chunk (Req 2.7, 4.4). */
export type PrefetchModule = (gameId: string) => void;

export interface UseFeedControllerOptions {
  /** Initially loaded previews. */
  initialItems: GamePreview[];
  /** Initial pagination cursor (`null` when the first page is the last). */
  initialCursor?: string | null;
  /** Initial slide index (e.g., a restored feed position; Req 3.5). */
  initialPosition?: number;
  /** Requests the next page when the player reaches the end (Req 2.6). */
  fetchNextPage?: FetchNextPage;
  /** Preloads the successor preview asset (Req 2.7). */
  preloadAsset?: PreloadAsset;
  /** Prefetches the successor game's module chunk (Req 2.7, 4.4). */
  prefetchModule?: PrefetchModule;
}

export interface FeedController {
  /** Current feed state (items, position, cursor, hasMore, loadingMore). */
  state: FeedState;
  /** Advance to the next preview (bounded). */
  advance: () => void;
  /** Reverse to the previous preview (bounded). */
  reverse: () => void;
  /** Jump to an index (clamped to the loaded range). */
  goto: (index: number) => void;
  /** Capture the current position to restore later (Req 3.5). */
  capturePosition: () => number;
  /** Restore a previously-captured position (Req 3.5). */
  restorePosition: (captured: number | null | undefined) => void;
}

/**
 * Wire pagination, preloading, and position-restore effects over the pure feed
 * reducer. Safe to use with no callbacks (the effects simply no-op).
 */
export function useFeedController(options: UseFeedControllerOptions): FeedController {
  const {
    initialItems,
    initialCursor = null,
    initialPosition = 0,
    fetchNextPage,
    preloadAsset,
    prefetchModule,
  } = options;

  const [state, dispatch] = useReducer(
    feedReducer,
    undefined,
    (): FeedState =>
      createFeedState(initialItems, { cursor: initialCursor, position: initialPosition }),
  );

  const advance = useCallback(() => dispatch({ type: 'advance' }), []);
  const reverse = useCallback(() => dispatch({ type: 'reverse' }), []);
  const goto = useCallback((index: number) => dispatch({ type: 'goto', index }), []);

  // Pagination (Req 2.6): when the active index reaches the last loaded
  // preview and a next-page cursor exists, issue exactly one request. The
  // `requestPage` reducer guard plus `loadingMore` prevent duplicate fetches;
  // we read the cursor that was current when the request started so a racing
  // append can't make us fetch the wrong page.
  useEffect(() => {
    if (!fetchNextPage || !shouldRequestNextPage(state)) {
      return;
    }
    const cursor = state.cursor;
    if (cursor === null) {
      return;
    }
    dispatch({ type: 'requestPage' });
    let cancelled = false;
    fetchNextPage(cursor)
      .then((page) => {
        if (!cancelled) {
          dispatch({ type: 'appendPage', items: page.items, nextCursor: page.nextCursor });
        }
      })
      .catch(() => {
        if (!cancelled) {
          dispatch({ type: 'pageError' });
        }
      });
    return () => {
      cancelled = true;
    };
    // `loadingMore` is included so the effect re-evaluates once a request
    // resolves; `shouldRequestNextPage` then gates whether to fetch again.
  }, [fetchNextPage, state.position, state.items, state.cursor, state.hasMore, state.loadingMore]);

  // Preloading (Req 2.7): preload the successor preview's asset and prefetch
  // its module chunk whenever the active position (or the loaded items) change,
  // so the next slide is ready before the player reaches it. We de-duplicate on
  // the resolved successor URL/id to avoid redundant work on no-op renders.
  const lastPreloadedUrl = useRef<string | null>(null);
  const lastPrefetchedId = useRef<string | null>(null);
  useEffect(() => {
    const assetUrl = nextPreviewAssetUrl(state.items, state.position);
    if (assetUrl && preloadAsset && assetUrl !== lastPreloadedUrl.current) {
      lastPreloadedUrl.current = assetUrl;
      preloadAsset(assetUrl);
    }
    const gameId = nextPreviewGameId(state.items, state.position);
    if (gameId && prefetchModule && gameId !== lastPrefetchedId.current) {
      lastPrefetchedId.current = gameId;
      prefetchModule(gameId);
    }
  }, [state.items, state.position, preloadAsset, prefetchModule]);

  const capturePosition = useCallback(() => captureFeedPosition(state), [state]);
  const restorePosition = useCallback(
    (captured: number | null | undefined) => {
      dispatch({ type: 'goto', index: restoreFeedPosition(captured, state.items.length) });
    },
    [state.items.length],
  );

  return { state, advance, reverse, goto, capturePosition, restorePosition };
}
