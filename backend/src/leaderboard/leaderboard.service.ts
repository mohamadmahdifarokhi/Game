import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import type {
  LeaderboardEntry as LeaderboardEntryDTO,
  LeaderboardResponse,
  LeaderboardScope,
  LeaderboardRange,
} from '@tmg/shared-types';
import {
  LeaderboardEntryDocument,
  LeaderboardEntryRepository,
  PlayerRepository,
  QuarantinedScoreRepository,
} from '../database';
import {
  RankableEntry,
  RankedEntry,
  bucketsForScore,
  compareEntries,
  computeRequesterStanding,
  isWithinRange,
  rangeBucket,
  rankEntries,
} from './leaderboard.logic';
import { computeFriendScopedRanking } from './friend-scope';

/** Default number of top entries returned in a leaderboard page (Req 9.1). */
const DEFAULT_TOP_LIMIT = 50;

/** Inputs needed to fold a new personal best into the leaderboard aggregates. */
export interface LeaderboardUpdate {
  gameId: string;
  /** Player record id (stringified ObjectId). */
  playerId: string;
  /** Telegram user id, denormalized onto entries for friend filtering (Req 10). */
  telegramId: number;
  /** The player's new best score for the game. */
  score: number;
  /** When the score was achieved; drives bucketing and tie-breaking. */
  achievedAt: Date;
}

/** Parameters for a leaderboard query (`GET /leaderboards/:gameId`). */
export interface LeaderboardQuery {
  gameId: string;
  scope: LeaderboardScope;
  range: LeaderboardRange;
  /** Requesting player's record id, for rank/score computation (Req 9.2). */
  requesterPlayerId: string;
  /** Requesting player's Telegram id, for friend-scope membership (Req 10). */
  requesterTelegramId: number;
  /** Max number of top entries to return; defaults to {@link DEFAULT_TOP_LIMIT}. */
  limit?: number;
  /**
   * Clock used to resolve `daily`/`weekly` buckets; defaults to now. Injectable
   * for deterministic tests.
   */
  now?: Date;
}

/**
 * Leaderboard Service (Req 9, 10). Serves global and friend-scoped rankings for
 * a game over daily/weekly/all-time windows, and maintains the pre-aggregated
 * `leaderboard_entries` collection as new personal bests are recorded.
 *
 * Ordering, tie-breaking, bucketing, and membership filtering live in the pure
 * helpers in `leaderboard.logic.ts`; this service handles persistence and DTO
 * shaping only. Friend scope is completed in task 7.5 — this service implements
 * global scope and structures the query path so friend membership plugs in via
 * {@link resolveMembership}.
 */
@Injectable()
export class LeaderboardService {
  constructor(
    private readonly entries: LeaderboardEntryRepository,
    private readonly players: PlayerRepository,
    private readonly quarantined: QuarantinedScoreRepository,
  ) {}

  /**
   * Folds a player's new personal best into the daily, weekly, and all-time
   * `leaderboard_entries` for the game (Req 9.3, 9.4). Each (range, bucket)
   * entry is upserted keeping the highest score and earliest achievement, so a
   * score that does not beat the window's existing best leaves it unchanged.
   *
   * Called by the Score Service after it records a new personal best.
   */
  async updateEntry(update: LeaderboardUpdate): Promise<void> {
    const playerId = new Types.ObjectId(update.playerId);
    await Promise.all(
      bucketsForScore(update.achievedAt).map(({ range, bucket }) =>
        this.entries.upsertBest({
          gameId: update.gameId,
          playerId,
          telegramId: update.telegramId,
          range,
          bucket,
          bestScore: update.score,
          achievedAt: update.achievedAt,
        }),
      ),
    );
  }

  /**
   * Returns the leaderboard for a game over a range and scope (Req 9.1, 9.2,
   * 9.4, 9.5, 10.1–10.3). Entries are ranked by `(score desc, achievedAt asc)`;
   * the response carries the top entries plus the requester's rank and score
   * (or `null` when the requester has no qualifying entry).
   */
  async getLeaderboard(query: LeaderboardQuery): Promise<LeaderboardResponse> {
    const now = query.now ?? new Date();
    const bucket = rangeBucket(query.range, now);
    const limit = query.limit ?? DEFAULT_TOP_LIMIT;

    const docs = await this.entries.findRanked(query.gameId, query.range, bucket);
    // The public board never contains quarantined scores (they are routed to a
    // separate partition at submission time). Fold the requester's OWN
    // quarantined scores back in so a shadow-banned player still sees their own
    // standing while it stays invisible to everyone else (task 5.13, Req 9.1,
    // 9.3, 15.2).
    const ownQuarantined = await this.requesterQuarantinedEntries(query, now);

    // Sort defensively so the ranking helpers always see the canonical
    // `(score desc, achievedAt asc)` ordering regardless of repository order.
    const rankable = mergeRequesterEntries(
      docs.map(toRankable),
      ownQuarantined,
      query.requesterPlayerId,
    ).sort(compareEntries);

    if (query.scope === 'friends') {
      return this.buildFriendResponse(query, rankable, limit);
    }
    return this.buildGlobalResponse(query, rankable, limit);
  }

