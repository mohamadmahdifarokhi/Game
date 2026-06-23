/**
 * Single-player-identity score attribution across surfaces (Req 16.6, 16.8).
 *
 * No matter which {@link Surface} a Game is launched from, the resulting Score
 * must resolve to the ONE Player record keyed by the player's Telegram user id
 * (Req 16.8). When the launch happened in a group or channel, the Score is
 * additionally bound to the originating Chat_Session so the chat-scoped ranking
 * can include it (Req 16.6).
 *
 * These helpers are PURE (no I/O, no Telegraf, no DB) so the identity-collapsing
 * and chat-session-binding behaviour can be unit-tested directly. A chat-session
 * module is landing in parallel (task 17.1); to avoid collisions this file
 * references the originating chat by a `chatId` / derived `chatSessionKey`
 * STRING rather than importing the chat-session service. The Match/Score
 * services can resolve that key to a concrete Chat_Session record when they wire
 * this in.
 */
import type { GameLaunch, Surface } from './surface';

/**
 * The single Player record a launch resolves to. This is the one row in the
 * `players` collection keyed by `telegramId` (Req 14.3, 16.8) — there is exactly
 * one per Telegram user regardless of surface.
 */
export interface ResolvedPlayer {
  /** The Player record's database id (Mongo `_id` as a string). */
  id: string;
  /** Telegram user id — the single identity key across every surface. */
  telegramId: number;
}

/** The surfaces whose scores are bound to a Chat_Session (Req 16.6). */
const CHAT_SCOPED_SURFACES: ReadonlySet<Surface> = new Set<Surface>([
  'group',
  'channel',
]);

/** Whether scores from a surface are associated with a Chat_Session. */
export function isChatScopedSurface(surface: Surface): boolean {
  return CHAT_SCOPED_SURFACES.has(surface);
}

/**
 * Builds the stable key identifying the originating Chat_Session for a
 * group/channel launch. The key is derived from the surface, the originating
 * chat id, and the game so the chat-session module can resolve (or create) the
 * matching Chat_Session record without this module depending on it. Returns
 * `null` for surfaces that are not chat-scoped (e.g. `private`).
 */
export function buildChatSessionKey(
  surface: Surface,
  chatId: number,
  gameId: string,
): string | null {
  if (!isChatScopedSurface(surface)) {
    return null;
  }
  return `${surface}:${chatId}:${gameId}`;
}

/**
 * A Score attributed to the single Player identity and, for chat-scoped
 * surfaces, to the originating Chat_Session (Req 16.6, 16.8).
 */
export interface PlayerScoreAttribution {
  /** The single Player record's id the Score is attributed to (Req 16.8). */
  playerId: string;
  /** The Player's Telegram user id — the single identity key (Req 16.8). */
  telegramId: number;
  /** The catalog game the Score belongs to. */
  gameId: string;
  /** The surface the Game was launched from. */
  surface: Surface;
  /** The achieved Score. */
  score: number;
  /**
   * Key of the originating Chat_Session for group/channel launches (Req 16.6),
   * or `null` for private/Mini_App launches that have no chat scope.
   */
  chatSessionKey: string | null;
}

/** Thrown when a launch's Telegram id does not match the resolved Player. */
export class PlayerIdentityMismatchError extends Error {
  constructor(
    public readonly launchPlayerId: number,
    public readonly resolvedTelegramId: number,
  ) {
    super(
      `Launch player id ${launchPlayerId} does not match resolved Player ` +
        `telegram id ${resolvedTelegramId}`,
    );
    this.name = 'PlayerIdentityMismatchError';
  }
}

/** Options for {@link attributeLaunchScore}. */
export interface AttributeLaunchOptions {
  /**
   * The originating chat id, required to bind group/channel scores to a
   * Chat_Session (Req 16.6). Ignored for private/Mini_App surfaces.
   */
  chatId?: number;
}

/**
 * Attributes a Score from a resolved {@link GameLaunch} to the single Player
 * record identified by their Telegram user id (Req 16.8), additionally binding
 * group/channel scores to the originating Chat_Session via a derived
 * {@link buildChatSessionKey} (Req 16.6).
 *
 * The launch's `playerId` (the Telegram user id from the callback context) MUST
 * match the resolved Player's `telegramId`; otherwise a
 * {@link PlayerIdentityMismatchError} is thrown so a launch can never be
 * silently attributed to the wrong record. The attribution always carries the
 * resolved Player's stable id, so the same Player playing from different
 * surfaces collapses to one identity.
 */
export function attributeLaunchScore(
  launch: GameLaunch,
  player: ResolvedPlayer,
  score: number,
  options: AttributeLaunchOptions = {},
): PlayerScoreAttribution {
  if (launch.playerId !== player.telegramId) {
    throw new PlayerIdentityMismatchError(launch.playerId, player.telegramId);
  }

  const chatSessionKey =
    isChatScopedSurface(launch.surface) && typeof options.chatId === 'number'
      ? buildChatSessionKey(launch.surface, options.chatId, launch.gameId)
      : null;

  return {
    playerId: player.id,
    telegramId: player.telegramId,
    gameId: launch.gameId,
    surface: launch.surface,
    score,
    chatSessionKey,
  };
}
