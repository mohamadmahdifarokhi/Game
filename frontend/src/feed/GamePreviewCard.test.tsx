/**
 * Unit test for GamePreviewCard (Requirements 2.4, 2.5).
 *
 * Verifies a visible preview shows the game name, the preview asset, and the
 * player's personal best, and that the Start control fires with the game id.
 * The universal "preview content completeness" property is covered separately
 * by the property test (task 13.3).
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { GamePreview } from '@tmg/shared-types';
import { GamePreviewCard, formatPersonalBest } from './GamePreviewCard';

const preview: GamePreview = {
  gameId: 'tap-rush',
  name: 'Tap Rush',
  description: 'Tap targets before they vanish.',
  category: 'reflex',
  previewAssetUrl: 'https://cdn.test/tap-rush.png',
  personalBest: 42,
};

describe('GamePreviewCard', () => {
  it('shows the name, preview asset, and personal best (Req 2.4)', () => {
    render(<GamePreviewCard preview={preview} onStart={() => undefined} />);

    expect(screen.getByRole('heading', { name: 'Tap Rush' })).toBeInTheDocument();
    const asset = screen.getByTestId('game-preview-asset-tap-rush');
    expect(asset).toHaveAttribute('src', 'https://cdn.test/tap-rush.png');
    expect(screen.getByTestId('game-preview-best-tap-rush')).toHaveTextContent(
      'Personal best: 42',
    );
  });

  it('shows a "no personal best" message when none exists (Req 2.4)', () => {
    render(
      <GamePreviewCard preview={{ ...preview, personalBest: null }} onStart={() => undefined} />,
    );
    expect(screen.getByTestId('game-preview-best-tap-rush')).toHaveTextContent(
      'No personal best yet',
    );
  });

  it('renders a Start control that fires with the game id (Req 2.5)', () => {
    const onStart = vi.fn();
    render(<GamePreviewCard preview={preview} onStart={onStart} />);

    fireEvent.click(screen.getByTestId('game-preview-start-tap-rush'));
    expect(onStart).toHaveBeenCalledWith('tap-rush');
  });

  it('hides inactive neighbours from assistive tech and removes them from the tab order', () => {
    render(<GamePreviewCard preview={preview} onStart={() => undefined} active={false} />);
    expect(screen.getByTestId('game-preview-tap-rush')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('game-preview-start-tap-rush')).toHaveAttribute('tabindex', '-1');
  });
});

describe('formatPersonalBest', () => {
  it('distinguishes a zero score from no score', () => {
    expect(formatPersonalBest(0)).toBe('Personal best: 0');
    expect(formatPersonalBest(null)).toBe('No personal best yet');
  });
});
