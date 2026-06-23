import { Injectable } from '@nestjs/common';
import { PlayerRepository } from '../database';
import {
  filterRegisteredContacts,
  sanitizeContactIds,
} from './friends.contacts';

/** Result of a successful friends/sync (synced contact Telegram ids). */
export interface FriendsSyncResult {
  /** The platform-using contact Telegram ids now persisted on the player. */
  contacts: number[];
}

/**
 * Records the player's Telegram contacts that also use the platform, enabling
 * Friend_Leaderboard membership (Req 10.1).
 *
 * The flow sanitizes the raw candidate ids, restricts them to ids that belong
 * to registered players, and persists the resulting set on the player's
 * `contacts` array. Filtering logic lives in {@link ./friends.contacts} so it
 * can be unit-tested in isolation.
 */
@Injectable()
export class FriendsService {
  constructor(private readonly players: PlayerRepository) {}

  /**
   * Syncs the contacts for the player identified by `playerId` / `telegramId`.
   *
   * @param playerId the requester's Player record id (from the session).
   * @param telegramId the requester's Telegram id, excluded from contacts.
   * @param rawContactIds the raw `contactIds` from the request body.
   * @returns the persisted set of platform-using contact Telegram ids.
   */
  async syncContacts(
    playerId: string,
    telegramId: number,
    rawContactIds: unknown,
  ): Promise<FriendsSyncResult> {
    const candidates = sanitizeContactIds(rawContactIds, telegramId);
    const registeredPlayers = await this.players.findByTelegramIds(candidates);
    const registeredIds = registeredPlayers.map((p) => p.telegramId);
    const contacts = filterRegisteredContacts(candidates, registeredIds);

    await this.players.updateContacts(playerId, contacts);

    return { contacts };
  }
}
