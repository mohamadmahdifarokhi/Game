import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

/**
 * Pure, side-effect-free logic for server-authoritative game sessions
 * (task 5.7, Req 6.2, 15.1). Kept separate from the service so the session
 * validation gate and the signed-session-id helpers can be unit/property
 * tested in isolation (Property 31, task 5.8).
 *
 * A server session is issued by `POST /scores/session/start` and binds a
 * `(playerId, gameId)` pair to a server-generated `serverSeed` and an
 * issued-at timestamp. The `sessionId` returned to the client is a signed,
 * tamper-evident token. Every solo score submission must reference a valid,
 * unexpired, unused session bound to the same player and game.
 */

/**
 * Reasons a score submission can be rejected by the server-session gate
 * (task 5.7):
 *
 * - `INVALID_SESSION`  — the `sessionId` is missing, unknown, expired, or its
 *   signature failed to verify (tampered).
 * - `SESSION_CONSUMED` — the session was already used by a prior accepted
 *   submission (single-use; blocks replay).
 * - `SESSION_MISMATCH` — the session is bound to a different player and/or game
 *   than the submission claims.
 */
export type SessionRejectionReason =
  | 'INVALID_SESSION'
  | 'SESSION_CONSUMED'
  | 'SESSION_MISMATCH';

/**
 * A persisted open game session. The `serverSeed` is fed to the client so all
 * in-game randomness derives from it deterministically. `issuedAt`/`expiresAt`
 * are epoch milliseconds; the session is valid only while `now < expiresAt`.
 */
export interface ServerGameSession {
  /** Signed, tamper-evident session token (returned to the client). */
  sessionId: string;
  /** Player the session is bound to (from the validated session token). */
  playerId: string;
  /** Game the session is bound to. */
  gameId: string;
  /** Server-generated seed for deterministic, seed-based client RNG. */
  serverSeed: string;
  /** Issue time (epoch ms). */
  issuedAt: number;
  /** Expiry time (epoch ms); the session is invalid once `now >= expiresAt`. */
  expiresAt: number;
}

/** Inputs to the (pure) server-session validation gate. */
export interface SessionGateInput {
  /**
   * The stored session resolved by `sessionId`, or `null` when the id is
   * missing, unknown, or already expired/evicted from the store.
   */
  session: ServerGameSession | null;
  /** Whether the signed `sessionId` token verified against its binding. */
  signatureValid: boolean;
  /** Whether the session has already been consumed (single-use replay check). */
  consumed: boolean;
  /** Player id claimed by the submission (resolved from the session token). */
  playerId: string;
  /** Game id claimed by the submission. */
  gameId: string;
  /** Current time (epoch ms) used for the expiry check. */
  now: number;
}

/** Outcome of the server-session validation gate. */
export type SessionGateResult =
  | { ok: true; session: ServerGameSession }
  | { ok: false; reason: SessionRejectionReason };

/**
 * Evaluates the ordered server-session validation gate for a score submission
 * (task 5.7, Req 6.2, 15.1). A submission passes only when the session exists,
 * is unexpired, has an intact signature, has not been consumed, and is bound to
 * the same player and game. The first failing check determines the reason,
 * following the order the task enumerates (missing/expired, then consumed, then
 * mismatched binding):
 *
 *   1. missing / unknown / expired / tampered -> INVALID_SESSION
 *   2. already consumed                        -> SESSION_CONSUMED
 *   3. bound to a different player/game        -> SESSION_MISMATCH
 *
 * Pure: callers resolve the store lookup, signature check, and consumed check
 * first, then pass the resulting values in. Every rejection is auditable by the
 * caller as a `rejected_scores` event.
 */
export function evaluateSessionGate(input: SessionGateInput): SessionGateResult {
  const { session } = input;

  // 1. The session must exist, carry an intact signature, and be unexpired.
  if (session === null || !input.signatureValid || input.now >= session.expiresAt) {
    return { ok: false, reason: 'INVALID_SESSION' };
  }

  // 2. The session must not have been consumed by a prior accepted submission.
  if (input.consumed) {
    return { ok: false, reason: 'SESSION_CONSUMED' };
  }

  // 3. The session must be bound to the same player and game as the submission.
  if (session.playerId !== input.playerId || session.gameId !== input.gameId) {
    return { ok: false, reason: 'SESSION_MISMATCH' };
  }

  return { ok: true, session };
}

