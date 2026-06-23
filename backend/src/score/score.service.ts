import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import type { ScoreSubmissionResult } from '@tmg/shared-types';
import type { InputLog } from '@tmg/shared-types';
import { getGameRule } from '@tmg/shared-types';
import {
  GameDocument,
  GameRepository,
  PlayerRepository,
  RejectedScoreRepository,
  FlaggedScoreRepository,
  ScoreRepository,
} from '../database';
import type { RejectionReason } from '../database';
import type { FlaggedScoreReason } from '../database';
import { ConfigService } from '../config';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import { NONCE_STORE } from './nonce-store.interface';
import type { NonceStoreContract } from './nonce-store.interface';
import {
  ScoreRejectionReason,
  applyPersonalBest,
  evaluateScoreGate,
  verifyScoreSignature,
} from './score.logic';
import { SessionStore } from './session.store';
import { evaluateReplayGate } from './replay.logic';
import { QuarantineService } from './quarantine.service';
import {
  AnomalyResult,
  evaluateAnomaly,
} from './anomaly.logic';
import {
  SessionRejectionReason,
  ServerGameSession,
  evaluateSessionGate,
  generateServerSeed,
  generateSessionSid,
  parseSessionId,
  signSessionId,
  verifySessionSignature,
} from './score.session';

/** Default lifetime of an open server-authoritative game session (task 5.7). */
export const SERVER_SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutes

/** Validated, authenticated inputs for a score submission. */
export interface ScoreSubmissionContext {
  /** Player id resolved from the validated session token (Req 6.2). */
  playerId: string;
  gameId: string;
  score: number;
  playTimeMs: number;
  /** Per-session nonce; single-use to block replay. */
  sessionNonce: string;
  /** HMAC over (playerId|gameId|score|playTimeMs|nonce). */
  signature: string;
  /**
   * Signed server-authoritative session id bound to `(playerId, gameId)`
   * (task 5.7). Required for solo submissions via `POST /scores`; the
   * multiplayer and chat-session flows manage their own session models and
   * omit it.
   */
  serverSessionId?: string;
  /**
   * Compact, ordered log of timestamped input events for the play session
   * (task 5.9). Required for `replay`-mode games: the server re-runs the shared
   * deterministic rule with the session `serverSeed` + this log to recompute the
   * authoritative score. Omitted for `heuristic`-mode games.
   */
  inputLog?: InputLog;
}

/** Result of issuing a server-authoritative game session (task 5.7). */
export interface StartSessionResult {
  /** Signed, single-use session id the client must echo on submission. */
  sessionId: string;
  /** Server-generated seed; all in-game randomness derives from it. */
  serverSeed: string;
  /** Issue time (epoch ms). */
  issuedAt: number;
  /** Expiry time (epoch ms). */
  expiresAt: number;
}

/**
 * Error thrown when the server-session gate rejects a submission for a missing,
 * expired, consumed, or mismatched `serverSessionId` (task 5.7). Surfaces as a
 * 401 so the client re-issues a session, mirroring `INVALID_SESSION`.
 */
export class ScoreSessionError extends UnauthorizedException {
  constructor(readonly reason: SessionRejectionReason) {
    super({ error: reason });
  }
}

/**
 * Error thrown when the validation gate rejects a submission for a range,
 * play-time, or signature failure (design: `400 VALIDATION_ERROR`). The
 * controller maps this to the `{ error: 'VALIDATION_ERROR', reason }` body.
 */
export class ScoreValidationError extends BadRequestException {
  constructor(readonly reason: ScoreRejectionReason) {
    super({ error: 'VALIDATION_ERROR', reason });
  }
}

/**
 * Error thrown when the replay-validation gate rejects a submission for a
 * deterministic (`replay`-mode) game: the recomputed score did not match the
 * claimed score within tolerance, or the input log timing was inconsistent
 * (task 5.9, Req 6.2, 15.1, 15.2). Surfaces as a `400 VALIDATION_ERROR` with
 * reason `REPLAY_MISMATCH`, mirroring the other validation failures.
 */
