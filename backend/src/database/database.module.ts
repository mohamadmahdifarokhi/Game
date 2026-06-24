import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ConfigModule, ConfigService } from '../config';
import {
  AdImpression,
  AdImpressionSchema,
  Game,
  GameSchema,
  LeaderboardEntry,
  LeaderboardEntrySchema,
  MultiplayerSession,
  MultiplayerSessionSchema,
  Player,
  PlayerSchema,
  RejectedScore,
  RejectedScoreSchema,
  FlaggedScore,
  FlaggedScoreSchema,
  QuarantinedScore,
  QuarantinedScoreSchema,
  Score,
  ScoreSchema,
  GameLike,
  GameLikeSchema,
  GameFavorite,
  GameFavoriteSchema,
  GameComment,
  GameCommentSchema,
} from './schemas';
import {
  AdImpressionRepository,
  GameRepository,
  LeaderboardEntryRepository,
  MultiplayerSessionRepository,
  PlayerRepository,
  RejectedScoreRepository,
  FlaggedScoreRepository,
  QuarantinedScoreRepository,
  ScoreRepository,
  EngagementRepository,
} from './repositories';
import {
  ChatSession,
  ChatSessionSchema,
  ChatSessionScore,
  ChatSessionScoreSchema,
} from '../chat-session/chat-session.schema';

const MODELS = MongooseModule.forFeature([
  { name: Player.name, schema: PlayerSchema },
  { name: Game.name, schema: GameSchema },
  { name: Score.name, schema: ScoreSchema },
  { name: LeaderboardEntry.name, schema: LeaderboardEntrySchema },
  { name: MultiplayerSession.name, schema: MultiplayerSessionSchema },
  { name: AdImpression.name, schema: AdImpressionSchema },
  { name: RejectedScore.name, schema: RejectedScoreSchema },
  { name: FlaggedScore.name, schema: FlaggedScoreSchema },
  { name: QuarantinedScore.name, schema: QuarantinedScoreSchema },
  { name: ChatSession.name, schema: ChatSessionSchema },
  { name: ChatSessionScore.name, schema: ChatSessionScoreSchema },
  { name: GameLike.name, schema: GameLikeSchema },
  { name: GameFavorite.name, schema: GameFavoriteSchema },
  { name: GameComment.name, schema: GameCommentSchema },
]);

const REPOSITORIES = [
  PlayerRepository,
  GameRepository,
  ScoreRepository,
  LeaderboardEntryRepository,
  MultiplayerSessionRepository,
  AdImpressionRepository,
  RejectedScoreRepository,
  FlaggedScoreRepository,
  QuarantinedScoreRepository,
  EngagementRepository,
];

/**
 * Central database module. Establishes the Mongoose connection from validated
 * config and registers all collection schemas and their repositories. Exposed
 * globally so bounded-context modules can inject the repositories they need
 * (Req 14.1–14.4).
 */
@Global()
@Module({
  imports: [
    MongooseModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        uri: config.mongoUri,
      }),
    }),
    MODELS,
  ],
  providers: [...REPOSITORIES],
  exports: [...REPOSITORIES, MODELS],
})
export class DatabaseModule {}
