import { Module } from '@nestjs/common';
import { ScoreModule } from '../score';
import { ConfigModule } from '../config';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ChatSessionController } from './chat-session.controller';
import { ChatSessionRepository } from './chat-session.repository';
import { ChatSessionService } from './chat-session.service';

/**
 * Chat_Session bounded context (Req 17.1, 17.2, 17.5). Wires the Chat_Session
 * Service and its repository. The `ChatSession`/`ChatSessionScore` models are
 * injected from the global DatabaseModule (forFeature). {@link ScoreModule} is
 * imported so chat-scoped submissions reuse the shared anti-cheat pipeline.
 *
 * {@link ChatSessionService} and {@link ChatSessionRepository} are exported so
 * the paginated chat-scoped leaderboard (task 17.3) can build on them.
 */
@Module({
  imports: [ScoreModule, ConfigModule],
  controllers: [ChatSessionController],
  providers: [ChatSessionRepository, ChatSessionService, JwtAuthGuard],
  exports: [ChatSessionService, ChatSessionRepository],
})
export class ChatSessionModule {}
