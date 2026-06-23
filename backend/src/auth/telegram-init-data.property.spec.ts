import { createHmac } from 'crypto';
import fc from 'fast-check';
import {
  MAX_AUTH_DATE_AGE_SECONDS,
  verifyTelegramInitData,
} from './telegram-init-data';

/**
 * Property-based tests for Telegram `initData` verification (Req 1.2, 1.3, 1.4).
 *
 * The test acts as an independent oracle: it signs an arbitrary set of fields
 * using the same Telegram Web App algorithm the validator implements
 * (`secret_key = HMAC_SHA256("WebAppData", bot_token)`,
 * `hash = HMAC_SHA256(data_check_string, secret_key)` over alphabetically
 * sorted `key=value` lines joined by `\n`). It then asserts that a
 * correctly-signed, fresh payload verifies, while any field mutation, hash
 * mutation, or stale `auth_date` is rejected with the correct error.
 */

/** Recreates the validator's secret key derivation, independently. */
function deriveSecretKey(botToken: string): Buffer {
  return createHmac('sha256', 'WebAppData').update(botToken).digest();
}

/** Builds the `data_check_string`: sorted `key=value` lines joined by `\n`. */
function buildDataCheckString(fields: Record<string, string>): string {
  return Object.keys(fields)
    .sort()
    .map((key) => `${key}=${fields[key]}`)
    .join('\n');
}

/** Computes the expected hash for a field set under a bot token. */
function computeHash(
  fields: Record<string, string>,
  botToken: string,
): string {
  return createHmac('sha256', deriveSecretKey(botToken))
    .update(buildDataCheckString(fields))
    .digest('hex');
}

/** Encodes fields plus the signing hash into a Telegram initData query string. */
function encodeInitData(
  fields: Record<string, string>,
  hash: string,
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) {
    params.set(key, value);
  }
  params.set('hash', hash);
  return params.toString();
}

// Field keys other than the always-present `auth_date`. Restricted to safe
// identifier characters so the generated set is realistic; values are
// arbitrary unicode strings (URLSearchParams handles encoding losslessly).
const fieldKey = fc
  .stringMatching(/^[a-z_][a-z0-9_]{0,11}$/)
  .filter((k) => k !== 'auth_date' && k !== 'hash');

const fieldValue = fc.string({ maxLength: 24 });

/** Generates an arbitrary record of extra (non-`auth_date`, non-`hash`) fields. */
const extraFields = fc
  .dictionary(fieldKey, fieldValue, { maxKeys: 5 })
  .map((d) => {
    const copy = { ...d };
    delete copy.auth_date;
    delete copy.hash;
    return copy;
  });

const botToken = fc.string({ minLength: 1, maxLength: 40 });

describe('Telegram initData verification (properties)', () => {
  // Feature: telegram-mini-game-platform, Property 1: Telegram initData verification accepts valid and rejects tampered or stale data.
  it('accepts valid fresh data and rejects field mutations, hash mutations, and stale auth_date', () => {
    fc.assert(
      fc.property(
        extraFields,
        botToken,
        // `now` in unix seconds.
        fc.integer({ min: MAX_AUTH_DATE_AGE_SECONDS + 1, max: 4_000_000_000 }),
        // Age of auth_date within the allowed window (fresh).
        fc.integer({ min: 0, max: MAX_AUTH_DATE_AGE_SECONDS }),
        (extras, token, now, freshAge) => {
          const authDate = now - freshAge;
          const fields: Record<string, string> = {
            ...extras,
            auth_date: String(authDate),
          };
          const validHash = computeHash(fields, token);

          // (a) A correctly-signed, fresh payload verifies ok.
          const fresh = verifyTelegramInitData(
            encodeInitData(fields, validHash),
            token,
            { now },
          );
          expect(fresh.ok).toBe(true);
          if (fresh.ok) {
            expect(fresh.authDate).toBe(authDate);
          }

          // (b) Mutating the hash yields INVALID_SIGNATURE.
          const flippedHash =
            (validHash[0] === '0' ? '1' : '0') + validHash.slice(1);
          const tamperedHashResult = verifyTelegramInitData(
            encodeInitData(fields, flippedHash),
            token,
            { now },
          );
          expect(tamperedHashResult.ok).toBe(false);
          if (!tamperedHashResult.ok) {
            expect(tamperedHashResult.error).toBe('INVALID_SIGNATURE');
          }

          // (b) Mutating any field value (while keeping the original hash)
          // yields INVALID_SIGNATURE. We mutate each field in turn.
          for (const key of Object.keys(fields)) {
            const mutated = { ...fields, [key]: `${fields[key]}~mut` };
            const mutatedResult = verifyTelegramInitData(
              encodeInitData(mutated, validHash),
              token,
              { now },
            );
            expect(mutatedResult.ok).toBe(false);
            if (!mutatedResult.ok) {
              expect(mutatedResult.error).toBe('INVALID_SIGNATURE');
            }
          }

          // (c) A correctly-signed payload with auth_date older than the max
          // age yields EXPIRED_AUTH_DATA.
          const staleAuthDate = now - MAX_AUTH_DATE_AGE_SECONDS - 1;
          const staleFields: Record<string, string> = {
            ...extras,
            auth_date: String(staleAuthDate),
          };
          const staleHash = computeHash(staleFields, token);
          const staleResult = verifyTelegramInitData(
            encodeInitData(staleFields, staleHash),
            token,
            { now },
          );
          expect(staleResult.ok).toBe(false);
          if (!staleResult.ok) {
            expect(staleResult.error).toBe('EXPIRED_AUTH_DATA');
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
