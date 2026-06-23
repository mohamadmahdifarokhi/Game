import {
  AVAILABLE_COMMANDS,
  OPEN_APP_BUTTON_TEXT,
  buildGameStartReply,
  buildHelpReply,
  buildResultShareMessage,
  buildStartReply,
  buildWebAppUrl,
} from './bot.messages';

describe('bot message builders', () => {
  const webAppUrl = 'https://app.example.com';

  describe('buildWebAppUrl', () => {
    it('returns the base url when no payload', () => {
      expect(buildWebAppUrl(webAppUrl)).toBe(webAppUrl);
    });

    it('appends a startapp payload with ? when no query exists', () => {
      expect(buildWebAppUrl(webAppUrl, 'tap-rush', 'p1')).toBe(
        'https://app.example.com?startapp=g_tap-rush_r_p1',
      );
    });

    it('appends with & when the url already has a query', () => {
      expect(buildWebAppUrl('https://app.example.com?v=2', 'tap-rush')).toBe(
        'https://app.example.com?v=2&startapp=g_tap-rush',
      );
    });
  });

  describe('buildStartReply', () => {
    it('returns a Mini App web_app button (Req 12.1)', () => {
      const reply = buildStartReply(webAppUrl);
      const button =
        reply.markup.reply_markup.inline_keyboard[0][0];
      expect(button.text).toBe(OPEN_APP_BUTTON_TEXT);
      expect((button as { web_app: { url: string } }).web_app.url).toBe(
        webAppUrl,
      );
    });
  });

  describe('buildGameStartReply', () => {
    it('opens the Mini App at the identified game (Req 12.2, 8.3)', () => {
      const reply = buildGameStartReply(webAppUrl, 'snake-classic', 'p42');
      const button = reply.markup.reply_markup.inline_keyboard[0][0];
      expect((button as { web_app: { url: string } }).web_app.url).toBe(
        'https://app.example.com?startapp=g_snake-classic_r_p42',
      );
    });
  });

  describe('buildHelpReply', () => {
    it('lists the available commands (Req 12.3)', () => {
      const reply = buildHelpReply();
      for (const c of AVAILABLE_COMMANDS) {
        expect(reply.text).toContain(c.command);
      }
    });
  });

  describe('buildResultShareMessage', () => {
    it('includes game name, score, and attribution deep link (Req 8.2, 8.4)', () => {
      const msg = buildResultShareMessage({
        botUsername: 'TmgBot',
        gameId: 'tap-rush',
        gameName: 'Tap Rush',
        score: 1234,
        refPlayerId: 'p7',
      });
      expect(msg).toContain('Tap Rush');
      expect(msg).toContain('1234');
      expect(msg).toContain('https://t.me/TmgBot?startapp=g_tap-rush_r_p7');
    });
  });
});
