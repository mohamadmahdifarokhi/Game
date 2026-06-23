import { isInterstitialEligible, shouldGrantReward } from './ad.logic';

describe('ad.logic', () => {
  describe('isInterstitialEligible', () => {
    const minInterval = 60_000;

    it('is eligible when no interstitial has ever been shown', () => {
      expect(isInterstitialEligible(null, 1_000, minInterval)).toBe(true);
      expect(isInterstitialEligible(undefined, 1_000, minInterval)).toBe(true);
    });

    it('is ineligible before the interval has elapsed', () => {
      const last = 100_000;
      expect(
        isInterstitialEligible(last, last + minInterval - 1, minInterval),
      ).toBe(false);
    });

    it('is eligible exactly at the interval boundary', () => {
      const last = 100_000;
      expect(
        isInterstitialEligible(last, last + minInterval, minInterval),
      ).toBe(true);
    });

    it('is eligible after the interval has elapsed', () => {
      const last = 100_000;
      expect(
        isInterstitialEligible(last, last + minInterval + 5_000, minInterval),
      ).toBe(true);
    });
  });

  describe('shouldGrantReward', () => {
    it('grants only when the provider verified completion', () => {
      expect(shouldGrantReward(true)).toBe(true);
      expect(shouldGrantReward(false)).toBe(false);
    });
  });
});
