import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

/**
 * Review state of a quarantined score (task 5.13, Req 9.1, 9.3, 15.2). Mirrors
 * `QuarantineReviewState` in `score/quarantine.logic.ts`.
 *
 * - `pending`   — awaiting admin review; shadow-banned in the meantime.
 * - `confirmed` — admin confirmed it as illegitimate (banned); kept off the
 *   public board permanently.
 * - `cleared`   — admin cleared it as legitimate; promoted to the public board.
 */
export type QuarantineReviewState = 'pending' | 'confirmed' | 'cleared';

/**
 * `quarantined_scores` collection.
 *
 * Statistical shadow-ban quarantine partition (task 5.13, Req 9.1, 9.3, 15.2).
 * A score beyond the configured high per-game percentile is routed here instead
 * of folding into the public `leaderboard_entries` board: it stays invisible to
 * the public read path yet remains visible to its own submitter. An admin
 * later CONFIRMs (ban) or CLEARs (promote to the public board) each entry; the
 * `reviewState` records that disposition. `telegramId` and `achievedAt` are
 * denormalized so a cleared score can be folded into the public board without a
 * join.
 */
@Schema({ collection: 'quarantined_scores', timestamps: { createdAt: true, updatedAt: true } })
export class QuarantinedScore {
  @Prop({ type: Types.ObjectId, required: true })
  playerId!: Types.ObjectId;

  /** Denormalized for folding a cleared score into the public board (Req 9, 10). */
  @Prop({ type: Number, required: true })
  telegramId!: number;

  @Prop({ type: String, required: true })
  gameId!: string;

  @Prop({ type: Number, required: true })
  score!: number;

  @Prop({ type: Number, required: true })
  playTimeMs!: number;

  /** When the score was achieved; drives bucketing/tie-breaking on promotion. */
  @Prop({ type: Date, required: true })
  achievedAt!: Date;

  /** The percentile threshold the score exceeded at quarantine time (audit). */
  @Prop({ type: Number, required: false })
  percentileThreshold?: number;

  @Prop({
    type: String,
    required: true,
    enum: ['pending', 'confirmed', 'cleared'],
    default: 'pending',
  })
  reviewState!: QuarantineReviewState;

  createdAt!: Date;
  updatedAt!: Date;
}

export type QuarantinedScoreDocument = HydratedDocument<QuarantinedScore>;
export const QuarantinedScoreSchema =
  SchemaFactory.createForClass(QuarantinedScore);

// Submitter's own quarantine view: their pending entries for a game (Req 9.1, 9.3).
QuarantinedScoreSchema.index({ gameId: 1, playerId: 1, reviewState: 1 });
// Admin review queue: pending entries for a game, newest first.
QuarantinedScoreSchema.index({ reviewState: 1, gameId: 1, createdAt: -1 });
