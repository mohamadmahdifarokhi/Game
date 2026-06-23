/**
 * Pure, side-effect-free friend-scoped leaderboard ranking (Req 10.1, 10.2, 10.3).
 *
 * The Friend_Leaderboard restricts membership to the requesting Player and the
 * Player's platform-using Telegram contacts (Req 10.1). This module isolates
 * that filtering rule from the database/HTTP layer so it is independently
 * unit-testable and so the Leaderboard Service can wire `scope=friends` to it
 * without duplicating the membership logic.
 *
 * Inputs:
 *  - the *global* ranked entries for a (game, range, bucket), already sorted by
 *    `(score desc, achievedAt asc)` (the same ordering the global leaderboard
 *    uses for tie-breaking, Req 9.5),
 *  - the requester's Telegram id,
 *  - the requester's platform-using contact Telegram ids (the `contacts` array
 *    persisted on the Player record).
 *
 * Because every leaderboard entry carries a denormalized `telegramId`, friend
 * filtering is a pure set-membership test that needs no joins.
 *
 * Wiring (Leaderboard Service, task 7.1):
 *   1. Read the global ranked entries via `LeaderboardEntryRepository.findRanked`.
 *   2. Read the requester's `contacts` via `PlayerRepository.findByTelegramId`.
 *   3. Call {@link computeFriendScopedRanking} with `telegramIdOf` mapping each
 *      entry document to its `telegramId`.
 *   4. Build the response `top` from `ranking` and `me` from `requesterRank` /
 *      the requester's entry (see {@link FriendScopedRanking}).
 */

/** Options controlling how the global ranking is scoped to the requester's friends. */
export interface FriendScopeOptions<T> {
  /** Telegram id of the Player requesting the Friend_Leaderboard (Req 10.1). */
  requesterTelegramId: number;
  /**
   * Telegram ids of the requester's platform-using contacts (the Player
   * `contacts` array). A contact only becomes a leaderboard member if it also
   * has an entry in `rankedEntries` (i.e. is a registered player with a score),
   * which keeps membership a subset of requester + registered contacts.
   */
  contactTelegramIds: readonly number[];
  /** Extracts the Telegram id from a ranked entry (denormalized on the entry). */
  telegramIdOf: (entry: T) => number;
}

/** A ranked entry within the friend-scoped leaderboard. */
export interface FriendScopedEntry<T> {
  /** 1-based rank within the friend-scoped ordering. */
  rank: number;
  /** The original ranked entry. */
  entry: T;
}

/** Result of scoping a global ranking down to the requester and their contacts. */
export interface FriendScopedRanking<T> {
  /**
   * The friend-scoped ranking: the requester plus their registered contacts,
   * in the same relative order as the input global ranking, with 1-based ranks
   * reassigned within the scope (Req 10.1). When no contacts qualify this is
   * just the requester (Req 10.3); when the requester has no global entry it
   * may be empty.
   */
  ranking: FriendScopedEntry<T>[];
  /**
   * The requester's rank within the friend-scoped ordering (Req 10.2). When the
   * requester has a scoped entry this is that entry's rank. When the requester
   * has no global entry (no recorded score for the game) this is
   * `ranking.length + 1`, i.e. they sort after every scoped player who has a
   * score.
   */
  requesterRank: number;
  /** Whether the requester appears in {@link ranking} (i.e. has a recorded score). */
  requesterInRanking: boolean;
}

/**
 * Scopes a globally-ranked set of leaderboard entries down to the requester and
 * their platform-using contacts (Req 10.1), preserving the input ordering and
 * reassigning 1-based ranks within the scope, and reports the requester's rank
 * (Req 10.2).
 *
 * Behavior:
 *  - Membership is the intersection of the global entries with the allowed set
 *    `{ requesterTelegramId } ∪ contactTelegramIds`. Contacts that are not
 *    registered players (absent from `rankedEntries`) are therefore excluded,
 *    so the membership is always a subset of the requester plus their
 *    registered contacts.
 *  - When no contacts qualify, the scoped ranking contains only the requester
 *    (when the requester has an entry), satisfying Req 10.3.
 *  - Duplicate entries for the same Telegram id are collapsed to the first
 *    occurrence; since the input is sorted `(score desc, achievedAt asc)`, the
 *    first occurrence is that player's best, ranked correctly.
 *
 * The input `rankedEntries` MUST already be sorted by the global ordering
 * `(score desc, achievedAt asc)`; this function preserves that relative order
 * and does not re-sort.
 *
 * @param rankedEntries the global ranked entries for a (game, range, bucket).
 * @param options requester id, contact ids, and the telegram-id accessor.
 */
export function computeFriendScopedRanking<T>(
  rankedEntries: readonly T[],
  options: FriendScopeOptions<T>,
): FriendScopedRanking<T> {
  const { requesterTelegramId, contactTelegramIds, telegramIdOf } = options;

  // Allowed membership: requester + their platform-using contacts (Req 10.1).
  // The requester is always allowed even if duplicated in the contacts list.
  const allowed = new Set<number>(contactTelegramIds);
  allowed.add(requesterTelegramId);

  const ranking: FriendScopedEntry<T>[] = [];
  const seen = new Set<number>();
  let requesterRank = -1;

  for (const entry of rankedEntries) {
    const telegramId = telegramIdOf(entry);
    if (!allowed.has(telegramId)) {
      continue;
    }
    // Collapse duplicate telegram ids; keep the first (best) occurrence so each
    // friend appears once at their best rank.
    if (seen.has(telegramId)) {
      continue;
    }
    seen.add(telegramId);

    const rank = ranking.length + 1;
    ranking.push({ rank, entry });

    if (telegramId === requesterTelegramId) {
      requesterRank = rank;
    }
  }

  const requesterInRanking = requesterRank !== -1;
  // When the requester has no recorded score they sort after every scoped
  // player who does (Req 10.2).
  if (!requesterInRanking) {
    requesterRank = ranking.length + 1;
  }

  return { ranking, requesterRank, requesterInRanking };
}
