/**
 * Frontend runtime configuration read from Vite env vars (Req 13.6, 13.7).
 *
 * Values are inlined at build time from `import.meta.env`. Reads are defensive
 * so the module also works in non-Vite contexts (tests, SSR) where
 * `import.meta.env` may be absent.
 */

export interface AppConfig {
  /** API base URL (`VITE_API_BASE_URL`, e.g. `/api`). */
  apiBaseUrl: string;
  /** Bot username used to build share deep links (`VITE_BOT_USERNAME`). */
  botUsername: string;
  /** Shared HMAC secret for signing score submissions (`VITE_SCORE_SIGNING_SECRET`). */
  scoreSigningSecret: string;
  /**
   * When true, the app falls back to the development-only browser debug login
   * if no Telegram init data is present, so it can be opened in a normal
   * browser (`VITE_ALLOW_DEV_LOGIN`). Defaults to `import.meta.env.DEV`.
   */
  allowDevLogin: boolean;
}

/** Reads a single env var defensively, returning `fallback` when unavailable. */
function readEnv(key: string, fallback = ''): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const value = env?.[key];
    return typeof value === 'string' ? value : fallback;
  } catch {
    return fallback;
  }
}

/** Reads a boolean-ish env flag; treats `'1' | 'true'` as true. */
function readBoolEnv(key: string, fallback: boolean): boolean {
  const raw = readEnv(key);
  if (raw === '') {
    return fallback;
  }
  return raw === '1' || raw.toLowerCase() === 'true';
}

/** Reads Vite's built-in DEV flag defensively. */
function isViteDev(): boolean {
  try {
    const env = (import.meta as unknown as { env?: { DEV?: boolean } }).env;
    return env?.DEV === true;
  } catch {
    return false;
  }
}

/** Resolves the app config from the environment. */
export function loadConfig(): AppConfig {
  return {
    apiBaseUrl: readEnv('VITE_API_BASE_URL'),
    botUsername: readEnv('VITE_BOT_USERNAME'),
    scoreSigningSecret: readEnv('VITE_SCORE_SIGNING_SECRET'),
    allowDevLogin: readBoolEnv('VITE_ALLOW_DEV_LOGIN', isViteDev()),
  };
}
