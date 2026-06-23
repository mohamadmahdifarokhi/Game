import type { AdImpressionStatusInput, AdType, Reward } from '../ad.types';

/** Request body for `POST /ads/interstitial/eligibility` (Req 11.1, 11.2). */
export interface InterstitialEligibilityRequest {
  gameId: string;
}

export interface InterstitialEligibilityResponse {
  eligible: boolean;
}

/** Request body for `POST /ads/impression` (Req 11.4, 11.5, 11.6). */
export interface RecordImpressionRequest {
  gameId: string;
  adType: AdType;
  status: AdImpressionStatusInput;
}

export interface RecordImpressionResponse {
  recorded: boolean;
}

/** Request body for `POST /ads/reward` (Req 11.3, 11.6). */
export interface RewardRequest {
  gameId: string;
  adProviderToken: string;
}

export interface RewardResponse {
  granted: boolean;
  reward?: Reward;
}
