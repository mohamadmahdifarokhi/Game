// @vitest-environment jsdom
/**
 * LeaderboardPanel tests — global/friends scope tabs and range chips
 * (Req 9.1, 9.2, 10.1–10.3).
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { LeaderboardResponse } from '@tmg/shared-types';
import { LeaderboardPanel } from './LeaderboardPanel';

const board: LeaderboardResponse = {
  scope: 'global',
  range: 'alltime',
  top: [
    { playerId: 'p1', username: 'Ada', score: 900, rank: 1, achievedAt: '2026-01-01T00:00:00Z' },
    { playerId: 'p2', username: 'Bo', score: 700, rank: 2, achievedAt: '2026-01-01T00:00:00Z' },
  ],
  me: { rank: 2, score: 700 },
};

describe('LeaderboardPanel', () => {
  it('renders both scope tabs and the ranked entries', () => {
    render(<LeaderboardPanel leaderboard={board} scope="global" range="alltime" />);
    expect(screen.getByTestId('leaderboard-scope-global')).toBeInTheDocument();
    expect(screen.getByTestId('leaderboard-scope-friends')).toBeInTheDocument();
    expect(screen.getByTestId('leaderboard-entry-1')).toHaveTextContent('Ada');
    expect(screen.getByTestId('leaderboard-me')).toHaveTextContent('700');
  });

  it('invokes onScopeChange when the Friends tab is tapped', () => {
    const onScopeChange = vi.fn();
    render(
      <LeaderboardPanel leaderboard={board} scope="global" onScopeChange={onScopeChange} />,
    );
    fireEvent.click(screen.getByTestId('leaderboard-scope-friends'));
    expect(onScopeChange).toHaveBeenCalledWith('friends');
  });

  it('invokes onRangeChange when a range chip is tapped', () => {
    const onRangeChange = vi.fn();
    render(
      <LeaderboardPanel leaderboard={board} range="alltime" onRangeChange={onRangeChange} />,
    );
    fireEvent.click(screen.getByTestId('leaderboard-range-daily'));
    expect(onRangeChange).toHaveBeenCalledWith('daily');
  });

  it('shows a friends-specific empty hint when the friends board is empty', () => {
    render(
      <LeaderboardPanel
        leaderboard={{ scope: 'friends', range: 'alltime', top: [], me: null }}
        scope="friends"
      />,
    );
    expect(screen.getByTestId('leaderboard-empty')).toHaveTextContent(/friends/i);
  });
});
