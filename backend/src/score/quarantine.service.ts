import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import {
  QuarantinedScoreDocument,
  QuarantinedScoreRepository,
  ScoreRepository,
} from '../database';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import {
  DEFAULT_QUARANTINE_CONFIG,
  QuarantineConfig,
  decideQuarantine,
} from './quarantine.logic';

/** A candidate new personal best being considered for quarantine routing. */
export interface QuarantineCandidate {
  playerId: string;
  telegramId: number;
  gameId: string;
  score: number;
  playTimeMs: number;
  achievedAt: Date;
}

/**
 * Outcome of routing a new personal best: either it stayed `public` (the caller
 * should fold it into the public leaderboard) or it was `quarantined` (routed
 * into the shadow-ban partition; the caller must NOT touch the public board).
 */
export interface QuarantineRouting {
  status: 'public' | 'quarantined';
  /** The computed percentile threshold, when a distribution existed. */
  threshold: number | null;
}

/**
 * Statistical shadow-ban quarantine service (task 5.13, Req 9.1, 9.3, 15.2).
 *
 * Maintains a rolling per-game score distribution (sampled from the persisted
 * `scores`) and routes a new personal best beyond a configured high percentile
 * (e.g. p99.9) into the quarantined partition rather than the public board. A
 * quarantined score is invisible to the public read path yet still visible to
 * its own submitter (the leaderboard service folds it back in for the requester
 * only). An admin then CONFIRMs (ban) or CLEARs (promote to the public board)
 * each quarantined score.
 *
 * The percentile/decision math is the pure {@link decideQuarantine}; this
 * service handles sampling, persistence, and promotion-on-clear.
 */
@Injectable()
export class QuarantineService {
  private readonly logger = new Logger(QuarantineService.name);
  private readonly config: QuarantineConfig = DEFAULT_QUARANTINE_CONFIG;

  constructor(
    private readonly quarantined: QuarantinedScoreRepository,
    private readonly scores: ScoreRepository,
    private readonly leaderboard: LeaderboardService,
  ) {}

  /**
   * Decides whether `candidate` (a fresh personal best) is beyond the per-game
   * high percentile and, if so, persists it to the quarantined partition and
   * reports `quarantined` so the caller skips the public leaderboard update. A
   * routing/persistence failure degrades safely to `public` so a legitimate
   * score is never silently lost (the public path then runs as normal).
   */
  async routeNewBest(
    candidate: QuarantineCandidate,
  ): Promise<QuarantineRouting> {
    try {
      const sample = await this.scores.findRecentGameScores(
        candidate.gameId,
        this.config.rollingSampleSize,
      );

      const decision = decideQuarantine({
        score: candidate.score,
        sample,
        config: this.config,
      });

      if (decision.status !== 'quarantined') {
        return { status: 'public', threshold: decision.threshold };
      }

      await this.quarantined.create({
        playerId: new Types.ObjectId(candidate.playerId),
        telegramId: candidate.telegramId,
        gameId: candidate.gameId,
        score: candidate.score,
        playTimeMs: candidate.playTimeMs,
        achievedAt: candidate.achievedAt,
        percentileThreshold: decision.threshold ?? undefined,
        reviewState: 'pending',
      });

      return { status: 'quarantined', threshold: decision.threshold };
    } catch (err) {
      this.logger.warn(
        `Quarantine routing failed for player ${candidate.playerId} game ${candidate.gameId}; defaulting to public: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return { status: 'public', threshold: null };
    }
  }

  /**
   * Admin review queue: pending quarantined scores, optionally scoped to a
   * game, newest first (task 5.13).
   */
  async listPending(gameId?: string): Promise<QuarantinedScoreDocument[]> {
    return this.quarantined.findForReview(['pending'], gameId);
  }

  /**
   * Admin CONFIRM (ban): marks a pending quarantined score as `confirmed` so it
   * stays off the public board permanently (Req 15.2). Throws
   * {@link NotFoundException} when no pending entry with that id exists.
   */
  async confirm(id: string): Promise<QuarantinedScoreDocument> {
    const updated = await this.quarantined.updateReviewState(id, 'confirmed');
    if (updated === null) {
      throw new NotFoundException({ error: 'QUARANTINED_SCORE_NOT_FOUND' });
    }
    return updated;
  }

  /**
   * Admin CLEAR (promote): marks a pending quarantined score as `cleared` and
   * folds it into the public `leaderboard_entries` board so it ranks publicly
   * (Req 9.1, 9.3). Throws {@link NotFoundException} when no pending entry with
   * that id exists.
   */
  async clear(id: string): Promise<QuarantinedScoreDocument> {
    const updated = await this.quarantined.updateReviewState(id, 'cleared');
    if (updated === null) {
      throw new NotFoundException({ error: 'QUARANTINED_SCORE_NOT_FOUND' });
    }

    await this.leaderboard.updateEntry({
      gameId: updated.gameId,
      playerId: updated.playerId.toString(),
      telegramId: updated.telegramId,
      score: updated.score,
      achievedAt: updated.achievedAt,
    });

    return updated;
  }
}
