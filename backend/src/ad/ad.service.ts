import { Inject, Injectable, Logger } from '@nestjs/common';
import { AdImpressionRepository } from '../database';
import { isInterstitialEligible, shouldGrantReward } from './ad.logic';
import {
  AD_CONFIG,
  AD_PROVIDER,
  AdConfig,
  AdImpressionStatusInput,
  AdProvider,
  AdType,
  Reward,
} from './ad.types';

/**
 * Coordinates advertising eligibility, impression recording, and rewarded
 * grants (Req 11). All ad operations are best-effort and isolated from the
 * gameplay path: a failure here never blocks core gameplay (Req 11.7, 11.8).
 */
@Injectable()
export class AdService {
  private readonly logger = new Logger(AdService.name);

  constructor(
    private readonly impressions: AdImpressionRepository,
    @Inject(AD_PROVIDER) private readonly provider: AdProvider,
    @Inject(AD_CONFIG) private readonly config: AdConfig,
  ) {}

  /**
   * Whether an interstitial may be shown to the player for `gameId`, subject to
   * per-player frequency capping (Req 11.1, 11.2). Eligibility checks never
   * block gameplay; on any lookup error we conservatively report ineligible.
   */
  async isInterstitialEligible(
    playerId: string,
    _gameId: string,
    now: number = Date.now(),
  ): Promise<boolean> {
    try {
      const latest = await this.impressions.findLatestByPlayer(
        playerId,
        'interstitial',
      );
      const lastInterstitialAt = latest?.createdAt
        ? latest.createdAt.getTime()
        : null;
      return isInterstitialEligible(
        lastInterstitialAt,
        now,
        this.config.interstitialMinIntervalMs,
      );
    } catch (err) {
      this.logger.warn(
        `Interstitial eligibility check failed for player ${playerId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return false;
    }
  }

  /**
   * Records a displayed advertisement or load failure with the game id, player
   * id, and ad type (Req 11.4, 11.5, 11.6). Returns whether the event was
   * persisted; failure to record never blocks gameplay (Req 11.8).
   */
  async recordImpression(
    playerId: string,
    gameId: string,
    adType: AdType,
    status: AdImpressionStatusInput,
  ): Promise<boolean> {
    try {
      await this.impressions.create({
        playerId: playerId as never,
        gameId,
        adType,
        status,
      });
      return true;
    } catch (err) {
      this.logger.warn(
        `Failed to record ${adType}/${status} impression for player ${playerId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return false;
    }
  }

  /**
   * Grants the rewarded-ad reward only after the provider confirms completion
   * via server-side verification of `adProviderToken` (Req 11.3, 11.6). A
   * failed or unverified ad withholds the reward and records a load failure,
   * but never blocks gameplay (Req 11.6, 11.8).
   */
  async grantReward(
    playerId: string,
    gameId: string,
    adProviderToken: string,
  ): Promise<{ granted: boolean; reward?: Reward }> {
    let verified = false;
    try {
      verified = await this.provider.verifyRewardCompletion(
        adProviderToken,
        playerId,
      );
    } catch (err) {
      // Provider failures withhold the reward but never throw into gameplay.
      this.logger.warn(
        `Reward verification threw for player ${playerId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      verified = false;
    }

    if (!shouldGrantReward(verified)) {
      // Record the unrewarded outcome as a load failure (Req 11.6).
      await this.recordImpression(playerId, gameId, 'rewarded', 'load_failed');
      return { granted: false };
    }

    // Verified: record a granted rewarded impression (Req 11.4).
    try {
      await this.impressions.create({
        playerId: playerId as never,
        gameId,
        adType: 'rewarded',
        status: 'rewarded',
        rewardGranted: true,
      });
    } catch (err) {
      this.logger.warn(
        `Failed to record granted reward impression for player ${playerId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }

    return { granted: true, reward: this.config.rewardedReward };
  }
}
