import fc from 'fast-check';
import type { GameCategory } from '@tmg/shared-types';
import { GameDocument } from '../database';
import { CatalogService, MAX_PAGE_LIMIT } from './catalog.service';

/**
 * Minimal shape of a `games` record exercised by the CatalogService read path.
 * Cast to GameDocument for the fake repository since the service only touches
 * these plain fields.
 */
interface FakeGame {
  _id: string;
  name: string;
  description: string;
  category: GameCategory;
  previewAssetRef: string;
  rank: number;
  enabled: boolean;
  scoreRange: { min: number; max: number };
  higherIsBetter: boolean;
  minPlayTimeMs: number;
}

/**
 * In-memory stand-in for GameRepository that faithfully mirrors the Mongo
 * query semantics the real repository relies on: filter by `enabled`, order by
 * `rank` then `_id`, and keyset-paginate strictly after `(rank, gameId)`,
 * fetching one extra document so the service can detect more pages.
 */
class FakeGameRepository {
  constructor(private readonly games: FakeGame[]) {}

  private enabledSorted(): FakeGame[] {
    return this.games
      .filter((g) => g.enabled)
      .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a._id < b._id ? -1 : a._id > b._id ? 1 : 0));
  }

  async findEnabledPage(
    limit: number,
    after?: { rank: number; gameId: string },
  ): Promise<GameDocument[]> {
    let rows = this.enabledSorted();
    if (after) {
      rows = rows.filter(
        (g) =>
          g.rank > after.rank ||
          (g.rank === after.rank && g._id > after.gameId),
      );
    }
    return rows.slice(0, limit + 1) as unknown as GameDocument[];
  }

  async findById(id: string): Promise<GameDocument | null> {
    return (this.games.find((g) => g._id === id) ?? null) as unknown as GameDocument | null;
  }
}

const CATEGORIES: GameCategory[] = [
  'reflex',
  'puzzle',
  'arcade',
  'memory',
  'precision',
  'word',
  'rhythm',
];

/** Strings guaranteed to be non-empty (used for required metadata fields). */
const nonEmptyString = fc
  .string({ minLength: 1, maxLength: 24 })
  .filter((s) => s.length > 0);

/** A single arbitrary game record with all required metadata fields populated. */
function gameArb(overrides?: { enabled?: boolean }): fc.Arbitrary<FakeGame> {
  return fc.record({
    _id: fc
      .string({ minLength: 1, maxLength: 12 })
      .filter((s) => s.length > 0),
    name: nonEmptyString,
    description: nonEmptyString,
    category: fc.constantFrom(...CATEGORIES),
    previewAssetRef: nonEmptyString,
    rank: fc.integer({ min: -1000, max: 1000 }),
    enabled:
      overrides?.enabled === undefined
        ? fc.boolean()
        : fc.constant(overrides.enabled),
    scoreRange: fc.record({
      min: fc.integer({ min: 0, max: 1000 }),
      max: fc.integer({ min: 0, max: 1_000_000 }),
    }),
    higherIsBetter: fc.boolean(),
    minPlayTimeMs: fc.nat({ max: 60_000 }),
  });
}

/** A set of games with unique `_id`s (gameId is the primary key). */
function uniqueGamesArb(
  opts?: { enabled?: boolean; minLength?: number; maxLength?: number },
): fc.Arbitrary<FakeGame[]> {
  return fc.uniqueArray(gameArb({ enabled: opts?.enabled }), {
    selector: (g) => g._id,
    minLength: opts?.minLength ?? 0,
    maxLength: opts?.maxLength ?? 30,
  });
}

/**
 * Walks the entire catalog via cursor pagination and returns every preview in
 * page order. Guards against runaway loops if pagination were ever broken.
 */
async function collectAll(
  service: CatalogService,
  limit = MAX_PAGE_LIMIT,
): Promise<Awaited<ReturnType<CatalogService['list']>>['items']> {
  const items: Awaited<ReturnType<CatalogService['list']>>['items'] = [];
  let cursor: string | undefined;
  for (let guard = 0; guard < 1000; guard++) {
    const page = await service.list(cursor, limit);
    items.push(...page.items);
    if (!page.nextCursor) {
      return items;
    }
    cursor = page.nextCursor;
  }
  throw new Error('pagination did not terminate');
}

