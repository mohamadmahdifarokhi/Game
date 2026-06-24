import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

/**
 * `game_comments` collection — short player comments on a game.
 *
 * `username` is denormalized so the comment list renders without a per-row join
 * to the players collection. `likedBy` holds the player ids who liked the
 * comment so the count and the requester's own like state come from one doc.
 */
@Schema({ collection: 'game_comments', timestamps: { createdAt: true, updatedAt: false } })
export class GameComment {
  @Prop({ type: String, required: true })
  gameId!: string;

  @Prop({ type: Types.ObjectId, required: true })
  playerId!: Types.ObjectId;

  /** Denormalized author handle for join-free rendering. */
  @Prop({ type: String })
  username?: string;

  @Prop({ type: String, required: true })
  text!: string;

  /** Player ids who liked this comment (drives count + requester state). */
  @Prop({ type: [Types.ObjectId], default: [] })
  likedBy!: Types.ObjectId[];

  createdAt!: Date;
}

export type GameCommentDocument = HydratedDocument<GameComment>;
export const GameCommentSchema = SchemaFactory.createForClass(GameComment);

// Comment list for a game, newest first.
GameCommentSchema.index({ gameId: 1, createdAt: -1 });
