import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Types } from 'mongoose';
import type { Server, Socket } from 'socket.io';
import { ScoreValidationError } from '../score';
import {
  JoinDeniedError,
  MatchService,
  StartDeniedError,
  SubmitDeniedError,
} from './match.service';
import type { RankedEntry } from './match.logic';

/** Payload of the `create` event (design: `create { gameId, maxPlayers }`). */
export interface CreateSessionPayload {
  gameId: string;
  maxPlayers: number;
}

/** Payload of the `join` event (design: `join { joinRef }`). */
export interface JoinSessionPayload {
  joinRef: string;
}

/** Payload of the `start` event (design: `start { sessionId }`). */
export interface StartSessionPayload {
  sessionId: string;
}

/**
 * Payload of the `submit` event (design: `submit { sessionId, score,
 * playTimeMs, signature }`). The per-session `sessionNonce` is included so the
 * Score Service anti-cheat pipeline can enforce single-use signed submissions.
 */
export interface SubmitScorePayload {
  sessionId: string;
  score: number;
  playTimeMs: number;
  sessionNonce: string;
  signature: string;
}

/** Uniform acknowledgement envelope returned to the emitting client. */
export type MatchAck<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; reason?: string };

/** Default lobby capacity when a client omits/!provides an invalid maxPlayers. */
const DEFAULT_MAX_PLAYERS = 2;
/** Hard upper bound on per-session players for the real-time multiplayer mode. */
const MAX_ALLOWED_PLAYERS = 16;

/**
 * WebSocket gateway for the Match bounded context on the `/match` namespace
 * (design: Match Service contract, Req 7).
 *
 * This task (8.1) implements the `create` and `join` handlers. The `start`,
 * `submit`, resolution broadcast, and disconnect handling are added under task
 * 8.4; the gateway is structured (Socket.IO rooms keyed by `sessionId`, ack
 * envelopes) so those handlers slot in without reshaping this code.
 *
 * NOTE: WS identity/authentication (the `AuthModule` WS guard referenced in the
 * design module map) is wired separately; until then the player id is read from
 * the connection handshake auth payload, falling back to the socket id so the
 * create/join flow is exercisable. The decision logic itself is identity-
 * agnostic and lives in `match.logic.ts`.
 */
@WebSocketGateway({ namespace: '/match' })
export class MatchGateway implements OnGatewayDisconnect {
  private readonly logger = new Logger(MatchGateway.name);

  @WebSocketServer()
  private readonly server!: Server;

  /**
   * Tracks which sessions each socket has joined so a disconnect can mark the
   * player INCOMPLETE in those sessions and trigger resolution (Req 7.7).
   */
  private readonly socketSessions = new Map<string, Set<string>>();

  constructor(private readonly matchService: MatchService) {}

