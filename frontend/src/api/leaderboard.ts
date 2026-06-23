/**
 * Leaderboard client (Req 9.1, 9.2).
 *
 * Wraps `GET /leaderboards/:gameId?scope=&range=` returning the ranked top
 * entries plus the requester's own rank/score. Shown after a game and
 * refreshed when a new personal best is recorded (Req 9.1).
 */
import type {
  LeaderboardRange,
  LeaderboardResponse,
  LeaderboardScope,
} from '@tmg/shared-types';
import { ApiClient } from './client';

export interface FetchLeaderboardOptions {
  scope?: LeaderboardScope;
  range?: LeaderboardRange;
}

/** Fetches the leaderboard for a game (defaults: global / alltime). */
export function fetchLeaderboard(
  client: ApiClient,
  gameId: string,
  options: FetchLeaderboardOptions = {},
): Promise<LeaderboardResponse> {
  const params = new URLSearchParams();
  if (options.scope) {
    params.set('scope', options.scope);
  }
  if (options.range) {
    params.set('range', options.range);
  }
  const query = params.toString();
  const path = query
    ? `/leaderboards/${encodeURIComponent(gameId)}?${query}`
    : `/leaderboards/${encodeURIComponent(gameId)}`;
  return client.get<LeaderboardResponse>(path);
}
