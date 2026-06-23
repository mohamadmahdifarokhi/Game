import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { RejectedScore, RejectedScoreDocument } from '../schemas';
import { runWrite } from '../persistence.error';

/**
 * Data-access for the `rejected_scores` anti-cheat audit collection. Writes are
 * wrapped so any failure surfaces an error to the caller (Req 14.4).
 */
@Injectable()
export class RejectedScoreRepository {
  constructor(
    @InjectModel(RejectedScore.name)
    private readonly model: Model<RejectedScoreDocument>,
  ) {}

  /** Records a rejected score event for anti-cheat audit (Req 15.2, 15.4). */
  async create(
    rejection: Partial<RejectedScore>,
  ): Promise<RejectedScoreDocument> {
    return runWrite('RejectedScore.create', () =>
      this.model.create(rejection),
    );
  }
}
