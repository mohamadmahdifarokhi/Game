import type { GameRule, InputLog } from '@tmg/shared-types';

/**
 * Pure, side-effect-free replay-validation logic for deterministic
 * (`replay`-mode) games (task 5.9, Req 6.2, 15.1, 15.2). Kept separate from the
 * service so the recomputation and timing-consistency checks can be unit and
 * property tested in isolation (Property 32, task 5.10).
 *
 * For a `replay`-mode game the server does not trust the claimed score: it
 * re-runs the shared deterministic {@link GameRule} with the session
 * `serverSeed` and the submitted `inputLog`, then accepts only when (a) the
 * input timing is internally consistent and (b) the recomputed score matches
 * the claimed score within tolerance. Any tampered score or input log fails to
 * reproduce and is rejected.
 */

/** Default absolute tolerance for the recomputed-vs-claimed score comparison. */
export const DEFAULT_SCORE_TOLERANCE = 0;

/** Inputs to the (pure) replay validation check. */
export interface ReplayGateInput {
  /** The deterministic rule for the game (from the shared registry). */
  rule: GameRule;
  /** Server-authoritative seed bound to the play session. */
  serverSeed: string;
  /** Submitted, timestamped input log to replay. */
  inputLog: InputLog;
  /** Score the client claims for the session. */
  claimedScore: number;
  /** Engine-measured play time in ms; the log must fit within it. */
  playTimeMs: number;
  /** Absolute tolerance for |recomputed - claimed|. Defaults to 0. */
  tolerance?: number;
}

/** Outcome of the replay validation check. */
export type ReplayGateResult =
  | { ok: true; recomputedScore: number }
  | { ok: false; recomputedScore: number | null };

/**
 * Checks that an input log's timing is internally consistent for a session of
 * `playTimeMs` (task 5.9): timestamps must be finite, non-negative, monotonic
 * non-decreasing, and the final event must fall within the engine-measured play
 * time. An empty log is trivially consistent.
 *
 * Pure so the timing rule can be property tested directly (Property 32).
 */
export function isInputTimingConsistent(
  inputLog: InputLog,
  playTimeMs: number,
): boolean {
  if (!Array.isArray(inputLog)) {
    return false;
  }
  if (!Number.isFinite(playTimeMs) || playTimeMs < 0) {
    return false;
  }

  let prev = 0;
  for (const event of inputLog) {
    if (!event || !Number.isFinite(event.t)) {
      return false;
    }
    // Timestamps are ms from session start: non-negative, non-decreasing, and
    // bounded by the engine-measured play time.
    if (event.t < 0 || event.t < prev || event.t > playTimeMs) {
      return false;
    }
    prev = event.t;
  }

  return true;
}

/**
 * Re-runs the deterministic rule with `serverSeed` + `inputLog` and compares the
 * recomputed score to the claimed score within tolerance, after confirming the
 * input timing is internally consistent (task 5.9, Req 6.2, 15.1, 15.2).
 *
 * Returns `ok: true` with the recomputed score only when the timing is
 * consistent **and** `|recomputed - claimed| <= tolerance`. On a timing failure
 * the result carries `recomputedScore: null` (the log was not trusted enough to
 * replay); on a score mismatch it carries the recomputed value for auditing.
 * Pure: the caller records the `REPLAY_MISMATCH` audit event and rejects.
 */
export function evaluateReplayGate(input: ReplayGateInput): ReplayGateResult {
  const tolerance = input.tolerance ?? DEFAULT_SCORE_TOLERANCE;

  if (!isInputTimingConsistent(input.inputLog, input.playTimeMs)) {
    return { ok: false, recomputedScore: null };
  }

  const recomputedScore = input.rule(input.serverSeed, input.inputLog);

  if (
    !Number.isFinite(input.claimedScore) ||
    Math.abs(recomputedScore - input.claimedScore) > tolerance
  ) {
    return { ok: false, recomputedScore };
  }

  return { ok: true, recomputedScore };
}
