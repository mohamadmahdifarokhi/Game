import fc from 'fast-check';
import { buildShareDeepLink, parseStartPayload } from './bot.helpers';

/**
 * Game ids and player ids must avoid the reserved separator grammar of the
 * payload (`g_` / `r_` / `_r_`) for the round-trip to be well-defined. We
 * constrain generated identifiers to a safe alphabet (alphanumeric + hyphen),
 * consistent with real gameIds like "tap-rush" and player ids like "abc-987".
 */
const safeId = fc
  .stringMatching(/^[A-Za-z0-9][A-Za-z0-9-]*$/)
  .filter((s) => s.length >= 1 && s.length <= 40);

const botUsername = fc
  .stringMatching(/^[A-Za-z0-9_]{5,32}$/)
  .map((name) => (Math.random() < 0.5 ? `@${name}` : name));

describe('bot deep-link round-trip (property)', () => {
  // Feature: telegram-mini-game-platform, Property 21: Share/deep-link round-trip
  it('recovers exactly the game id and player id from a built share deep link', () => {
    fc.assert(
      fc.property(botUsername, safeId, safeId, (bot, gameId, refPlayerId) => {
        const link = buildShareDeepLink(bot, gameId, refPlayerId);
        const payload = link.split('startapp=')[1];
        const parsed = parseStartPayload(payload);
        expect(parsed).toEqual({ gameId, refPlayerId });
      }),
      { numRuns: 100 },
    );
  });
});

/**
 * **Validates: Requirements 8.2, 8.3, 8.4, 12.2**
 */
