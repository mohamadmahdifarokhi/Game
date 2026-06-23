/**
 * Ad Service client (Req 11.1).
 *
 * Wraps `POST /ads/interstitial/eligibility` so the shell can check, after a
 * game, whether an interstitial may be shown (per-player frequency capping is
 * enforced server-side). Ad failures must never block gameplay (Req 11.8), so
 * callers treat any error as "not eligible".
 */
import { ApiClient, ApiError } from './client';

export interface InterstitialEligibility {
  eligible: boolean;
}

/** Asks the backend whether an interstitial is eligible for this game (Req 11.1). */
export async function checkInterstitialEligibility(
  client: ApiClient,
  gameId: string,
): Promise<boolean> {
  try {
    const result = await client.post<InterstitialEligibility>(
      '/ads/interstitial/eligibility',
      { gameId },
    );
    return Boolean(result?.eligible);
  } catch (err) {
    // Ads must never block core gameplay (Req 11.8): degrade to "not eligible".
    if (err instanceof ApiError) {
      return false;
    }
    return false;
  }
}
