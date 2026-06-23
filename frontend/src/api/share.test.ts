import { describe, expect, it, vi } from 'vitest';
import {
  buildShareDeepLink,
  buildShareUrl,
  buildStartPayload,
  shareResult,
} from './share';
import type { TelegramWebApp } from './telegram';

/**
 * Mirror of the backend `parseStartPayload` grammar (bot.helpers.ts) so we can
 * assert the share deep link round-trips with the bot scheme without importing
 * across the package boundary.
 */
function parseStartPayload(payload: string): { gameId?: string; refPlayerId?: string } {
  const result: { gameId?: string; refPlayerId?: string } = {};
  if (!payload) return result;
  let gameSegment = payload;
  let refValue: string | undefined;
  const sep = payload.indexOf('_r_');
  if (sep !== -1) {
    gameSegment = payload.slice(0, sep);
    refValue = payload.slice(sep + '_r_'.length);
  } else if (payload.startsWith('r_')) {
    gameSegment = '';
    refValue = payload.slice('r_'.length);
  }
  if (gameSegment.startsWith('g_')) {
    const gameId = gameSegment.slice('g_'.length);
    if (gameId) result.gameId = gameId;
  }
  if (refValue) result.refPlayerId = refValue;
  return result;
}

describe('share deep links (Req 8.2, 8.4)', () => {
  it('builds a startapp payload carrying game and attribution', () => {
    expect(buildStartPayload('tap-rush', 'player-9')).toBe('g_tap-rush_r_player-9');
    expect(buildStartPayload('tap-rush')).toBe('g_tap-rush');
  });

  it('builds a t.me deep link with normalized bot username', () => {
    expect(buildShareDeepLink('@MyBot', 'snake', 'p1')).toBe(
      'https://t.me/MyBot?startapp=g_snake_r_p1',
    );
  });

  it('round-trips with the backend bot payload parser (Req 8.4)', () => {
    const payload = buildStartPayload('color-match', 'player-77');
    expect(parseStartPayload(payload)).toEqual({
      gameId: 'color-match',
      refPlayerId: 'player-77',
    });
  });
});

describe('shareResult flow (Req 8.1)', () => {
  it('opens the Telegram share dialog with the deep link via the bridge', () => {
    const openTelegramLink = vi.fn();
    const webApp: TelegramWebApp = { openTelegramLink };

    const url = shareResult(
      { gameId: 'snake', gameName: 'Snake', score: 1200, refPlayerId: 'p1' },
      { botUsername: 'MyBot', webApp },
    );

    expect(openTelegramLink).toHaveBeenCalledOnce();
    expect(openTelegramLink).toHaveBeenCalledWith(url);
    expect(url).toContain('https://t.me/share/url?url=');
    const decoded = decodeURIComponent(url);
    expect(decoded).toContain('https://t.me/MyBot?startapp=g_snake_r_p1');
    expect(decoded).toContain('Snake');
  });

  it('falls back to openLink when the share dialog bridge is absent', () => {
    const openLink = vi.fn();
    const url = shareResult(
      { gameId: 'tap-rush', score: 10 },
      { botUsername: 'MyBot', webApp: { openLink } },
    );
    expect(openLink).toHaveBeenCalledWith(url);
  });
});

describe('buildShareUrl', () => {
  it('encodes the deep link and message text', () => {
    const url = buildShareUrl('https://t.me/MyBot?startapp=g_x', 'hi there');
    expect(url).toBe(
      'https://t.me/share/url?url=https%3A%2F%2Ft.me%2FMyBot%3Fstartapp%3Dg_x&text=hi%20there',
    );
  });
});
