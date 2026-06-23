/**
 * Telegram deep-link encode/parse helpers (Req 8.2, 8.4, 12.2).
 *
 * Payload grammar used in the `startapp` parameter:
 *   - `g_<gameId>`                  → identifies the target Game (Req 8.3, 12.2)
 *   - `g_<gameId>_r_<refPlayerId>`  → also carries originating-player attribution (Req 8.4)
 *   - `r_<refPlayerId>`             → attribution only, no specific game
 *
 * `buildShareDeepLink` produces a `https://t.me/<bot>?startapp=<payload>` link and
 * `parseStartPayload` recovers `{ gameId?, refPlayerId? }` from the payload portion so
 * the two round-trip.
 */

export interface StartPayload {
  gameId?: string;
  refPlayerId?: string;
}

const GAME_PREFIX = 'g_';
const REF_PREFIX = 'r_';
const REF_SEPARATOR = '_r_';

/**
 * Encodes the `startapp` payload portion of a share deep link.
 * Returns an empty string when neither identifier is supplied.
 */
export function buildStartPayload(gameId?: string, refPlayerId?: string): string {
  const segments: string[] = [];
  if (gameId) {
    segments.push(`${GAME_PREFIX}${gameId}`);
  }
  if (refPlayerId) {
    segments.push(`${REF_PREFIX}${refPlayerId}`);
  }
  return segments.join('_');
}

/**
 * Builds a Telegram Mini App share deep link carrying the game and the originating
 * player for attribution (Req 8.2, 8.4).
 */
export function buildShareDeepLink(
  botUsername: string,
  gameId: string,
  refPlayerId: string,
): string {
  const normalizedBot = botUsername.replace(/^@/, '');
  const payload = buildStartPayload(gameId, refPlayerId);
  return `https://t.me/${normalizedBot}?startapp=${payload}`;
}

/**
 * Parses a `startapp` payload into its game and referrer identifiers (Req 12.2, 8.4).
 * Unknown or empty payloads yield an empty object.
 */
export function parseStartPayload(payload: string): StartPayload {
  const result: StartPayload = {};
  if (!payload) {
    return result;
  }

  let gameSegment = payload;
  let refValue: string | undefined;

  if (payload.startsWith(GAME_PREFIX)) {
    // The leading `g_<gameId>` prefix may itself contain characters that look
    // like the ref grammar, so begin the separator search *after* `g_` to avoid
    // mis-consuming the first gameId character (e.g. "g_r_r_0").
    const refSeparatorIndex = payload.indexOf(REF_SEPARATOR, GAME_PREFIX.length);
    if (refSeparatorIndex !== -1) {
      gameSegment = payload.slice(0, refSeparatorIndex);
      refValue = payload.slice(refSeparatorIndex + REF_SEPARATOR.length);
    }
  } else if (payload.startsWith(REF_PREFIX)) {
    gameSegment = '';
    refValue = payload.slice(REF_PREFIX.length);
  }

  if (gameSegment.startsWith(GAME_PREFIX)) {
    const gameId = gameSegment.slice(GAME_PREFIX.length);
    if (gameId) {
      result.gameId = gameId;
    }
  }

  if (refValue) {
    result.refPlayerId = refValue;
  }

  return result;
}
