import fc from 'fast-check';
import {
  EnvSource,
  MissingConfigError,
  REQUIRED_SECRET_KEYS,
  loadConfig,
} from './config';

/**
 * A fully-populated environment with every required secret present.
 */
function completeEnv(): Record<string, string> {
  return {
    TELEGRAM_BOT_TOKEN: 'bot-token',
    JWT_SECRET: 'jwt-secret',
    MONGO_URI: 'mongodb://localhost:27017/tmg',
    AD_PROVIDER_API_KEY: 'ad-key',
  };
}

describe('config startup secret validation (property)', () => {
  // Feature: telegram-mini-game-platform, Property 30: Startup fails on missing required secrets
  it('fails to start and reports exactly the missing required secrets for any absent subset', () => {
    fc.assert(
      fc.property(
        // A non-empty subset of the required secret keys to remove from the env.
        fc
          .subarray([...REQUIRED_SECRET_KEYS], { minLength: 1 })
          .map((keys) => [...new Set(keys)]),
        (absentKeys) => {
          const env: EnvSource = completeEnv();
          for (const key of absentKeys) {
            delete env[key];
          }

          let thrown: unknown;
          try {
            loadConfig(env);
          } catch (err) {
            thrown = err;
          }

          // Startup must fail with a MissingConfigError.
          expect(thrown).toBeInstanceOf(MissingConfigError);

          // The error must report exactly the absent keys (no more, no fewer).
          const reported = (thrown as MissingConfigError).missingKeys;
          expect([...reported].sort()).toEqual([...absentKeys].sort());

          // The human-readable message must name every missing key.
          for (const key of absentKeys) {
            expect((thrown as MissingConfigError).message).toContain(key);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