function makeService(games: FakeGame[]): CatalogService {
  return new CatalogService(new FakeGameRepository(games) as never);
}

describe('CatalogService catalog read model (properties)', () => {
  // Feature: telegram-mini-game-platform, Property 10: Catalog metadata completeness
  it('returns a unique id, name, description, category, and preview asset ref (each non-empty) for every catalog game', async () => {
    await fc.assert(
      fc.asyncProperty(uniqueGamesArb(), async (games) => {
        const service = makeService(games);
        const items = await collectAll(service);

        const seenIds = new Set<string>();
        for (const item of items) {
          expect(item.gameId.length).toBeGreaterThan(0);
          expect(item.name.length).toBeGreaterThan(0);
          expect(item.description.length).toBeGreaterThan(0);
          expect(item.category.length).toBeGreaterThan(0);
          expect(CATEGORIES).toContain(item.category);
          expect(item.previewAssetUrl.length).toBeGreaterThan(0);

          // Identifier uniqueness across the catalog.
          expect(seenIds.has(item.gameId)).toBe(false);
          seenIds.add(item.gameId);
        }
      }),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 11: Catalog ordering by configurable rank
  it('orders the catalog non-decreasingly by rank with gameId as a stable secondary key', async () => {
    await fc.assert(
      fc.asyncProperty(
        uniqueGamesArb({ enabled: true }),
        fc.integer({ min: 1, max: MAX_PAGE_LIMIT }),
        async (games, limit) => {
          const service = makeService(games);
          const rankById = new Map(games.map((g) => [g._id, g.rank]));
          const items = await collectAll(service, limit);

          for (let i = 1; i < items.length; i++) {
            const prevRank = rankById.get(items[i - 1].gameId)!;
            const currRank = rankById.get(items[i].gameId)!;
            // Non-decreasing by rank.
            expect(prevRank).toBeLessThanOrEqual(currRank);
            // gameId is the stable secondary key when ranks tie.
            if (prevRank === currRank) {
              expect(items[i - 1].gameId < items[i].gameId).toBe(true);
            }
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 12: Disabled games are excluded
  it('excludes every disabled game and includes every enabled game across the catalog', async () => {
    await fc.assert(
      fc.asyncProperty(uniqueGamesArb(), async (games) => {
        const service = makeService(games);
        const items = await collectAll(service);
        const returnedIds = new Set(items.map((i) => i.gameId));

        const enabledIds = new Set(
          games.filter((g) => g.enabled).map((g) => g._id),
        );
        const disabledIds = new Set(
          games.filter((g) => !g.enabled).map((g) => g._id),
        );

        // No disabled game appears.
        for (const id of disabledIds) {
          expect(returnedIds.has(id)).toBe(false);
        }
        // Every enabled game appears exactly once.
        expect(returnedIds.size).toBe(enabledIds.size);
        for (const id of enabledIds) {
          expect(returnedIds.has(id)).toBe(true);
        }
      }),
      { numRuns: 100 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 13: Adding a game is additive
  it('leaves every pre-existing record unchanged and includes any newly inserted enabled game', async () => {
    await fc.assert(
      fc.asyncProperty(
        uniqueGamesArb({ enabled: true }),
        gameArb({ enabled: true }),
        async (existing, candidate) => {
          // Ensure the new game's id does not collide with the existing set.
          fc.pre(existing.every((g) => g._id !== candidate._id));

          const before = await collectAll(makeService(existing));
          const beforeById = new Map(before.map((i) => [i.gameId, i]));

          const withNew = [...existing, candidate];
          const after = await collectAll(makeService(withNew));
          const afterById = new Map(after.map((i) => [i.gameId, i]));

          // Every pre-existing record is unchanged after the insertion.
          for (const prev of before) {
            const now = afterById.get(prev.gameId);
            expect(now).toBeDefined();
            expect(now).toEqual(prev);
          }

          // The new game is now present in the catalog.
          expect(afterById.has(candidate._id)).toBe(true);

          // The pre-existing set is fully preserved (additive, not replacing).
          for (const id of beforeById.keys()) {
            expect(afterById.has(id)).toBe(true);
          }
          expect(after.length).toBe(before.length + 1);
        },
      ),
      { numRuns: 100 },
    );
  });
});
