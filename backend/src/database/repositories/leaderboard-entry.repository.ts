import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  LeaderboardEntry,
  LeaderboardEntryDocument,
  LeaderboardRange,
} from '../schemas';
import { runWrite, PersistenceError } from '../persistence.error';

/** Bounds the conditional-upsert retry loop that resolves concurrent races. */
const MAX_UPSERT_RETRIES = 5;

/**
 * Data-access for the pre-aggregated `leaderboard_entries` collection. Writes
 * are wrapped so any failure surfaces an error to the caller (Req 14.4).
 */
@Injectable()
export class LeaderboardEntryRepository {
  constructor(
    @InjectModel(LeaderboardEntry.name)
    private readonly model: Model<LeaderboardEntryDocument>,
  ) {}

  /**
   * Folds a player's best-score entry into the one for a given
   * `(game, player, range, bucket)`, keeping the highest score and — on a tie —
   * the earliest achievement (Req 9.3, 9.5).
   *
   * Concurrency-safe (Req 18.3): the merge is performed entirely through
   * **atomic conditional MongoDB updates**, never a read-modify-write, so any
   * interleaving of concurrent submissions to the same entry yields the same
   * result as applying them serially — no update is lost or double-counted.
   * The decision implemented here mirrors the pure {@link mergeBest} helper:
   *
   *   1. A guarded `findOneAndUpdate` raises `bestScore` (and sets `achievedAt`)
   *      only when the incoming score is strictly higher (`bestScore < new`).
   *   2. A second guarded update advances `achievedAt` only when the score is
   *      equal and the existing achievement is later (`achievedAt > new`).
   *   3. If neither matched, the stored entry already dominates and is returned
   *      unchanged.
   *   4. If no entry exists yet, it is inserted; a concurrent insert surfaces a
   *      duplicate-key error, which is handled by retrying the merge against the
   *      now-present row.
   *
   * Each step is a single atomic operation, and the loop converges on the merge
   * fixpoint regardless of arrival order.
   */
  async upsertBest(
    entry: Omit<LeaderboardEntry, 'updatedAt'>,
  ): Promise<LeaderboardEntryDocument> {
    return runWrite('LeaderboardEntry.upsertBest', async () => {
      const key = {
        gameId: entry.gameId,
        playerId: entry.playerId,
        range: entry.range,
        bucket: entry.bucket,
      };

      for (let attempt = 0; attempt < MAX_UPSERT_RETRIES; attempt += 1) {
        // 1. Strictly-higher score: atomically raise bestScore and adopt its
        //    achievedAt. The `$lt` guard makes this a no-op if a concurrent
        //    writer already pushed the score at or above ours.
        const raised = await this.model
          .findOneAndUpdate(
            { ...key, bestScore: { $lt: entry.bestScore } },
            {
              $set: {
                bestScore: entry.bestScore,
                achievedAt: entry.achievedAt,
                telegramId: entry.telegramId,
              },
            },
            { new: true },
          )
          .exec();
        if (raised) {
          return raised;
        }

        // 2. Equal score, earlier achievement: advance achievedAt only so ties
        //    resolve to the earliest achievement (Req 9.5), order-independently.
        const tied = await this.model
          .findOneAndUpdate(
            { ...key, bestScore: entry.bestScore, achievedAt: { $gt: entry.achievedAt } },
            { $set: { achievedAt: entry.achievedAt, telegramId: entry.telegramId } },
            { new: true },
          )
          .exec();
        if (tied) {
          return tied;
        }

        // 3. A stored entry already dominates this submission: return it as-is.
        const existing = await this.model.findOne(key).exec();
        if (existing) {
          return existing;
        }

        // 4. No entry yet: insert. A concurrent insert wins the unique index and
        //    raises a duplicate-key error — retry to merge against that row.
        try {
          return await this.model.create({
            ...key,
            telegramId: entry.telegramId,
            bestScore: entry.bestScore,
            achievedAt: entry.achievedAt,
          });
        } catch (err) {
          if (isDuplicateKeyError(err)) {
            continue;
          }
          throw err;
        }
      }

      throw new Error('upsertBest exhausted retries resolving a concurrent race');
    });
  }

  /** Returns entries for a (game, range, bucket) ordered for ranking (Req 9.1, 9.5). */
  async findRanked(
    gameId: string,
    range: LeaderboardRange,
    bucket: string,
  ): Promise<LeaderboardEntryDocument[]> {
    return this.model
      .find({ gameId, range, bucket })
      .sort({ bestScore: -1, achievedAt: 1 })
      .exec();
  }
}

/** Detects a MongoDB duplicate-key error (code 11000), raw or wrapped. */
function isDuplicateKeyError(err: unknown): boolean {
  const cause = err instanceof PersistenceError ? err.cause : err;
  return (
    typeof cause === 'object' &&
    cause !== null &&
    (cause as { code?: number }).code === 11000
  );
}
