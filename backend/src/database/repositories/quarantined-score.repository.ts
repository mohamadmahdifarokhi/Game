import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  QuarantinedScore,
  QuarantinedScoreDocument,
  QuarantineReviewState,
} from '../schemas';
import { runWrite } from '../persistence.error';

/**
 * Data-access for the `quarantined_scores` shadow-ban partition (task 5.13,
 * Req 9.1, 9.3, 15.2). A quarantined score is withheld from the public board
 * but persisted here so it stays visible to its own submitter and is available
 * for admin review (CONFIRM/CLEAR). Writes are wrapped so any failure surfaces
 * an error to the caller (Req 14.4).
 */
@Injectable()
export class QuarantinedScoreRepository {
  constructor(
    @InjectModel(QuarantinedScore.name)
    private readonly model: Model<QuarantinedScoreDocument>,
  ) {}

  /** Records a newly quarantined score in the `pending` review state. */
  async create(
    entry: Partial<QuarantinedScore>,
  ): Promise<QuarantinedScoreDocument> {
    return runWrite('QuarantinedScore.create', () => this.model.create(entry));
  }

  /** Returns a quarantined score by id, or null if absent. */
  async findById(id: string): Promise<QuarantinedScoreDocument | null> {
    return this.model.findById(id).exec();
  }

  /**
   * Returns a player's quarantined scores for a game in the given review
   * state(s), newest first. Used to fold the submitter's own shadow-banned
   * scores into the view only they can see (Req 9.1, 9.3, 15.2).
   */
  async findForPlayer(
    gameId: string,
    playerId: string,
    reviewStates: QuarantineReviewState[] = ['pending'],
  ): Promise<QuarantinedScoreDocument[]> {
    return this.model
      .find({
        gameId,
        playerId: new Types.ObjectId(playerId),
        reviewState: { $in: reviewStates },
      })
      .sort({ score: -1, achievedAt: 1 })
      .exec();
  }

  /**
   * Returns the admin review queue: quarantined scores in the given review
   * state(s), optionally filtered to one game, newest first.
   */
  async findForReview(
    reviewStates: QuarantineReviewState[] = ['pending'],
    gameId?: string,
  ): Promise<QuarantinedScoreDocument[]> {
    const filter: Record<string, unknown> = {
      reviewState: { $in: reviewStates },
    };
    if (gameId !== undefined) {
      filter.gameId = gameId;
    }
    return this.model.find(filter).sort({ createdAt: -1 }).exec();
  }

  /**
   * Transitions a quarantined score's review state (admin CONFIRM/CLEAR). Only
   * a `pending` entry is updated so a double review is a no-op; returns the
   * updated document, or null when no pending entry with that id exists.
   */
  async updateReviewState(
    id: string,
    reviewState: QuarantineReviewState,
  ): Promise<QuarantinedScoreDocument | null> {
    return runWrite('QuarantinedScore.updateReviewState', () =>
      this.model
        .findOneAndUpdate(
          { _id: id, reviewState: 'pending' },
          { $set: { reviewState } },
          { new: true },
        )
        .exec(),
    );
  }
}
