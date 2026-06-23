/**
 * LeaderboardPanel — post-game leaderboard display (Req 9.1, 9.2).
 *
 * Presentational: renders the ranked top entries for a game plus the
 * requester's own rank/score. The shell fetches the {@link LeaderboardResponse}
 * after a game ends and refreshes it when a new personal best is recorded.
 */
import type { LeaderboardResponse } from '@tmg/shared-types';

export interface LeaderboardPanelProps {
  /** The leaderboard to render, or null while loading / unavailable. */
  leaderboard: LeaderboardResponse | null;
  /** True while a leaderboard request is in flight. */
  loading?: boolean;
}

export function LeaderboardPanel({
  leaderboard,
  loading = false,
}: LeaderboardPanelProps): JSX.Element {
  return (
    <section className="leaderboard" aria-label="Leaderboard" data-testid="leaderboard">
      <h2 className="leaderboard__title">Leaderboard</h2>

      {loading && (
        <p className="leaderboard__status" role="status">
          Loading leaderboard…
        </p>
      )}

      {!loading && (!leaderboard || leaderboard.top.length === 0) && (
        <p className="leaderboard__empty" data-testid="leaderboard-empty">
          No scores yet. Be the first!
        </p>
      )}

      {!loading && leaderboard && leaderboard.top.length > 0 && (
        <ol className="leaderboard__list">
          {leaderboard.top.map((entry) => (
            <li
              key={`${entry.playerId}-${entry.rank}`}
              className="leaderboard__entry"
              data-testid={`leaderboard-entry-${entry.rank}`}
            >
              <span className="leaderboard__rank">#{entry.rank}</span>
              <span className="leaderboard__name">{entry.username ?? entry.playerId}</span>
              <span className="leaderboard__score">{entry.score}</span>
            </li>
          ))}
        </ol>
      )}

      {!loading && leaderboard?.me && (
        <p className="leaderboard__me" data-testid="leaderboard-me">
          Your rank: #{leaderboard.me.rank} ({leaderboard.me.score})
        </p>
      )}
    </section>
  );
}
