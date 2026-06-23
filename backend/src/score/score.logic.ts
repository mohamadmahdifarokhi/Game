import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Pure, side-effect-free anti-cheat logic for score submission. Kept separate
 * from the service so the validation gate and signature helpers can be
 * unit/property tested in isolation (Property 14, task 5.2).
 */

/**
 * Reasons a score submission can be rejected by the validation pipeline. These
 * map onto the `reason` field of the `POST /scores` 400 body (design: Score
 * Service contract).
 *
 * - `UNKNOWN_GAME`        — game id is not a known, enabled game (Req 6.2, 6.3).
 * - `BAD_SIGNATURE`       — signature/nonce check failed or nonce was replayed
 *   (anti-cheat signed submission).
 * - `SCORE_OUT_OF_RANGE`  — score outside `[scoreMin, scoreMax]` (Req 15.1, 15.2).
 * - `PLAYTIME_TOO_SHORT`  — `playTimeMs <= minPlayTimeMs` (Req 15.3, 15.4).
 */
export type ScoreRejectionReason =
  | 'UNKNOWN_GAME'
  | 'BAD_SIGNATURE'
  | 'SCORE_OUT_OF_RANGE'
  | 'PLAYTIME_TOO_SHORT';

/** Inputs to the (pure) score validation gate. */
export interface ScoreGateInput {
  /** Whether a known, enabled game matched the submitted game id (Req 6.2). */
  gameKnown: boolean;
  /** Configured scoring bounds for the game (Req 15.1). Required when known. */
  scoreRange?: { min: number; max: number };
  /** Configured minimum play time in ms for the game (Req 15.3). */
  minPlayTimeMs?: number;
  /** Submitted score value. */
  score: number;
  /** Engine-measured play time in ms. */
  playTimeMs: number;
  /** Whether the submission signature verified against the per-session nonce. */
  signatureValid: boolean;
  /** Whether the per-session nonce has already been consumed (replay) . */
  nonceAlreadyUsed: boolean;
}

/** Outcome of the validation gate. */
export type ScoreGateResult =
  | { ok: true }
  | {
      ok: false;
      reason: ScoreRejectionReason;
      /**
       * Whether this rejection must be recorded as a `rejected_scores` audit
       * event. Range, play-time, and signature failures are recorded; an
       * unknown game id is a plain validation error and is not (its reason is
       * outside the `rejected_scores` audit enum).
       */
      record: boolean;
    };

/**
 * Evaluates the ordered score-submission validation gate (Req 6.2, 6.3, 15.1,
 * 15.2, 15.3, 15.4). A submission is accepted only when the game is known
 * **and** the signature/nonce is valid **and** `scoreMin <= score <= scoreMax`
 * **and** `playTimeMs > minPlayTimeMs`. The first failing check determines the
 * returned reason, matching the design's ordered pipeline:
 *
 *   1. known/enabled game        -> UNKNOWN_GAME       (not audited)
 *   2. signature + single-use nonce -> BAD_SIGNATURE   (audited)
 *   3. score within range        -> SCORE_OUT_OF_RANGE (audited)
 *   4. play time over minimum    -> PLAYTIME_TOO_SHORT (audited)
 *
 * Pure: callers resolve game lookup and signature/nonce checks first, then pass
 * the resulting booleans in.
 */
export function evaluateScoreGate(input: ScoreGateInput): ScoreGateResult {
  if (!input.gameKnown) {
    return { ok: false, reason: 'UNKNOWN_GAME', record: false };
  }

  if (!input.signatureValid || input.nonceAlreadyUsed) {
    return { ok: false, reason: 'BAD_SIGNATURE', record: true };
  }

  const range = input.scoreRange;
  if (!range || input.score < range.min || input.score > range.max) {
    return { ok: false, reason: 'SCORE_OUT_OF_RANGE', record: true };
  }

  const minPlayTimeMs = input.minPlayTimeMs ?? 0;
  if (!(input.playTimeMs > minPlayTimeMs)) {
    return { ok: false, reason: 'PLAYTIME_TOO_SHORT', record: true };
  }

  return { ok: true };
}

/** Result of folding a newly accepted score into the player's personal best. */
export interface PersonalBestUpdate {
  /** The personal best after considering the new score (running maximum). */
  personalBest: number;
  /** True only when the new score strictly exceeds the prior best (Req 6.4). */
  isNewBest: boolean;
}

/**
 * Folds a newly accepted score into the player's personal best for a game
 * (Req 6.4, 6.5). The personal best is the running maximum of accepted scores:
 * it advances only when `newScore` **strictly** exceeds `priorBest`; a score
 * equal to or below the prior best leaves it unchanged. With no prior best
 * (`null`), the new score becomes the best.
 *
 * Pure and side-effect-free so the strict-exceed/running-maximum semantics can
 * be unit and property tested in isolation (Property 15, task 5.4).
 */
export function applyPersonalBest(
  priorBest: number | null,
  newScore: number,
): PersonalBestUpdate {
  const isNewBest = priorBest === null || newScore > priorBest;
  return {
    isNewBest,
    personalBest: isNewBest ? newScore : priorBest,
  };
}

/** Fields signed by the client for a score submission. */
export interface SignedScorePayload {
  playerId: string;
  gameId: string;
  score: number;
  playTimeMs: number;
  nonce: string;
}

/**
 * Builds the canonical string that is signed for a score submission:
 * `playerId|gameId|score|playTimeMs|nonce` (design: Score Service contract).
 */
export function canonicalScorePayload(payload: SignedScorePayload): string {
  return [
    payload.playerId,
    payload.gameId,
    payload.score,
    payload.playTimeMs,
    payload.nonce,
  ].join('|');
}

/**
 * Computes the HMAC-SHA256 signature (hex) of the canonical score payload using
 * the shared server secret.
 */
export function computeScoreSignature(
  payload: SignedScorePayload,
  secret: string,
): string {
  return createHmac('sha256', secret)
    .update(canonicalScorePayload(payload))
    .digest('hex');
}

/**
 * Verifies a submitted signature against the canonical payload using a
 * constant-time comparison to avoid timing leaks. Returns false on any length
 * mismatch or malformed input.
 */
export function verifyScoreSignature(
  payload: SignedScorePayload,
  signature: string,
  secret: string,
): boolean {
  if (typeof signature !== 'string' || signature.length === 0) {
    return false;
  }

  const expected = computeScoreSignature(payload, secret);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(signature, 'utf8');

  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return timingSafeEqual(expectedBuf, providedBuf);
}
