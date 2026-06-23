import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { loadConfig, MissingConfigError } from './config';
import { RedisIoAdapter } from './realtime';

async function bootstrap(): Promise<void> {
  // Fail fast on missing required secrets before any Nest wiring happens.
  // Exits non-zero and reports the missing key name(s) (Req 13.7, 13.8).
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    if (err instanceof MissingConfigError) {
      // eslint-disable-next-line no-console
      console.error(
        `FATAL: cannot start Backend_API. Missing required configuration key(s): ${err.missingKeys.join(
          ', ',
        )}`,
      );
      process.exit(1);
    }
    throw err;
  }

  const app = await NestFactory.create(AppModule);

  // Wire the Socket.IO transport. When REDIS_URL is configured the adapter
  // uses a Redis pub/sub backplane so broadcasts reach participants across all
  // stateless instances (Req 18.1, 18.2, 18.5); otherwise it falls back to the
  // default in-process adapter for single-instance deployments.
  const ioAdapter = new RedisIoAdapter(app, config.redisUrl);
  await ioAdapter.connectToRedis();
  app.useWebSocketAdapter(ioAdapter);

  await app.listen(config.port);
}

void bootstrap();
