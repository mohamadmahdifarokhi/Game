/**
 * Contract for the single-use nonce store used by the Score Service anti-cheat
 * pipeline (design: validation step 3 — single-use nonce blocks replay).
 *
 * Two implementations satisfy this contract:
 *   - {@link NonceStore} — in-process `Set`, the default for single-instance
 *     deployments and the full test suite (no external services required).
 *   - {@link RedisNonceStore} — shared Redis-backed store with per-key TTL,
 *     selected when `REDIS_URL` is configured so stateless Backend_API
 *     instances behind a load balancer share nonce state (Req 18.1, 18.2).
 *
 * The async signatures accommodate the Redis-backed implementation; the
 * in-memory store resolves synchronously.
 */
export interface NonceStoreContract {
  /** Whether the `(playerId, nonce)` pair has already been consumed. */
  isConsumed(playerId: string, nonce: string): boolean | Promise<boolean>;

  /** Marks the `(playerId, nonce)` pair as used so replays are rejected. */
  consume(playerId: string, nonce: string): void | Promise<void>;
}

/**
 * Nest DI token for the active {@link NonceStoreContract} implementation.
 *
 * The {@link NonceStore} class token is preserved and aliased to this provider
 * (see `score.module.ts`) so existing `ScoreService` injection — which depends
 * on the `NonceStore` class — keeps working unchanged whether the active store
 * is the in-memory or the Redis-backed implementation.
 */
export const NONCE_STORE = Symbol('NONCE_STORE');
