/**
 * LeaderboardPanel — post-game leaderboard display (Req 9.1, 9.2, 10.1–10.3).
 *
 * Presentational: renders the ranked top entries for a game plus the
 * requester's own rank/score, with tabs to switch between the Global and
 * Friends scopes and the Daily / Weekly / All-time ranges. The shell owns the
 * selected scope/range and refetches when they change.
 */
import type {
  LeaderboardRange,
  LeaderboardResponse,
  LeaderboardScope,
} from '@tmg/shared-types';

export interface LeaderboardPanelProps {
  /** The leaderboard to render, or null while loading / unavailable. */
  leaderboard: LeaderboardResponse | null;
  /** True while a leaderboard request is in flight. */
  loading?: boolean;
  /** Currently selected scope (defaults to global). */
  scope?: LeaderboardScope;
  /** Currently selected range (defaults to alltime). */
  range?: LeaderboardRange;
  /** Called when the player picks a different scope. */
  onScopeChange?: (scope: LeaderboardScope) => void;
  /** Called when the player picks a different range. */
  onRangeChange?: (range: LeaderboardRange) => void;
}

const SCOPES: ReadonlyArray<{ id: LeaderboardScope; label: string }> = [
  { id: 'global', label: 'Global' },
  { id: 'friends', label: 'Friends' },
];

const RANGES: ReadonlyArray<{ id: LeaderboardRange; label: string }> = [
  { id: 'daily', label: 'Today' },
  { id: 'weekly', label: 'Week' },
  { id: 'alltime', label: 'All time' },
];

/** Medal glyph for the podium positions; plain rank elsewhere. */
function rankBadge(rank: number): string {
  if (rank === 1) return '🥇';
  if (rank === 2) return '🥈';
  if (rank === 3) return '🥉';
  return `#${rank}`;
}

export function LeaderboardPanel({
  leaderboard,
  loading = false,
  scope = 'global',
  range = 'alltime',
  onScopeChange,
  onRangeChange,
}: LeaderboardPanelProps): JSX.Element {
  const emptyHint =
    scope === 'friends'
      ? 'No friends on the board yet. Invite some and climb together!'
      : 'No scores yet. Be the first!';

  return (
    <section className="leaderboard" aria-label="Leaderboard" data-testid="leaderboard">
      <header className="leaderboard__head">
        <h2 className="leaderboard__title">Leaderboard</h2>

        <div
          className="leaderboard__tabs leaderboard__tabs--scope"
          role="tablist"
          aria-label="Leaderboard scope"
        >
          {SCOPES.map((option) => (
            <button
              key={option.id}
              type="button"
              role="tab"
              aria-selected={scope === option.id}
              className={
                'leaderboard__tab' +
                (scope === option.id ? ' leaderboard__tab--active' : '')
              }
              data-testid={`leaderboard-scope-${option.id}`}
              onClick={() => onScopeChange?.(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </header>

      <div
        className="leaderboard__tabs leaderboard__tabs--range"
        role="tablist"
        aria-label="Leaderboard range"
      >
        {RANGES.map((option) => (
          <button
            key={option.id}
            type="button"
            role="tab"
            aria-selected={range === option.id}
            className={
              'leaderboard__chip' +
              (range === option.id ? ' leaderboard__chip--active' : '')
            }
            data-testid={`leaderboard-range-${option.id}`}
            onClick={() => onRangeChange?.(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>

      {loading && (
        <p className="leaderboard__status" role="status">
          Loading leaderboard…
        </p>
      )}

      {!loading && (!leaderboard || leaderboard.top.length === 0) && (
        <p className="leaderboard__empty" data-testid="leaderboard-empty">
          {emptyHint}
        </p>
      )}

      {!loading && leaderboard && leaderboard.top.length > 0 && (
        <ol className="leaderboard__list">
          {leaderboard.top.map((entry) => {
            const isMe = leaderboard.me?.rank === entry.rank;
            return (
              <li
                key={`${entry.playerId}-${entry.rank}`}
                className={
                  'leaderboard__entry' +
                  (entry.rank <= 3 ? ' leaderboard__entry--podium' : '') +
                  (isMe ? ' leaderboard__entry--me' : '')
                }
                data-testid={`leaderboard-entry-${entry.rank}`}
              >
                <span className="leaderboard__rank">{rankBadge(entry.rank)}</span>
                <span className="leaderboard__name">
                  {entry.username ?? entry.playerId}
                </span>
                <span className="leaderboard__score">
                  {entry.score.toLocaleString()}
                </span>
              </li>
            );
          })}
        </ol>
      )}

      {!loading && leaderboard?.me && (
        <p className="leaderboard__me" data-testid="leaderboard-me">
          Your rank: {rankBadge(leaderboard.me.rank)} ({leaderboard.me.score.toLocaleString()})
        </p>
      )}
    </section>
  );
}
