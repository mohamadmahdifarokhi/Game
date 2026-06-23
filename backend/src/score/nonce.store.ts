import { Injectable } from '@nestjs/common';
import type { NonceStoreContract } from './nonce-store.interface';

/**
 * Tracks per-session nonces so a signed score submission can be used at most
 * once (single-use nonce to block replay attacks — design: Score Service
 * validation pipeline step 3).
 *
 * This in-memory implementation is the default and is sufficient for a single
 * Backend_API instance and the full test suite (no external services). When
 * `REDIS_URL` is configured, {@link RedisNonceStore} replaces it so stateless
 * instances behind a load balancer share nonce state (Req 18.1, 18.2).
 */
@Injectable()
export class NonceStore implements NonceStoreContract {
  private readonly consumed = new Set<string>();

  private key(playerId: string, nonce: string): string {
    return `${playerId}:${nonce}`;
  }

  /** Whether the `(playerId, nonce)` pair has already been consumed. */
  isConsumed(playerId: string, nonce: string): boolean {
    return this.consumed.has(this.key(playerId, nonce));
  }

  /** Marks the `(playerId, nonce)` pair as used so replays are rejected. */
  consume(playerId: string, nonce: string): void {
    this.consumed.add(this.key(playerId, nonce));
  }
}
