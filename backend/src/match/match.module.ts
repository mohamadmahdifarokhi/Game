import { Module } from '@nestjs/common';
import { ScoreModule } from '../score';
import { MatchGateway } from './match.gateway';
import { MatchService } from './match.service';

/**
 * Match bounded context (Req 7). Wires the `/match` Socket.IO gateway and the
 * Match Service. The MultiplayerSessionRepository is injected from the global
 * DatabaseModule (design module map: MatchM -> SessionRepo). The Score Service
 * is imported so multiplayer submissions reuse the anti-cheat pipeline (design
 * module map: MatchM -> ScoreM).
 *
 * MatchService is exported so cross-module callers can build on it.
 */
@Module({
  imports: [ScoreModule],
  providers: [MatchGateway, MatchService],
  exports: [MatchService],
})
export class MatchModule {}
