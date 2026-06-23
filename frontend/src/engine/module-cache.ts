/**
 * Session-scoped GameModule chunk cache (Requirement 4.4).
 *
 * Game chunks are loaded via dynamic `import()`. Once a chunk has been loaded
 * in the current session, the resolved `GameModule` is cached and reused on
 * subsequent requests instead of importing the chunk again. Concurrent
 * requests for the same game id share a single in-flight import.
 *
 * The cache is keyed by a stable game id (not the importer reference), so the
 * engine can request the same game repeatedly (replay, re-entry from the feed)
 * without re-fetching the chunk.
 */
import type { GameModule } from '@tmg/shared-types';

/** A loader that returns a module exposing a GameModule (default or named). */
export type GameModuleImporter = () => Promise<GameModule | { default: GameModule }>;

/** Normalize an imported chunk to the underlying GameModule. */
function resolveModule(imported: GameModule | { default: GameModule }): GameModule {
  if (imported && typeof imported === 'object' && 'default' in imported) {
    return (imported as { default: GameModule }).default;
  }
  return imported as GameModule;
}

/**
 * Caches loaded GameModule chunks for reuse within a session (Req 4.4).
 *
 * Guarantees:
 *  - The first load of a game id invokes its importer exactly once.
 *  - Later loads of the same id resolve from cache with no further import.
 *  - Overlapping loads of the same id share one in-flight import promise.
 */
export class GameModuleCache {
  private readonly cache = new Map<string, GameModule>();
  private readonly inFlight = new Map<string, Promise<GameModule>>();
  /** Counts how many times an importer was actually invoked (diagnostics/tests). */
  private imports = 0;

  /**
   * Load a GameModule chunk by stable game id, reusing a cached module when
   * one has already been loaded this session.
   */
  load(gameId: string, importer: GameModuleImporter): Promise<GameModule> {
    const cached = this.cache.get(gameId);
    if (cached) {
      return Promise.resolve(cached);
    }

    const pending = this.inFlight.get(gameId);
    if (pending) {
      return pending;
    }

    const request = this.importModule(importer)
      .then((module) => {
        this.cache.set(gameId, module);
        return module;
      })
      .finally(() => {
        this.inFlight.delete(gameId);
      });

    this.inFlight.set(gameId, request);
    return request;
  }

  /** True when the game module is already loaded in this session's cache. */
  has(gameId: string): boolean {
    return this.cache.has(gameId);
  }

  /** Number of importer invocations performed (diagnostics/tests). */
  get importCount(): number {
    return this.imports;
  }

  /** Drop all cached modules (e.g., when the session ends). */
  clear(): void {
    this.cache.clear();
    this.inFlight.clear();
  }

  private async importModule(importer: GameModuleImporter): Promise<GameModule> {
    this.imports += 1;
    const imported = await importer();
    return resolveModule(imported);
  }
}

/** Convenience factory. */
export function createGameModuleCache(): GameModuleCache {
  return new GameModuleCache();
}
