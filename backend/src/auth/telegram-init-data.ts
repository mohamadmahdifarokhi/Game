import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Telegram `initData` HMAC validation (Req 1.2, 1.3, 1.4).
 *
 * This module is intentionally pure and free of any framework/IO dependency so
 * it can be unit- and property-tested in isolation. The Auth service feeds it
 * the configured bot token; the result is a discriminated union describing
 * either a verified payload or the specific authentication error.
 */

/** Authentication errors surfaced by initData validation. */
export type InitDataError = 'INVALID_SIGNATURE' | 'EXPIRED_AUTH_DATA';

/** Maximum allowed age of `auth_date` before the data is considered stale (Req 1.4). */
export const MAX_AUTH_DATE_AGE_SECONDS = 86400;

/** Telegram user object embedded in the (already-decoded) `user` field. */
export interface TelegramUser {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  photo_url?: string;
}

/** Successful verification result. */
export interface VerifiedInitData {
  ok: true;
  /** Unix seconds the data was signed at. */
  authDate: number;
  /** Decoded Telegram user, when an embedded `user` field was present and valid. */
  user?: TelegramUser;
  /** All decoded key/value fields except `hash`. */
  fields: Record<string, string>;
}

/** Failed verification result, carrying the specific error code. */
export interface FailedInitData {
  ok: false;
  error: InitDataError;
}

export type InitDataResult = VerifiedInitData | FailedInitData;

export interface VerifyOptions {
  /** Current time in unix seconds; defaults to now. Injectable for testing. */
  now?: number;
  /** Override the maximum auth_date age in seconds. */
  maxAgeSeconds?: number;
}

/**
 * Derives the secret key per the Telegram Web App spec:
 * `secret_key = HMAC_SHA256("WebAppData", bot_token)`. Note the bot token is
 * the *message* and the literal string `"WebAppData"` is the HMAC *key*.
 */
function deriveSecretKey(botToken: string): Buffer {
  return createHmac('sha256', 'WebAppData').update(botToken).digest();
}

/**
 * Builds `data_check_string`: every field except `hash`, sorted alphabetically
 * by key and joined as `key=value` lines separated by `\n`.
 */
function buildDataCheckString(fields: Record<string, string>): string {
  return Object.keys(fields)
    .sort()
    .map((key) => `${key}=${fields[key]}`)
    .join('\n');
}

/**
 * Constant-time comparison of two lowercase hex strings. Returns false on any
 * length mismatch (length is not secret here, but timingSafeEqual requires
 * equal-length buffers).
 */
function constantTimeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  try {
    return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

/**
 * Verifies Telegram `initData` against the bot token.
 *
 * Steps (per design Auth Module algorithm):
 * 1. Parse the query string; extract and remove `hash`.
 * 2. Build `data_check_string` from the remaining keys sorted alphabetically.
 * 3. `secret_key = HMAC_SHA256("WebAppData", bot_token)`.
 * 4. `computed = HMAC_SHA256(data_check_string, secret_key)` (hex).
 * 5. Constant-time compare with the provided `hash`; mismatch -> INVALID_SIGNATURE (Req 1.3).
 * 6. Reject when `auth_date` is older than the max age -> EXPIRED_AUTH_DATA (Req 1.4).
 */
export function verifyTelegramInitData(
  initData: string,
  botToken: string,
  options: VerifyOptions = {},
): InitDataResult {
  const maxAge = options.maxAgeSeconds ?? MAX_AUTH_DATE_AGE_SECONDS;
  const now = options.now ?? Math.floor(Date.now() / 1000);

  // Step 1: parse. URLSearchParams handles percent-decoding for us.
  const params = new URLSearchParams(initData ?? '');
  const providedHash = params.get('hash');
  params.delete('hash');

  const fields: Record<string, string> = {};
  for (const [key, value] of params.entries()) {
    fields[key] = value;
  }

  // A missing hash can never match a computed signature.
  if (!providedHash) {
    return { ok: false, error: 'INVALID_SIGNATURE' };
  }

  // Steps 2-4.
  const dataCheckString = buildDataCheckString(fields);
  const secretKey = deriveSecretKey(botToken);
  const computedHash = createHmac('sha256', secretKey)
    .update(dataCheckString)
    .digest('hex');

  // Step 5: constant-time comparison (Req 1.2, 1.3).
  if (!constantTimeHexEqual(computedHash, providedHash.toLowerCase())) {
    return { ok: false, error: 'INVALID_SIGNATURE' };
  }

  // Step 6: freshness (Req 1.4). A non-numeric/absent auth_date is treated as stale.
  const authDate = Number.parseInt(fields.auth_date ?? '', 10);
  if (!Number.isFinite(authDate) || now - authDate > maxAge) {
    return { ok: false, error: 'EXPIRED_AUTH_DATA' };
  }

  return {
    ok: true,
    authDate,
    user: parseUser(fields.user),
    fields,
  };
}

/** Safely parses the embedded `user` JSON field, returning undefined on any issue. */
function parseUser(raw: string | undefined): TelegramUser | undefined {
  if (!raw) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(raw) as TelegramUser;
    if (parsed && typeof parsed.id === 'number') {
      return parsed;
    }
    return undefined;
  } catch {
    return undefined;
  }
}
