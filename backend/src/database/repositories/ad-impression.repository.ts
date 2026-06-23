import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AdImpression, AdImpressionDocument } from '../schemas';
import { runWrite } from '../persistence.error';

/**
 * Data-access for the `ad_impressions` collection. Writes are wrapped so any
 * failure surfaces an error to the caller (Req 14.4).
 */
@Injectable()
export class AdImpressionRepository {
  constructor(
    @InjectModel(AdImpression.name)
    private readonly model: Model<AdImpressionDocument>,
  ) {}

  /** Records a displayed advertisement or load failure (Req 11.4, 11.5). */
  async create(impression: Partial<AdImpression>): Promise<AdImpressionDocument> {
    return runWrite('AdImpression.create', () =>
      this.model.create(impression),
    );
  }

  /** Most recent impression for frequency-capping checks (Req 11.2). */
  async findLatestByPlayer(
    playerId: string,
    adType?: AdImpression['adType'],
  ): Promise<AdImpressionDocument | null> {
    const filter: Record<string, unknown> = { playerId };
    if (adType) {
      filter.adType = adType;
    }
    return this.model.findOne(filter).sort({ createdAt: -1 }).exec();
  }
}
