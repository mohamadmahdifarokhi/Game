import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import type { GameCategory } from '@tmg/shared-types';
import type { ValidationMode } from '@tmg/shared-types';

const GAME_CATEGORIES: GameCategory[] = [
  'reflex',
  'puzzle',
  'arcade',
  'memory',
  'precision',
  'word',
  'rhythm',
];

/** Embedded scoring bounds used for anti-cheat range checks (Req 15.1). */
@Schema({ _id: false })
export class ScoreRange {
  @Prop({ type: Number, required: true })
  min!: number;

  @Prop({ type: Number, required: true })
  max!: number;
}

export const ScoreRangeSchema = SchemaFactory.createForClass(ScoreRange);

/**
 * `games` collection.
 *
 * The `_id` is the stable, human-readable gameId (e.g. "tap-rush"). Disabled
 * games are excluded from the catalog (Req 5.4) and the catalog is ordered by
 * `rank` (Req 5.3).
 */
@Schema({ collection: 'games', _id: false, timestamps: { createdAt: true, updatedAt: false } })
export class Game {
  /** Stable gameId, e.g. "tap-rush". */
  @Prop({ type: String, required: true })
  _id!: string;

  @Prop({ type: String, required: true })
  name!: string;

  @Prop({ type: String, required: true })
  description!: string;

  @Prop({ type: String, required: true, enum: GAME_CATEGORIES })
  category!: GameCategory;

  @Prop({ type: String, required: true })
  previewAssetRef!: string;

  /** Configurable ordering for the catalog (Req 5.3). */
  @Prop({ type: Number, required: true })
  rank!: number;

  /** Disabled games are excluded from the catalog (Req 5.4). */
  @Prop({ type: Boolean, required: true, default: true })
  enabled!: boolean;

  /** Anti-cheat scoring bounds (Req 15.1). */
  @Prop({ type: ScoreRangeSchema, required: true })
  scoreRange!: ScoreRange;

  @Prop({ type: Boolean, required: true, default: true })
  higherIsBetter!: boolean;

  /** Anti-cheat minimum play time in milliseconds (Req 15.3). */
  @Prop({ type: Number, required: true })
  minPlayTimeMs!: number;

  /**
   * Anti-cheat validation strategy (task 5.9). `replay` games have their score
   * recomputed server-side from the session `serverSeed` + submitted `inputLog`
   * via the shared deterministic rule; `heuristic` games (physics /
   * non-deterministic) use the range/play-time/signature checks only. Defaults
   * to `heuristic` so existing games are unaffected.
   */
  @Prop({ type: String, required: true, enum: ['replay', 'heuristic'], default: 'heuristic' })
  validationMode!: ValidationMode;

  createdAt!: Date;
}

export type GameDocument = HydratedDocument<Game>;
export const GameSchema = SchemaFactory.createForClass(Game);

// Catalog read path: filter by enabled, order by rank (Req 5.3, 5.4).
GameSchema.index({ enabled: 1, rank: 1 });
