/**
 * GamePreviewCard — a single full-viewport feed slide (Requirements 2.4, 2.5).
 *
 * Renders everything a player sees for one game in the Reels-style feed:
 *   - a LIVE auto-playing preview of the real game behind the content
 *     (Instagram-Reels feel) plus a still preview asset as a fallback poster,
 *   - the game name (Req 2.4),
 *   - the player's personal best for that game (Req 2.4),
 *   - a Start control to play the game immediately (Req 2.5).
 *
 * Like a Reel, the whole card is tappable: tapping anywhere that is not an
 * explicit control drops the player straight into the game. Score submission,
 * engine mounting, and navigation live elsewhere.
 */
import type { GamePreview } from '@tmg/shared-types';
import { GameReelPreview } from './GameReelPreview';

export interface GamePreviewCardProps {
  /** The preview to render. */
  preview: GamePreview;
  /** Invoked when the player activates the Start control (Req 2.5). */
  onStart: (gameId: string) => void;
  /**
   * Whether this card is the active (visible) slide. Inactive neighbours in
   * the virtualized window stay mounted but are hidden from assistive tech.
   */
  active?: boolean;
}

/** Human-readable personal-best line; distinguishes "no score yet" from 0. */
export function formatPersonalBest(personalBest: number | null): string {
  if (personalBest === null || personalBest === undefined) {
    return 'No personal best yet';
  }
  return `Personal best: ${personalBest}`;
}

export function GamePreviewCard({
  preview,
  onStart,
  active = true,
}: GamePreviewCardProps): JSX.Element {
  const { gameId, name, description, category, previewAssetUrl, personalBest } = preview;

  return (
    <article
      className="game-preview-card"
      data-testid={`game-preview-${gameId}`}
      data-game-id={gameId}
      aria-hidden={active ? undefined : true}
      aria-label={`${name} preview`}
      // Tap anywhere on the card to play (Reels-style). Only the active slide
      // is interactive so off-screen neighbours never steal a tap.
      onClick={active ? () => onStart(gameId) : undefined}
    >
      <div className="game-preview-card__media">
        {/* Still poster asset (Req 2.4) — also the fallback when the live
            preview can't load. Empty alt: the name is shown as text below. */}
        <img
          className="game-preview-card__asset"
          src={previewAssetUrl}
          alt=""
          loading="lazy"
          data-testid={`game-preview-asset-${gameId}`}
        />
        {/* Live, auto-playing preview of the real game (Reels feel). */}
        <GameReelPreview gameId={gameId} active={active} />
        {/* Readability scrim over the live preview. */}
        <div className="game-preview-card__scrim" aria-hidden="true" />
      </div>

      <div className="game-preview-card__info">
        {/* Game name (Req 2.4). */}
        <h2 className="game-preview-card__name">{name}</h2>
        <p className="game-preview-card__category">{category}</p>
        {description ? (
          <p className="game-preview-card__description">{description}</p>
        ) : null}

        {/* Player's personal best for this game (Req 2.4). */}
        <p
          className="game-preview-card__personal-best"
          data-testid={`game-preview-best-${gameId}`}
        >
          {formatPersonalBest(personalBest)}
        </p>

        {/* Start control to play immediately (Req 2.5). */}
        <button
          type="button"
          className="game-preview-card__start"
          data-testid={`game-preview-start-${gameId}`}
          onClick={(e) => {
            // Don't double-fire with the card's onClick.
            e.stopPropagation();
            onStart(gameId);
          }}
          // Only the active slide's control is reachable via keyboard/AT.
          tabIndex={active ? 0 : -1}
        >
          ▶ Play
        </button>
      </div>

      {/* Swipe affordance hint, like the Reels "scroll for more" cue. */}
      {active ? (
        <div className="game-preview-card__hint" aria-hidden="true">
          Swipe up for next ↑
        </div>
      ) : null}
    </article>
  );
}
