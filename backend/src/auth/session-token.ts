import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Stateless JWT `Session_Token` issuance and validation (Req 1.6, 1.7, 1.8).
 *
 * This module is intentionally pure and free of any framework/IO dependency so
 * it can be unit- and property-tested in isolation, mirroring the
 * {@link verifyTelegramInitData} helper. It implements a minimal HS256 JWT
 * (header.payload.signature) using Node's built-in `crypto` rather than pulling
 * in an external dependency.
 *
 * Token issuance happens after a successful Telegram auth (task 3.3); the
 * companion {@link verifySessionToken} is consumed by the JwtAuthGuard
 * (task 3.4) to authenticate subsequent requests.
 */

/** Default session lifetime: 24 hours, expressed in seconds. */
export const DEFAULT_SESSION_TTL_SECONDS = 24 * 60 * 60;

/** Reasons a Session_Token may fail validation (surfaced as 401 by callers). */
export type SessionTokenError = 'INVALID_SESSION';

/** Claims carried by a Session_Token. */
export interface SessionClaims {
  /** Subject: the Player record id (Mongo `_id` as string). */
  sub: string;
  /** Telegram user id the session belongs to. */
  tid: number;
  /** Issued-at, unix seconds. */
  iat: number;
  /** Expiry, unix seconds. */
  exp: number;
}

/** Successful token validation result. */
export interface ValidSessionToken {
  ok: true;
  claims: SessionClaims;
}

/** Failed token validation result. */
export interface InvalidSessionToken {
  ok: false;
  error: SessionTokenError;
}

export type SessionTokenResult = ValidSessionToken | InvalidSessionToken;

export interface IssueOptions {
  /** Current time in unix seconds; defaults to now. Injectable for testing. */
  now?: number;
  /** Token lifetime in seconds; defaults to {@link DEFAULT_SESSION_TTL_SECONDS}. */
  ttlSeconds?: number;
}

export interface VerifyTokenOptions {
  /** Current time in unix seconds; defaults to now. Injectable for testing. */
  now?: number;
}

const JWT_HEADER = { alg: 'HS256', typ: 'JWT' } as const;

/** Base64url-encodes a Buffer (no padding), per RFC 7515. */
function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** Decodes a base64url string back to a Buffer. */
function base64UrlDecode(input: string): Buffer {
  const padLen = (4 - (input.length % 4)) % 4;
  const normalized =
    input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  return Buffer.from(normalized, 'base64');
}

/** Computes the HS256 signature (base64url) over `${header}.${payload}`. */
function sign(signingInput: string, secret: string): string {
  return base64UrlEncode(
    createHmac('sha256', secret).update(signingInput).digest(),
  );
}

/** Constant-time comparison of two base64url signature strings. */
function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

/**
 * Issues a signed HS256 Session_Token for the given player (Req 1.6).
 *
 * @param playerId  the Player record id (subject claim).
 * @param telegramId  the Telegram user id the session authenticates.
 * @param secret  the configured JWT signing secret.
 */
export function issueSessionToken(
  playerId: string,
  telegramId: number,
  secret: string,
  options: IssueOptions = {},
): string {
  const now = options.now ?? Math.floor(Date.now() / 1000);
  const ttl = options.ttlSeconds ?? DEFAULT_SESSION_TTL_SECONDS;
  const claims: SessionClaims = {
    sub: playerId,
    tid: telegramId,
    iat: now,
    exp: now + ttl,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(JWT_HEADER));
  const encodedPayload = base64UrlEncode(JSON.stringify(claims));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = sign(signingInput, secret);
  return `${signingInput}.${signature}`;
}

/**
 * Validates a Session_Token's structure, signature, and freshness (Req 1.7,
 * 1.8). Returns the decoded claims on success or `INVALID_SESSION` for any
 * malformed, tampered, or expired token.
 */
export function verifySessionToken(
  token: string,
  secret: string,
  options: VerifyTokenOptions = {},
): SessionTokenResult {
  const now = options.now ?? Math.floor(Date.now() / 1000);

  if (typeof token !== 'string' || token.length === 0) {
    return { ok: false, error: 'INVALID_SESSION' };
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return { ok: false, error: 'INVALID_SESSION' };
  }

  const [encodedHeader, encodedPayload, providedSignature] = parts;
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  // Signature check first (constant-time) so a tampered payload is rejected
  // before we trust any of its contents (Req 1.8).
  const expectedSignature = sign(signingInput, secret);
  if (!constantTimeEqual(expectedSignature, providedSignature)) {
    return { ok: false, error: 'INVALID_SESSION' };
  }

  let claims: SessionClaims;
  try {
    const headerJson = JSON.parse(base64UrlDecode(encodedHeader).toString('utf8'));
    if (!headerJson || headerJson.alg !== 'HS256') {
      return { ok: false, error: 'INVALID_SESSION' };
    }
    claims = JSON.parse(
      base64UrlDecode(encodedPayload).toString('utf8'),
    ) as SessionClaims;
  } catch {
    return { ok: false, error: 'INVALID_SESSION' };
  }

  if (
    !claims ||
    typeof claims.sub !== 'string' ||
    typeof claims.tid !== 'number' ||
    typeof claims.exp !== 'number' ||
    typeof claims.iat !== 'number'
  ) {
    return { ok: false, error: 'INVALID_SESSION' };
  }

  // Freshness: a token whose `exp` is in the past is rejected (Req 1.8).
  if (now >= claims.exp) {
    return { ok: false, error: 'INVALID_SESSION' };
  }

  return { ok: true, claims };
}
