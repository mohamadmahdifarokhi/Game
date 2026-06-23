import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { Surface, SUPPORTED_SURFACES } from '../bot/surface';

/**
 * `chat_sessions` collection.
 *
 * A Chat_Session is the persistent, chat-scoped competition created when an
 * Inline_Game_Message is posted into a group or channel (Req 17.1). It is keyed
 * by `(gameId, surface, chatId)` so the same Game posted into the same chat
 * resolves to exactly one session. Unlike the per-Player real-time
 * {@link MultiplayerSession} of Requirement 7, a Chat_Session has **no
 * participant cap**: it accepts Score submissions from an unbounded number of
 * distinct Players (Req 17.2, 17.5).
 */
@Schema({ collection: 'chat_sessions', timestamps: { createdAt: true, updatedAt: false } })
export class ChatSession {
  @Prop({ type: String, required: true })
  gameId!: string;

  /** Originating Surface the Inline_Game_Message was posted into (Req 17.1). */
  @Prop({ type: String, required: true, enum: [...SUPPORTED_SURFACES] })
  surface!: Surface;

  /**
   * Telegram chat identifier of the originating group/channel. Stored as a
   * string so 64-bit chat ids are represented losslessly.
   */
  @Prop({ type: String, required: true })
  chatId!: string;

  createdAt!: Date;
}

export type ChatSessionDocument = HydratedDocument<ChatSession>;
export const ChatSessionSchema = SchemaFactory.createForClass(ChatSession);

// Exactly one Chat_Session per (game, surface, chat) — the natural session key
// (Req 17.1). The unique index also makes concurrent "ensure" inserts safe.
ChatSessionSchema.index(
  { gameId: 1, surface: 1, chatId: 1 },
  { unique: true },
);

/**
 * `chat_session_scores` collection.
 *
 * Append-only record of every accepted Score submission within a Chat_Session
 * (Req 17.2). Each submission from each participating Player is persisted as its
 * own document so no submission is ever dropped regardless of how many Players
 * participate. The chat-scoped ranking (task 17.3) reads from this collection;
 * it is kept distinct from both the global `leaderboard_entries` and the
 * real-time `multiplayer_sessions` rankings (Req 17.5).
 */
@Schema({
  collection: 'chat_session_scores',
  timestamps: { createdAt: true, updatedAt: false },
})
export class ChatSessionScore {
  @Prop({ type: Types.ObjectId, required: true, index: true })
  chatSessionId!: Types.ObjectId;

  @Prop({ type: String, required: true })
  gameId!: string;

  @Prop({ type: String, required: true, enum: [...SUPPORTED_SURFACES] })
  surface!: Surface;

  @Prop({ type: String, required: true })
  chatId!: string;

  @Prop({ type: Types.ObjectId, required: true })
  playerId!: Types.ObjectId;

  @Prop({ type: Number, required: true })
  score!: number;

  @Prop({ type: Number, required: true })
  playTimeMs!: number;

  /** When the score was achieved; drives ranking tie-breaks (Req 17.6). */
  @Prop({ type: Date, required: true })
  achievedAt!: Date;

  createdAt!: Date;
}

export type ChatSessionScoreDocument = HydratedDocument<ChatSessionScore>;
export const ChatSessionScoreSchema =
  SchemaFactory.createForClass(ChatSessionScore);

// Chat-scoped ranking read path: order by score desc, tie-break by achievedAt
// asc, scoped to one session (Req 17.3, 17.6).
ChatSessionScoreSchema.index({ chatSessionId: 1, score: -1, achievedAt: 1 });
// Per-(game, surface, chat) ranking read path (Req 17.3).
ChatSessionScoreSchema.index({
  gameId: 1,
  surface: 1,
  chatId: 1,
  score: -1,
  achievedAt: 1,
});
// Per-player lookup within a session (requester rank, Req 17.4).
ChatSessionScoreSchema.index({ chatSessionId: 1, playerId: 1, score: -1 });
