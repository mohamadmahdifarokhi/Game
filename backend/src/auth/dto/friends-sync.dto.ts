/**
 * Request body for `POST /auth/friends/sync` (Req 10.1).
 */
export class FriendsSyncDto {
  /**
   * Telegram ids of the player's contacts (as surfaced by the client). The
   * server filters these to ids that belong to registered platform players
   * before persisting them on the player's `contacts` list.
   */
  contactIds!: number[];
}
