/**
 * Surface resolution and surface-aware game-launch helpers (Req 16.1–16.4).
 *
 * A {@link Surface} is the Telegram context in which the Platform is reachable.
 * These functions are PURE (no Telegraf I/O) so the surface-agnostic launch +
 * attribution behaviour can be property-tested directly (task 16.2) and the
 * inline-message Play control can be unit-tested (task 16.4). {@link BotService}
 * wires them to live Telegraf inline-query / `callback_game` handlers.
 */

/**
 * The Telegram contexts the Platform supports launching a Game from. The
 * Mini_App surface is handled by the existing deep-link flow; this type covers
 * the three chat surfaces an {@link Inline_Game_Message} can be posted into.
 */
export type Surface = 'private' | 'group' | 'channel';

/** Raw chat types reported by the Telegram Bot API. */
export type TelegramChatType = 'private' | 'group' | 'supergroup' | 'channel';

/** The set of supported surfaces, useful for exhaustive iteration in tests. */
export const SUPPORTED_SURFACES: readonly Surface[] = [
  'private',
  'group',
  'channel',
];

/**
 * Maps a raw Telegram chat type to a {@link Surface}. `supergroup` collapses to
 * `group` since both are member-scoped chats for our purposes. Unknown chat
 * types resolve to `null` so callers can report an unsupported surface rather
 * than guessing.
 */
export function resolveSurface(chatType: string | undefined): Surface | null {
  switch (chatType) {
    case 'private':
      return 'private';
    case 'group':
    case 'supergroup':
      return 'group';
    case 'channel':
      return 'channel';
    default:
      return null;
  }
}

/**
 * Minimal shape of the callback/inline context needed to resolve who is
 * launching the Game and from where. Modelled to accept either a `callback_game`
 * query (which carries a `message.chat`) or an inline query.
 */
export interface LaunchContext {
  /** Telegram user id of the player activating the Play control / inline query. */
  fromUserId?: number;
  /** Raw chat type from `callbackQuery.message.chat.type`, when present. */
  chatType?: string;
}

/**
 * Resolves the launching Player's Telegram user id from the callback/inline
 * context (Req 16.4). Returns `null` when no user is attached.
 */
export function resolveLaunchingPlayer(ctx: LaunchContext): number | null {
  return typeof ctx.fromUserId === 'number' ? ctx.fromUserId : null;
}

/**
 * A resolved, surface-aware launch: the player who activated the Play control,
 * the originating surface, and the target game. Built once from the callback
 * context and then used uniformly for every surface (Req 16.5 — no per-surface
 * code paths for individual games).
 */
export interface GameLaunch {
  /** Telegram user id of the launching Player (single identity, Req 16.8). */
  playerId: number;
  /** The surface the Game was launched from. */
  surface: Surface;
  /** The catalog game id being launched. */
  gameId: string;
}

/** Reasons a launch cannot be resolved from a given context. */
export type LaunchError = 'UNKNOWN_PLAYER' | 'UNSUPPORTED_SURFACE';

/** Discriminated result of {@link resolveGameLaunch}. */
export type LaunchResolution =
  | { ok: true; launch: GameLaunch }
  | { ok: false; error: LaunchError };

/**
 * Resolves a {@link GameLaunch} from a launch context and target game id. Fails
 * with `UNKNOWN_PLAYER` when no Telegram user is attached and with
 * `UNSUPPORTED_SURFACE` when the chat type cannot be mapped to a supported
 * {@link Surface}.
 */
export function resolveGameLaunch(
  ctx: LaunchContext,
  gameId: string,
): LaunchResolution {
  const playerId = resolveLaunchingPlayer(ctx);
  if (playerId === null) {
    return { ok: false, error: 'UNKNOWN_PLAYER' };
  }
  const surface = resolveSurface(ctx.chatType);
  if (surface === null) {
    return { ok: false, error: 'UNSUPPORTED_SURFACE' };
  }
  return { ok: true, launch: { playerId, surface, gameId } };
}

/**
 * The attribution record produced when a launched Game ends: the resulting
 * Score is attributed to the launching Player within the originating Surface
 * (Req 16.4, 16.6). This is surface-agnostic — the same shape is produced for
 * every surface — which is what task 16.2's property verifies.
 */
export interface ScoreAttribution {
  playerId: number;
  surface: Surface;
  gameId: string;
  score: number;
}

/**
 * Attributes a Score to the launching Player within the originating Surface.
 * Pure mapping from {@link GameLaunch} + score → {@link ScoreAttribution}.
 */
export function attributeScore(
  launch: GameLaunch,
  score: number,
): ScoreAttribution {
  return {
    playerId: launch.playerId,
    surface: launch.surface,
    gameId: launch.gameId,
    score,
  };
}

/**
 * Builds the URL opened for a resolved {@link GameLaunch} (the value passed to
 * `answerGameQuery`). It points at the Mini_App and carries the game id, the
 * launching player, and the originating surface so the opened Game attributes
 * its Score to that player within that surface (Req 16.4). The same builder is
 * used for every surface (Req 16.5).
 */
export function buildLaunchUrl(baseUrl: string, launch: GameLaunch): string {
  const separator = baseUrl.includes('?') ? '&' : '?';
  const params = new URLSearchParams({
    game: launch.gameId,
    player: String(launch.playerId),
    surface: launch.surface,
  });
  return `${baseUrl}${separator}${params.toString()}`;
}
