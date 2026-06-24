import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

/**
 * `game_likes` collection — one document per (game, player) like.
 *
 * Likes are modelled as their own collection (rather than a counter) so they
 * are idempotent and reversible: a unique index prevents double-likes and the
 * like count is a cheap `countDocuments`. The requester's own like state is a
 * single keyed lookup.
 */
@Schema({ collection: 'game_likes', timestamps: { createdAt: true, updatedAt: false } })
export class GameLike {
  @Prop({ type: String, required: true })
  gameId!: string;

  @Prop({ type: Types.ObjectId, required: true })
  playerId!: Types.ObjectId;

  createdAt!: Date;
}

export type GameLikeDocument = HydratedDocument<GameLike>;
export const GameLikeSchema = SchemaFactory.createForClass(GameLike);

// One like per player per game; also serves the per-game count query.
GameLikeSchema.index({ gameId: 1, playerId: 1 }, { unique: true });
