/**
 * Integration test: dev Docker composition binds configuration from
 * environment variables (Requirement 13.6).
 *
 * "WHEN the development Docker composition is started, THE Platform SHALL load
 *  configuration values from environment variables."
 *
 * Booting a real Docker daemon is not required for this test to pass. We assert
 * the binding contract at two layers:
 *
 *   1. docker-compose.dev.yml wires each required configuration value through
 *      `${VAR}` environment interpolation in the service `environment:` block
 *      rather than hardcoding secrets.
 *   2. The backend `loadConfig()` reader binds those exact env-var NAMES into
 *      typed config when the environment supplies them — i.e. the names the
 *      compose file injects and the names the app reads are the same.
 *
 * If a real `docker compose` CLI is available, we additionally run
 * `docker compose ... config` with a sample env and assert the interpolation
 * resolves to the supplied values. That step is skipped (not failed) when no
 * Docker CLI is present, so the test never requires a running daemon.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AppConfig, REQUIRED_SECRET_KEYS, loadConfig } from './config';

const REPO_ROOT = join(__dirname, '..', '..', '..');
const COMPOSE_PATH = join(REPO_ROOT, 'docker-compose.dev.yml');

/**
 * Minimal indentation-based parser for the `environment:` map of a single
 * service in the dev compose file. We intentionally avoid adding a YAML
 * dependency: the dev compose file uses a simple, well-known shape (2-space
 * indent per nesting level, `KEY: VALUE` entries), which is all we need.
 *
 * Returns a map of declared environment keys to their raw (un-interpolated)
 * compose values, e.g. `{ MONGO_URI: '${MONGO_URI:-mongodb://mongo:27017/tmg}' }`.
 */
