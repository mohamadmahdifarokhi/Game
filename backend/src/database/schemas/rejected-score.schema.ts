import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type RejectionReason =
  | 'SCORE_OUT_OF_RANGE'
  | 'PLAYTIME_TOO_SHORT'
  | 'BAD_SIGNATURE'
  | 'INVALID_SESSION'
  | 'SESSION_CONSUMED'
  | 'SESSION_MISMATCH'
  | 'REPLAY_MISMATCH'
  | 'RATE_LIMIT_EXCEEDED';

/**
 * `rejected_scores` collection.
 *
 * Anti-cheat audit trail recording score submissions rejected for being out of
 * range, too fast, improperly signed (Req 15.2, 15.4), or referencing an
 * invalid/consumed/mismatched server-authoritative session (task 5.7).
 */
@Schema({ collection: 'rejected_scores', timestamps: { createdAt: true, updatedAt: false } })
export class RejectedScore {
  @Prop({ type: Types.ObjectId, required: true })
  playerId!: Types.ObjectId;

  @Prop({ type: String, required: true })
  gameId!: string;

  @Prop({ type: Number, required: true })
  submittedScore!: number;

  @Prop({
    type: String,
    required: true,
    enum: [
      'SCORE_OUT_OF_RANGE',
      'PLAYTIME_TOO_SHORT',
      'BAD_SIGNATURE',
      'INVALID_SESSION',
      'SESSION_CONSUMED',
      'SESSION_MISMATCH',
      'REPLAY_MISMATCH',
      'RATE_LIMIT_EXCEEDED',
    ],
  })
  reason!: RejectionReason;

  createdAt!: Date;
}

export type RejectedScoreDocument = HydratedDocument<RejectedScore>;
export const RejectedScoreSchema = SchemaFactory.createForClass(RejectedScore);
