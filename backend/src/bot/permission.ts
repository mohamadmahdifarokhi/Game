/**
 * Bot-permission detection for posting an {@link Inline_Game_Message} into a
 * Surface (Req 16.7).
 *
 * When the bot lacks a permission required to post in a Surface, the platform
 * must report the *missing permission* to the requester rather than failing
 * silently. These functions are pure (no Telegraf I/O) so the detection and the
 * requester-facing message can be unit-tested directly; {@link BotService}
 * reads the bot's member status from Telegram and feeds it here.
 */
import type { Surface } from './surface';

/**
 * The bot permissions relevant to posting a playable game message. Mirrors the
 * `ChatMember` / `ChatAdministratorRights` flags Telegram reports for the bot.
 */
export type BotPermission =
  | 'can_send_messages'
  | 'can_post_messages'
  | 'can_send_other_messages';

/**
 * The bot's effective permissions in a Surface, as resolved from its
 * `getChatMember` status. Absent (undefined) flags are treated as "not
 * granted".
 */
export interface BotPermissions {
  can_send_messages?: boolean;
  /** Channel-specific: required to post in a channel. */
  can_post_messages?: boolean;
  /** Required to send a game (a non-text message) into the chat. */
  can_send_other_messages?: boolean;
}

/**
 * The permissions a bot must hold to post an Inline_Game_Message in each
 * surface. A private chat with the bot needs no special grant; groups require
 * the ability to send messages (and game/other-message content); channels
 * require posting rights.
 */
export const REQUIRED_PERMISSIONS: Record<Surface, BotPermission[]> = {
  private: [],
  group: ['can_send_messages', 'can_send_other_messages'],
  channel: ['can_post_messages'],
};

/** Human-readable names for permissions, used in requester-facing messages. */
const PERMISSION_LABELS: Record<BotPermission, string> = {
  can_send_messages: 'send messages',
  can_post_messages: 'post messages',
  can_send_other_messages: 'send games',
};

/**
 * Returns the permissions required for {@link surface} that the bot is missing,
 * in declaration order. An empty array means the bot may post in that surface.
 */
export function findMissingPermissions(
  surface: Surface,
  permissions: BotPermissions,
): BotPermission[] {
  return REQUIRED_PERMISSIONS[surface].filter(
    (permission) => permissions[permission] !== true,
  );
}

/** Whether the bot is allowed to post an Inline_Game_Message in the surface. */
export function canPostInSurface(
  surface: Surface,
  permissions: BotPermissions,
): boolean {
  return findMissingPermissions(surface, permissions).length === 0;
}

/** Discriminated result of {@link checkSurfacePermissions}. */
export type PermissionCheck =
  | { allowed: true }
  | { allowed: false; missing: BotPermission[]; message: string };

/**
 * Checks whether the bot can post in the surface and, when it cannot, produces
 * a requester-facing message naming the missing permission(s) so the failure is
 * reported rather than silent (Req 16.7).
 */
export function checkSurfacePermissions(
  surface: Surface,
  permissions: BotPermissions,
): PermissionCheck {
  const missing = findMissingPermissions(surface, permissions);
  if (missing.length === 0) {
    return { allowed: true };
  }
  return {
    allowed: false,
    missing,
    message: buildMissingPermissionMessage(surface, missing),
  };
}

/**
 * Builds the requester-facing message naming the missing permission(s) for a
 * surface (Req 16.7).
 */
export function buildMissingPermissionMessage(
  surface: Surface,
  missing: BotPermission[],
): string {
  const labels = missing.map((permission) => PERMISSION_LABELS[permission]);
  return (
    `I can't post the game in this ${surface} because I'm missing permission to ` +
    `${labels.join(' and ')}. Please grant it and try again.`
  );
}
