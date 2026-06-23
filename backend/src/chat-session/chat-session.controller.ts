import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Surface, SUPPORTED_SURFACES } from '../bot/surface';
import { ChatLeaderboardPage } from './chat-leaderboard.logic';
import { ChatSessionService } from './chat-session.service';

/**
 * Shape of the authenticated request once the JWT guard has populated `user`.
 * The requester id drives their rank within the Chat_Session (Req 17.4).
 */
interface AuthenticatedRequest {
  user?: { playerId?: string };
}

const VALID_SURFACES: ReadonlySet<string> = new Set(SUPPORTED_SURFACES);

/**
 * HTTP surface for the paginated chat-scoped leaderboard (Req 17.3, 17.4, 17.6).
 *
 *   GET /chat-sessions/:gameId/:surface/:chatId/leaderboard?offset=&limit=
 *     200 { total, offset, limit, entries: ChatRankedEntry[],
 *           requesterRank: number | null, requesterEntry: ChatRankedEntry | null }
 *
 * Entries are ordered by `(score desc, achievedAt asc)` over distinct Players,
 * paginated by `offset`/`limit`. The requester is resolved from the validated
 * Session_Token so their rank within the whole Chat_Session is returned.
 */
@Controller('chat-sessions')
@UseGuards(JwtAuthGuard)
export class ChatSessionController {
  constructor(private readonly chatSessions: ChatSessionService) {}

  @Get(':gameId/:surface/:chatId/leaderboard')
  async leaderboard(
    @Req() req: AuthenticatedRequest,
    @Param('gameId') gameId: string,
    @Param('surface') surface: string,
    @Param('chatId') chatId: string,
    @Query('offset') offset?: string,
    @Query('limit') limit?: string,
  ): Promise<ChatLeaderboardPage> {
    const requesterPlayerId = this.requirePlayerId(req);

    if (!gameId) {
      throw new BadRequestException('MISSING_GAME_ID');
    }
    if (!chatId) {
      throw new BadRequestException('MISSING_CHAT_ID');
    }
    if (!VALID_SURFACES.has(surface)) {
      throw new BadRequestException('INVALID_SURFACE');
    }

    return this.chatSessions.getChatLeaderboard({
      gameId,
      surface: surface as Surface,
      chatId,
      offset: parseNonNegative(offset, 'INVALID_OFFSET'),
      limit: parseNonNegative(limit, 'INVALID_LIMIT'),
      requesterPlayerId,
    });
  }

  private requirePlayerId(req: AuthenticatedRequest): string {
    const playerId = req?.user?.playerId;
    if (!playerId) {
      throw new UnauthorizedException('INVALID_SESSION');
    }
    return playerId;
  }
}

/**
 * Parses an optional non-negative integer query parameter. Returns `undefined`
 * when absent (so the service applies its defaults) and rejects malformed or
 * negative values with a 400.
 */
function parseNonNegative(value: string | undefined, error: string): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new BadRequestException(error);
  }
  return parsed;
}