export class ScoreReplayError extends BadRequestException {
  constructor() {
    super({ error: 'VALIDATION_ERROR', reason: 'REPLAY_MISMATCH' });
  }
}

/**
 * Error thrown when the heuristic anomaly detector trips a HARD limit
 * (task 5.11, Req 15.1–15.4) — currently the per-player submission rate limit.
 * Soft signals do NOT throw: they flag-and-accept. Surfaces as a
 * `400 VALIDATION_ERROR` with reason `RATE_LIMIT_EXCEEDED`, mirroring the other
 * validation failures, and records a `rejected_scores` audit event.
 */
export class ScoreRateLimitError extends BadRequestException {
  constructor() {
    super({ error: 'VALIDATION_ERROR', reason: 'RATE_LIMIT_EXCEEDED' });
  }
}

/**
 * How many of a player's most recent submissions to load when counting
 * submissions inside the heuristic rate-limit window (task 5.11). A generous
 * cap that comfortably exceeds any plausible per-window allowance.
 */
export const ANOMALY_RECENT_SUBMISSION_LIMIT = 50;

/** Reasons that are part of the `rejected_scores` audit enum (Req 15.2, 15.4). */
const AUDITED_REASONS: ReadonlySet<
  ScoreRejectionReason | 'REPLAY_MISMATCH' | 'RATE_LIMIT_EXCEEDED'
> = new Set<ScoreRejectionReason | 'REPLAY_MISMATCH' | 'RATE_LIMIT_EXCEEDED'>([
  'BAD_SIGNATURE',
  'SCORE_OUT_OF_RANGE',
  'PLAYTIME_TOO_SHORT',
  'REPLAY_MISMATCH',
  'RATE_LIMIT_EXCEEDED',
]);

/**
 * Server-session rejection reasons that are recorded as `rejected_scores`
 * events (task 5.7). All three session reasons are audited.
 */
const AUDITED_SESSION_REASONS: ReadonlySet<SessionRejectionReason> =
  new Set<SessionRejectionReason>([
    'INVALID_SESSION',
    'SESSION_CONSUMED',
    'SESSION_MISMATCH',
  ]);

/**
 * Score Service: runs the anti-cheat validation pipeline for `POST /scores`
 * (Req 6.1–6.3, 15.1–15.4) before any score is persisted.
 *
 * Validation pipeline (ordered; first failure rejects):
 *   1. Valid session — enforced upstream by the JWT guard; the resolved
 *      `playerId` is passed in (Req 6.2, 1.7).
 *   2. Known, enabled game id (Req 6.2, 6.3).
 *   3. Signature matches the per-session nonce; nonce single-use to block
 *      replay (anti-cheat signed submission).
 *   4. `scoreRange.min <= score <= scoreRange.max` (Req 15.1, 15.2).
 *   5. `playTimeMs > game.minPlayTimeMs` (Req 15.3, 15.4).
 *
 * Range/play-time/signature failures record a `rejected_scores` event and
 * surface the matching reason. Score persistence and personal-best tracking
 * live in {@link persistAcceptedScore}, fleshed out by task 5.3.
 */
@Injectable()
export class ScoreService {
  private readonly logger = new Logger(ScoreService.name);

  constructor(
    private readonly games: GameRepository,
    private readonly scores: ScoreRepository,
    private readonly rejectedScores: RejectedScoreRepository,
    private readonly flaggedScores: FlaggedScoreRepository,
    private readonly players: PlayerRepository,
    @Inject(NONCE_STORE) private readonly nonces: NonceStoreContract,
    private readonly config: ConfigService,
    private readonly leaderboard: LeaderboardService,
    private readonly sessions: SessionStore,
    private readonly quarantine: QuarantineService,
  ) {}

