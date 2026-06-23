/**
 * Result sharing to Telegram (Req 8.1, 8.2, 8.4).
 *
 * When a game session ends, the Game_Engine exposes a share control. Activating
 * it builds a Telegram share flow for the result (game + score) using the same
 * deep-link scheme as the bot: `https://t.me/<bot>?startapp=g_<gameId>_r_<playerId>`.
 *
 * The deep link carries the originating player id for attribution (Req 8.4). The
 * link is opened through the Telegram client's share dialog so the recipient's
 * client opens the Mini App at the shared game (Req 8.3).
 *
 * The deep-link grammar here is kept consistent with the backend
 * `bot.helpers.ts` (`g_<gameId>`, optional `_r_<refPlayerId>`).
 */
import { getTelegramWebApp, type TelegramWebApp } from './telegram';

const GAME_PREFIX = 'g_';
const REF_PREFIX = 'r_';

/** Builds the `startapp` payload portion shared with the bot scheme. */
export function buildStartPayload(gameId: string, refPlayerId?: string): string {
  const segments: string[] = [];
  if (gameId) {
    segments.push(`${GAME_PREFIX}${gameId}`);
  }
  if (refPlayerId) {
    segments.push(`${REF_PREFIX}${refPlayerId}`);
  }
  return segments.join('_');
}

/**
 * Builds a `https://t.me/<bot>?startapp=...` deep link for a game, optionally
 * attributing the originating player (Req 8.2, 8.4).
 */
export function buildShareDeepLink(
  botUsername: string,
  gameId: string,
  refPlayerId?: string,
): string {
  const normalizedBot = botUsername.replace(/^@/, '');
  const payload = buildStartPayload(gameId, refPlayerId);
  return `https://t.me/${normalizedBot}?startapp=${payload}`;
}

/**
 * Builds the Telegram "share to chat" URL that opens the chat picker with the
 * deep link and a prefilled message (Req 8.1, 8.2). The recipient opening the
 * deep link lands in the Mini App at the shared game (Req 8.3).
 */
export function buildShareUrl(deepLink: string, text: string): string {
  return `https://t.me/share/url?url=${encodeURIComponent(deepLink)}&text=${encodeURIComponent(text)}`;
}

/** Composes the human-readable share message for a result. */
export function buildShareMessage(gameName: string, score: number): string {
  return `I scored ${score} in ${gameName}! Can you beat me?`;
}

export interface ShareResultInput {
  gameId: string;
  /** Display name used in the share message; defaults to the gameId. */
  gameName?: string;
  score: number;
  /** Originating player id for attribution (Req 8.4). */
  refPlayerId?: string;
}

export interface ShareConfig {
  /** Bot username used to build the deep link (e.g. from VITE_BOT_USERNAME). */
  botUsername: string;
  /** Override the Telegram bridge (defaults to window.Telegram.WebApp). */
  webApp?: TelegramWebApp;
}

/**
 * Wires the engine's share control to the Telegram bot share flow (Req 8.1).
 * Builds the attribution deep link and opens the Telegram share dialog through
 * the client bridge when available, falling back to `openLink`/`window.open`.
 * Returns the share URL that was opened.
 */
export function shareResult(input: ShareResultInput, config: ShareConfig): string {
  const deepLink = buildShareDeepLink(config.botUsername, input.gameId, input.refPlayerId);
  const message = buildShareMessage(input.gameName ?? input.gameId, input.score);
  const shareUrl = buildShareUrl(deepLink, message);

  const webApp = config.webApp ?? getTelegramWebApp();
  if (webApp?.openTelegramLink) {
    webApp.openTelegramLink(shareUrl);
  } else if (webApp?.openLink) {
    webApp.openLink(shareUrl);
  } else if (typeof window !== 'undefined' && typeof window.open === 'function') {
    window.open(shareUrl, '_blank');
  }

  return shareUrl;
}