/** The fields bound into (and signed by) a session id token. */
export interface SessionBinding {
  /** Opaque random session identifier (hex). */
  sid: string;
  playerId: string;
  gameId: string;
  /** Issue time (epoch ms). */
  issuedAt: number;
}

/** Delimiter between the token segments `sid.issuedAt.signature`. */
const TOKEN_DELIM = '.';

/**
 * Builds the canonical string that is signed for a session id token:
 * `sid|playerId|gameId|issuedAt`. The player/game binding is part of the signed
 * payload so a tampered binding fails signature verification.
 */
export function canonicalSessionPayload(binding: SessionBinding): string {
  return [binding.sid, binding.playerId, binding.gameId, binding.issuedAt].join(
    '|',
  );
}

/** Computes the HMAC-SHA256 signature (hex) of a session binding. */
function computeSessionSignature(binding: SessionBinding, secret: string): string {
  return createHmac('sha256', secret)
    .update(canonicalSessionPayload(binding))
    .digest('hex');
}

/**
 * Generates a server seed (hex) for deterministic, seed-based client RNG. All
 * in-game randomness for the session derives from this value (task 5.7).
 */
export function generateServerSeed(): string {
  return randomBytes(32).toString('hex');
}

/** Generates an opaque random session identifier (hex). */
export function generateSessionSid(): string {
  return randomBytes(16).toString('hex');
}

/**
 * Issues a signed `sessionId` token of the form `sid.issuedAt.signature`,
 * binding the session to `(playerId, gameId)` and its issue time. The signature
 * is an HMAC-SHA256 over the canonical payload using the shared server secret,
 * making the token tamper-evident.
 */
export function signSessionId(binding: SessionBinding, secret: string): string {
  const signature = computeSessionSignature(binding, secret);
  return [binding.sid, binding.issuedAt, signature].join(TOKEN_DELIM);
}

/** Parsed segments of a signed session id token. */
interface ParsedSessionId {
  sid: string;
  issuedAt: number;
  signature: string;
}

/**
 * Parses a signed `sessionId` token into its segments, returning `null` for any
 * malformed input (wrong segment count, empty segments, non-numeric issuedAt).
 */
export function parseSessionId(sessionId: string): ParsedSessionId | null {
  if (typeof sessionId !== 'string' || sessionId.length === 0) {
    return null;
  }
  const parts = sessionId.split(TOKEN_DELIM);
  if (parts.length !== 3) {
    return null;
  }
  const [sid, issuedAtRaw, signature] = parts;
  if (!sid || !issuedAtRaw || !signature) {
    return null;
  }
  const issuedAt = Number(issuedAtRaw);
  if (!Number.isInteger(issuedAt)) {
    return null;
  }
  return { sid, issuedAt, signature };
}

/**
 * Verifies a signed `sessionId` token against the player/game binding it should
 * carry, using a constant-time comparison to avoid timing leaks. The binding is
 * supplied from the persisted session so the request's claimed player/game does
 * not influence signature verification (a mismatched binding surfaces as
 * SESSION_MISMATCH, not a signature failure). Returns false on any malformed
 * input or length/value mismatch.
 */
export function verifySessionSignature(
  sessionId: string,
  boundPlayerId: string,
  boundGameId: string,
  secret: string,
): boolean {
  const parsed = parseSessionId(sessionId);
  if (parsed === null) {
    return false;
  }

  const expected = computeSessionSignature(
    {
      sid: parsed.sid,
      playerId: boundPlayerId,
      gameId: boundGameId,
      issuedAt: parsed.issuedAt,
    },
    secret,
  );

  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(parsed.signature, 'utf8');

  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return timingSafeEqual(expectedBuf, providedBuf);
}
