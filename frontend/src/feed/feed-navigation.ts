/**
 * Reels-style Game Feed navigation logic (Requirements 2.1, 2.2, 2.3).
 *
 * The feed's position/navigation state is kept here as PURE functions plus a
 * reducer so it is fully testable without React or the DOM. The container
 * component (`GameFeed`) holds this state and reflects it into a scroll-snap
 * pager; all index math (advance / reverse, bounded within `[0, length-1]`)
 * lives in this module so property tests (feed navigation round-trip) can
 * target it directly.
 *
 * Pagination, preloading, and feed-position restore (task 13.4) are layered on
 * top of the same state shape: the design's `FeedState` already carries
 * `cursor` / `hasMore`, and this module adds a `loadingMore` guard plus the
 * pure trigger functions (`shouldRequestNextPage`, `successorPreview`,
 * `nextPreviewAssetUrl`, `captureFeedPosition`, `restoreFeedPosition`) and the
 * `requestPage` / `appendPage` / `pageError` reducer actions. These pure pieces
 * are the seam the property tests (13.5 pagination, 13.6 preloading, 13.7
 * position restore) target directly, with the side-effecting wiring living in
 * `useFeedController`.
 */
import type { GamePreview } from '@tmg/shared-types';

/** Feed state shape (mirrors the design's `FeedState`). */
export interface FeedState {
  /** Loaded previews, in feed order. */
  items: GamePreview[];
  /** Current slide index (always within `[0, items.length - 1]` when non-empty). */
  position: number;
  /** Pagination cursor for the next page (`null` when there is no next page). */
  cursor: string | null;
  /** Whether more previews can be loaded from the backend. */
  hasMore: boolean;
  /**
   * True while a next-page request is in flight. Used to guarantee that
   * reaching the end issues *exactly one* request per cursor (Req 2.6).
   */
  loadingMore: boolean;
}

/** Actions the feed reducer understands. */
export type FeedAction =
  | { type: 'advance' } // next preview (forward swipe/scroll), Req 2.2
  | { type: 'reverse' } // previous preview (reverse swipe/scroll), Req 2.3
  | { type: 'goto'; index: number } // jump to an index (e.g., scroll-snap sync)
  | { type: 'setItems'; items: GamePreview[] } // replace the loaded previews (prop sync)
  | { type: 'requestPage' } // begin a next-page request (Req 2.6)
  | { type: 'appendPage'; items: GamePreview[]; nextCursor: string | null } // append a fetched page
  | { type: 'pageError' }; // a next-page request failed; clear the in-flight guard

/**
 * Clamp an arbitrary index into the valid range for a feed of `length` items.
 * An empty feed clamps to 0. The result is always within `[0, length - 1]`
 * for a non-empty feed (Req 2.2, 2.3 boundedness).
 */
export function clampPosition(index: number, length: number): number {
  if (length <= 0) {
    return 0;
  }
  if (!Number.isFinite(index)) {
    return 0;
  }
  const floored = Math.trunc(index);
  if (floored < 0) {
    return 0;
  }
  const max = length - 1;
  return floored > max ? max : floored;
}

/**
 * Index of the next preview, bounded at the last loaded item (Req 2.2).
 * Never advances past `length - 1`.
 */
export function nextPosition(position: number, length: number): number {
  return clampPosition(position + 1, length);
}

/**
 * Index of the previous preview, bounded at the first item (Req 2.3).
 * Never reverses below 0.
 */
export function previousPosition(position: number, length: number): number {
  return clampPosition(position - 1, length);
}

/** True when `position` is the first loaded preview (no previous slide). */
export function isAtStart(position: number, length: number): boolean {
  return clampPosition(position, length) <= 0;
}

/** True when `position` is the last loaded preview (no next slide). */
export function isAtEnd(position: number, length: number): boolean {
  if (length <= 0) {
    return true;
  }
  return clampPosition(position, length) >= length - 1;
}

/** Build the initial feed state from a (possibly empty) list of previews. */
export function createFeedState(
  items: GamePreview[] = [],
  options: {
    cursor?: string | null;
    hasMore?: boolean;
    position?: number;
  } = {},
): FeedState {
  const cursor = options.cursor ?? null;
  return {
    items,
    position: clampPosition(options.position ?? 0, items.length),
    cursor,
    // `hasMore` defaults to "there is a next-page cursor" but can be set
    // explicitly (e.g., a backend that reports `hasMore` independently).
    hasMore: options.hasMore ?? cursor !== null,
    loadingMore: false,
  };
}

/**
 * Pure feed reducer. Only the `position` ever changes here; navigation is
 * always bounded within `[0, items.length - 1]`. Returns the same reference
 * when the action is a no-op so consumers can skip redundant renders.
 */
