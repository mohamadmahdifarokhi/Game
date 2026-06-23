import {
  EnvSource,
  MissingConfigError,
  REQUIRED_SECRET_KEYS,
  findMissingSecrets,
  loadConfig,
} from './config';

function completeEnv(overrides: EnvSource = {}): EnvSource {
  return {
    TELEGRAM_BOT_TOKEN: 'bot-token',
    JWT_SECRET: 'jwt-secret',
    MONGO_URI: 'mongodb://localhost:27017/tmg',
    AD_PROVIDER_API_KEY: 'ad-key',
    ...overrides,
  };
}

describe('config validation', () => {
  describe('findMissingSecrets', () => {
    it('returns no missing keys when all secrets are present', () => {
      expect(findMissingSecrets(completeEnv())).toEqual([]);
    });

    it('reports a single absent key', () => {
      const env = completeEnv({ JWT_SECRET: undefined });
      expect(findMissingSecrets(env)).toEqual(['JWT_SECRET']);
    });

    it('reports every absent key', () => {
      expect(findMissingSecrets({})).toEqual([...REQUIRED_SECRET_KEYS]);
    });

    it('treats blank/whitespace values as missing', () => {
      const env = completeEnv({ MONGO_URI: '   ', TELEGRAM_BOT_TOKEN: '' });
      expect(findMissingSecrets(env).sort()).toEqual(
        ['MONGO_URI', 'TELEGRAM_BOT_TOKEN'].sort(),
      );
    });
  });

  describe('loadConfig', () => {
    it('loads typed config when all secrets are present', () => {
      const config = loadConfig(completeEnv({ PORT: '4000', NODE_ENV: 'production' }));
      expect(config).toEqual({
        telegramBotToken: 'bot-token',
        jwtSecret: 'jwt-secret',
        mongoUri: 'mongodb://localhost:27017/tmg',
        adProviderApiKey: 'ad-key',
        port: 4000,
        nodeEnv: 'production',
        webAppUrl: 'https://t.me',
      });
    });

    it('defaults port to 3000 and nodeEnv to development', () => {
      const config = loadConfig(completeEnv());
      expect(config.port).toBe(3000);
      expect(config.nodeEnv).toBe('development');
    });

    it('throws MissingConfigError listing all missing keys', () => {
      expect(() => loadConfig({})).toThrow(MissingConfigError);
      try {
        loadConfig({ JWT_SECRET: 'x', MONGO_URI: 'y' });
      } catch (err) {
        expect(err).toBeInstanceOf(MissingConfigError);
        expect((err as MissingConfigError).missingKeys.sort()).toEqual(
          ['AD_PROVIDER_API_KEY', 'TELEGRAM_BOT_TOKEN'].sort(),
        );
      }
    });
  });
});
