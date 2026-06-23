/**
 * Unit test for the GameFeed container (Requirements 2.1, 2.2, 2.3, 2.4, 2.5).
 *
 * Verifies the full-viewport pager renders the active preview with its content,
 * virtualizes to the current ± 1 window, supports bounded keyboard navigation,
 * and forwards the Start control.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { GamePreview } from '@tmg/shared-types';
import { GameFeed } from './GameFeed';

function previews(n: number): GamePreview[] {
  return Array.from({ length: n }, (_, i) => ({
    gameId: `game-${i}`,
    name: `Game ${i}`,
    description: `Desc ${i}`,
    category: 'reflex',
    previewAssetUrl: `https://cdn.test/${i}.png`,
    personalBest: i === 0 ? 10 : null,
  }));
}

describe('GameFeed', () => {
  it('renders an empty state when there are no items', () => {
    render(<GameFeed items={[]} onStartGame={() => undefined} />);
    expect(screen.getByTestId('game-feed-empty')).toBeInTheDocument();
  });

  it('renders the active preview with its name, asset, and personal best (Req 2.1, 2.4)', () => {
    render(<GameFeed items={previews(3)} onStartGame={() => undefined} />);
    expect(screen.getByRole('heading', { name: 'Game 0' })).toBeInTheDocument();
    expect(screen.getByTestId('game-preview-best-game-0')).toHaveTextContent('Personal best: 10');
  });

  it('virtualizes to the current ± 1 window (Req 2.1)', () => {
    render(<GameFeed items={previews(5)} onStartGame={() => undefined} />);
    // At position 0, only slides 0 and 1 are rendered as cards.
    expect(screen.getByTestId('game-preview-game-0')).toBeInTheDocument();
    expect(screen.getByTestId('game-preview-game-1')).toBeInTheDocument();
    expect(screen.queryByTestId('game-preview-game-2')).not.toBeInTheDocument();
    expect(screen.queryByTestId('game-preview-game-4')).not.toBeInTheDocument();
  });

  it('advances and reverses with the keyboard, bounded at the ends (Req 2.2, 2.3)', () => {
    const onPositionChange = vi.fn();
    render(
      <GameFeed items={previews(3)} onStartGame={() => undefined} onPositionChange={onPositionChange} />,
    );
    const feed = screen.getByTestId('game-feed');

    // Reverse at the start is a no-op (bounded).
    fireEvent.keyDown(feed, { key: 'ArrowUp' });
    expect(screen.getByTestId('feed-at-start')).toHaveTextContent('true');

    // Advance reveals the next preview.
    fireEvent.keyDown(feed, { key: 'ArrowDown' });
    expect(screen.getByRole('heading', { name: 'Game 1' })).toBeInTheDocument();

    fireEvent.keyDown(feed, { key: 'ArrowDown' });
    expect(screen.getByTestId('feed-at-end')).toHaveTextContent('true');

    // Advance at the end is a no-op (still on Game 2).
    fireEvent.keyDown(feed, { key: 'ArrowDown' });
    expect(screen.getByRole('heading', { name: 'Game 2' })).toBeInTheDocument();
  });

  it('forwards the Start control with the active game id (Req 2.5)', () => {
    const onStartGame = vi.fn();
    render(<GameFeed items={previews(2)} onStartGame={onStartGame} />);
    fireEvent.click(screen.getByTestId('game-preview-start-game-0'));
    expect(onStartGame).toHaveBeenCalledWith('game-0');
  });

  it('honours an initial position (used for restore in task 13.4)', () => {
    render(<GameFeed items={previews(4)} onStartGame={() => undefined} initialPosition={2} />);
    expect(screen.getByRole('heading', { name: 'Game 2' })).toBeInTheDocument();
  });
});
