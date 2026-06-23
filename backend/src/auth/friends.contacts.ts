/**
 * Pure, side-effect-free helpers for the `friends/sync` endpoint (Req 10.1).
 *
 * These are kept separate from the service so the contact-filtering rules are
 * independently unit-testable without a database or HTTP layer.
 */

/**
 * Normalizes a raw list of candidate Telegram contact ids into a clean set of
 * lookup keys:
 *  - keeps only positive integers (valid Telegram user ids),
 *  - drops the requester's own id (a player is not their own contact),
 *  - de-duplicates while preserving first-seen order.
 *
 * Non-array / non-numeric input yields an empty list rather than throwing, so
 * a malformed client payload simply syncs no contacts.
 *
 * @param input the raw `contactIds` value from the request body.
 * @param selfTelegramId the requester's Telegram id, excluded from the result.
 */
export function sanitizeContactIds(
  input: unknown,
  selfTelegramId: number,
): number[] {
  if (!Array.isArray(input)) {
    return [];
  }

  const seen = new Set<number>();
  const result: number[] = [];
  for (const raw of input) {
    if (typeof raw !== 'number' || !Number.isInteger(raw) || raw <= 0) {
      continue;
    }
    if (raw === selfTelegramId) {
      continue;
    }
    if (seen.has(raw)) {
      continue;
    }
    seen.add(raw);
    result.push(raw);
  }
  return result;
}

/**
 * Restricts a set of candidate contact ids to those that are registered
 * players on the platform (Req 10.1). The result preserves the order of
 * `candidateIds` and contains only ids present in `registeredIds`.
 *
 * @param candidateIds sanitized candidate Telegram ids (see {@link sanitizeContactIds}).
 * @param registeredIds Telegram ids known to belong to registered players.
 */
export function filterRegisteredContacts(
  candidateIds: number[],
  registeredIds: Iterable<number>,
): number[] {
  const registered = new Set<number>(registeredIds);
  return candidateIds.filter((id) => registered.has(id));
}
