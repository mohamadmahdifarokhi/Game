import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { QuarantineService } from './quarantine.service';
import { QuarantineReviewState } from '../database';

/** Wire shape of a quarantined score in the admin review surface. */
interface QuarantinedScoreView {
  id: string;
  playerId: string;
  gameId: string;
  score: number;
  playTimeMs: number;
  achievedAt: string;
  percentileThreshold: number | null;
  reviewState: QuarantineReviewState;
  createdAt: string;
}

/**
 * Admin review surface for the statistical shadow-ban quarantine (task 5.13,
 * Req 9.1, 9.3, 15.2).
 *
 *   GET  /admin/quarantine?gameId=        -> pending quarantined scores
 *   POST /admin/quarantine/:id/confirm    -> ban (keep off the public board)
 *   POST /admin/quarantine/:id/clear      -> promote to the public board
 *
 * Guarded by the JWT guard like the other authenticated surfaces; a dedicated
 * admin-role check can layer on top once a roles system exists.
 */
@Controller('admin/quarantine')
@UseGuards(JwtAuthGuard)
export class QuarantineController {
  constructor(private readonly quarantine: QuarantineService) {}

  /** Lists pending quarantined scores for admin review (newest first). */
  @Get()
  async listPending(
    @Query('gameId') gameId?: string,
  ): Promise<{ items: QuarantinedScoreView[] }> {
    const docs = await this.quarantine.listPending(gameId);
    return { items: docs.map(toView) };
  }

  /** CONFIRM (ban) a quarantined score: it stays off the public board. */
  @Post(':id/confirm')
  async confirm(
    @Param('id') id: string,
  ): Promise<{ confirmed: true; entry: QuarantinedScoreView }> {
    if (!id) {
      throw new BadRequestException('MISSING_ID');
    }
    const updated = await this.quarantine.confirm(id);
    return { confirmed: true, entry: toView(updated) };
  }

  /** CLEAR (promote) a quarantined score onto the public leaderboard. */
  @Post(':id/clear')
  async clear(
    @Param('id') id: string,
  ): Promise<{ cleared: true; entry: QuarantinedScoreView }> {
    if (!id) {
      throw new BadRequestException('MISSING_ID');
    }
    const updated = await this.quarantine.clear(id);
    return { cleared: true, entry: toView(updated) };
  }
}

/** Maps a persisted quarantined-score document to the admin wire view. */
function toView(doc: {
  _id: unknown;
  playerId: { toString(): string };
  gameId: string;
  score: number;
  playTimeMs: number;
  achievedAt: Date;
  percentileThreshold?: number;
  reviewState: QuarantineReviewState;
  createdAt: Date;
}): QuarantinedScoreView {
  return {
    id: String(doc._id),
    playerId: doc.playerId.toString(),
    gameId: doc.gameId,
    score: doc.score,
    playTimeMs: doc.playTimeMs,
    achievedAt: doc.achievedAt.toISOString(),
    percentileThreshold: doc.percentileThreshold ?? null,
    reviewState: doc.reviewState,
    createdAt: doc.createdAt.toISOString(),
  };
}
