import {
  buildShareDeepLink,
  buildStartPayload,
  parseStartPayload,
} from './bot.helpers';

describe('bot deep-link helpers', () => {
  describe('buildStartPayload', () => {
    it('encodes game only', () => {
      expect(buildStartPayload('flappy-dot')).toBe('g_flappy-dot');
    });

    it('encodes referrer only', () => {
      expect(buildStartPayload(undefined, 'player123')).toBe('r_player123');
    });

    it('encodes game and referrer', () => {
      expect(buildStartPayload('flappy-dot', 'player123')).toBe(
        'g_flappy-dot_r_player123',
      );
    });

    it('returns empty string when nothing supplied', () => {
      expect(buildStartPayload()).toBe('');
    });
  });

  describe('buildShareDeepLink', () => {
    it('builds a t.me startapp link with game and referrer', () => {
      expect(buildShareDeepLink('MyBot', 'snake-classic', 'p42')).toBe(
        'https://t.me/MyBot?startapp=g_snake-classic_r_p42',
      );
    });

    it('strips a leading @ from the bot username', () => {
      expect(buildShareDeepLink('@MyBot', 'snake-classic', 'p42')).toBe(
        'https://t.me/MyBot?startapp=g_snake-classic_r_p42',
      );
    });
  });

  describe('parseStartPayload', () => {
    it('parses game only', () => {
      expect(parseStartPayload('g_flappy-dot')).toEqual({ gameId: 'flappy-dot' });
    });

    it('parses referrer only', () => {
      expect(parseStartPayload('r_player123')).toEqual({
        refPlayerId: 'player123',
      });
    });

    it('parses game and referrer', () => {
      expect(parseStartPayload('g_flappy-dot_r_player123')).toEqual({
        gameId: 'flappy-dot',
        refPlayerId: 'player123',
      });
    });

    it('returns empty object for empty or unknown payloads', () => {
      expect(parseStartPayload('')).toEqual({});
      expect(parseStartPayload('garbage')).toEqual({});
    });
  });

  describe('round-trip', () => {
    it('recovers gameId and refPlayerId from a built deep link', () => {
      const gameId = '2048-mini';
      const refPlayerId = 'abc-987';
      const link = buildShareDeepLink('TmgBot', gameId, refPlayerId);
      const payload = link.split('startapp=')[1];
      expect(parseStartPayload(payload)).toEqual({ gameId, refPlayerId });
    });
  });
});
