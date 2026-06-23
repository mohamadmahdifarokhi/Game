import { Injectable } from '@nestjs/common';
import type { AuthResponse, PlayerDTO } from '@tmg/shared-types';
import { ConfigService } from '../config';
import { PlayerRepository } from '../database';
import type { PlayerDocument } from '../database';
import type { TelegramUser } from './telegram-init-data';
import { issueSessionToken } from './session-token';

/**
 * Issues authenticated sessions: on a verified Telegram auth it upserts the
 * Player keyed by Telegram id and mints a JWT `Session_Token`, returning the
 * `{ sessionToken, player }` contract the frontend consumes.
 *
 * This is kept as its own service (separate from {@link AuthService}'s initData
 * validation) so the upsert + token issuance concern is cohesive and
 * independently testable. The controller calls {@link createSessionForUser}
 * after validation succeeds.
 *
 * - Player upsert keyed by Telegram id, one record per user (Req 1.5, 14.3).
 * - Concurrent upserts resolve to the single existing record via the unique
 *   `telegramId` index (Req 14.3).
 * - JWT Session_Token issued on success (Req 1.6).
 * - Player persisted in MongoDB (Req 14.1).
 */
@Injectable()
export class SessionService {
  constructor(
    private readonly players: PlayerRepository,
    private readonly config: ConfigService,
  ) {}

  /**
   * Upserts the Player for the given verified Telegram user and issues a
   * Session_Token.
   *
   * @param user  the verified Telegram user (from validated initData).
   * @returns `{ sessionToken, player }` where `player` is the public DTO.
   */
  async createSessionForUser(user: TelegramUser): Promise<AuthResponse> {
    const player = await this.upsertPlayer(user);
    const sessionToken = issueSessionToken(
      player.id,
      player.telegramId,
      this.config.jwtSecret,
    );
    return { sessionToken, player: toPlayerDTO(player) };
  }

  /**
   * Upserts a Player by Telegram id. Only fields the client controls are
   * written; identity (`telegramId`) is set on insert and never mutated so the
   * record's identity is stable across repeated authentications (Req 1.5).
   *
   * Uniqueness is enforced by the `telegramId` unique index, so concurrent
   * upserts converge on one record (Req 14.3).
   */
  private async upsertPlayer(user: TelegramUser): Promise<PlayerDocument> {
    const update: Record<string, unknown> = {};
    if (user.username !== undefined) {
      update.username = user.username;
    }
    if (user.first_name !== undefined) {
      update.firstName = user.first_name;
    }
    if (user.photo_url !== undefined) {
      update.photoUrl = user.photo_url;
    }
    return this.players.upsertByTelegramId(user.id, update);
  }
}

/** Maps a persisted Player document to its public-facing DTO. */
function toPlayerDTO(player: PlayerDocument): PlayerDTO {
  return {
    id: player.id,
    telegramId: player.telegramId,
    username: player.username,
    firstName: player.firstName,
    photoUrl: player.photoUrl,
  };
}
