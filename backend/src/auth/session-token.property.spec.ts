import fc from 'fast-check';
import {
  DEFAULT_SESSION_TTL_SECONDS,
  issueSessionToken,
  verifySessionToken,
} from './session-token';

/**
 * Property-based tests for Session_Token issuance and validation (Req 1.6,
 * 1.7, 1.8).
 *
 * The properties assert a round-trip and its rejection dual:
 *   (a) for any verified player, an issued token verifies and recovers the
 *       `sub` (playerId) and `tid` (telegramId) claims (Req 1.6, 1.7);
 *   (b) a token validated at a time at/after its `exp` is rejected as an
 *       authentication error (Req 1.8);
 *   (c) a token whose signature or body is corrupted is rejected (Req 1.8).
 *
 * Time is injected via the `now`/`ttlSeconds` options so freshness and expiry
 * are tested deterministically, without depending on the wall clock.
 */

// A non-empty signing secret.
const secretArb = fc.string({ minLength: 1, maxLength: 64 });
// Player record id (Mongo `_id` as string) — non-empty.
const playerIdArb = fc.string({ minLength: 1, maxLength: 48 });
// Telegram user id — a positive integer in a realistic range.
const telegramIdArb = fc.integer({ min: 1, max: 9_999_999_999 });
// Issue time in unix seconds.
const nowArb = fc.integer({ min: 0, max: 4_000_000_000 });
// Token lifetime in seconds (strictly positive so a fresh token exists).
const ttlArb = fc.integer({ min: 1, max: DEFAULT_SESSION_TTL_SECONDS });

describe('Session_Token round-trip and rejection (properties)', () => {
  // Feature: telegram-mini-game-platform, Property 2: Session token round-trip and rejection.
  it('verifies issued tokens, recovers claims, and rejects expired or corrupted tokens', () => {
    fc.assert(
      fc.property(
        playerIdArb,
        telegramIdArb,
        secretArb,
        nowArb,
        ttlArb,
        (playerId, telegramId, secret, now, ttl) => {
          const token = issueSessionToken(playerId, telegramId, secret, {
            now,
            ttlSeconds: ttl,
          });

          // (a) Round-trip: validated within its lifetime, the token verifies
          // and recovers the claims identifying the player (Req 1.6, 1.7).
          const fresh = verifySessionToken(token, secret, { now });
          expect(fresh.ok).toBe(true);
          if (fresh.ok) {
            expect(fresh.claims.sub).toBe(playerId);
            expect(fresh.claims.tid).toBe(telegramId);
            expect(fresh.claims.iat).toBe(now);
            expect(fresh.claims.exp).toBe(now + ttl);
          }

          // (b) Expiry: validated at or after `exp`, the token is rejected as
          // an authentication error (Req 1.8). `now + ttl` is the exact exp.
          const atExpiry = verifySessionToken(token, secret, { now: now + ttl });
          expect(atExpiry.ok).toBe(false);
          if (!atExpiry.ok) {
            expect(atExpiry.error).toBe('INVALID_SESSION');
          }
          const pastExpiry = verifySessionToken(token, secret, {
            now: now + ttl + 1,
          });
          expect(pastExpiry.ok).toBe(false);

          // (c) Corrupted signature: flipping a character in the signature
          // segment rejects the token (Req 1.8).
          const parts = token.split('.');
          const sig = parts[2];
          const flippedSig = (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1);
          const tamperedSig = `${parts[0]}.${parts[1]}.${flippedSig}`;
          const sigResult = verifySessionToken(tamperedSig, secret, { now });
          expect(sigResult.ok).toBe(false);
          if (!sigResult.ok) {
            expect(sigResult.error).toBe('INVALID_SESSION');
          }

          // (c) Corrupted body: flipping a character in the payload segment
          // (without re-signing) rejects the token (Req 1.8).
          const payload = parts[1];
          const flippedPayload =
            (payload[0] === 'A' ? 'B' : 'A') + payload.slice(1);
          const tamperedBody = `${parts[0]}.${flippedPayload}.${parts[2]}`;
          const bodyResult = verifySessionToken(tamperedBody, secret, { now });
          expect(bodyResult.ok).toBe(false);
          if (!bodyResult.ok) {
            expect(bodyResult.error).toBe('INVALID_SESSION');
          }

          // (c) Wrong secret: verifying under a different secret rejects it.
          const wrongSecret = verifySessionToken(token, `${secret}~x`, { now });
          expect(wrongSecret.ok).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });
});
