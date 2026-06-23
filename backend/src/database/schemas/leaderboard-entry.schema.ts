import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type LeaderboardRange = 'daily' | 'weekly' | 'alltime';

/**
 * `leaderboard_entries` collection.
 *
 * Pre-aggregated best-score entries for fast leaderboard reads (Req 9, 10).
 * `telegramId` is denormalized to allow friend filtering without joins.
 */
@Schema({ collection: 'leaderboard_entries', timestamps: { createdAt: false, updatedAt: true } })
export class LeaderboardEntry {
  @Prop({ type: String, required: true })
  gameId!: string;

  @Prop({ type: Types.ObjectId, required: true })
  playerId!: Types.ObjectId;

  /** Denormalized for friend filtering without joins (Req 10). */
  @Prop({ type: Number, required: true })
  telegramId!: number;

  @Prop({ type: String, required: true, enum: ['daily', 'weekly', 'alltime'] })
  range!: LeaderboardRange;

  /** Bucket key, e.g. '2024-06-10' (daily), '2024-W24' (weekly), 'ALL' (alltime). */
  @Prop({ type: String, required: true })
  bucket!: string;

  @Prop({ type: Number, required: true })
  bestScore!: number;

  @Prop({ type: Date, required: true })
  achievedAt!: Date;

  updatedAt!: Date;
}

export type LeaderboardEntryDocument = HydratedDocument<LeaderboardEntry>;
export const LeaderboardEntrySchema =
  SchemaFactory.createForClass(LeaderboardEntry);

// Leaderboard read path: scoped by game/range/bucket, ordered by score desc then
// achievedAt asc for tie-breaking (Req 9.1, 9.4, 9.5).
LeaderboardEntrySchema.index({
  gameId: 1,
  range: 1,
  bucket: 1,
  bestScore: -1,
  achievedAt: 1,
});
// One entry per player per (game, range, bucket).
LeaderboardEntrySchema.index(
  { gameId: 1, playerId: 1, range: 1, bucket: 1 },
  { unique: true },
);
