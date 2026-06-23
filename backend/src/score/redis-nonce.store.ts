import { Logger } from '@nestjs/common';
import type { RedisClientType } from 'redis';
import type { NonceStoreContract } from './nonce-store.interface';

/** Default time-to-live for a consumed nonce key (24h, in seconds). */
export const DEFAULT_NONCE_TTL_SECONDS = 24 * 60 * 60;

/**
 * Redis-backed single-use nonce store (Req 18.1, 18.2). Consumed
 * `(playerId, nonce)` pairs are stored as Redis keys with a TTL so that
 * multiple stateless Backend_API instances behind a load balancer reject
 * replays consistently, while expired entries are reclaimed automatically.
 *
 * Selected only when `REDIS_URL` is configured; the default deployment uses the
 * in-process {@link NonceStore} and needs no Redis.
 */
export class RedisNonceStore implements NonceStoreContract {
  private readonly logger = new Logger(RedisNonceStore.name);

  constructor(
    private readonly client: RedisClientType,
    private readonly ttlSeconds: number = DEFAULT_NONCE_TTL_SECONDS,
  ) {}

  /** Namespaced Redis key for a consumed nonce. */
  private key(playerId: string, nonce: string): string {
    return `nonce:${playerId}:${nonce}`;
  }

  async isConsumed(playerId: string, nonce: string): Promise<boolean> {
    const exists = await this.client.exists(this.key(playerId, nonce));
    return exists === 1;
  }

  async consume(playerId: string, nonce: string): Promise<void> {
    // Set with TTL so consumed nonces self-expire (replay window bounded).
    await this.client.set(this.key(playerId, nonce), '1', {
      EX: this.ttlSeconds,
    });
  }
}
