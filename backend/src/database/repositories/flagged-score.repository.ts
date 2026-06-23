import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { FlaggedScore, FlaggedScoreDocument } from '../schemas';
import { runWrite } from '../persistence.error';

/**
 * Data-access for the `flagged_scores` heuristic anomaly audit collection
 * (task 5.11, Req 15.1–15.4). A flagged score is accepted and persisted to the
 * board; this records the soft-signal event for review. Writes are wrapped so
 * any failure surfaces an error to the caller (Req 14.4).
 */
@Injectable()
export class FlaggedScoreRepository {
  constructor(
    @InjectModel(FlaggedScore.name)
    private readonly model: Model<FlaggedScoreDocument>,
  ) {}

  /** Records a flagged-score anomaly event for anti-cheat review (task 5.11). */
  async create(flag: Partial<FlaggedScore>): Promise<FlaggedScoreDocument> {
    return runWrite('FlaggedScore.create', () => this.model.create(flag));
  }
}
