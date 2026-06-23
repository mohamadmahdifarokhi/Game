import { Module } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { LeaderboardController } from './leaderboard.controller';
import { LeaderboardService } from './leaderboard.service';

/**
 * Leaderboard bounded context (Req 9, 10). Wires the Leaderboard Service and
 * its HTTP controller. The {@link LeaderboardEntryRepository} and
 * {@link PlayerRepository} are injected from the global DatabaseModule, and the
 * {@link JwtAuthGuard} (provided here) resolves the requester from the session.
 *
 * Exposes {@link LeaderboardService} so the Score Service can fold new personal
 * bests into the `leaderboard_entries` aggregates (design: ScoreM -> LeaderM).
 */
@Module({
  controllers: [LeaderboardController],
  providers: [LeaderboardService, JwtAuthGuard],
  exports: [LeaderboardService],
})
export class LeaderboardModule {}
