import { Injectable } from '@nestjs/common';
import { AppConfig, loadConfig } from './config';

/**
 * Injectable wrapper around the validated {@link AppConfig}.
 *
 * Validation happens eagerly at construction time so that any missing secret
 * surfaces during application bootstrap rather than at first use.
 */
@Injectable()
export class ConfigService {
  private readonly config: AppConfig;

  constructor() {
    this.config = loadConfig();
  }

  get telegramBotToken(): string {
    return this.config.telegramBotToken;
  }

  get jwtSecret(): string {
    return this.config.jwtSecret;
  }

  get mongoUri(): string {
    return this.config.mongoUri;
  }

  get adProviderApiKey(): string {
    return this.config.adProviderApiKey;
  }

  get port(): number {
    return this.config.port;
  }

  get nodeEnv(): string {
    return this.config.nodeEnv;
  }

  get webAppUrl(): string {
    return this.config.webAppUrl;
  }

  /**
   * Optional Redis connection string. `undefined` when REDIS_URL is not
   * configured, in which case the app uses in-process real-time state.
   */
  get redisUrl(): string | undefined {
    return this.config.redisUrl;
  }
}
