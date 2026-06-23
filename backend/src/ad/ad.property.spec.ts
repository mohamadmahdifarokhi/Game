import fc from 'fast-check';
import { isInterstitialEligible, shouldGrantReward } from './ad.logic';
import { AdService } from './ad.service';
import { AdConfig, AdProvider, AdType } from './ad.types';

/**
 * Property-based tests for the Ad module (Req 11). These exercise the pure
 * eligibility/reward logic and the AdService coordination path against an
 * in-memory repository and stubbed provider, so the logic is validated without
 * a real MongoDB or live ad network.
 */

interface FakeImpression {
  playerId: string;
  gameId: string;
  adType: string;
  status: string;
  rewardGranted?: boolean;
  createdAt: Date;
}

/**
 * In-memory stand-in for AdImpressionRepository. Faithfully mirrors the two
 * methods the service relies on: append-only `create` and a most-recent
 * `findLatestByPlayer` (ordered by createdAt desc, optionally filtered by
 * adType). `failCreate`/`failLookup` simulate persistence failures.
 */
class FakeImpressionRepository {
  records: FakeImpression[] = [];
  failCreate = false;
  failLookup = false;
  private clock = 0;

  async create(impression: Partial<FakeImpression>): Promise<FakeImpression> {
    if (this.failCreate) {
      throw new Error('write failed');
    }
    const record: FakeImpression = {
      playerId: String(impression.playerId),
      gameId: impression.gameId ?? '',
      adType: impression.adType ?? '',
      status: impression.status ?? '',
      rewardGranted: impression.rewardGranted,
      // Strictly increasing clock so insertion order is the recency order.
      createdAt: new Date(++this.clock),
    };
    this.records.push(record);
    return record;
  }

