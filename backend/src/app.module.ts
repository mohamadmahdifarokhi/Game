import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigModule } from './config';
import { DatabaseModule } from './database';
import { CatalogModule } from './catalog';
import { AdModule } from './ad';
import { AuthModule } from './auth';
import { ScoreModule } from './score';
import { BotModule } from './bot';
import { MatchModule } from './match';
import { LeaderboardModule } from './leaderboard';
import { ChatSessionModule } from './chat-session';
import { EngagementModule } from './engagement';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    CatalogModule,
    AdModule,
    AuthModule,
    ScoreModule,
    LeaderboardModule,
    BotModule,
    MatchModule,
    ChatSessionModule,
    EngagementModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
