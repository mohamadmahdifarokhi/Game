import {
  BadRequestException,
  Body,
  Controller,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ScoreService } from './score.service';
import {
  StartSessionDto,
  StartSessionResponseDto,
  SubmitScoreDto,
  SubmitScoreResponse,
} from './dto/score.dto';

/**
 * Shape of the authenticated request once the JWT guard has populated `user`
 * (design: AuthM -.JWT guard.-> ScoreM).
 */
interface AuthenticatedRequest {
  user?: { playerId?: string };
}

/**
 * HTTP surface of the Score Service (Req 6, 15).
 *
 *   POST /scores
 *     201 { recorded: true, personalBest, isNewBest }
 *     400 { error: 'VALIDATION_ERROR', reason }
 *     401 { error: 'INVALID_SESSION' | 'SESSION_CONSUMED' | 'SESSION_MISMATCH' }
 *
 *   POST /scores/session/start
 *     201 { sessionId, serverSeed, issuedAt, expiresAt }   (task 5.7)
 *
 * Session validation is enforced by the Auth module's JWT guard at the
 * application level; the player id is resolved from the validated session.
 */
@Controller('scores')
@UseGuards(JwtAuthGuard)
export class ScoreController {
  constructor(private readonly scoreService: ScoreService) {}

  /**
   * Issues a server-authoritative game session bound to `(playerId, gameId)`
   * with a server-generated seed and a short TTL (task 5.7). The client derives
   * all in-game randomness from `serverSeed` and echoes `sessionId` on its
   * score submission.
   */
  @Post('session/start')
  async startSession(
    @Req() req: AuthenticatedRequest,
    @Body() body: StartSessionDto,
  ): Promise<StartSessionResponseDto> {
    const playerId = this.requirePlayerId(req);

    if (!body || typeof body.gameId !== 'string' || body.gameId.length === 0) {
      throw new BadRequestException('MISSING_GAME_ID');
    }

    return this.scoreService.startSession(playerId, body.gameId);
  }

  @Post()
  async submit(
    @Req() req: AuthenticatedRequest,
    @Body() body: SubmitScoreDto,
  ): Promise<SubmitScoreResponse> {
    const playerId = this.requirePlayerId(req);

    if (!body || typeof body.gameId !== 'string' || body.gameId.length === 0) {
      throw new BadRequestException('MISSING_GAME_ID');
    }
    if (typeof body.score !== 'number' || !Number.isFinite(body.score)) {
      throw new BadRequestException('INVALID_SCORE');
    }
    if (
      typeof body.playTimeMs !== 'number' ||
      !Number.isFinite(body.playTimeMs)
    ) {
      throw new BadRequestException('INVALID_PLAYTIME');
    }
    if (typeof body.sessionNonce !== 'string' || body.sessionNonce.length === 0) {
      throw new BadRequestException('MISSING_NONCE');
    }
    if (typeof body.signature !== 'string' || body.signature.length === 0) {
      throw new BadRequestException('MISSING_SIGNATURE');
    }
    if (
      typeof body.serverSessionId !== 'string' ||
      body.serverSessionId.length === 0
    ) {
      throw new BadRequestException('MISSING_SESSION_ID');
    }
    if (body.inputLog !== undefined && !Array.isArray(body.inputLog)) {
      throw new BadRequestException('INVALID_INPUT_LOG');
    }

    return this.scoreService.submitScore({
      playerId,
      gameId: body.gameId,
      score: body.score,
      playTimeMs: body.playTimeMs,
      sessionNonce: body.sessionNonce,
      signature: body.signature,
      serverSessionId: body.serverSessionId,
      inputLog: body.inputLog,
    });
  }

  private requirePlayerId(req: AuthenticatedRequest): string {
    const playerId = req?.user?.playerId;
    if (!playerId) {
      throw new UnauthorizedException({ error: 'INVALID_SESSION' });
    }
    return playerId;
  }
}