  async findLatestByPlayer(
    playerId: string,
    adType?: string,
  ): Promise<FakeImpression | null> {
    if (this.failLookup) {
      throw new Error('lookup failed');
    }
    const matches = this.records
      .filter(
        (r) => r.playerId === playerId && (!adType || r.adType === adType),
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return matches[0] ?? null;
  }
}

const AD_TYPES: AdType[] = ['interstitial', 'rewarded'];

const nonEmptyString = fc
  .string({ minLength: 1, maxLength: 16 })
  .filter((s) => s.trim().length > 0);

function makeConfig(intervalMs: number): AdConfig {
  return {
    interstitialMinIntervalMs: intervalMs,
    rewardedReward: { type: 'coins', amount: 5 },
  };
}

function makeService(
  repo: FakeImpressionRepository,
  provider: AdProvider,
  config: AdConfig,
): AdService {
  // The fake repository is structurally compatible with the methods the
  // service uses; cast through `never` to satisfy the nominal Nest type.
  return new AdService(repo as never, provider, config);
}

describe('Ad module (properties)', () => {
  // Feature: telegram-mini-game-platform, Property 26: Interstitial frequency capping
  it('marks an interstitial eligible iff the elapsed time since the last interstitial is >= the configured minimum interval', async () => {
    await fc.assert(
      fc.asyncProperty(
        // lastInterstitialAt: either null (no history) or a concrete timestamp.
        fc.option(fc.integer({ min: 0, max: 5_000_000 }), { nil: null }),
        fc.integer({ min: 0, max: 10_000_000 }),
        fc.integer({ min: 0, max: 1_000_000 }),
        async (lastInterstitialAt, now, minIntervalMs) => {
          // Pure-logic oracle: eligible with no history, otherwise the gap
          // must meet or exceed the configured interval.
          const expected =
            lastInterstitialAt === null
              ? true
              : now - lastInterstitialAt >= minIntervalMs;
          expect(
            isInterstitialEligible(lastInterstitialAt, now, minIntervalMs),
          ).toBe(expected);

          // The service must agree with the logic for the same history/time.
          const repo = new FakeImpressionRepository();
          if (lastInterstitialAt !== null) {
            repo.records.push({
              playerId: 'p1',
              gameId: 'g1',
              adType: 'interstitial',
              status: 'shown',
              createdAt: new Date(lastInterstitialAt),
            });
          }
          const service = makeService(
            repo,
            { verifyRewardCompletion: async () => true },
            makeConfig(minIntervalMs),
          );
          const eligible = await service.isInterstitialEligible(
            'p1',
            'g1',
            now,
          );
          expect(eligible).toBe(expected);
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 27: Rewarded ads grant rewards only on completion
  it('grants a reward iff the ad type is rewarded and the outcome is completed; a rewarded load failure withholds the reward', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom<AdType>(...AD_TYPES),
        // outcome: true => provider confirmed completion, false => not completed.
        fc.boolean(),
        nonEmptyString,
        nonEmptyString,
        nonEmptyString,
        async (adType, completed, playerId, gameId, token) => {
          // Reward is granted only for a rewarded ad whose outcome completed.
          const expectGranted = adType === 'rewarded' && completed === true;

          // Pure-logic oracle for the grant decision.
          expect(shouldGrantReward(adType === 'rewarded' && completed)).toBe(
            expectGranted,
          );

          const repo = new FakeImpressionRepository();
          // The provider only confirms completion for a genuinely completed
          // rewarded ad; any other case (wrong type or not completed) is unverified.
          const provider: AdProvider = {
            verifyRewardCompletion: async () =>
              adType === 'rewarded' && completed,
          };
          const service = makeService(repo, provider, makeConfig(60_000));

          const result = await service.grantReward(playerId, gameId, token);
          expect(result.granted).toBe(expectGranted);

          if (expectGranted) {
            expect(result.reward).toEqual({ type: 'coins', amount: 5 });
          } else {
            // Withheld reward records a rewarded load failure (Req 11.6).
            expect(result.reward).toBeUndefined();
            expect(repo.records).toHaveLength(1);
            expect(repo.records[0]).toMatchObject({
              adType: 'rewarded',
              status: 'load_failed',
            });
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 28: Impression recording completeness
  it('records every displayed advertisement with the game id, player id, and ad type, and records a load-failure event for any load failure', async () => {
    await fc.assert(
      fc.asyncProperty(
        nonEmptyString,
        nonEmptyString,
        fc.constantFrom<AdType>(...AD_TYPES),
        fc.constantFrom<'shown' | 'load_failed'>('shown', 'load_failed'),
        async (playerId, gameId, adType, status) => {
          const repo = new FakeImpressionRepository();
          const service = makeService(
            repo,
            { verifyRewardCompletion: async () => true },
            makeConfig(60_000),
          );

          const recorded = await service.recordImpression(
            playerId,
            gameId,
            adType,
            status,
          );

          expect(recorded).toBe(true);
          expect(repo.records).toHaveLength(1);
          const rec = repo.records[0];
          // Completeness: game id, player id, and ad type are all present.
          expect(rec.gameId).toBe(gameId);
          expect(rec.playerId).toBe(playerId);
          expect(rec.adType).toBe(adType);
          // A load failure is recorded as a load-failure event.
          expect(rec.status).toBe(status);
          if (status === 'load_failed') {
            expect(rec.status).toBe('load_failed');
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 29: Ads never block core gameplay
  it('allows the player to continue core gameplay for any ad type and outcome, including load failures and provider unavailability', async () => {
    await fc.assert(
      fc.asyncProperty(
        nonEmptyString,
        nonEmptyString,
        fc.constantFrom<AdType>(...AD_TYPES),
        // Provider behaviour: completes, declines, or is unavailable (throws).
        fc.constantFrom<'complete' | 'decline' | 'unavailable'>(
          'complete',
          'decline',
          'unavailable',
        ),
        // Whether the impression store is failing writes/lookups.
        fc.boolean(),
        nonEmptyString,
        async (playerId, gameId, adType, providerMode, storeFailing, token) => {
          const repo = new FakeImpressionRepository();
          repo.failCreate = storeFailing;
          repo.failLookup = storeFailing;

          const provider: AdProvider = {
            verifyRewardCompletion: async () => {
              if (providerMode === 'unavailable') {
                throw new Error('ad network unavailable');
              }
              return providerMode === 'complete';
            },
          };
          const service = makeService(repo, provider, makeConfig(60_000));

          // No ad operation may throw into the gameplay path; each resolves so
          // the caller can always continue. We model "continue gameplay" as
          // every ad call returning without throwing.
          let canContinue = true;
          try {
            await service.isInterstitialEligible(playerId, gameId);
            await service.recordImpression(playerId, gameId, adType, 'shown');
            await service.recordImpression(
              playerId,
              gameId,
              adType,
              'load_failed',
            );
            await service.grantReward(playerId, gameId, token);
          } catch {
            canContinue = false;
          }

          // Regardless of ad type, outcome, provider unavailability, or store
          // failure, gameplay is never blocked.
          expect(canContinue).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });
});
