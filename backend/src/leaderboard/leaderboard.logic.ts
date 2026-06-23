import type { LeaderboardRange } from '@tmg/shared-types';

/**
 * Pure, side-effect-free leaderboard ranking and bucketing logic. Kept separate
 * from the service so ordering, tie-breaking, time-range bucketing, and friend
 * membership filtering can be unit/property tested in isolation (Properties 22,
 * 23, 24, 25; tasks 7.2, 7.3, 7.4, 7.6).
 *
 * All bucket/window math is computed in UTC so a player's standing does not
 * shift with the server's local timezone.
 */

/** Minimal shape the ranking pipeline needs from a leaderboard entry. */
export interface RankableEntry {
  /** Player record id (stringified ObjectId). */
  playerId: string;
  /** Telegram user id — enables friend-scope filtering without joins (Req 10). */
  telegramId: number;
  /** Best score for this entry's (game, range, bucket). */
  score: number;
  /** When the best score was achieved — drives tie-breaking (Req 9.5). */
  achievedAt: Date;
  /** Optional display name carried through to the DTO. */
  username?: string;
}

/** A {@link RankableEntry} with its computed 1-based rank. */
export type RankedEntry<T extends RankableEntry = RankableEntry> = T & {
  rank: number;
};

/**
 * Total ordering for leaderboard entries: score descending, then `achievedAt`
 * ascending so an equal score achieved earlier ranks higher (Req 9.1, 9.5).
 * `playerId` is the final stable tie-break to keep the sort deterministic when
 * score and `achievedAt` are identical.
 */
export function compareEntries(a: RankableEntry, b: RankableEntry): number {
  if (b.score !== a.score) {
    return b.score - a.score;
  }
  const at = a.achievedAt.getTime();
  const bt = b.achievedAt.getTime();
  if (at !== bt) {
    return at - bt;
  }
  if (a.playerId < b.playerId) return -1;
  if (a.playerId > b.playerId) return 1;
  return 0;
}

/**
 * Sorts entries by the leaderboard ordering and assigns each a 1-based rank
 * equal to its position in the complete ordering (Req 9.1, 9.2). The input is
 * not mutated.
 */
