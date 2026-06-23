import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

/**
 * Heuristic anomaly signals that can flag a submission (task 5.11, Req 15.1–15.4).
 * Mirrors `AnomalyReason` in `score/anomaly.logic.ts`.
 */
export type FlaggedScoreReason =
  | 'IMPOSSIBLE_SCORE_RATE'
  | 'SUBHUMAN_REACTION'
  | 'SCORE_JUMP';

/**
 * `flagged_scores` collection.
 *
 * Anti-cheat soft-signal audit trail (task 5.11, Req 15.1–15.4). Unlike
 * `rejected_scores` — submissions the pipeline hard-rejected — a flagged score
 * is still **accepted and persisted**; the heuristic anomaly detector merely
 * recorded it for later review along with the computed `anomalyScore` and the
 * set of triggered `reasons`.
 */
@Schema({ collection: 'flagged_scores', timestamps: { createdAt: true, updatedAt: false } })
export class FlaggedScore {
  @Prop({ type: Types.ObjectId, required: true })
  playerId!: Types.ObjectId;

  @Prop({ type: String, required: true })
  gameId!: string;

  @Prop({ type: Number, required: true })
  submittedScore!: number;

  @Prop({ type: Number, required: true })
  playTimeMs!: number;

  /** Combined heuristic anomaly score in `[0, 1]` (task 5.11). */
  @Prop({ type: Number, required: true })
  anomalyScore!: number;

  @Prop({
    type: [String],
    required: true,
    enum: ['IMPOSSIBLE_SCORE_RATE', 'SUBHUMAN_REACTION', 'SCORE_JUMP'],
  })
  reasons!: FlaggedScoreReason[];

  createdAt!: Date;
}

export type FlaggedScoreDocument = HydratedDocument<FlaggedScore>;
export const FlaggedScoreSchema = SchemaFactory.createForClass(FlaggedScore);
