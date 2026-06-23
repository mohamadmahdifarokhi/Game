import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

/**
 * `scores` collection.
 *
 * Each accepted score submission is persisted with the player identifier, game
 * identifier, score value, and creation timestamp (Req 14.2). `createdAt` is
 * also used for leaderboard tie-breaking and range bucketing (Req 9.5).
 */
@Schema({ collection: 'scores', timestamps: { createdAt: true, updatedAt: false } })
export class Score {
  @Prop({ type: Types.ObjectId, required: true, index: true })
  playerId!: Types.ObjectId;

  @Prop({ type: String, required: true })
  gameId!: string;

  @Prop({ type: Number, required: true })
  score!: number;

  @Prop({ type: Number, required: true })
  playTimeMs!: number;

  /** Set only for multiplayer submissions. */
  @Prop({ type: Types.ObjectId, required: false })
  sessionId?: Types.ObjectId;

  createdAt!: Date;
}

export type ScoreDocument = HydratedDocument<Score>;
export const ScoreSchema = SchemaFactory.createForClass(Score);

// Leaderboard read path: order by score desc, tie-break by createdAt asc (Req 9.1, 9.5).
ScoreSchema.index({ gameId: 1, score: -1, createdAt: 1 });
// Personal-best lookup (Req 6.4, 6.5).
ScoreSchema.index({ playerId: 1, gameId: 1 });
