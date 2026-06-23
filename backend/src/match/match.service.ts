import { Injectable, Logger } from '@nestjs/common';
import { Types } from 'mongoose';
import {
  MultiplayerSessionDocument,
  MultiplayerSessionRepository,
} from '../database';
import { PersistenceError } from '../database';
import { ScoreService } from '../score';
import {
  JoinDenialReason,
  RankedEntry,
  evaluateJoin,
  generateJoinRef,
  isReadyToResolve,
  resolveSession,
} from './match.logic';

/** Inputs to create a multiplayer session (design: `create { gameId, maxPlayers }`). */
export interface CreateSessionInput {
  /** Player creating (hosting) the session, resolved from the WS identity. */
  hostPlayerId: string;
  gameId: string;
  maxPlayers: number;
}

/** Result of a successful session creation (Req 7.1). */
export interface CreateSessionResult {
  sessionId: string;
  joinRef: string;
}

/** A participant projected for the `join`/lobby view returned to clients. */
export interface SessionPlayer {
  playerId: string;
  status: string;
}

/** Result of a successful join (design: `join => { sessionId, players[] }`). */
export interface JoinSessionResult {
  sessionId: string;
  players: SessionPlayer[];
}

/**
 * Error thrown when a join request is denied (Req 7.3). Carries the descriptive
 * reason (`NOT_FOUND` / `STARTED` / `FULL`) the gateway relays to the client as
 * the `NOT_JOINABLE` error payload.
 */
export class JoinDeniedError extends Error {
  constructor(readonly reason: JoinDenialReason) {
    super(`Join denied: ${reason}`);
    this.name = 'JoinDeniedError';
  }
}

/** Reasons a `start` transition is rejected. */
export type StartDenialReason = 'NOT_FOUND' | 'NOT_HOST' | 'NOT_IN_LOBBY';

/** Reasons a `submit` is rejected at the session level (before anti-cheat). */
export type SubmitDenialReason =
  | 'NOT_FOUND'
  | 'NOT_IN_PROGRESS'
  | 'NOT_PARTICIPANT';

/**
 * Error thrown when a `start` transition is denied. The gateway relays the
 * descriptive reason to the requesting client.
 */
export class StartDeniedError extends Error {
  constructor(readonly reason: StartDenialReason) {
    super(`Start denied: ${reason}`);
    this.name = 'StartDeniedError';
  }
}

/**
 * Error thrown when a score submission is denied at the session level (Req 7.4),
 * i.e. the session does not exist, is not `IN_PROGRESS`, or the submitter is not
 * a participant. Anti-cheat rejections from the Score Service surface
 * separately as `ScoreValidationError`.
 */
export class SubmitDeniedError extends Error {
  constructor(readonly reason: SubmitDenialReason) {
    super(`Submit denied: ${reason}`);
    this.name = 'SubmitDeniedError';
  }
}

/** Inputs for a multiplayer score submission (design: `submit { sessionId, score, playTimeMs, signature }`). */
export interface SubmitScoreInput {
  sessionId: string;
  playerId: string;
  score: number;
  playTimeMs: number;
  /** Per-session nonce issued for the play session; single-use anti-cheat. */
  sessionNonce: string;
  /** HMAC over (playerId|gameId|score|playTimeMs|nonce). */
  signature: string;
}

/** Outcome of a `submit`: whether resolution occurred and the ranking if so. */
export interface SubmitScoreResult {
  sessionId: string;
  /** True once every participant has reached a terminal state and resolved. */
  resolved: boolean;
  /** The final ranking, present only when `resolved` is true (Req 7.5, 7.6). */
  ranking?: RankedEntry[];
}

/** Outcome of resolving a session (on all-finished or disconnect). */
export interface ResolveResult {
  sessionId: string;
  /** True when this call transitioned the session to RESOLVED. */
  resolved: boolean;
  ranking?: RankedEntry[];
}

/** How many times to retry creation if a generated joinRef collides. */
const JOIN_REF_MAX_ATTEMPTS = 5;

/**
 * Match Service: owns multiplayer session lifecycle state (Req 7). This task
 * (8.1) implements creation and join admission; submission, resolution, and
 * disconnect handling are added under task 8.4. The decision logic lives in
 * pure helpers in `match.logic.ts` so it can be property-tested (tasks 8.2,
 * 8.3); this service handles persistence and id/ref generation.
 */
@Injectable()
export class MatchService {
  private readonly logger = new Logger(MatchService.name);