  /**
   * Resolves the requesting player's own pending quarantined scores for the
   * queried game and folds those that fall within the requested range window
   * into {@link RankableEntry} shape. These are visible only to the submitter
   * (task 5.13, Req 9.1, 9.3, 15.2); other players never see them. A lookup
   * failure degrades to an empty list so the public board still renders.
   */
  private async requesterQuarantinedEntries(
    query: LeaderboardQuery,
    now: Date,
  ): Promise<RankableEntry[]> {
    try {
      const docs = await this.quarantined.findForPlayer(
        query.gameId,
        query.requesterPlayerId,
        ['pending'],
      );
      return docs
        .filter((doc) => isWithinRange(query.range, doc.achievedAt, now))
        .map((doc) => ({
          playerId: doc.playerId.toString(),
          telegramId: doc.telegramId,
          score: doc.score,
          achievedAt: doc.achievedAt,
        }));
    } catch {
      return [];
    }
  }

  /**
   * Builds a global-scope response: ranks the complete set of entries and
   * reports the requester's standing within that complete ordering (Req 9.1,
   * 9.2, 9.5).
   */
  private buildGlobalResponse(
    query: LeaderboardQuery,
    rankable: RankableEntry[],
    limit: number,
  ): LeaderboardResponse {
    const ranked = rankEntries(rankable);
    return {
      scope: query.scope,
      range: query.range,
      top: ranked.slice(0, limit).map(toEntryDTO),
      me: computeRequesterStanding(ranked, query.requesterPlayerId),
    };
  }

  /**
   * Builds a friend-scope response (Req 10.1–10.3). Reads the requester's
   * platform-using contacts and delegates membership/ranking to the pure
   * {@link computeFriendScopedRanking}, then maps its result to the DTO. The
   * requester's `score` is taken from their scoped entry when present, else
   * `null` (they have no recorded score in the window).
   */
  private async buildFriendResponse(
    query: LeaderboardQuery,
    rankable: RankableEntry[],
    limit: number,
  ): Promise<LeaderboardResponse> {
    const requester = await this.players.findById(query.requesterPlayerId);
    const contactTelegramIds = requester?.contacts ?? [];

    const scoped = computeFriendScopedRanking(rankable, {
      requesterTelegramId: query.requesterTelegramId,
      contactTelegramIds,
      telegramIdOf: (entry) => entry.telegramId,
    });

    const top = scoped.ranking
      .slice(0, limit)
      .map(({ rank, entry }) => toEntryDTO({ ...entry, rank }));

    const requesterEntry = scoped.requesterInRanking
      ? scoped.ranking.find(
          (r) => r.entry.playerId === query.requesterPlayerId,
        )
      : undefined;
    const me = requesterEntry
      ? { rank: requesterEntry.rank, score: requesterEntry.entry.score }
      : null;

    return {
      scope: query.scope,
      range: query.range,
      top,
      me,
    };
  }
}

/** Maps a persisted entry document to the pure ranking shape. */
function toRankable(doc: LeaderboardEntryDocument): RankableEntry {
  return {
    playerId: doc.playerId.toString(),
    telegramId: doc.telegramId,
    score: doc.bestScore,
    achievedAt: doc.achievedAt,
  };
}

/**
 * Folds the requester's own quarantined entries into the public set, keeping
 * the single best standing for the requester (task 5.13). The requester may
 * already have a public entry (an earlier, non-quarantined best); their
 * shadow-banned higher score should still surface to them, so we keep the
 * best-by-ranking entry among the requester's public + quarantined standings
 * and leave every other player's entries untouched.
 */
function mergeRequesterEntries(
  publicEntries: readonly RankableEntry[],
  requesterQuarantined: readonly RankableEntry[],
  requesterPlayerId: string,
): RankableEntry[] {
  if (requesterQuarantined.length === 0) {
    return [...publicEntries];
  }
  const others = publicEntries.filter((e) => e.playerId !== requesterPlayerId);
  const requesterCandidates = [
    ...publicEntries.filter((e) => e.playerId === requesterPlayerId),
    ...requesterQuarantined,
  ].sort(compareEntries);
  // The first after sorting is the requester's best standing.
  const best = requesterCandidates[0];
  return best ? [...others, best] : others;
}

/** Maps a ranked entry to the wire DTO (design: Leaderboard Service contract). */
function toEntryDTO(entry: RankedEntry): LeaderboardEntryDTO {
  return {
    playerId: entry.playerId,
    username: entry.username,
    score: entry.score,
    rank: entry.rank,
    achievedAt: entry.achievedAt.toISOString(),
  };
}