export function rankEntries<T extends RankableEntry>(
  entries: readonly T[],
): RankedEntry<T>[] {
  return [...entries]
    .sort(compareEntries)
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

/**
 * Finds the requester's standing within a ranked list (Req 9.2, 10.2). Returns
 * `null` when the requester has no qualifying entry in the list.
 */
export function computeRequesterStanding(
  ranked: readonly RankedEntry[],
  requesterPlayerId: string,
): { rank: number; score: number } | null {
  const entry = ranked.find((e) => e.playerId === requesterPlayerId);
  return entry ? { rank: entry.rank, score: entry.score } : null;
}

/**
 * Restricts entries to a membership set of Telegram ids (friend scope, Req
 * 10.1). When `allowedTelegramIds` is `null` the list is returned unchanged
 * (global scope — no membership restriction).
 */
export function filterByMembership<T extends RankableEntry>(
  entries: readonly T[],
  allowedTelegramIds: ReadonlySet<number> | null,
): T[] {
  if (allowedTelegramIds === null) {
    return [...entries];
  }
  return entries.filter((e) => allowedTelegramIds.has(e.telegramId));
}

/** Pads a number to a fixed width with leading zeros. */
function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

/**
 * Computes the ISO-8601 week-numbering year and week for a date (UTC). Weeks
 * start on Monday and week 1 is the week containing the first Thursday.
 */
function isoWeek(date: Date): { year: number; week: number } {
  // Work on a copy at UTC midnight.
  const d = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  // ISO weekday: Mon=1 .. Sun=7.
  const dayNum = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
  // Shift to the Thursday of the current week (defines the ISO year).
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const isoYear = d.getUTCFullYear();
  const yearStart = Date.UTC(isoYear, 0, 1);
  const week = Math.ceil(((d.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return { year: isoYear, week };
}

/**
 * Computes the storage bucket key for a date within a range (Req 9.4):
 *   - `daily`   -> `YYYY-MM-DD`   (UTC calendar day)
 *   - `weekly`  -> `YYYY-Www`     (ISO week, e.g. `2024-W24`)
 *   - `alltime` -> `ALL`
 *
 * Entries are keyed by `(gameId, range, bucket)`, so selecting a single bucket
 * inherently restricts results to the corresponding time window.
 */
export function rangeBucket(range: LeaderboardRange, date: Date): string {
  switch (range) {
    case 'daily':
      return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1, 2)}-${pad(
        date.getUTCDate(),
        2,
      )}`;
    case 'weekly': {
      const { year, week } = isoWeek(date);
      return `${year}-W${pad(week, 2)}`;
    }
    case 'alltime':
    default:
      return 'ALL';
  }
}

/**
 * The set of range buckets a score achieved at `date` contributes to. A single
 * accepted score updates its daily, weekly, and all-time entries (Req 9.3,
 * 9.4); the monotonic best-score upsert keeps each window's leader correct.
 */
export function bucketsForScore(
  date: Date,
): { range: LeaderboardRange; bucket: string }[] {
  const ranges: LeaderboardRange[] = ['daily', 'weekly', 'alltime'];
  return ranges.map((range) => ({ range, bucket: rangeBucket(range, date) }));
}

/** Minimal shape needed to decide a player's best entry for a bucket. */
export interface BestCandidate {
  /** Best score being folded in. */
  bestScore: number;
  /** When that score was achieved. */
  achievedAt: Date;
}

/**
 * Folds an incoming best-score candidate into the existing one for a single
 * `(game, player, range, bucket)` entry, returning the winning candidate (Req
 * 9.3, 9.5, 18.3).
 *
 * The merge is **commutative and associative**, so applying a set of concurrent
 * submissions in any order — or all at once — yields the same result as
 * applying them serially (no lost or double-counted update, Req 18.3):
 *   - the winning `bestScore` is the maximum of all candidates;
 *   - on a tie in score, the **earliest** `achievedAt` wins (matching the
 *     leaderboard tie-break in {@link compareEntries}, Req 9.5).
 *
 * When `existing` is absent the incoming candidate wins by default (the insert
 * case). The inputs are never mutated.
 *
 * This is the conflict-free decision the repository's atomic conditional upsert
 * implements at the database layer; keeping it here as a pure function lets the
 * concurrency property (Property 38, task 17.7) assert that the persisted
 * outcome equals serial application.
 */
export function mergeBest<T extends BestCandidate>(
  existing: T | null | undefined,
  incoming: T,
): T {
  if (!existing) {
    return incoming;
  }
  if (incoming.bestScore > existing.bestScore) {
    return incoming;
  }
  if (incoming.bestScore < existing.bestScore) {
    return existing;
  }
  // Equal scores: the earliest achievement wins so the result is independent of
  // arrival order (order-independence is what makes concurrent == serial).
  return incoming.achievedAt.getTime() < existing.achievedAt.getTime()
    ? incoming
    : existing;
}

/**
 * True when folding `incoming` into `existing` changes the stored best entry
 * (i.e. `incoming` raises the score, or ties it with an earlier achievement).
 * Used by the repository to decide whether a conditional upsert still needs to
 * apply after a concurrent writer raced it (Req 18.3).
 */
export function bestChanges(
  existing: BestCandidate,
  incoming: BestCandidate,
): boolean {
  const winner = mergeBest(existing, incoming);
  return (
    winner.bestScore !== existing.bestScore ||
    winner.achievedAt.getTime() !== existing.achievedAt.getTime()
  );
}

/**
 * True when `achievedAt` falls within the `range` window anchored at `now`
 * (Req 9.4). Equivalent to sharing the same bucket as `now`; `alltime` imposes
 * no bound. Provided for window-filtering assertions (Property 24, task 7.4).
 */
export function isWithinRange(
  range: LeaderboardRange,
  achievedAt: Date,
  now: Date,
): boolean {
  if (range === 'alltime') {
    return true;
  }
  return rangeBucket(range, achievedAt) === rangeBucket(range, now);
}
