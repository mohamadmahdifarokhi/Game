import type {
  ScoreSubmission,
  ScoreSubmissionResult,
  StartSessionRequest,
  StartSessionResponse,
  InputLog,
} from '@tmg/shared-types';
import type { ScoreRejectionReason } from '../score.logic';

/**
 * Request body for `POST /scores` (design: Score Service contract). Mirrors the
 * shared {@link ScoreSubmission} contract:
 *
 *   {
 *     gameId, score, playTimeMs,
 *     sessionNonce,  // issued per play session, single-use
 *     signature,     // HMAC over (playerId|gameId|score|playTimeMs|nonce)
 *     serverSessionId // signed server-authoritative session id (task 5.7)
 *   }
 */
export class SubmitScoreDto implements ScoreSubmission {
  gameId!: string;
  score!: number;
  playTimeMs!: number;
  sessionNonce!: string;
  signature!: string;
  serverSessionId!: string;
  /**
   * Compact, ordered log of timestamped input events (task 5.9). Required for
   * `replay`-mode games so the server can recompute the authoritative score;
   * omitted for `heuristic`-mode games.
   */
  inputLog?: InputLog;
}

/** Request body for `POST /scores/session/start` (task 5.7). */
export class StartSessionDto implements StartSessionRequest {
  gameId!: string;
}

/** 201 success body for an issued server session (task 5.7). */
export type StartSessionResponseDto = StartSessionResponse;

/** 201 success body for an accepted score (design: Score Service contract). */
export type SubmitScoreResponse = ScoreSubmissionResult;

/**
 * 400 validation-error body returned when the gate rejects a submission for a
 * range, play-time, or signature failure (design: Score Service contract).
 */
export interface ScoreValidationErrorBody {
  error: 'VALIDATION_ERROR';
  reason: ScoreRejectionReason;
}
