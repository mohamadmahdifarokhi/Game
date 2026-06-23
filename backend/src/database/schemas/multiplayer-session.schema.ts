import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type SessionState = 'LOBBY' | 'IN_PROGRESS' | 'RESOLVED';
export type ParticipantStatus = 'JOINED' | 'FINISHED' | 'INCOMPLETE';

/** Embedded participant record for a multiplayer session (Req 7). */
@Schema({ _id: false })
export class SessionParticipant {
  @Prop({ type: Types.ObjectId, required: true })
  playerId!: Types.ObjectId;

  @Prop({ type: Number, required: false })
  finalScore?: number;

  @Prop({
    type: String,
    required: true,
    enum: ['JOINED', 'FINISHED', 'INCOMPLETE'],
    default: 'JOINED',
  })
  status!: ParticipantStatus;
}

export const SessionParticipantSchema =
  SchemaFactory.createForClass(SessionParticipant);

/** Embedded resolved ranking entry (Req 7.5). */
@Schema({ _id: false })
export class RankedResult {
  @Prop({ type: Types.ObjectId, required: true })
  playerId!: Types.ObjectId;

  @Prop({ type: Number, required: true })
  rank!: number;

  @Prop({ type: Number, required: false, default: null })
  score!: number | null;
}

export const RankedResultSchema = SchemaFactory.createForClass(RankedResult);

/**
 * `multiplayer_sessions` collection.
 *
 * `joinRef` is a unique shareable token that resolves to exactly one session
 * (Req 7.1).
 */
@Schema({
  collection: 'multiplayer_sessions',
  timestamps: { createdAt: true, updatedAt: false },
})
export class MultiplayerSession {
  @Prop({ type: String, required: true })
  gameId!: string;

  /** Unique shareable join token (Req 7.1). */
  @Prop({ type: String, required: true, unique: true, index: true })
  joinRef!: string;

  @Prop({ type: Types.ObjectId, required: true })
  hostPlayerId!: Types.ObjectId;

  @Prop({ type: Number, required: true })
  maxPlayers!: number;

  @Prop({
    type: String,
    required: true,
    enum: ['LOBBY', 'IN_PROGRESS', 'RESOLVED'],
    default: 'LOBBY',
  })
  state!: SessionState;

  @Prop({ type: [SessionParticipantSchema], default: [] })
  participants!: SessionParticipant[];

  @Prop({ type: [RankedResultSchema], required: false })
  ranking?: RankedResult[];

  createdAt!: Date;

  @Prop({ type: Date, required: false })
  resolvedAt?: Date;
}

export type MultiplayerSessionDocument = HydratedDocument<MultiplayerSession>;
export const MultiplayerSessionSchema =
  SchemaFactory.createForClass(MultiplayerSession);

// Unique join reference resolves to exactly one session (Req 7.1).
MultiplayerSessionSchema.index({ joinRef: 1 }, { unique: true });
