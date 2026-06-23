import { Logger, type Provider } from '@nestjs/common';
import { createClient, type RedisClientType } from 'redis';
import { ConfigService } from '../config';
import { NONCE_STORE } from './nonce-store.interface';
import { NonceStore } from './nonce.store';
import { RedisNonceStore } from './redis-nonce.store';

/**
 * Provides the active single-use nonce store under the {@link NONCE_STORE}
 * token.
 *
 * Selection is config-driven (Req 18.1, 18.2):
 *   - `REDIS_URL` absent  -> in-process {@link NonceStore} (default; no Redis
 *     required, so the app and the full test suite run unchanged).
 *   - `REDIS_URL` present -> {@link RedisNonceStore} backed by a connected
 *     Redis client, so stateless instances behind a load balancer share nonce
 *     state.
 *
 * The factory is async so the Redis client is connected before first use. A
 * connection failure falls back to the in-memory store and logs a warning
 * rather than crashing startup, keeping single-instance behaviour available.
 */
export const NonceStoreProvider: Provider = {
  provide: NONCE_STORE,
  inject: [ConfigService, NonceStore],
  useFactory: async (
    config: ConfigService,
    inMemory: NonceStore,
  ): Promise<NonceStore | RedisNonceStore> => {
    const logger = new Logger('NonceStoreProvider');
    const redisUrl = config.redisUrl;

    if (!redisUrl) {
      return inMemory;
    }

    try {
      const client: RedisClientType = createClient({ url: redisUrl });
      client.on('error', (err) =>
        logger.error(`Redis nonce store client error: ${String(err)}`),
      );
      await client.connect();
      logger.log('Using Redis-backed single-use nonce store (shared state).');
      return new RedisNonceStore(client);
    } catch (err) {
      logger.warn(
        `Failed to connect to Redis at REDIS_URL; falling back to in-memory nonce store: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return inMemory;
    }
  },
};