  constructor(
    private readonly sessions: MultiplayerSessionRepository,
    private readonly scoreService: ScoreService,
  ) {}
  /**
   * Creates a `LOBBY` session with a unique, shareable `joinRef` (Req 7.1). The
   * `sessionId` is the persisted document id; both the id and the `joinRef` are
   * unique per session. On the rare unique-index collision for `joinRef`, a new
   * reference is generated and creation is retried.
   */
  async createSession(
    input: CreateSessionInput,
  ): Promise<CreateSessionResult> {
    const hostPlayerId = new Types.ObjectId(input.hostPlayerId);

    let lastError: unknown;
    for (let attempt = 0; attempt < JOIN_REF_MAX_ATTEMPTS; attempt += 1) {
      const joinRef = generateJoinRef();
      try {
        const created = await this.sessions.create({
          gameId: input.gameId,
          joinRef,
          hostPlayerId,
          maxPlayers: input.maxPlayers,
          state: 'LOBBY',
          participants: [{ playerId: hostPlayerId, status: 'JOINED' }],
        });
        return { sessionId: created.id, joinRef: created.joinRef };
      } catch (err) {
        if (isDuplicateKeyError(err)) {
          // joinRef collided with an existing session; regenerate and retry.
          lastError = err;
          this.logger.warn(
            `joinRef collision on attempt ${attempt + 1}; regenerating`,
          );
          continue;
        }
        throw err;
      }
    }

    throw (
      lastError ??
      new Error('Failed to create session: exhausted joinRef attempts')
    );
  }

  /**
   * Adds a player to the session referenced by `joinRef` (Req 7.2, 7.3). The
   * join is admitted **only** when the session exists, is in `LOBBY`, and is
   * below `maxPlayers`; otherwise a {@link JoinDeniedError} is thrown carrying
   * `NOT_FOUND` / `STARTED` / `FULL`. A player already in the session re-reads
   * the lobby without being added twice (idempotent re-join).
   */
  async joinSession(
    joinRef: string,
    playerId: string,
  ): Promise<JoinSessionResult> {
    const session = await this.sessions.findByJoinRef(joinRef);

    const gate = evaluateJoin({
      found: session !== null,
      state: session?.state,
      participantCount: session?.participants.length,
      maxPlayers: session?.maxPlayers,
    });

    if (!gate.ok) {
      throw new JoinDeniedError(gate.reason);
    }

    // `session` is non-null here: the gate only passes when `found` is true.
    const doc = session as MultiplayerSessionDocument;
    const playerObjectId = new Types.ObjectId(playerId);

    const alreadyJoined = doc.participants.some((p) =>
      p.playerId.equals(playerObjectId),
    );
    if (!alreadyJoined) {
      doc.participants.push({ playerId: playerObjectId, status: 'JOINED' });
      await this.sessions.save(doc);
    }

    return { sessionId: doc.id, players: projectPlayers(doc) };
  }

  /**
   * Transitions a session from `LOBBY` to `IN_PROGRESS` (design: `start
   * { sessionId }`). Only the host may start, and only from `LOBBY`. Throws a
   * {@link StartDeniedError} with `NOT_FOUND` / `NOT_HOST` / `NOT_IN_LOBBY`
   * otherwise.
   */
  async startSession(
    sessionId: string,
    playerId: string,
  ): Promise<{ sessionId: string }> {
    const doc = await this.loadById(sessionId);
    if (doc === null) {
      throw new StartDeniedError('NOT_FOUND');
    }
    if (!doc.hostPlayerId.equals(new Types.ObjectId(playerId))) {
      throw new StartDeniedError('NOT_HOST');
    }
    if (doc.state !== 'LOBBY') {
      throw new StartDeniedError('NOT_IN_LOBBY');
    }

    doc.state = 'IN_PROGRESS';
    await this.sessions.save(doc);
    return { sessionId: doc.id };
  }

  /**
   * Accepts a per-player score submission for an in-progress session (Req 7.4).
   * The score is routed through the Score Service anti-cheat pipeline before it
   * is recorded against the participant; an anti-cheat failure propagates as a
   * `ScoreValidationError` and the participant remains `JOINED` (free to retry).
   *
   * After a successful submission the participant is marked `FINISHED` with
   * their final score. When every participant has then reached a terminal state
   * the session resolves: submitters ranked by score descending, non-submitters
   * marked `INCOMPLETE` and last, state -> `RESOLVED` (Req 7.5, 7.6).
   */
  async submitScore(input: SubmitScoreInput): Promise<SubmitScoreResult> {
    const doc = await this.loadById(input.sessionId);
    if (doc === null) {
      throw new SubmitDeniedError('NOT_FOUND');
    }
    if (doc.state !== 'IN_PROGRESS') {
      throw new SubmitDeniedError('NOT_IN_PROGRESS');
    }

    const playerObjectId = new Types.ObjectId(input.playerId);
    const participant = doc.participants.find((p) =>
      p.playerId.equals(playerObjectId),
    );
    if (participant === undefined) {
      throw new SubmitDeniedError('NOT_PARTICIPANT');
    }

    // Route through the Score Service anti-cheat pipeline (Req 7.4). A rejection
    // throws (ScoreValidationError) and leaves the participant un-finished.
    await this.scoreService.submitScore({
      playerId: input.playerId,
      gameId: doc.gameId,
      score: input.score,
      playTimeMs: input.playTimeMs,
      sessionNonce: input.sessionNonce,
      signature: input.signature,
    });

    participant.status = 'FINISHED';
    participant.finalScore = input.score;
    await this.sessions.save(doc);

    if (isReadyToResolve(doc.participants)) {
      const ranking = await this.applyResolution(doc);
      return { sessionId: doc.id, resolved: true, ranking };
    }

    return { sessionId: doc.id, resolved: false };
  }

