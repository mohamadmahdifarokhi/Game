import { Logger, type INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { createClient, type RedisClientType } from 'redis';
import type { Server, ServerOptions } from 'socket.io';

/**
 * Socket.IO WebSocket adapter with an OPTIONAL Redis pub/sub backplane
 * (Req 18.1, 18.2, 18.5).
 *
 * When a `redisUrl` is provided, every Socket.IO server created by Nest is
 * wired with the `@socket.io/redis-adapter` so that broadcasts (e.g. session
 * `started` / `ranking` events on the `/match` namespace) fan out across all
 * stateless Backend_API instances behind a load balancer — a player connected
 * to instance A receives broadcasts originated on instance B.
 *
 * When no `redisUrl` is provided, this behaves exactly like the default
 * {@link IoAdapter} (single-instance, in-process). This keeps the app and the
 * full test suite runnable without Redis.
 *
 * Call {@link connectToRedis} once during bootstrap before
 * `app.useWebSocketAdapter(...)`. If the connection fails, the adapter logs a
 * warning and falls back to the in-process adapter rather than crashing.
 */
export class RedisIoAdapter extends IoAdapter {
  private readonly logger = new Logger(RedisIoAdapter.name);
  private adapterConstructor?: ReturnType<typeof createAdapter>;
  private pubClient?: RedisClientType;
  private subClient?: RedisClientType;

  constructor(
    app: INestApplicationContext,
    private readonly redisUrl?: string,
  ) {
    super(app);
  }

  /**
   * Connects the pub/sub Redis clients and builds the adapter factory. A no-op
   * (resolves immediately) when no `redisUrl` was configured. On any connection
   * error it logs and leaves the adapter unset so the default in-process
   * adapter is used.
   */
  async connectToRedis(): Promise<void> {
    if (!this.redisUrl) {
      return;
    }

    try {
      const pubClient: RedisClientType = createClient({ url: this.redisUrl });
      const subClient: RedisClientType = pubClient.duplicate();

      pubClient.on('error', (err) =>
        this.logger.error(`Redis pub client error: ${String(err)}`),
      );
      subClient.on('error', (err) =>
        this.logger.error(`Redis sub client error: ${String(err)}`),
      );

      await Promise.all([pubClient.connect(), subClient.connect()]);

      this.pubClient = pubClient;
      this.subClient = subClient;
      this.adapterConstructor = createAdapter(pubClient, subClient);
      this.logger.log(
        'Socket.IO Redis adapter connected — broadcasts span all instances.',
      );
    } catch (err) {
      this.logger.warn(
        `Failed to connect Socket.IO Redis adapter; falling back to in-process adapter: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      this.adapterConstructor = undefined;
    }
  }

  /** Whether the Redis backplane is active for this adapter. */
  get isRedisEnabled(): boolean {
    return this.adapterConstructor !== undefined;
  }

  createIOServer(port: number, options?: ServerOptions): Server {
    const server: Server = super.createIOServer(port, options);
    if (this.adapterConstructor) {
      server.adapter(this.adapterConstructor);
    }
    return server;
  }
}