  /**
   * Issues a server-authoritative game session for `(playerId, gameId)`
   * (task 5.7, Req 6.2, 15.1). Generates a server seed (fed to the client so
   * all in-game randomness derives from it deterministically), stamps an
   * issued-at timestamp, persists the open session under a short TTL, and
   * returns a signed, single-use `sessionId` the client must echo on its score
   * submission.
   */
  startSession(playerId: string, gameId: string): StartSessionResult {
    if (!playerId) {
      throw new UnauthorizedException({ error: 'INVALID_SESSION' });
    }

    const issuedAt = Date.now();
    const expiresAt = issuedAt + SERVER_SESSION_TTL_MS;
    const sid = generateSessionSid();
    const serverSeed = generateServerSeed();
    const sessionId = signSessionId(
      { sid, playerId, gameId, issuedAt },
      this.config.jwtSecret,
    );

    const session: ServerGameSession = {
      sessionId,
      playerId,
      gameId,
      serverSeed,
      issuedAt,
      expiresAt,
    };
    this.sessions.put(sid, session);

    return { sessionId, serverSeed, issuedAt, expiresAt };
  }

  /**
   * Validates and (on success) records a score submission. Throws
   * {@link ScoreValidationError} on range/play-time/signature failure and on an
   * unknown game id; the matching `rejected_scores` audit event is written for
   * the audited reasons before throwing.
   */
  async submitScore(
    submission: ScoreSubmissionContext,
  ): Promise<ScoreSubmissionResult> {
    if (!submission.playerId) {
      // Session validation is the guard's job; defend against misuse anyway.
      throw new UnauthorizedException({ error: 'INVALID_SESSION' });
    }

    // Server-authoritative session gate (task 5.7). Solo submissions must
    // reference a valid, unexpired, unused session bound to the same player and
    // game; the multiplayer/chat flows manage their own session models and omit
    // `serverSessionId`. Runs before the anti-cheat gate so a missing/expired/
    // consumed/mismatched session is rejected (and audited) first.
    let consumedSid: string | null = null;
    if (submission.serverSessionId !== undefined) {
      consumedSid = await this.enforceServerSession(submission);
    }

    const game = await this.games.findById(submission.gameId);
    const gameKnown = game !== null && game.enabled;

    const signatureValid = gameKnown
      ? verifyScoreSignature(
          {
            playerId: submission.playerId,
            gameId: submission.gameId,
            score: submission.score,
            playTimeMs: submission.playTimeMs,
            nonce: submission.sessionNonce,
          },
          submission.signature,
          this.config.jwtSecret,
        )
      : false;

    const nonceAlreadyUsed =
      gameKnown && signatureValid
        ? await this.nonces.isConsumed(
            submission.playerId,
            submission.sessionNonce,
          )
        : false;

    const gate = evaluateScoreGate({
      gameKnown,
      scoreRange: game?.scoreRange
        ? { min: game.scoreRange.min, max: game.scoreRange.max }
        : undefined,
      minPlayTimeMs: game?.minPlayTimeMs,
      score: submission.score,
      playTimeMs: submission.playTimeMs,
      signatureValid,
      nonceAlreadyUsed,
    });

    if (!gate.ok) {
      if (gate.record) {
        await this.recordRejection(submission, gate.reason);
      }
      throw new ScoreValidationError(gate.reason);
    }

    // Replay-validation gate for deterministic games (task 5.9). For a
    // `replay`-mode game the server does not trust the claimed score: it
    // re-runs the shared deterministic rule with the session `serverSeed` + the
    // submitted `inputLog` and accepts only when the input timing is internally
    // consistent AND the recomputed score matches the claim within tolerance.
    // Requires a resolved server session (the seed source); `heuristic`-mode
    // games skip this path entirely.
    if (game!.validationMode === 'replay') {
      await this.enforceReplay(submission, consumedSid);
    }

    // Heuristic anomaly detection (task 5.11, Req 15.1–15.4). Runs for every
    // submission regardless of validationMode — especially valuable for
    // `heuristic`-mode games that have no replay recomputation to fall back on.
    // Hard limits (rate limit) reject and audit; borderline submissions are
    // FLAGGED (recorded but still accepted) so legitimate play is never silently
    // discarded by a single noisy signal.
    const anomaly = await this.evaluateSubmissionAnomaly(submission);
    if (anomaly.decision === 'reject') {
      await this.recordRejection(submission, 'RATE_LIMIT_EXCEEDED');
      throw new ScoreRateLimitError();
    }

    // Consume the nonce so an identical replay is rejected (single-use).
    await this.nonces.consume(submission.playerId, submission.sessionNonce);

    // Consume the server-authoritative session so it cannot be reused (task 5.7).
    if (consumedSid !== null) {
      this.sessions.consume(consumedSid);
    }

    if (anomaly.decision === 'flag') {
      await this.recordFlag(submission, anomaly);
    }

    return this.persistAcceptedScore(submission);
  }

