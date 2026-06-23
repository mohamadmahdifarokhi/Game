import type {
  InlineKeyboardButton,
  InlineKeyboardMarkup,
} from '@telegraf/types';
import {
  buildGameMessagePayload,
  buildInlineGameResult,
  buildPlayControlMarkup,
  GAME_SHORT_NAME,
  PLAY_BUTTON_TEXT,
} from './inline-message';

/** Narrows the first button of a markup to a callback_game Play control. */
function firstButton(
  markup: InlineKeyboardMarkup,
): InlineKeyboardButton.GameButton {
  expect(markup.inline_keyboard.length).toBeGreaterThan(0);
  expect(markup.inline_keyboard[0].length).toBeGreaterThan(0);
  return markup.inline_keyboard[0][0] as InlineKeyboardButton.GameButton;
}

describe('Inline_Game_Message Play control (Req 16.1, 16.2, 16.3)', () => {
  describe('buildPlayControlMarkup', () => {
    it('puts a callback_game Play control in the first slot with the expected text', () => {
      const markup = buildPlayControlMarkup();
      const button = firstButton(markup);
      expect(button.text).toBe(PLAY_BUTTON_TEXT);
      // A working Play control is a callback_game button (Telegram Games API).
      expect(button.callback_game).toBeDefined();
    });

    it('honours a custom button label', () => {
      const button = firstButton(buildPlayControlMarkup('Launch'));
      expect(button.text).toBe('Launch');
      expect(button.callback_game).toBeDefined();
    });
  });

  describe('buildInlineGameResult (private/group/channel via inline mode, Req 16.1-16.3)', () => {
    const result = buildInlineGameResult('result-1');

    it('is an InlineQueryResultGame referencing the registered GAME_SHORT_NAME', () => {
      expect(result.type).toBe('game');
      expect(result.id).toBe('result-1');
      expect(result.game_short_name).toBe(GAME_SHORT_NAME);
    });

    it('carries a working Play control as the first button', () => {
      const button = firstButton(result.reply_markup as InlineKeyboardMarkup);
      expect(button.text).toBe(PLAY_BUTTON_TEXT);
      expect(button.callback_game).toBeDefined();
    });

    it('defaults to the registered short name when none is supplied', () => {
      expect(buildInlineGameResult('x').game_short_name).toBe(GAME_SHORT_NAME);
    });
  });

  describe('buildGameMessagePayload (group/channel sendGame, Req 16.2, 16.3)', () => {
    const payload = buildGameMessagePayload();

    it('references the registered GAME_SHORT_NAME', () => {
      expect(payload.game_short_name).toBe(GAME_SHORT_NAME);
    });

    it('carries a working Play control as the first button', () => {
      const button = firstButton(payload.reply_markup);
      expect(button.text).toBe(PLAY_BUTTON_TEXT);
      expect(button.callback_game).toBeDefined();
    });
  });
});
