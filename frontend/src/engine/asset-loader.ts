/**
 * Cache-aware AssetLoader (Requirement 4.4).
 *
 * Implements the `AssetLoader` SDK contract so that any asset already loaded
 * in the current session resolves from an in-memory cache and triggers no
 * additional network fetch. Concurrent requests for the same URL are also
 * de-duplicated so they share a single in-flight fetch.
 *
 * The loader is intentionally framework-agnostic: it depends only on a
 * `fetch`-like function (injectable for testing) and keeps all state inside a
 * single session-scoped instance. Disposing the engine drops the instance and
 * therefore the cache, matching the "current session" wording of Req 4.4.
 */
import type { AssetLoader } from '@tmg/shared-types';

/** Minimal fetch signature the loader depends on (keeps it testable). */
export type FetchLike = (url: string) => Promise<{
  ok: boolean;
  status: number;
  blob: () => Promise<unknown>;
}>;

export interface SessionAssetLoaderOptions {
  /**
   * Network fetch implementation. Defaults to the global `fetch`. Injecting a
   * custom implementation lets tests assert on the number of network calls.
   */
  fetchImpl?: FetchLike;
  /**
   * Converts a successful response into the cached asset value. Defaults to
   * reading the response body as a Blob. Override to decode JSON, images, etc.
   */
  decode?: (response: Awaited<ReturnType<FetchLike>>, url: string) => Promise<unknown>;
}

/**
 * Session-scoped, cache-aware asset loader.
 *
 * Guarantees (Req 4.4):
 *  - The first request for a URL performs exactly one network fetch.
 *  - Any later request for the same URL resolves from cache with no fetch.
 *  - Overlapping requests for the same URL share one in-flight promise.
 */
export class SessionAssetLoader implements AssetLoader {
  /** Resolved assets keyed by URL. */
  private readonly cache = new Map<string, unknown>();
  /** In-flight loads keyed by URL, used to de-duplicate concurrent requests. */
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly fetchImpl: FetchLike;
  private readonly decode: NonNullable<SessionAssetLoaderOptions['decode']>;
  /** Network fetch counter, primarily for tests/diagnostics. */
  private fetches = 0;

  constructor(options: SessionAssetLoaderOptions = {}) {
    const resolvedFetch =
      options.fetchImpl ??
      (typeof fetch !== 'undefined'
        ? ((url: string) => fetch(url) as unknown as ReturnType<FetchLike>)
        : undefined);

    if (!resolvedFetch) {
      throw new Error(
        'SessionAssetLoader requires a fetch implementation (no global fetch available).',
      );
    }

    this.fetchImpl = resolvedFetch;
    this.decode = options.decode ?? ((response) => response.blob());
  }

  /**
   * Load an asset by URL. Resolves from cache when available, otherwise
   * performs a single network fetch (shared across concurrent callers).
   */
  load(url: string): Promise<unknown> {
    // 1. Already resolved this session -> return cached value, no fetch.
    if (this.cache.has(url)) {
      return Promise.resolve(this.cache.get(url));
    }

    // 2. A fetch for this URL is already in progress -> reuse it.
    const pending = this.inFlight.get(url);
    if (pending) {
      return pending;
    }

    // 3. First request for this URL -> perform exactly one network fetch.
    const request = this.fetchAsset(url)
      .then((asset) => {
        this.cache.set(url, asset);
        return asset;
      })
      .finally(() => {
        // Clear in-flight tracking whether the request succeeded or failed.
        this.inFlight.delete(url);
      });

    this.inFlight.set(url, request);
    return request;
  }

  /** True when the asset is already resolved in this session's cache. */
  has(url: string): boolean {
    return this.cache.has(url);
  }

  /** Number of network fetches performed by this loader (diagnostics/tests). */
  get networkFetchCount(): number {
    return this.fetches;
  }

  /** Drop all cached assets (e.g., when the session ends). */
  clear(): void {
    this.cache.clear();
    this.inFlight.clear();
  }

  private async fetchAsset(url: string): Promise<unknown> {
    this.fetches += 1;
    const response = await this.fetchImpl(url);
    if (!response.ok) {
      throw new Error(`Failed to load asset "${url}": HTTP ${response.status}`);
    }
    return this.decode(response, url);
  }
}

/** Convenience factory mirroring the constructor. */
export function createSessionAssetLoader(
  options?: SessionAssetLoaderOptions,
): SessionAssetLoader {
  return new SessionAssetLoader(options);
}
