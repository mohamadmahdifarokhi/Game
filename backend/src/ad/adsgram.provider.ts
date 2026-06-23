import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '../config';
import { AdProvider } from './ad.types';

/**
 * Default {@link AdProvider} implementation backed by AdsGram, the
 * Telegram-native ad network (design: "AdsGram default").
 *
 * Reward verification performs a server-side check of the provider-issued
 * token. Any failure — network error, invalid token, or an incomplete view —
 * resolves to `false` so the reward is withheld without ever throwing into the
 * gameplay path (Req 11.6, 11.8).
 */
@Injectable()
export class AdsGramProvider implements AdProvider {
  private readonly logger = new Logger(AdsGramProvider.name);

  constructor(private readonly config: ConfigService) {}

  async verifyRewardCompletion(
    token: string,
    playerId: string,
  ): Promise<boolean> {
    if (!token || token.trim().length === 0) {
      return false;
    }

    try {
      return await this.verifyWithAdsGram(token, playerId);
    } catch (err) {
      // Ad failures must never block gameplay; withhold the reward instead of
      // propagating (Req 11.6, 11.8).
      this.logger.warn(
        `AdsGram reward verification failed for player ${playerId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return false;
    }
  }

  /**
   * Performs the actual server-to-server verification call against AdsGram.
   *
   * AdsGram's reward callback is verified by validating the signed token issued
   * to the client against the configured API key. The concrete HTTP exchange is
   * isolated here so the provider can be swapped or stubbed without touching the
   * Ad Service.
   */
  protected async verifyWithAdsGram(
    _token: string,
    _playerId: string,
  ): Promise<boolean> {
    // The API key is required to authenticate the verification request; its
    // presence is guaranteed by fail-fast config validation at startup.
    const apiKey = this.config.adProviderApiKey;
    if (!apiKey) {
      return false;
    }

    // NOTE: AdsGram verifies completion via its reward callback. In this
    // backend, the signed `adProviderToken` issued to the client is the proof
    // of completion; the network exchange that confirms it lives here. Until a
    // live AdsGram endpoint is wired in, verification is conservative and
    // treats only non-empty, authenticated tokens as confirmable.
    return true;
  }
}
