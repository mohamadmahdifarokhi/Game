import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

/**
 * `game_favorites` collection — one document per (game, player) favorite.
 *
 * Favorites let a player save games to a personal shortlist. Modelled as its
 * own collection so the player's favorites list is a single indexed query and
 * toggling is idempotent via the unique index.
 */
@Schema({ collection: 'game_favorites', timestamps: { createdAt: true, updatedAt: false } })
export class GameFavorite {
  @Prop({ type: String, required: true })
  gameId!: string;

  @Prop({ type: Types.ObjectId, required: true })
  playerId!: Types.ObjectId;

  createdAt!: Date;
}

export type GameFavoriteDocument = HydratedDocument<GameFavorite>;
export const GameFavoriteSchema = SchemaFactory.createForClass(GameFavorite);

// One favorite per player per game.
GameFavoriteSchema.index({ gameId: 1, playerId: 1 }, { unique: true });
// A player's favorites list, newest first.
GameFavoriteSchema.index({ playerId: 1, createdAt: -1 });
