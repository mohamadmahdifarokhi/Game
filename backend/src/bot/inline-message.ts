/**
 * Pure builders for the {@link Inline_Game_Message} produced via the Telegram
 * Games API / inline mode (Req 16.1, 16.2, 16.3).
 *
 * The Telegram Games API works by registering a Game with BotFather under a
 * stable `game_short_name`. The bot then either:
 *   - answers an inline query with an `InlineQueryResultGame`, or
 *   - sends a game message whose inline keyboard's first button is a
 *     `callback_game` button — this is the Play control a member taps to launch
 *     the Game in any surface (private/group/channel).
 *
 * These builders contain no Telegraf I/O so the Play-control shape can be
 * unit-tested directly (task 16.4); {@link BotService} feeds the results to
 * `answerInlineQuery` / `sendGame`.
 */
import type {
  InlineKeyboardButton,
  InlineKeyboardMarkup,
  InlineQueryResultGame,
} from '@telegraf/types';

/** Text shown on the Play control of an Inline_Game_Message. */
export const PLAY_BUTTON_TEXT = '▶️ Play';

/**
 * The platform exposes a single Telegram Game registered with BotFather. Every
 * catalog game launches through this one short name; the specific catalog game
 * is selected inside the Mini_App via the launch context (Req 16.5 — no
 * per-Surface / per-game registration).
 */
export const GAME_SHORT_NAME = 'tmg_play';

/**
 * Builds the inline keyboard for an Inline_Game_Message: a single
 * `callback_game` Play control. Per the Bot API a `callback_game` button must
 * be the first button in the first row, so the Play control occupies that slot.
 */
export function buildPlayControlMarkup(
  buttonText: string = PLAY_BUTTON_TEXT,
): InlineKeyboardMarkup {
  const playButton: InlineKeyboardButton.GameButton = {
    text: buttonText,
    callback_game: {},
  };
  return { inline_keyboard: [[playButton]] };
}

/**
 * Builds an `InlineQueryResultGame` so the bot can answer an inline query in any
 * chat (private/group/channel) with an Inline_Game_Message carrying the Play
 * control (Req 16.1, 16.2, 16.3).
 */
export function buildInlineGameResult(
  resultId: string,
  gameShortName: string = GAME_SHORT_NAME,
): InlineQueryResultGame {
  return {
    type: 'game',
    id: resultId,
    game_short_name: gameShortName,
    reply_markup: buildPlayControlMarkup(),
  };
}

/** The payload used to post a game message via `sendGame`. */
export interface GameMessagePayload {
  game_short_name: string;
  reply_markup: InlineKeyboardMarkup;
}

/**
 * Builds the payload for posting an Inline_Game_Message into a chat via
 * `sendGame` (used when the bot is asked for a Game in a group/channel rather
 * than through inline mode). The message carries the Play control (Req 16.2,
 * 16.3).
 */
export function buildGameMessagePayload(
  gameShortName: string = GAME_SHORT_NAME,
): GameMessagePayload {
  return {
    game_short_name: gameShortName,
    reply_markup: buildPlayControlMarkup(),
  };
}