  /**
   * Handles `create`: generates a unique `sessionId` + `joinRef`, persists a
   * `LOBBY` session hosted by the connecting player, joins the host's socket to
   * the session room, and acknowledges with `{ sessionId, joinRef }` (Req 7.1).
   */
  @SubscribeMessage('create')
  async handleCreate(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: CreateSessionPayload,
  ): Promise<MatchAck<{ sessionId: string; joinRef: string }>> {
    const gameId = payload?.gameId;
    if (typeof gameId !== 'string' || gameId.length === 0) {
      return { ok: false, error: 'INVALID_PAYLOAD' };
    }

    const maxPlayers = normalizeMaxPlayers(payload?.maxPlayers);
    const hostPlayerId = resolvePlayerId(client);

    try {
      const result = await this.matchService.createSession({
        hostPlayerId,
        gameId,
        maxPlayers,
      });
      await client.join(roomFor(result.sessionId));
      this.trackSession(client, result.sessionId);
      return { ok: true, data: result };
    } catch (err) {
      this.logger.error(
        `create failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return { ok: false, error: 'CREATE_FAILED' };
    }
  }

  /**
   * Handles `join`: admits the player only when the session is in `LOBBY` and
   * below `maxPlayers`, joining the socket to the session room and acking with
   * `{ sessionId, players[] }`; otherwise acks `NOT_JOINABLE` with the
   * descriptive reason `STARTED` / `FULL` / `NOT_FOUND` (Req 7.2, 7.3).
   */
  @SubscribeMessage('join')
  async handleJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: JoinSessionPayload,
  ): Promise<
    MatchAck<{ sessionId: string; players: { playerId: string; status: string }[] }>
  > {
    const joinRef = payload?.joinRef;
    if (typeof joinRef !== 'string' || joinRef.length === 0) {
      return { ok: false, error: 'INVALID_PAYLOAD' };
    }

    const playerId = resolvePlayerId(client);

    try {
      const result = await this.matchService.joinSession(joinRef, playerId);
      await client.join(roomFor(result.sessionId));
      this.trackSession(client, result.sessionId);
      return { ok: true, data: result };
    } catch (err) {
      if (err instanceof JoinDeniedError) {
        return { ok: false, error: 'NOT_JOINABLE', reason: err.reason };
      }
      this.logger.error(
        `join failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return { ok: false, error: 'JOIN_FAILED' };
    }
  }

  /**
   * Handles `start`: transitions the session from `LOBBY` to `IN_PROGRESS`
   * (host only) and broadcasts `started` to everyone in the session room
   * (design: `start { sessionId } => broadcast 'started'`).
   */
  @SubscribeMessage('start')
  async handleStart(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: StartSessionPayload,
  ): Promise<MatchAck<{ sessionId: string }>> {
    const sessionId = payload?.sessionId;
    if (typeof sessionId !== 'string' || sessionId.length === 0) {
      return { ok: false, error: 'INVALID_PAYLOAD' };
    }

    const playerId = resolvePlayerId(client);

    try {
      const result = await this.matchService.startSession(sessionId, playerId);
      this.server.to(roomFor(result.sessionId)).emit('started', {
        sessionId: result.sessionId,
      });
      return { ok: true, data: result };
    } catch (err) {
      if (err instanceof StartDeniedError) {
        return { ok: false, error: 'NOT_STARTABLE', reason: err.reason };
      }
      this.logger.error(
        `start failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return { ok: false, error: 'START_FAILED' };
    }
  }

  /**
   * Handles `submit`: routes a per-player score through the Score Service
   * anti-cheat pipeline (Req 7.4), marks the participant finished, and on the
   * last submission resolves the session and broadcasts the ranking. A
   * `player_finished` notice is broadcast on each accepted submission; the
   * final `ranking` is broadcast to all participants when the session resolves
   * (Req 7.5, 7.6).
   */
  @SubscribeMessage('submit')
  async handleSubmit(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: SubmitScorePayload,
  ): Promise<MatchAck<{ sessionId: string; resolved: boolean }>> {
    if (
      typeof payload?.sessionId !== 'string' ||
      payload.sessionId.length === 0 ||
      typeof payload.score !== 'number' ||
      typeof payload.playTimeMs !== 'number' ||
      typeof payload.sessionNonce !== 'string' ||
      typeof payload.signature !== 'string'
    ) {
      return { ok: false, error: 'INVALID_PAYLOAD' };
    }

    const playerId = resolvePlayerId(client);

    try {
      const result = await this.matchService.submitScore({
        sessionId: payload.sessionId,
        playerId,
        score: payload.score,
        playTimeMs: payload.playTimeMs,
        sessionNonce: payload.sessionNonce,
        signature: payload.signature,
      });

      // Notify participants this player has finished (design: 'player_finished').
      this.server
        .to(roomFor(result.sessionId))
        .emit('player_finished', { playerId });

      if (result.resolved && result.ranking) {
        this.broadcastRanking(result.sessionId, result.ranking);
      }

      return {
        ok: true,
        data: { sessionId: result.sessionId, resolved: result.resolved },
      };
    } catch (err) {
      if (err instanceof ScoreValidationError) {
        // Anti-cheat rejection from the Score Service pipeline (Req 7.4).
        return { ok: false, error: 'SCORE_REJECTED', reason: err.reason };
      }
      if (err instanceof SubmitDeniedError) {
        return { ok: false, error: 'SUBMIT_DENIED', reason: err.reason };
      }
      this.logger.error(
        `submit failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return { ok: false, error: 'SUBMIT_FAILED' };
    }
  }

  /**
   * Handles a socket disconnect (Req 7.7): for each session the socket had
   * joined, marks the player INCOMPLETE and resolves the session if everyone
   * has reached a terminal state, broadcasting the ranking when it does.
   */
  async handleDisconnect(client: Socket): Promise<void> {
    const sessionIds = this.socketSessions.get(client.id);
    this.socketSessions.delete(client.id);
    if (sessionIds === undefined) {
      return;
    }

    const playerId = resolvePlayerId(client);
    for (const sessionId of sessionIds) {
      try {
        const result = await this.matchService.handleDisconnect(
          sessionId,
          playerId,
        );
        if (result.resolved && result.ranking) {
          this.broadcastRanking(result.sessionId, result.ranking);
        }
      } catch (err) {
        this.logger.error(
          `disconnect handling failed for session ${sessionId}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }
  }

  /** Broadcasts the resolved ranking to every participant in the room (Req 7.6). */
  private broadcastRanking(sessionId: string, ranking: RankedEntry[]): void {
    this.server.to(roomFor(sessionId)).emit('ranking', { ranking });
  }

  /** Records that a socket is participating in a session (for disconnect). */
  private trackSession(client: Socket, sessionId: string): void {
    let set = this.socketSessions.get(client.id);
    if (set === undefined) {
      set = new Set<string>();
      this.socketSessions.set(client.id, set);
    }
    set.add(sessionId);
  }
}

/** Socket.IO room name for a session; used for lifecycle broadcasts (task 8.4). */
export function roomFor(sessionId: string): string {
  return `session:${sessionId}`;
}

/** Clamps a requested capacity to `[2, MAX_ALLOWED_PLAYERS]`, defaulting safely. */
function normalizeMaxPlayers(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 2) {
    return DEFAULT_MAX_PLAYERS;
  }
  return Math.min(value, MAX_ALLOWED_PLAYERS);
}

/**
 * Resolves the acting player's id from the socket handshake auth payload,
 * falling back to a per-connection synthetic ObjectId. Replaced by the WS auth
 * guard's resolved identity when that is wired (design: AuthM -.WS guard.->
 * MatchM). The fallback is a valid ObjectId so the create/join persistence path
 * is exercisable before auth lands.
 */
function resolvePlayerId(client: Socket): string {
  const auth = client.handshake?.auth as { playerId?: unknown } | undefined;
  const playerId = auth?.playerId;
  if (typeof playerId === 'string' && Types.ObjectId.isValid(playerId)) {
    return playerId;
  }
  return new Types.ObjectId().toString();
}
