import { Module } from '@nestjs/common';
import { ConfigModule } from '../config';
import { LeaderboardModule } from '../leaderboard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ScoreController } from './score.controller';
import { QuarantineController } from './quarantine.controller';
import { ScoreService } from './score.service';
import { QuarantineService } from './quarantine.service';
import { NonceStore } from './nonce.store';
import { NonceStoreProvider } from './nonce-store.provider';
import { SessionStore } from './session.store';

/**
 * Score bounded context (Req 6, 15). Wires the Score Service, its HTTP
 * controller, and the single-use nonce store. The active nonce store is
 * selected by {@link NonceStoreProvider}: the in-memory {@link NonceStore} by
 * default, or a Redis-backed store when `REDIS_URL` is configured so stateless
 * instances behind a load balancer share nonce state (Req 18.1, 18.2). The
 * concrete {@link NonceStore} is also provided so the factory can fall back to
 * it. The GameRepository, ScoreRepository, RejectedScoreRepository, and
 * PlayerRepository are injected from the global DatabaseModule (design: ScoreM
 * -> ScoreRepo / GameRepo). Imports {@link LeaderboardModule} so accepted
 * personal bests fold into the leaderboard aggregates (design: ScoreM ->
 * LeaderM).
 */
@Module({
  imports: [ConfigModule, LeaderboardModule],
  controllers: [ScoreController, QuarantineController],
  providers: [ScoreService, QuarantineService, NonceStore, NonceStoreProvider, SessionStore, JwtAuthGuard],
  exports: [ScoreService, QuarantineService],
})
export class ScoreModule {}
