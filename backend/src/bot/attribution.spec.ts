import {
  attributeLaunchScore,
  buildChatSessionKey,
  isChatScopedSurface,
  PlayerIdentityMismatchError,
  type ResolvedPlayer,
} from './attribution';
import type { GameLaunch } from './surface';

describe('single-player-identity attribution across surfaces (Req 16.6, 16.8)', () => {
  const player: ResolvedPlayer = { id: 'player-doc-1', telegramId: 4242 };

  const launchFrom = (surface: GameLaunch['surface']): GameLaunch => ({
    playerId: player.telegramId,
    surface,
    gameId: 'tap-rush',
  });

  describe('isChatScopedSurface', () => {
    it('treats group and channel as chat-scoped but not private', () => {
      expect(isChatScopedSurface('group')).toBe(true);
      expect(isChatScopedSurface('channel')).toBe(true);
      expect(isChatScopedSurface('private')).toBe(false);
    });
  });

  describe('buildChatSessionKey', () => {
    it('derives a stable key for chat-scoped surfaces', () => {
      expect(buildChatSessionKey('group', -100200, 'tap-rush')).toBe(
        'group:-100200:tap-rush',
      );
      expect(buildChatSessionKey('channel', -55, 'snake-classic')).toBe(
        'channel:-55:snake-classic',
      );
    });

    it('returns null for non-chat-scoped surfaces', () => {
      expect(buildChatSessionKey('private', 123, 'tap-rush')).toBeNull();
    });
  });

  describe('attributeLaunchScore', () => {
    it('attributes a private-surface score to the single Player with no chat session (Req 16.8)', () => {
      const attribution = attributeLaunchScore(launchFrom('private'), player, 99);
      expect(attribution).toEqual({
        playerId: player.id,
        telegramId: player.telegramId,
        gameId: 'tap-rush',
        surface: 'private',
        score: 99,
        chatSessionKey: null,
      });
    });

    it('binds a group score to both the Player and the originating Chat_Session (Req 16.6)', () => {
      const attribution = attributeLaunchScore(
        launchFrom('group'),
        player,
        500,
        { chatId: -100777 },
      );
      expect(attribution.playerId).toBe(player.id);
      expect(attribution.telegramId).toBe(player.telegramId);
      expect(attribution.surface).toBe('group');
      expect(attribution.chatSessionKey).toBe('group:-100777:tap-rush');
    });

    it('binds a channel score to the originating Chat_Session (Req 16.6)', () => {
      const attribution = attributeLaunchScore(
        launchFrom('channel'),
        player,
        750,
        { chatId: -42 },
      );
      expect(attribution.chatSessionKey).toBe('channel:-42:tap-rush');
    });

    it('omits the chat session key for a group launch when no chatId is supplied', () => {
      const attribution = attributeLaunchScore(launchFrom('group'), player, 12);
      expect(attribution.chatSessionKey).toBeNull();
    });

    it('collapses scores from different surfaces onto the one Player record (Req 16.8)', () => {
      const surfaces: GameLaunch['surface'][] = ['private', 'group', 'channel'];
      const attributions = surfaces.map((surface, i) =>
        attributeLaunchScore(launchFrom(surface), player, i, {
          chatId: -1000 - i,
        }),
      );
      for (const a of attributions) {
        expect(a.playerId).toBe(player.id);
        expect(a.telegramId).toBe(player.telegramId);
      }
      // Exactly one distinct Player identity across all surfaces.
      expect(new Set(attributions.map((a) => a.playerId)).size).toBe(1);
      expect(new Set(attributions.map((a) => a.telegramId)).size).toBe(1);
    });

    it('throws when the launch player id does not match the resolved Player (no silent misattribution)', () => {
      const mismatchedLaunch: GameLaunch = {
        playerId: 9999,
        surface: 'group',
        gameId: 'tap-rush',
      };
      expect(() =>
        attributeLaunchScore(mismatchedLaunch, player, 10, { chatId: -1 }),
      ).toThrow(PlayerIdentityMismatchError);
    });
  });
});
