import fc from 'fast-check';
import {
  resolveGameLaunch,
  attributeScore,
  SUPPORTED_SURFACES,
  type Surface,
  type LaunchContext,
} from './surface';
import {
  attributeLaunchScore,
  isChatScopedSurface,
  buildChatSessionKey,
  type ResolvedPlayer,
} from './attribution';

/**
 * Property test for surface-agnostic launch and attribution.
 *
 * **Validates: Requirements 16.4, 16.5, 16.6, 16.8**
 */

/**
 * The 20 launch-catalog game ids. The Platform must support launching every one
 * of these from each supported Surface without per-Surface code paths (Req 16.5).
 */
const CATALOG_GAME_IDS: readonly string[] = [
  'tap-rush',
  'color-match',
  'stack-tower',
  'flappy-dot',
  '2048-mini',
  'memory-flip',
  'reaction-time',
  'snake-classic',
  'brick-breaker',
  'word-chain',
  'math-blitz',
  'rhythm-tap',
  'maze-runner',
  'balloon-pop',
  'sky-jump',
  'simon-says',
  'dodge-storm',
  'precision-ring',
  'tile-tap',
  'bubble-shoot',
];

/** Maps a {@link Surface} to a raw Telegram chat type the resolver accepts. */
const CHAT_TYPE_BY_SURFACE: Record<Surface, string> = {
  private: 'private',
  group: 'group',
  channel: 'channel',
};

const gameId = fc.constantFrom(...CATALOG_GAME_IDS);
const surface = fc.constantFrom(...SUPPORTED_SURFACES);
// Telegram user ids are positive 64-bit-safe integers.
const telegramId = fc.integer({ min: 1, max: 2_147_483_647 });
// Group/channel chat ids in Telegram are negative; allow the full range.
const chatId = fc.integer({ min: -2_147_483_647, max: -1 });
const score = fc.integer({ min: 0, max: 10_000_000 });

describe('surface-agnostic launch and attribution (property)', () => {
  // Feature: telegram-mini-game-platform, Property 35: Every catalog game launches from each supported surface and the resulting score is attributed to the launching player and originating surface.
  it('launches every catalog game from each supported surface and attributes the score to the launching player and originating surface', () => {
    fc.assert(
      fc.property(
        gameId,
        surface,
        telegramId,
        chatId,
        score,
        (game, originatingSurface, launchingPlayerId, originatingChatId, finalScore) => {
          const ctx: LaunchContext = {
            fromUserId: launchingPlayerId,
            chatType: CHAT_TYPE_BY_SURFACE[originatingSurface],
          };

          // Req 16.5: every catalog game launches from each supported surface
          // through the one launch path (no per-surface/per-game branching).
          const resolution = resolveGameLaunch(ctx, game);
          expect(resolution.ok).toBe(true);
          if (!resolution.ok) {
            return; // unreachable; narrows type for the assertions below
          }

          const launch = resolution.launch;
          expect(launch.gameId).toBe(game);
          expect(launch.surface).toBe(originatingSurface);
          expect(launch.playerId).toBe(launchingPlayerId);

          // Req 16.4: the resulting score is attributed to the launching player
          // within the originating surface.
          const attribution = attributeScore(launch, finalScore);
          expect(attribution).toEqual({
            playerId: launchingPlayerId,
            surface: originatingSurface,
            gameId: game,
            score: finalScore,
          });

          // Req 16.8: the score collapses to the single Player record keyed by
          // the launching player's Telegram user id, regardless of surface.
          const player: ResolvedPlayer = {
            id: `player-${launchingPlayerId}`,
            telegramId: launchingPlayerId,
          };
          const playerAttribution = attributeLaunchScore(
            launch,
            player,
            finalScore,
            { chatId: originatingChatId },
          );
          expect(playerAttribution.playerId).toBe(player.id);
          expect(playerAttribution.telegramId).toBe(launchingPlayerId);
          expect(playerAttribution.gameId).toBe(game);
          expect(playerAttribution.surface).toBe(originatingSurface);
          expect(playerAttribution.score).toBe(finalScore);

          // Req 16.6: group/channel launches additionally bind the score to the
          // originating Chat_Session; private launches carry no chat scope.
          if (isChatScopedSurface(originatingSurface)) {
            expect(playerAttribution.chatSessionKey).toBe(
              buildChatSessionKey(originatingSurface, originatingChatId, game),
            );
            expect(playerAttribution.chatSessionKey).not.toBeNull();
          } else {
            expect(playerAttribution.chatSessionKey).toBeNull();
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