  /**
   * Enforces the replay-validation gate for a deterministic (`replay`-mode)
   * game (task 5.9, Req 6.2, 15.1, 15.2). Resolves the deterministic rule and
   * the session `serverSeed`, re-runs the rule with the submitted `inputLog`,
   * and accepts only when the input timing is internally consistent AND the
   * recomputed score matches the claimed score within tolerance. On any failure
   * — missing rule/session/log, inconsistent timing, or score mismatch — records
   * a `rejected_scores` event with reason `REPLAY_MISMATCH` and throws
   * {@link ScoreReplayError}.
   *
   * @param consumedSid the resolved server-session sid (the seed source); a
   *   `replay`-mode submission must carry a valid server session.
   */
  private async enforceReplay(
    submission: ScoreSubmissionContext,
    consumedSid: string | null,
  ): Promise<void> {
    const rule = getGameRule(submission.gameId);
    const session = consumedSid !== null ? this.sessions.get(consumedSid) : null;

    // A replay-mode game requires a registered rule, a resolved server session
    // (the seed source), and a submitted input log. Any missing piece means the
    // claim cannot be reproduced and is rejected.
    if (!rule || session === null || submission.inputLog === undefined) {
      await this.recordRejection(submission, 'REPLAY_MISMATCH');
      throw new ScoreReplayError();
    }

    const result = evaluateReplayGate({
      rule,
      serverSeed: session.serverSeed,
      inputLog: submission.inputLog,
      claimedScore: submission.score,
      playTimeMs: submission.playTimeMs,
    });

    if (!result.ok) {
      await this.recordRejection(submission, 'REPLAY_MISMATCH');
      throw new ScoreReplayError();
    }
  }

  /**
   * Runs the pure heuristic anomaly detector for a submission (task 5.11,
   * Req 15.1–15.4). Resolves the player's recent submission timestamps (for the
   * rolling-window rate limit) and personal best (for the score-jump check),
   * then delegates the decision to {@link evaluateAnomaly}. Returns the result
   * so the caller can reject (hard limit) or flag-and-accept (soft signal).
   */
  private async evaluateSubmissionAnomaly(
    submission: ScoreSubmissionContext,
  ): Promise<AnomalyResult> {
    const [recentSubmissionTimestamps, priorBest] = await Promise.all([
      this.scores.findRecentSubmissionTimestamps(
        submission.playerId,
        ANOMALY_RECENT_SUBMISSION_LIMIT,
      ),
      this.scores.findPersonalBest(submission.playerId, submission.gameId),
    ]);

    return evaluateAnomaly({
      score: submission.score,
      playTimeMs: submission.playTimeMs,
      personalBest: priorBest?.score ?? null,
      recentSubmissionTimestamps,
      now: Date.now(),
      inputLog: submission.inputLog,
    });
  }

