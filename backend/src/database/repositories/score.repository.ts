import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Score, ScoreDocument } from '../schemas';
import { runWrite } from '../persistence.error';

/**
 * Data-access for the `scores` collection. Writes are wrapped so any failure
 * surfaces an error to the caller (Req 14.4).
 */
@Injectable()
export class ScoreRepository {
  constructor(
    @InjectModel(Score.name)
    private readonly model: Model<ScoreDocument>,
  ) {}

  /**
   * Persists an accepted score with player id, game id, score, and timestamp
   * (Req 14.2).
   */
  async create(score: Partial<Score>): Promise<ScoreDocument> {
    return runWrite('Score.create', () => this.model.create(score));
  }

  /** Returns the player's highest score for a game, or null if none (Req 6.4, 6.5). */
  async findPersonalBest(
    playerId: string,
    gameId: string,
  ): Promise<ScoreDocument | null> {
    return this.model
      .findOne({ playerId, gameId })
      .sort({ score: -1, createdAt: 1 })
      .exec();
  }

  /**
   * Returns the score values of the most recent accepted submissions for a
   * game (newest first), capped at `limit`. Forms the rolling per-game score
   * distribution the statistical shadow-ban quarantine samples to compute its
   * high-percentile boundary (task 5.13, Req 9.1, 9.3, 15.2).
   */
  async findRecentGameScores(gameId: string, limit: number): Promise<number[]> {
    const docs = await this.model
      .find({ gameId }, { score: 1 })
      .sort({ createdAt: -1 })
      .limit(limit)
      .exec();
    return docs
      .map((doc) => doc.score)
      .filter((s): s is number => typeof s === 'number');
  }

  /**
   * Returns the creation timestamps of the player's most recent accepted
   * submissions across all games (newest first), capped at `limit`. Used by the
   * heuristic rate limiter to count submissions within a rolling window
   * (task 5.11, Req 15.1–15.4).
   */
  async findRecentSubmissionTimestamps(
    playerId: string,
    limit: number,
  ): Promise<number[]> {
    const docs = await this.model
      .find({ playerId }, { createdAt: 1 })
      .sort({ createdAt: -1 })
      .limit(limit)
      .exec();
    return docs
      .map((doc) => doc.createdAt?.getTime())
      .filter((t): t is number => typeof t === 'number');
  }
}
