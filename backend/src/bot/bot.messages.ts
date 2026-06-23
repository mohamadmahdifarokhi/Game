/**
 * Pure, testable builders for the Telegram bot's command replies and the
 * result-share message (Req 8.1, 8.2, 12.1, 12.2, 12.3).
 *
 * These functions contain no Telegraf I/O so they can be unit/property tested
 * directly; {@link BotService} wires them to live Telegraf handlers.
 */
import { Markup } from 'telegraf';
import type { InlineKeyboardMarkup } from 'telegraf/types';
import { buildShareDeepLink, buildStartPayload } from './bot.helpers';

/** Text shown on the Mini App launch button. */
export const OPEN_APP_BUTTON_TEXT = '🎮 Play Games';

/** The list of commands surfaced to the player for unknown input (Req 12.3). */
export const AVAILABLE_COMMANDS: ReadonlyArray<{
  command: string;
  description: string;
}> = [
  { command: '/start', description: 'Open the game platform' },
  { command: '/help', description: 'Show available commands' },
];

export interface BotReply {
  text: string;
  markup: Markup.Markup<InlineKeyboardMarkup>;
}

/**
 * Appends a `startapp` payload to the Mini App URL so the frontend can open at
 * a specific game / honour referral attribution. Returns the base URL unchanged
 * when there is no payload.
 */
export function buildWebAppUrl(
  webAppUrl: string,
  gameId?: string,
  refPlayerId?: string,
): string {
  const payload = buildStartPayload(gameId, refPlayerId);
  if (!payload) {
    return webAppUrl;
  }
  const separator = webAppUrl.includes('?') ? '&' : '?';
  return `${webAppUrl}${separator}startapp=${payload}`;
}

/**
 * Reply to a bare `/start`: a message with a Web App button opening the Mini
 * App (Req 12.1).
 */
export function buildStartReply(webAppUrl: string): BotReply {
  return {
    text: 'Welcome! Tap below to start playing.',
    markup: Markup.inlineKeyboard([
      Markup.button.webApp(OPEN_APP_BUTTON_TEXT, buildWebAppUrl(webAppUrl)),
    ]),
  };
}

/**
 * Reply to `/start <payload>` that identifies a game (and optionally a
 * referrer): a Web App button that opens the Mini App at that game
 * (Req 12.2, 8.3).
 */
export function buildGameStartReply(
  webAppUrl: string,
  gameId: string,
  refPlayerId?: string,
): BotReply {
  return {
    text: 'Tap below to jump straight into the game.',
    markup: Markup.inlineKeyboard([
      Markup.button.webApp(
        OPEN_APP_BUTTON_TEXT,
        buildWebAppUrl(webAppUrl, gameId, refPlayerId),
      ),
    ]),
  };
}

/**
 * Reply to an unrecognized command: a message listing the available commands
 * (Req 12.3).
 */
export function buildHelpReply(): BotReply {
  const lines = AVAILABLE_COMMANDS.map(
    (c) => `${c.command} — ${c.description}`,
  );
  return {
    text: ['Available commands:', ...lines].join('\n'),
    markup: Markup.inlineKeyboard([]),
  };
}

export interface ShareResultInput {
  botUsername: string;
  gameId: string;
  gameName: string;
  score: number;
  refPlayerId: string;
}

/**
 * Builds the result-share message text containing the game name, the player's
 * score, and an attribution deep link back into the game (Req 8.2, 8.4, 12.2).
 */
export function buildResultShareMessage(input: ShareResultInput): string {
  const { botUsername, gameId, gameName, score, refPlayerId } = input;
  const deepLink = buildShareDeepLink(botUsername, gameId, refPlayerId);
  return [
    `🏆 I scored ${score} in ${gameName}!`,
    `Can you beat me? ${deepLink}`,
  ].join('\n');
}
