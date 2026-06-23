/**
 * Typed configuration module with fail-fast validation of required secrets.
 *
 * The validation logic is pure and exported so it can be unit/property tested
 * without starting the Nest application (see Requirements 13.7, 13.8).
 */

export type EnvSource = Record<string, string | undefined>;

/**
 * The required secret/configuration keys that must be present in the
 * environment for the Backend_API to start.
 *
 * Derived from the design's required secrets: bot token, JWT secret,
 * Mongo URI, and ad provider keys.
 */
export const REQUIRED_SECRET_KEYS = [
  'TELEGRAM_BOT_TOKEN',
  'JWT_SECRET',
  'MONGO_URI',
  'AD_PROVIDER_API_KEY',
] as const;

export type RequiredSecretKey = (typeof REQUIRED_SECRET_KEYS)[number];

/**
 * The typed, validated application configuration.
 */
export interface AppConfig {
  telegramBotToken: string;
  jwtSecret: string;
  mongoUri: string;
  adProviderApiKey: string;
  /** Non-secret runtime settings with sensible defaults. */
  port: number;
  nodeEnv: string;
  /** Public URL of the Mini_App opened by the Telegram bot's Web App button. */
  webAppUrl: string;
  /**
   * OPTIONAL Redis connection string. When present, the Backend_API runs as a
   * stateless instance backed by a shared real-time backplane: the Socket.IO
   * Redis adapter (pub/sub) and the single-use nonce store both use Redis so
   * multiple instances behind a load balancer share session/Chat_Session state
   * and broadcasts reach every participant regardless of instance (Req 18.1,
   * 18.2, 18.5). When absent, the app falls back to in-process state and is
   * single-instance — no Redis is required to run the app or the test suite.
   */
  redisUrl?: string;
}

/**
 * Error thrown when one or more required secrets are absent from the
 * environment. Carries the list of missing keys for reporting.
 */
export class MissingConfigError extends Error {
  readonly missingKeys: string[];

  constructor(missingKeys: string[]) {
    super(
      `Missing required configuration key(s): ${missingKeys.join(', ')}`,
    );
    this.name = 'MissingConfigError';
    this.missingKeys = missingKeys;
  }
}

/**
 * A value is considered present only when it is a non-empty, non-whitespace
 * string. Empty strings (e.g. `KEY=`) are treated as missing.
 */
function isPresent(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Returns the list of required secret keys that are absent (or blank) in the
 * provided environment source. Pure function — safe to test in isolation.
 */
export function findMissingSecrets(env: EnvSource): RequiredSecretKey[] {
  return REQUIRED_SECRET_KEYS.filter((key) => !isPresent(env[key]));
}

/**
 * Validates and loads the typed configuration from the provided environment.
 *
 * @throws {MissingConfigError} when any required secret is absent.
 */
export function loadConfig(env: EnvSource = process.env): AppConfig {
  const missingKeys = findMissingSecrets(env);
  if (missingKeys.length > 0) {
    throw new MissingConfigError(missingKeys);
  }

  const parsedPort = Number.parseInt(env.PORT ?? '', 10);

  return {
    // Non-null assertions are safe here: findMissingSecrets guarantees presence.
    telegramBotToken: env.TELEGRAM_BOT_TOKEN!,
    jwtSecret: env.JWT_SECRET!,
    mongoUri: env.MONGO_URI!,
    adProviderApiKey: env.AD_PROVIDER_API_KEY!,
    port: Number.isFinite(parsedPort) ? parsedPort : 3000,
    nodeEnv: env.NODE_ENV ?? 'development',
    webAppUrl: env.WEB_APP_URL ?? 'https://t.me',
    // Optional: only set when a non-blank value is provided. Absence keeps the
    // app in single-instance, in-process mode (no fail-fast — Req 18.1).
    redisUrl: isPresent(env.REDIS_URL) ? env.REDIS_URL.trim() : undefined,
  };
}
