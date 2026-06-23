import { AdService } from './ad.service';
import { AdConfig, AdProvider } from './ad.types';

interface FakeImpression {
  playerId: string;
  gameId: string;
  adType: string;
  status: string;
  rewardGranted?: boolean;
  createdAt: Date;
}

class FakeImpressionRepository {
  records: FakeImpression[] = [];
  failCreate = false;
  failLookup = false;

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
      createdAt: new Date(),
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
      .filter((r) => r.playerId === playerId && (!adType || r.adType === adType))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return matches[0] ?? null;
  }
}

const config: AdConfig = {
  interstitialMinIntervalMs: 60_000,
  rewardedReward: { type: 'coins', amount: 5 },
};

function makeService(
  repo: FakeImpressionRepository,
  provider: AdProvider,
): AdService {
  // The repository is structurally compatible with AdImpressionRepository for
  // the methods the service uses.
  return new AdService(repo as never, provider, config);
}

describe('AdService', () => {
  const player = 'player-1';
  const game = 'tap-rush';

  describe('isInterstitialEligible', () => {
    it('is eligible when the player has no interstitial history', async () => {
      const repo = new FakeImpressionRepository();
      const service = makeService(repo, {
        verifyRewardCompletion: async () => true,
      });
      await expect(
        service.isInterstitialEligible(player, game),
      ).resolves.toBe(true);
    });

    it('is ineligible within the configured interval', async () => {
      const repo = new FakeImpressionRepository();
      const now = 1_000_000;
      repo.records.push({
        playerId: player,
        gameId: game,
        adType: 'interstitial',
        status: 'shown',
        createdAt: new Date(now),
      });
      const service = makeService(repo, {
        verifyRewardCompletion: async () => true,
      });
      await expect(
        service.isInterstitialEligible(player, game, now + 30_000),
      ).resolves.toBe(false);
    });

    it('reports ineligible (never throws) when the lookup fails', async () => {
      const repo = new FakeImpressionRepository();
      repo.failLookup = true;
      const service = makeService(repo, {
        verifyRewardCompletion: async () => true,
      });
      await expect(
        service.isInterstitialEligible(player, game),
      ).resolves.toBe(false);
    });
  });

  describe('recordImpression', () => {
    it('records a shown impression with game, player, and ad type', async () => {
      const repo = new FakeImpressionRepository();
      const service = makeService(repo, {
        verifyRewardCompletion: async () => true,
      });
      const recorded = await service.recordImpression(
        player,
        game,
        'interstitial',
        'shown',
      );
      expect(recorded).toBe(true);
      expect(repo.records).toHaveLength(1);
      expect(repo.records[0]).toMatchObject({
        playerId: player,
        gameId: game,
        adType: 'interstitial',
        status: 'shown',
      });
    });

    it('returns false but does not throw when persistence fails', async () => {
      const repo = new FakeImpressionRepository();
      repo.failCreate = true;
      const service = makeService(repo, {
        verifyRewardCompletion: async () => true,
      });
      await expect(
        service.recordImpression(player, game, 'interstitial', 'load_failed'),
      ).resolves.toBe(false);
    });
  });

  describe('grantReward', () => {
    it('grants the reward only after provider verification', async () => {
      const repo = new FakeImpressionRepository();
      const service = makeService(repo, {
        verifyRewardCompletion: async () => true,
      });
      const result = await service.grantReward(player, game, 'token');
      expect(result.granted).toBe(true);
      expect(result.reward).toEqual(config.rewardedReward);
      expect(repo.records[0]).toMatchObject({
        adType: 'rewarded',
        status: 'rewarded',
        rewardGranted: true,
      });
    });

    it('withholds the reward and records a load failure when unverified', async () => {
      const repo = new FakeImpressionRepository();
      const service = makeService(repo, {
        verifyRewardCompletion: async () => false,
      });
      const result = await service.grantReward(player, game, 'token');
      expect(result.granted).toBe(false);
      expect(result.reward).toBeUndefined();
      expect(repo.records[0]).toMatchObject({
        adType: 'rewarded',
        status: 'load_failed',
      });
    });

    it('withholds the reward without throwing when the provider errors', async () => {
      const repo = new FakeImpressionRepository();
      const service = makeService(repo, {
        verifyRewardCompletion: async () => {
          throw new Error('provider down');
        },
      });
      const result = await service.grantReward(player, game, 'token');
      expect(result.granted).toBe(false);
    });
  });
});
