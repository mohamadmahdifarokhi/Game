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
import type {
  LeaderboardResponse,
  LeaderboardScope,
  LeaderboardRange,
} from '@tmg/shared-types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { LeaderboardService } from './leaderboard.service';

/**
 * Shape of the authenticated request once the JWT guard has populated `user`
 * (design: AuthM -.JWT guard.-> LeaderM).
 */
interface AuthenticatedRequest {
  user?: { playerId?: string; telegramId?: number };
}

const VALID_SCOPES: ReadonlySet<string> = new Set(['global', 'friends']);
const VALID_RANGES: ReadonlySet<string> = new Set([
  'daily',
  'weekly',
  'alltime',
]);

/**
 * HTTP surface for the Leaderboard Service (Req 9, 10).
 *
 *   GET /leaderboards/:gameId?scope=global|friends&range=daily|weekly|alltime
 *     200 { scope, range, top: LeaderboardEntry[], me: { rank, score } | null }
 *
 * `scope` defaults to `global` and `range` to `alltime`. The requester is
 * resolved from the validated Session_Token to compute their rank (Req 9.2).
 */
@Controller('leaderboards')
@UseGuards(JwtAuthGuard)
export class LeaderboardController {
  constructor(private readonly leaderboard: LeaderboardService) {}

  @Get(':gameId')
  async get(
    @Req() req: AuthenticatedRequest,
    @Param('gameId') gameId: string,
    @Query('scope') scope?: string,
    @Query('range') range?: string,
  ): Promise<LeaderboardResponse> {
    const { playerId, telegramId } = this.requireUser(req);

    if (!gameId) {
      throw new BadRequestException('MISSING_GAME_ID');
    }

    const resolvedScope = scope ?? 'global';
    if (!VALID_SCOPES.has(resolvedScope)) {
      throw new BadRequestException('INVALID_SCOPE');
    }

    const resolvedRange = range ?? 'alltime';
    if (!VALID_RANGES.has(resolvedRange)) {
      throw new BadRequestException('INVALID_RANGE');
    }

    return this.leaderboard.getLeaderboard({
      gameId,
      scope: resolvedScope as LeaderboardScope,
      range: resolvedRange as LeaderboardRange,
      requesterPlayerId: playerId,
      requesterTelegramId: telegramId,
    });
  }

  private requireUser(req: AuthenticatedRequest): {
    playerId: string;
    telegramId: number;
  } {
    const playerId = req?.user?.playerId;
    const telegramId = req?.user?.telegramId;
    if (!playerId || typeof telegramId !== 'number') {
      throw new UnauthorizedException({ error: 'INVALID_SESSION' });
    }
    return { playerId, telegramId };
  }
}