  /**
   * Handles a participant disconnecting before submitting (Req 7.7). The player
   * is marked `INCOMPLETE`; if every remaining participant has then reached a
   * terminal state the session is resolved and the ranking returned.
   *
   * A no-op (returns `resolved: false` with no ranking) when the session is
   * missing, already `RESOLVED`, or the player is not a participant.
   */
  async handleDisconnect(
    sessionId: string,
    playerId: string,
  ): Promise<ResolveResult> {
    const doc = await this.loadById(sessionId);
    if (doc === null || doc.state === 'RESOLVED') {
      return { sessionId, resolved: false };
    }

    const playerObjectId = new Types.ObjectId(playerId);
    const participant = doc.participants.find((p) =>
      p.playerId.equals(playerObjectId),
    );
    if (participant === undefined) {
      return { sessionId: doc.id, resolved: false };
    }

    // A participant who already submitted keeps their FINISHED result; only an
    // un-finished participant is marked INCOMPLETE on disconnect.
    if (participant.status === 'JOINED') {
      participant.status = 'INCOMPLETE';
    }
    await this.sessions.save(doc);

    // Resolve once nobody is left pending. A session only resolves from
    // IN_PROGRESS; a LOBBY that never started is simply abandoned.
    if (doc.state === 'IN_PROGRESS' && isReadyToResolve(doc.participants)) {
      const ranking = await this.applyResolution(doc);
      return { sessionId: doc.id, resolved: true, ranking };
    }

    return { sessionId: doc.id, resolved: false };
  }

  /**
   * Applies the pure resolution outcome to a session document and persists it:
   * writes each participant's terminal status, the computed ranking, sets state
   * to `RESOLVED`, and stamps `resolvedAt`. Returns the ranking for broadcast.
   */
  private async applyResolution(
    doc: MultiplayerSessionDocument,
  ): Promise<RankedEntry[]> {
    const outcome = resolveSession(
      doc.participants.map((p) => ({
        playerId: p.playerId.toString(),
        status: p.status,
        finalScore: p.finalScore ?? null,
      })),
    );

    const statusById = new Map(
      outcome.statuses.map((s) => [s.playerId, s.status]),
    );
    for (const p of doc.participants) {
      const status = statusById.get(p.playerId.toString());
      if (status !== undefined) {
        p.status = status;
      }
    }

    doc.ranking = outcome.ranking.map((r) => ({
      playerId: new Types.ObjectId(r.playerId),
      rank: r.rank,
      score: r.score,
    }));
    doc.state = 'RESOLVED';
    doc.resolvedAt = new Date();
    await this.sessions.save(doc);

    return outcome.ranking;
  }

  /** Loads a session by id, tolerating malformed ids (returns null). */
  private async loadById(
    sessionId: string,
  ): Promise<MultiplayerSessionDocument | null> {
    if (!Types.ObjectId.isValid(sessionId)) {
      return null;
    }
    return this.sessions.findById(sessionId);
  }

  /** Resolves a session by its `joinRef`, or null when absent. */
  async findByJoinRef(
    joinRef: string,
  ): Promise<MultiplayerSessionDocument | null> {
    return this.sessions.findByJoinRef(joinRef);
  }
}

/** Projects the participant list into the client-facing lobby view. */
function projectPlayers(doc: MultiplayerSessionDocument): SessionPlayer[] {
  return doc.participants.map((p) => ({
    playerId: p.playerId.toString(),
    status: p.status,
  }));
}

/** Detects a MongoDB duplicate-key error (code 11000) on the unique joinRef. */
function isDuplicateKeyError(err: unknown): boolean {
  const cause = err instanceof PersistenceError ? err.cause : err;
  return (
    typeof cause === 'object' &&
    cause !== null &&
    (cause as { code?: number }).code === 11000
  );
}