  /**
   * Records a `flagged_scores` audit event for a borderline submission that the
   * heuristic detector flagged (task 5.11). The score is still accepted and
   * persisted; this only captures the computed `anomalyScore` and the triggered
   * `reasons` for review. An audit-write failure is logged but must not fail the
   * accepted submission.
   */
  private async recordFlag(
    submission: ScoreSubmissionContext,
    anomaly: AnomalyResult,
  ): Promise<void> {
    try {
      await this.flaggedScores.create({
        playerId: new Types.ObjectId(submission.playerId),
        gameId: submission.gameId,
        submittedScore: submission.score,
        playTimeMs: submission.playTimeMs,
        anomalyScore: anomaly.anomalyScore,
        // RATE_LIMIT_EXCEEDED is a hard reject, never a flag, so the remaining
        // soft reasons match the `flagged_scores` enum.
        reasons: anomaly.reasons as FlaggedScoreReason[],
      });
    } catch (err) {
      this.logger.warn(
        `Failed to record flagged score for player ${submission.playerId} game ${submission.gameId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  /**
   * Persists an accepted score and updates the player's personal best for the
   * game (task 5.3).
   *
   * The score document is persisted with the player id, game id, score value,
   * play time, and a creation timestamp (the `scores` schema sets `createdAt`
   * automatically) (Req 14.2). The personal best is the running maximum of a
   * player's accepted scores: it advances only when the new score **strictly**
   * exceeds the prior best (Req 6.4), so resubmitting an equal or lower score
   * leaves the best unchanged. The returned {@link ScoreSubmissionResult}
   * reflects those strict-exceed semantics via `personalBest`/`isNewBest`.
   */
  private async persistAcceptedScore(
    submission: ScoreSubmissionContext,
  ): Promise<ScoreSubmissionResult> {
    const playerId = new Types.ObjectId(submission.playerId);

    const priorBest = await this.scores.findPersonalBest(
      submission.playerId,
      submission.gameId,
    );

    const created = await this.scores.create({
      playerId,
      gameId: submission.gameId,
      score: submission.score,
      playTimeMs: submission.playTimeMs,
    });

    const { personalBest, isNewBest } = applyPersonalBest(
      priorBest?.score ?? null,
      submission.score,
    );

    // Fold a new personal best into the leaderboard aggregates so the player's
    // standing updates across the daily/weekly/all-time windows (Req 9.3). Only
    // a strictly-higher score advances the board; equal/lower scores leave it
    // unchanged, matching the personal-best semantics above.
    if (isNewBest) {
      await this.updateLeaderboard(submission, created.createdAt ?? new Date());
    }

    return { recorded: true, personalBest, isNewBest };
  }

  /**
   * Resolves the player's Telegram id (denormalized onto leaderboard entries
   * for friend filtering, Req 10) and folds the new personal best into the
   * `leaderboard_entries` aggregates (Req 9.3) — UNLESS the statistical
   * shadow-ban quarantine routes the score into the quarantined partition
   * (task 5.13, Req 9.1, 9.3, 15.2). A score beyond the configured high
   * per-game percentile is persisted to the quarantine partition (invisible to
   * the public board, still visible to its own submitter) and is NOT folded
   * into the public board; an admin later confirms or clears it. A failure here
   * is logged but does not fail the already-persisted score submission.
   */
  private async updateLeaderboard(
    submission: ScoreSubmissionContext,
    achievedAt: Date,
  ): Promise<void> {
    try {
      const player = await this.players.findById(submission.playerId);
      if (player === null) {
        return;
      }

      // Statistical shadow-ban quarantine (task 5.13): a new personal best
      // beyond the rolling per-game high percentile is routed to the
      // quarantined partition instead of the public board.
      const routing = await this.quarantine.routeNewBest({
        playerId: submission.playerId,
        telegramId: player.telegramId,
        gameId: submission.gameId,
        score: submission.score,
        playTimeMs: submission.playTimeMs,
        achievedAt,
      });
      if (routing.status === 'quarantined') {
        return;
      }

      await this.leaderboard.updateEntry({
        gameId: submission.gameId,
        playerId: submission.playerId,
        telegramId: player.telegramId,
        score: submission.score,
        achievedAt,
      });
    } catch (err) {
      this.logger.warn(
        `Failed to update leaderboard for player ${submission.playerId} game ${submission.gameId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  /**
   * Returns the player's current personal best score for a game — the running
   * maximum of their accepted scores — or `null` when they have no recorded
   * score for it (Req 6.5). Used by the catalog/preview read path (Req 2.4).
   */
  async getPersonalBest(
    playerId: string,
    gameId: string,
  ): Promise<number | null> {
    const best = await this.scores.findPersonalBest(playerId, gameId);
    return best?.score ?? null;
  }

  /**
   * Validates the submission's server-authoritative session (task 5.7) and
   * returns the `sid` to consume on acceptance. Resolves the stored session,
   * verifies its signature against the persisted binding, and runs the ordered
   * session gate. On rejection, records a `rejected_scores` audit event and
   * throws {@link ScoreSessionError} with the matching reason
   * (`INVALID_SESSION` / `SESSION_CONSUMED` / `SESSION_MISMATCH`).
   */
  private async enforceServerSession(
    submission: ScoreSubmissionContext,
  ): Promise<string> {
    const sessionId = submission.serverSessionId ?? '';
    const parsed = parseSessionId(sessionId);
    const session = parsed ? this.sessions.get(parsed.sid) : null;

    // Verify the signature against the persisted binding (player/game/issuedAt)
    // so a tampered token fails as INVALID_SESSION rather than influencing the
    // mismatch check. Unknown/expired sessions have no binding to verify.
    const signatureValid =
      session !== null
        ? verifySessionSignature(
            sessionId,
            session.playerId,
            session.gameId,
            this.config.jwtSecret,
          )
        : false;

    const consumed = parsed ? this.sessions.isConsumed(parsed.sid) : false;

    const gate = evaluateSessionGate({
      session,
      signatureValid,
      consumed,
      playerId: submission.playerId,
      gameId: submission.gameId,
      now: Date.now(),
    });

    if (!gate.ok) {
      await this.recordSessionRejection(submission, gate.reason);
      throw new ScoreSessionError(gate.reason);
    }

    // parsed is non-null here because the gate only accepts a resolved session.
    return parsed!.sid;
  }

  /** Writes a `rejected_scores` audit event for a server-session rejection. */
  private async recordSessionRejection(
    submission: ScoreSubmissionContext,
    reason: SessionRejectionReason,
  ): Promise<void> {
    if (!AUDITED_SESSION_REASONS.has(reason)) {
      return;
    }
    try {
      await this.rejectedScores.create({
        playerId: new Types.ObjectId(submission.playerId),
        gameId: submission.gameId,
        submittedScore: submission.score,
        reason: reason as RejectionReason,
      });
    } catch (err) {
      this.logger.warn(
        `Failed to record rejected score (${reason}) for player ${submission.playerId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  /** Writes a `rejected_scores` audit event for an audited rejection reason. */
  private async recordRejection(
    submission: ScoreSubmissionContext,
    reason: ScoreRejectionReason | 'REPLAY_MISMATCH' | 'RATE_LIMIT_EXCEEDED',
  ): Promise<void> {
    if (!AUDITED_REASONS.has(reason)) {
      return;
    }
    try {
      await this.rejectedScores.create({
        playerId: new Types.ObjectId(submission.playerId),
        gameId: submission.gameId,
        submittedScore: submission.score,
        reason: reason as RejectionReason,
      });
    } catch (err) {
      // An audit-write failure must not mask the original rejection reason.
      this.logger.warn(
        `Failed to record rejected score (${reason}) for player ${submission.playerId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  /** Exposes the configured game lookup for callers (e.g. multiplayer reuse). */
  async findGame(gameId: string): Promise<GameDocument | null> {
    return this.games.findById(gameId);
  }
}
