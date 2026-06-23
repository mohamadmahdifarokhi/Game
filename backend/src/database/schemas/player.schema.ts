import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/**
 * `players` collection.
 *
 * Identity is keyed by the Telegram user id, which is enforced unique so that
 * exactly one Player record exists per Telegram user (Req 14.3).
 */
@Schema({ collection: 'players', timestamps: true })
export class Player {
  /** Telegram user id — unique across the platform (Req 14.3). */
  @Prop({ type: Number, required: true, unique: true, index: true })
  telegramId!: number;

  @Prop({ type: String, required: false })
  username?: string;

  @Prop({ type: String, required: false })
  firstName?: string;

  @Prop({ type: String, required: false })
  photoUrl?: string;

  /** telegramIds of platform-using contacts, used for Friend_Leaderboard (Req 10). */
  @Prop({ type: [Number], default: [] })
  contacts!: number[];

  // createdAt / updatedAt are managed by the `timestamps` option.
  createdAt!: Date;
  updatedAt!: Date;
}

export type PlayerDocument = HydratedDocument<Player>;
export const PlayerSchema = SchemaFactory.createForClass(Player);

// Explicit unique index on telegramId (Req 14.3).
PlayerSchema.index({ telegramId: 1 }, { unique: true });
