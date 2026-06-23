/**
 * Pure, side-effect-free logic for ad eligibility and reward grants. Kept
 * separate from the service so it can be unit/property tested in isolation
 * (Property 26, 27).
 */

/**
 * Determines whether an interstitial advertisement is eligible to be shown.
 *
 * An interstitial is eligible if and only if the time elapsed since the last
 * interstitial is greater than or equal to the configured minimum interval. A
 * player with no prior interstitial is always eligible (Req 11.1, 11.2).
 *
 * @param lastInterstitialAt timestamp (ms) of the player's most recent
 *   interstitial, or `null`/`undefined` when none has been shown.
 * @param now current timestamp (ms).
 * @param minIntervalMs configured minimum interval between interstitials (ms).
 */
export function isInterstitialEligible(
  lastInterstitialAt: number | null | undefined,
  now: number,
  minIntervalMs: number,
): boolean {
  if (lastInterstitialAt === null || lastInterstitialAt === undefined) {
    return true;
  }
  return now - lastInterstitialAt >= minIntervalMs;
}

/**
 * Determines whether a rewarded advertisement's reward should be granted.
 *
 * The reward is granted only when the advertising provider has confirmed
 * completion. A failed/unverified ad withholds the reward (Req 11.3, 11.6).
 *
 * @param providerVerified result of the provider's server-side verification.
 */
export function shouldGrantReward(providerVerified: boolean): boolean {
  return providerVerified === true;
}
