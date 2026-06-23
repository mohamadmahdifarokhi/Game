/**
 * Telegram auth bootstrap (Req 1.1, 1.6).
 *
 * On Mini App launch the frontend reads `window.Telegram.WebApp.initData` and
 * POSTs it to `/auth/telegram`. The Backend_API validates the signature, upserts
 * the Player, and returns `{ sessionToken, player }` (AuthResponse). We store the
 * returned session token so every subsequent REST/WS call is authenticated.
 */
import type { AuthResponse } from '@tmg/shared-types';
import { ApiClient } from './client';
import { getTelegramWebApp, readInitData, type TelegramWebApp } from './telegram';

/** Raised when no Telegram init data is available (e.g. opened outside Telegram). */
export class MissingInitDataError extends Error {
  constructor() {
    super('Telegram init data is unavailable; the app must be opened inside Telegram.');
    this.name = 'MissingInitDataError';
  }
}

export interface AuthBootstrapOptions {
  /** Override the Telegram WebApp bridge (defaults to window.Telegram.WebApp). */
  webApp?: TelegramWebApp;
  /**
   * When true and no Telegram init data is available, fall back to the
   * development-only browser debug login (`POST /auth/dev`) instead of throwing
   * `MissingInitDataError`. Intended for opening the Mini App in a normal
   * browser; the backend only honours it when `NODE_ENV === 'development'`.
   */
  allowDevFallback?: boolean;
}

/** Mock user fields accepted by the development-only `POST /auth/dev` login. */
export interface DevLoginUser {
  telegramId?: number;
  username?: string;
  firstName?: string;
}

/**
 * Authenticates with an explicit init-data string and stores the session token.
 * Kept separate from `bootstrapAuth` so the network/token logic is testable
 * without a Telegram bridge.
 */
export async function authenticateWithInitData(
  client: ApiClient,
  initData: string,
): Promise<AuthResponse> {
  // The bootstrap call itself must NOT carry a stale Authorization header.
  const response = await client.post<AuthResponse>(
    '/auth/telegram',
    { initData },
    { skipAuth: true },
  );
  client.tokenStore.set(response.sessionToken);
  return response;
}

/**
 * DEVELOPMENT-ONLY browser debug login. POSTs to `/auth/dev`, which mints a
 * session for a mock user so the app can be exercised outside Telegram. The
 * backend rejects this with 403 unless it is running in development.
 */
export async function authenticateDev(
  client: ApiClient,
  user: DevLoginUser = {},
): Promise<AuthResponse> {
  const response = await client.post<AuthResponse>('/auth/dev', user, {
    skipAuth: true,
  });
  client.tokenStore.set(response.sessionToken);
  return response;
}

/**
 * Reads init data from the Telegram bridge and performs the auth handshake
 * (Req 1.1). Throws `MissingInitDataError` when no init data is present, unless
 * `allowDevFallback` is set — in which case it uses the dev browser login.
 */
export async function bootstrapAuth(
  client: ApiClient,
  options: AuthBootstrapOptions = {},
): Promise<AuthResponse> {
  const webApp = options.webApp ?? getTelegramWebApp();
  // Signal readiness to the Telegram client if the bridge is present.
  webApp?.ready?.();

  const initData = readInitData(webApp);
  if (!initData) {
    if (options.allowDevFallback) {
      return authenticateDev(client);
    }
    throw new MissingInitDataError();
  }
  return authenticateWithInitData(client, initData);
}
