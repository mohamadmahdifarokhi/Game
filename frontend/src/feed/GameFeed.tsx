/**
 * GameFeed — the Reels-style vertical pager (Requirements 2.1, 2.2, 2.3, 2.4, 2.5).
 *
 * A full-viewport vertical pager built on native CSS scroll-snap. Each slide is
 * a `GamePreviewCard` occupying the full viewport (Req 2.1). Vertical swipe /
 * scroll moves between previews (Req 2.2, 2.3); the same transitions are also
 * exposed as bounded `advance` / `reverse` methods for programmatic / gesture
 * control. To keep the DOM light, only the virtualized window (current ± 1) is
 * rendered (per the design), with spacer elements preserving scroll geometry.
 *
 * Navigation / position math is delegated to the pure helpers in
 * `feed-navigation.ts` so it is independently property-tested. Pagination,
 * asset preloading, and feed-position restore (Req 2.6, 2.7, 3.5) are wired via
 * `useFeedController`, which layers those side effects over the same pure
 * reducer; this component focuses on the container, navigation, and preview
 * rendering and forwards the optional pagination/preload seams to the
 * controller.
 */
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, forwardRef } from 'react';
import type { GamePreview } from '@tmg/shared-types';
import { GamePreviewCard } from './GamePreviewCard';
import { isAtEnd, isAtStart, virtualWindow } from './feed-navigation';
import {
  useFeedController,
  type FetchNextPage,
  type PreloadAsset,
  type PrefetchModule,
} from './useFeedController';

export interface GameFeedProps {
  /** Loaded previews to render, in feed order. */
  items: GamePreview[];
  /** Activated when a player starts a game from a card (Req 2.5). */
  onStartGame: (gameId: string) => void;
  /** Initial slide index (e.g., restored on return from a game; Req 3.5). */
  initialPosition?: number;
  /** Notified whenever the active slide index changes. */
  onPositionChange?: (position: number) => void;
  /** Initial pagination cursor for loading further previews (Req 2.6). */
  initialCursor?: string | null;
  /** Requests the next page when the player reaches the end (Req 2.6). */
  fetchNextPage?: FetchNextPage;
  /** Preloads the successor preview asset before the player reaches it (Req 2.7). */
  preloadAsset?: PreloadAsset;
  /** Prefetches the successor game's module chunk (Req 2.7, 4.4). */
  prefetchModule?: PrefetchModule;
}

/** Imperative handle for hosts that drive feed-position restore (Req 3.5). */
export interface GameFeedHandle {
  /** Capture the current feed index (e.g., when entering a game). */
  capturePosition: () => number;
  /** Restore a previously-captured feed index (e.g., on return). */
  restorePosition: (captured: number | null | undefined) => void;
}

export const GameFeed = forwardRef<GameFeedHandle, GameFeedProps>(function GameFeed(
  {
    items,
    onStartGame,
    initialPosition = 0,
    onPositionChange,
    initialCursor = null,
    fetchNextPage,
    preloadAsset,
    prefetchModule,
  },
  ref,
): JSX.Element {
  const controller = useFeedController({
    initialItems: items,
    initialCursor,
    initialPosition,
    fetchNextPage,
    preloadAsset,
    prefetchModule,
  });
  const { state, advance, reverse, goto, capturePosition, restorePosition } = controller;

  // Expose capture/restore for feed-position restore on return from a game (Req 3.5).
  useImperativeHandle(ref, () => ({ capturePosition, restorePosition }), [
    capturePosition,
    restorePosition,
  ]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  // Render from the controller's loaded items (seeded from / synced with `items`).
  const renderedItems = state.items.length > 0 ? state.items : items;
  const length = renderedItems.length;
  const position = Math.min(state.position, Math.max(0, length - 1));

  // Notify listeners when the active slide changes.
  useEffect(() => {
    onPositionChange?.(position);
  }, [position, onPositionChange]);

  // Keep the scroll-snap pager aligned with the logical position when it is
  // changed programmatically (e.g., via keyboard or restore).
  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const target = container.querySelector<HTMLElement>(`[data-slide-index="${position}"]`);
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ block: 'start' });
    }
  }, [position]);

  // Map scroll position back into the logical index as the player swipes (Req 2.2, 2.3).
  const handleScroll = useCallback(() => {
    const container = containerRef.current;
    if (!container || length === 0) {
      return;
    }
    const slideHeight = container.clientHeight || 1;
    const index = Math.round(container.scrollTop / slideHeight);
    goto(index);
  }, [length, goto]);

  // Keyboard paging for accessibility / non-touch surfaces (bounded).
  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'ArrowDown' || event.key === 'PageDown') {
        event.preventDefault();
        advance();
      } else if (event.key === 'ArrowUp' || event.key === 'PageUp') {
        event.preventDefault();
        reverse();
      }
    },
    [advance, reverse],
  );

  // Virtualized window: render current ± 1 only; spacers preserve scroll height.
  const windowIndices = useMemo(() => virtualWindow(position, length), [position, length]);
  const visible = useMemo(() => new Set(windowIndices), [windowIndices]);

  if (length === 0) {
    return (
      <div className="game-feed game-feed--empty" data-testid="game-feed-empty">
        <p>No games available yet.</p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="game-feed"
      data-testid="game-feed"
      role="region"
      aria-label="Game feed"
      aria-roledescription="carousel"
      tabIndex={0}
      onScroll={handleScroll}
      onKeyDown={handleKeyDown}
    >
      {renderedItems.map((preview, index) => (
        <div
          key={preview.gameId}
          className="game-feed__slide"
          data-slide-index={index}
          aria-roledescription="slide"
        >
          {visible.has(index) ? (
            <GamePreviewCard
              preview={preview}
              onStart={onStartGame}
              active={index === position}
            />
          ) : (
            // Spacer keeps scroll geometry stable for off-window slides.
            <div className="game-feed__spacer" aria-hidden="true" />
          )}
        </div>
      ))}

      {/* Boundary state hints (also useful for gesture/preload wiring later). */}
      <span hidden data-testid="feed-at-start">
        {String(isAtStart(position, length))}
      </span>
      <span hidden data-testid="feed-at-end">
        {String(isAtEnd(position, length))}
      </span>
    </div>
  );
});
