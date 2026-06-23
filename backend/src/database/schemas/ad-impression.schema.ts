import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type AdType = 'interstitial' | 'rewarded';
export type AdImpressionStatus = 'shown' | 'load_failed' | 'rewarded';

/**
 * `ad_impressions` collection.
 *
 * Records every displayed advertisement and load failure with the game id,
 * player id, and ad type (Req 11.4, 11.5).
 */
@Schema({ collection: 'ad_impressions', timestamps: { createdAt: true, updatedAt: false } })
export class AdImpression {
  @Prop({ type: Types.ObjectId, required: true })
  playerId!: Types.ObjectId;

  @Prop({ type: String, required: true })
  gameId!: string;

  @Prop({ type: String, required: true, enum: ['interstitial', 'rewarded'] })
  adType!: AdType;

  @Prop({
    type: String,
    required: true,
    enum: ['shown', 'load_failed', 'rewarded'],
  })
  status!: AdImpressionStatus;

  @Prop({ type: Boolean, required: false })
  rewardGranted?: boolean;

  createdAt!: Date;
}

export type AdImpressionDocument = HydratedDocument<AdImpression>;
export const AdImpressionSchema = SchemaFactory.createForClass(AdImpression);

// Frequency-capping lookups by most-recent impression per player (Req 11.2).
AdImpressionSchema.index({ playerId: 1, createdAt: -1 });
