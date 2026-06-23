import type { GameCategory } from '@tmg/shared-types';
import { LAUNCH_GAMES } from './games.seed-data';

/**
 * Smoke test for the catalog seed (Task 4.7).
 *
 * Asserts the seeded launch catalog contains at least 20 enabled games and
 * that each seed document carries the metadata/anti-cheat fields the catalog
 * and score services rely on (Req 5.1).
 */

const VALID_CATEGORIES: GameCategory[] = [
  'reflex',
  'puzzle',
  'arcade',
  'memory',
  'precision',
  'word',
  'rhythm',
];

describe('Catalog seed smoke test (Req 5.1)', () => {
  it('seeds at least 20 enabled games', () => {
    const enabled = LAUNCH_GAMES.filter((game) => game.enabled === true);
    expect(enabled.length).toBeGreaterThanOrEqual(20);
  });

  it('uses a unique stable gameId for every seeded game', () => {
    const ids = LAUNCH_GAMES.map((game) => game._id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('assigns every seeded game a known category', () => {
    for (const game of LAUNCH_GAMES) {
      expect(VALID_CATEGORIES).toContain(game.category);
    }
  });

  it('gives each seeded game a coherent scoreRange and positive minPlayTimeMs', () => {
    for (const game of LAUNCH_GAMES) {
      expect(game.scoreRange.max).toBeGreaterThan(game.scoreRange.min);
      expect(game.minPlayTimeMs).toBeGreaterThan(0);
    }
  });

  it('assigns a unique rank to every seeded game for deterministic ordering', () => {
    const ranks = LAUNCH_GAMES.map((game) => game.rank);
    expect(new Set(ranks).size).toBe(ranks.length);
  });
});
