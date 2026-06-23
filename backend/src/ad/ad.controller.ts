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
import { AdService } from './ad.service';
import {
  InterstitialEligibilityRequest,
  InterstitialEligibilityResponse,
  RecordImpressionRequest,
  RecordImpressionResponse,
  RewardRequest,
  RewardResponse,
} from './dto/ad.dto';
import { AdImpressionStatusInput, AdType } from './ad.types';

/**
 * Shape of the authenticated request once the JWT guard has populated `user`.
 * The guard itself is provided by the Auth module (design: AuthM -.JWT guard.-> AdM).
 */
interface AuthenticatedRequest {
  user?: { playerId?: string };
}

const VALID_AD_TYPES: readonly AdType[] = ['interstitial', 'rewarded'];
const VALID_IMPRESSION_STATUSES: readonly AdImpressionStatusInput[] = [
  'shown',
  'load_failed',
];

/**
 * HTTP surface of the Ad Service (Req 11). All routes are protected by the
 * Auth module's JWT guard at the application level; the player id is resolved
 * from the validated session.
 */
@Controller('ads')
@UseGuards(JwtAuthGuard)
export class AdController {
  constructor(private readonly adService: AdService) {}

  /** POST /ads/interstitial/eligibility (Req 11.1, 11.2). */
  @Post('interstitial/eligibility')
  async interstitialEligibility(
    @Req() req: AuthenticatedRequest,
    @Body() body: InterstitialEligibilityRequest,
  ): Promise<InterstitialEligibilityResponse> {
    const playerId = this.requirePlayerId(req);
    const gameId = this.requireGameId(body?.gameId);
    const eligible = await this.adService.isInterstitialEligible(
      playerId,
      gameId,
    );
    return { eligible };
  }

  /** POST /ads/impression (Req 11.4, 11.5, 11.6). */
  @Post('impression')
  async recordImpression(
    @Req() req: AuthenticatedRequest,
    @Body() body: RecordImpressionRequest,
  ): Promise<RecordImpressionResponse> {
    const playerId = this.requirePlayerId(req);
    const gameId = this.requireGameId(body?.gameId);

    if (!VALID_AD_TYPES.includes(body?.adType)) {
      throw new BadRequestException('INVALID_AD_TYPE');
    }
    if (!VALID_IMPRESSION_STATUSES.includes(body?.status)) {
      throw new BadRequestException('INVALID_STATUS');
    }

    const recorded = await this.adService.recordImpression(
      playerId,
      gameId,
      body.adType,
      body.status,
    );
    return { recorded };
  }

  /** POST /ads/reward (Req 11.3, 11.6). */
  @Post('reward')
  async reward(
    @Req() req: AuthenticatedRequest,
    @Body() body: RewardRequest,
  ): Promise<RewardResponse> {
    const playerId = this.requirePlayerId(req);
    const gameId = this.requireGameId(body?.gameId);

    if (typeof body?.adProviderToken !== 'string') {
      throw new BadRequestException('MISSING_AD_PROVIDER_TOKEN');
    }

    return this.adService.grantReward(playerId, gameId, body.adProviderToken);
  }

  private requirePlayerId(req: AuthenticatedRequest): string {
    const playerId = req?.user?.playerId;
    if (!playerId) {
      throw new UnauthorizedException('INVALID_SESSION');
    }
    return playerId;
  }

  private requireGameId(gameId: unknown): string {
    if (typeof gameId !== 'string' || gameId.trim().length === 0) {
      throw new BadRequestException('MISSING_GAME_ID');
    }
    return gameId;
  }
}