export function feedReducer(state: FeedState, action: FeedAction): FeedState {
  const length = state.items.length;
  let position = state.position;

  switch (action.type) {
    case 'advance':
      position = nextPosition(state.position, length);
      break;
    case 'reverse':
      position = previousPosition(state.position, length);
      break;
    case 'goto':
      position = clampPosition(action.index, length);
      break;
    case 'setItems': {
      // Replace the loaded previews (e.g., when the `items` prop changes),
      // keeping the active position valid against the new length.
      if (action.items === state.items) {
        return state;
      }
      return {
        ...state,
        items: action.items,
        position: clampPosition(state.position, action.items.length),
      };
    }
    case 'requestPage': {
      // Begin a next-page request. No-op (same reference) unless there is a
      // page to fetch and none is already in flight — this is what makes the
      // end-of-feed trigger fire *exactly once* per cursor (Req 2.6).
      if (state.loadingMore || !state.hasMore || state.cursor === null) {
        return state;
      }
      return { ...state, loadingMore: true };
    }
    case 'appendPage': {
      // Append a fetched page, advancing the cursor and clearing the guard.
      const items = state.items.concat(action.items);
      return {
        ...state,
        items,
        cursor: action.nextCursor,
        hasMore: action.nextCursor !== null,
        loadingMore: false,
        position: clampPosition(state.position, items.length),
      };
    }
    case 'pageError':
      // A next-page request failed; clear the guard so it can be retried.
      if (!state.loadingMore) {
        return state;
      }
      return { ...state, loadingMore: false };
    default:
      return state;
  }

  if (position === state.position) {
    return state;
  }
  return { ...state, position };
}

/**
 * The virtualized window of indices to render for a given position: the
 * current slide plus its immediate neighbours (current ± 1), clamped to the
 * loaded range. Keeps the DOM small while preserving native scroll-snap feel.
 */
export function virtualWindow(position: number, length: number): number[] {
  if (length <= 0) {
    return [];
  }
  const current = clampPosition(position, length);
  const indices: number[] = [];
  for (let i = current - 1; i <= current + 1; i += 1) {
    if (i >= 0 && i < length) {
      indices.push(i);
    }
  }
  return indices;
}

/* -------------------------------------------------------------------------- *
 * Pagination, preloading, and feed-position restore (task 13.4)              *
 *                                                                            *
 * These are pure functions over `FeedState` (plus tiny helpers) so the       *
 * follow-up property tests can exercise them without React or the DOM:       *
 *   - 13.5 end-of-feed pagination  -> `shouldRequestNextPage`                *
 *   - 13.6 next-asset preloading   -> `successorPreview` / `nextPreviewAssetUrl`
 *   - 13.7 feed-position restore    -> `captureFeedPosition` / `restoreFeedPosition`
 * -------------------------------------------------------------------------- */

/**
 * Decide whether reaching the current position should trigger a next-page
 * request (Req 2.6). Returns true *only* when:
 *   - there is at least one loaded preview,
 *   - the active index is the last loaded preview,
 *   - the feed reports more pages (`hasMore`) with a non-null `cursor`, and
 *   - no next-page request is already in flight.
 *
 * Combined with the `requestPage` reducer guard, this guarantees that exactly
 * one request is issued per cursor when the player reaches the end of the feed.
 */
export function shouldRequestNextPage(state: FeedState): boolean {
  const length = state.items.length;
  if (length === 0) {
    return false;
  }
  if (state.loadingMore || !state.hasMore || state.cursor === null) {
    return false;
  }
  return isAtEnd(state.position, length);
}

/**
 * The preview that follows `position` in the feed, or `null` when the position
 * is the last loaded preview. This is the preview the player will reach next,
 * so its asset/chunk is the preload target (Req 2.7).
 */
export function successorPreview(
  items: GamePreview[],
  position: number,
): GamePreview | null {
  const length = items.length;
  if (length === 0) {
    return null;
  }
  const current = clampPosition(position, length);
  const successorIndex = current + 1;
  if (successorIndex >= length) {
    return null;
  }
  return items[successorIndex];
}

/**
 * The preview asset URL to preload for the slide after `position`, or `null`
 * when there is no successor (Req 2.7). This is the exact URL the controller
 * hands to the asset loader before the player reaches the next slide.
 */
export function nextPreviewAssetUrl(
  items: GamePreview[],
  position: number,
): string | null {
  const successor = successorPreview(items, position);
  return successor ? successor.previewAssetUrl : null;
}

/**
 * The game id of the successor preview, used to prefetch the next
 * `GameModule` chunk before the player reaches it (Req 2.7, 4.4). `null` when
 * there is no successor.
 */
export function nextPreviewGameId(
  items: GamePreview[],
  position: number,
): string | null {
  const successor = successorPreview(items, position);
  return successor ? successor.gameId : null;
}

/**
 * Capture the feed position to restore after a game (Req 3.5). Clamped to the
 * loaded range so a stale/out-of-range value can never be persisted.
 */
export function captureFeedPosition(state: FeedState): number {
  return clampPosition(state.position, state.items.length);
}

/**
 * Resolve the position to restore when returning to the feed from a game
 * (Req 3.5). Returns the previously-captured index clamped to the current
 * feed length; falls back to 0 when nothing was captured.
 */
export function restoreFeedPosition(
  captured: number | null | undefined,
  length: number,
): number {
  if (captured === null || captured === undefined) {
    return 0;
  }
  return clampPosition(captured, length);
}