function parseServiceEnvironment(
  compose: string,
  serviceName: string,
): Record<string, string> {
  const lines = compose.split(/\r?\n/);

  // Locate the `services:` block.
  const servicesIdx = lines.findIndex((l) => /^services:\s*$/.test(l));
  if (servicesIdx === -1) {
    throw new Error('No `services:` block found in compose file');
  }

  // Find the target service header (indented 2 spaces under `services:`).
  const serviceHeader = new RegExp(`^  ${serviceName}:\\s*$`);
  let i = servicesIdx + 1;
  for (; i < lines.length; i++) {
    if (serviceHeader.test(lines[i])) break;
  }
  if (i >= lines.length) {
    throw new Error(`Service \`${serviceName}\` not found in compose file`);
  }

  // Within the service body (indent >= 4), find the `environment:` key.
  let envIdx = -1;
  for (let j = i + 1; j < lines.length; j++) {
    const line = lines[j];
    if (line.trim() === '') continue;
    const indent = line.length - line.trimStart().length;
    // Left the service body when indentation drops to the service level or above.
    if (indent <= 2) break;
    if (/^ {4}environment:\s*$/.test(line)) {
      envIdx = j;
      break;
    }
  }
  if (envIdx === -1) {
    throw new Error(
      `No \`environment:\` block found for service \`${serviceName}\``,
    );
  }

  // Collect entries indented deeper than `environment:` (expected 6 spaces).
  const env: Record<string, string> = {};
  for (let k = envIdx + 1; k < lines.length; k++) {
    const line = lines[k];
    if (line.trim() === '') continue;
    const indent = line.length - line.trimStart().length;
    if (indent <= 4) break; // end of the environment block
    const match = line.trim().match(/^([A-Za-z_][A-Za-z0-9_]*):\s*(.*)$/);
    if (!match) continue;
    const [, key, rawValue] = match;
    // Strip surrounding quotes if present (e.g. PORT: "3000").
    env[key] = rawValue.replace(/^["'](.*)["']$/, '$1');
  }
  return env;
}

/**
 * The compose env-var NAME that each typed config field is sourced from. This
 * pins the contract between what the compose file injects and what loadConfig
 * reads. REQUIRED_SECRET_KEYS is the source of truth for the secret names.
 */
const SECRET_TO_CONFIG_FIELD: Record<
  (typeof REQUIRED_SECRET_KEYS)[number],
  keyof AppConfig
> = {
  TELEGRAM_BOT_TOKEN: 'telegramBotToken',
  JWT_SECRET: 'jwtSecret',
  MONGO_URI: 'mongoUri',
  AD_PROVIDER_API_KEY: 'adProviderApiKey',
};

describe('dev Docker composition config binding (Req 13.6)', () => {
  let compose: string;
  let backendEnv: Record<string, string>;

  beforeAll(() => {
    expect(existsSync(COMPOSE_PATH)).toBe(true);
    compose = readFileSync(COMPOSE_PATH, 'utf8');
    backendEnv = parseServiceEnvironment(compose, 'backend');
  });

  it('declares an environment entry for every required secret on the backend service', () => {
    for (const key of REQUIRED_SECRET_KEYS) {
      expect(backendEnv).toHaveProperty(key);
    }
  });

  it('sources every required secret via ${VAR} interpolation referencing the same env var (no hardcoded secrets)', () => {
    for (const key of REQUIRED_SECRET_KEYS) {
      const value = backendEnv[key];
      // The value must interpolate the identically-named environment variable,
      // either `${KEY}` or `${KEY:-default}`. This proves the value comes from
      // the environment at runtime rather than being baked into the compose file.
      const interpolation = new RegExp(`\\$\\{${key}(:-[^}]*)?\\}`);
      expect(value).toMatch(interpolation);
      // Guard against an accidentally committed literal secret: the entire value
      // is just the interpolation token (plus optional default), never a bare
      // literal like a real token string.
      expect(value.trim().startsWith('${')).toBe(true);
    }
  });

  it('binds the same env var names into typed config via loadConfig', () => {
    // Sample environment using the exact names the compose file injects.
    const sampleValues: Record<string, string> = {
      TELEGRAM_BOT_TOKEN: '123456:sample-bot-token',
      JWT_SECRET: 'sample-jwt-secret',
      MONGO_URI: 'mongodb://mongo:27017/tmg',
      AD_PROVIDER_API_KEY: 'sample-ad-key',
      NODE_ENV: 'development',
      PORT: '3000',
    };

    const config = loadConfig(sampleValues);

    // Each required secret must surface on the typed config under its field.
    for (const key of REQUIRED_SECRET_KEYS) {
      const field = SECRET_TO_CONFIG_FIELD[key];
      expect(config[field]).toBe(sampleValues[key]);
    }
    // Non-secret runtime settings bind too.
    expect(config.port).toBe(3000);
    expect(config.nodeEnv).toBe('development');
  });

  it('reads non-secret runtime settings (NODE_ENV, PORT) from the backend service environment', () => {
    // These are wired in the dev composition; confirm the keys exist so the
    // binding contract covers runtime settings as well as secrets.
    expect(backendEnv).toHaveProperty('NODE_ENV');
    expect(backendEnv).toHaveProperty('PORT');
  });

  it('resolves env-var interpolation via `docker compose config` when a Docker CLI is available', () => {
    // Detect a usable docker compose CLI without requiring a running daemon.
    let composeArgs: string[] | null = null;
    try {
      execFileSync('docker', ['compose', 'version'], { stdio: 'ignore' });
      composeArgs = ['compose'];
    } catch {
      try {
        execFileSync('docker-compose', ['version'], { stdio: 'ignore' });
        composeArgs = [];
      } catch {
        composeArgs = null;
      }
    }

    if (composeArgs === null) {
      // No Docker CLI in this environment — the YAML-parsing + loadConfig
      // assertions above already prove the binding contract. Skip cleanly.
      console.warn(
        'docker compose CLI not available; skipping live interpolation check',
      );
      return;
    }

    const sampleEnv = {
      ...process.env,
      TELEGRAM_BOT_TOKEN: 'live-bot-token',
      JWT_SECRET: 'live-jwt-secret',
      MONGO_URI: 'mongodb://mongo:27017/live',
      AD_PROVIDER_API_KEY: 'live-ad-key',
    };

    const bin = composeArgs.length ? 'docker' : 'docker-compose';
    const args = [...composeArgs, '-f', COMPOSE_PATH, 'config'];
    const rendered = execFileSync(bin, args, {
      cwd: REPO_ROOT,
      env: sampleEnv,
      encoding: 'utf8',
    });

    // The rendered config must contain the values supplied via the environment,
    // proving `${VAR}` interpolation resolved from env vars at compose time.
    expect(rendered).toContain('live-bot-token');
    expect(rendered).toContain('live-jwt-secret');
    expect(rendered).toContain('mongodb://mongo:27017/live');
    expect(rendered).toContain('live-ad-key');
  });
});
