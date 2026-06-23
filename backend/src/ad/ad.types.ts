import type { AdType, Reward } from '@tmg/shared-types';

export type { AdType, Reward };

/** Status recorded for an impression event (Req 11.4, 11.5, 11.6). */
export type AdImpressionStatusInput = 'shown' | 'load_failed';

/**
 * Provider abstraction for the advertising network. AdsGram is the default
 * implementation (design: "Pluggable provider abstraction"). Swapping networks
 * only requires a new implementation of this interface.
 */
export interface AdProvider {
  /**
   * Server-side verification that a rewarded advertisement was actually
   * completed by the given player. The reward is granted only when this
   * resolves `true` (Req 11.3, 11.6).
   */
  verifyRewardCompletion(token: string, playerId: string): Promise<boolean>;
}

/** Injection token for the active {@link AdProvider} implementation. */
export const AD_PROVIDER = Symbol('AD_PROVIDER');

/** Injection token for the {@link AdConfig} value. */
export const AD_CONFIG = Symbol('AD_CONFIG');

/** Tunable ad behaviour. */
export interface AdConfig {
  /**
   * Minimum interval, in milliseconds, that must elapse between interstitial
   * advertisements for a single player (Req 11.2).
   */
  interstitialMinIntervalMs: number;
  /** Reward granted for a verified rewarded advertisement (Req 11.3). */
  rewardedReward: Reward;
}

/** Sensible defaults: one interstitial at most every 3 minutes. */
export const DEFAULT_AD_CONFIG: AdConfig = {
  interstitialMinIntervalMs: 3 * 60 * 1000,
  rewardedReward: { type: 'coins', amount: 1 },
};
