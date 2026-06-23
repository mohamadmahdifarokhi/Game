/**
 * Pure, side-effect-free chat-scoped leaderboard logic (Req 17.3, 17.4, 17.6).
 *
 * Kept separate from {@link ChatSessionService} so the ranking, best-per-player
 * reduction, pagination, and requester-rank computation can be unit/property
 * tested in isolation (Property 37, task 17.4) without any Mongoose/Nest I/O.
 *
 * The `chat_session_scores` collection is **append-only**: every accepted
 * submission is its own row (Req 17.2). A leaderboard, however, ranks *distinct
 * Players*, so these helpers first reduce the submissions to one best entry per
 * Player before ordering and paginating.
 */

/** A single recorded chat-scoped submission the ranking pipeline consumes. */
export interface ChatScoreSubmission {
  /** Player record id (stringified ObjectId). */
  playerId: string;
  score: number;
  /** When the score was achieved — drives the tie-break (Req 17.6). */
  achievedAt: Date;
}

/** A distinct Player's best entry with its computed 1-based rank. */
export interface ChatRankedEntry {
  playerId: string;
  score: number;
  achievedAt: Date;
  /** 1-based position within the complete chat-scoped ordering. */
  rank: number;
}

/** A page of the chat-scoped ranking plus the requester's standing. */
export interface ChatLeaderboardPage {
  /** Total number of distinct ranked Players in the Chat_Session. */
  total: number;
  /** Zero-based index of the first returned entry. */
  offset: number;
  /** Maximum number of entries this page may contain. */
  limit: number;
  /** The ranked entries for this page, in ranking order. */
  entries: ChatRankedEntry[];
  /**
   * The requester's rank within the whole Chat_Session (not just this page),
   * or `null` when the requester has no recorded submission (Req 17.4).
   */
  requesterRank: number | null;
  /** The requester's best entry, or `null` when they have no submission. */
  requesterEntry: ChatRankedEntry | null;
}

/** Options controlling a chat-leaderboard page build. */
export interface ChatLeaderboardOptions {
  /** Zero-based offset of the first entry to return (clamped to ≥ 0). */
  offset?: number;
  /** Maximum entries per page (clamped to ≥ 0); defaults to {@link DEFAULT_PAGE_LIMIT}. */
  limit?: number;
  /** Requesting Player's record id, for rank/standing computation (Req 17.4). */
  requesterPlayerId?: string;
}

/** Default page size when a caller does not specify one. */
export const DEFAULT_PAGE_LIMIT = 50;

/**
 * Total ordering for chat-scoped entries: score descending, then `achievedAt`
 * ascending so an equal score achieved earlier ranks higher (Req 17.6).
 * `playerId` is the final stable tie-break so the ordering is deterministic and
 * pagination never overlaps or skips a row.
 */
export function compareChatEntries(
  a: ChatScoreSubmission,
  b: ChatScoreSubmission,
): number {
  if (b.score !== a.score) {
    return b.score - a.score;
  }
  const at = a.achievedAt.getTime();
  const bt = b.achievedAt.getTime();
  if (at !== bt) {
    return at - bt;
  }
  if (a.playerId < b.playerId) return -1;
  if (a.playerId > b.playerId) return 1;
  return 0;
}

/**
 * Reduces the append-only submissions to one best entry per distinct Player
 * (Req 17.3). A Player's best entry is their highest score; on a tie in score
 * the earliest `achievedAt` wins, matching the ranking tie-break so the two
 * stay consistent. The input is not mutated.
 */
export function reduceToBestPerPlayer(
  submissions: readonly ChatScoreSubmission[],
): ChatScoreSubmission[] {
  const bestByPlayer = new Map<string, ChatScoreSubmission>();
  for (const submission of submissions) {
    const existing = bestByPlayer.get(submission.playerId);
    if (existing === undefined || beats(submission, existing)) {
      bestByPlayer.set(submission.playerId, submission);
    }
  }
  return [...bestByPlayer.values()];
}

/** True when `candidate` is a better best-entry than `current` for a Player. */
function beats(
  candidate: ChatScoreSubmission,
  current: ChatScoreSubmission,
): boolean {
  if (candidate.score !== current.score) {
    return candidate.score > current.score;
  }
  return candidate.achievedAt.getTime() < current.achievedAt.getTime();
}

/**
 * Ranks chat-scoped submissions: reduces to best-per-player, orders by
 * `(score desc, achievedAt asc)`, and assigns each distinct Player a 1-based
 * rank equal to its position in the complete ordering (Req 17.3, 17.6). The
 * input is not mutated.
 */
export function rankChatSubmissions(
  submissions: readonly ChatScoreSubmission[],
): ChatRankedEntry[] {
  return reduceToBestPerPlayer(submissions)
    .sort(compareChatEntries)
    .map((entry, index) => ({
      playerId: entry.playerId,
      score: entry.score,
      achievedAt: entry.achievedAt,
      rank: index + 1,
    }));
}

/**
 * Builds a paginated chat-scoped leaderboard page from the full set of recorded
 * submissions (Req 17.3, 17.4, 17.6).
 *
 * Ranking is computed over the complete distinct-Player ordering first, then
 * sliced by `offset`/`limit`. Because the ordering is a deterministic total
 * order, consecutive pages neither overlap nor skip an entry. The requester's
 * rank is reported relative to the whole Chat_Session, independent of which
 * page they fall on.
 */
export function buildChatLeaderboard(
  submissions: readonly ChatScoreSubmission[],
  options: ChatLeaderboardOptions = {},
): ChatLeaderboardPage {
  const offset = normalizeOffset(options.offset);
  const limit = normalizeLimit(options.limit);

  const ranked = rankChatSubmissions(submissions);

  const entries = ranked.slice(offset, offset + limit);

  const requesterEntry =
    options.requesterPlayerId !== undefined
      ? ranked.find((entry) => entry.playerId === options.requesterPlayerId) ??
        null
      : null;

  return {
    total: ranked.length,
    offset,
    limit,
    entries,
    requesterRank: requesterEntry ? requesterEntry.rank : null,
    requesterEntry,
  };
}

/** Coerces an offset to a non-negative integer, defaulting to 0. */
function normalizeOffset(offset?: number): number {
  if (offset === undefined || !Number.isFinite(offset)) {
    return 0;
  }
  return Math.max(0, Math.floor(offset));
}

/** Coerces a limit to a non-negative integer, defaulting to {@link DEFAULT_PAGE_LIMIT}. */
function normalizeLimit(limit?: number): number {
  if (limit === undefined || !Number.isFinite(limit)) {
    return DEFAULT_PAGE_LIMIT;
  }
  return Math.max(0, Math.floor(limit));
}
