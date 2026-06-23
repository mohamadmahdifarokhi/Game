/**
 * Minimal typings and accessors for the Telegram Mini App (Web App) bridge.
 *
 * The Telegram client injects `window.Telegram.WebApp` when the page is opened
 * inside Telegram. We only model the surface we actually use here:
 *   - `initData`: the signed init-data string POSTed to `/auth/telegram` (Req 1.1),
 *   - `openTelegramLink` / `openLink`: used by the share flow (Req 8.1).
 *
 * Everything is read defensively so the app degrades gracefully when running
 * outside Telegram (e.g. local dev, tests).
 */

/** The slice of the Telegram WebApp API the platform depends on. */
export interface TelegramWebApp {
  /** Signed init-data query string supplied by the Telegram client (Req 1.1). */
  initData?: string;
  /** Parsed, unsigned convenience view of the init data. */
  initDataUnsafe?: {
    user?: { id: number; username?: string; first_name?: string; photo_url?: string };
    start_param?: string;
  };
  /** Opens a t.me link inside the Telegram client (used for sharing). */
  openTelegramLink?: (url: string) => void;
  /** Opens an arbitrary external link. */
  openLink?: (url: string) => void;
  /** Signals to the Telegram client that the Mini App is ready. */
  ready?: () => void;
}

export interface TelegramNamespace {
  WebApp?: TelegramWebApp;
}

declare global {
  interface Window {
    Telegram?: TelegramNamespace;
  }
}

/**
 * Returns the Telegram WebApp bridge if present.
 * `undefined` when running outside the Telegram client.
 */
export function getTelegramWebApp(): TelegramWebApp | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }
  return window.Telegram?.WebApp;
}

/**
 * Reads `window.Telegram.WebApp.initData` (Req 1.1).
 * Returns `null` when the bridge is missing or the init data is empty, so the
 * caller can decide how to handle a non-Telegram environment.
 */
export function readInitData(webApp: TelegramWebApp | undefined = getTelegramWebApp()): string | null {
  const initData = webApp?.initData;
  if (typeof initData === 'string' && initData.length > 0) {
    return initData;
  }
  return null;
}
