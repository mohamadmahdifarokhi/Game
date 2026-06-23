import type { AddressInfo } from 'net';
import { INestApplication } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { Test } from '@nestjs/testing';
import { Types } from 'mongoose';
import { io, Socket } from 'socket.io-client';
import {
  MultiplayerSessionDocument,
  MultiplayerSessionRepository,
} from '../database';
import { ScoreService } from '../score';
import { MatchGateway } from './match.gateway';
import { MatchService } from './match.service';

/**
 * End-to-end integration test for the real-time multiplayer flow (Req 7.6,
 * task 8.6). Boots the {@link MatchGateway} behind a real Socket.IO server on
 * an ephemeral port and drives create -> join -> start -> submit -> resolve
 * across two `socket.io-client` sockets, asserting the resolved `ranking`
 * broadcast reaches **both** participants.
 *
 * Persistence and anti-cheat are stubbed so the test exercises the WebSocket
 * coordination/broadcast path without a live MongoDB or signing pipeline:
 *   - an in-memory fake {@link MultiplayerSessionRepository} mirrors the
 *     document API the service relies on (ids, participants, joinRef lookup);
 *   - {@link ScoreService.submitScore} is stubbed to always accept.
 */

/** In-memory session document mirroring the slice the service touches. */
interface FakeSessionDoc {
  id: string;
  gameId: string;
  joinRef: string;
  hostPlayerId: Types.ObjectId;
  maxPlayers: number;
  state: 'LOBBY' | 'IN_PROGRESS' | 'RESOLVED';
  participants: {
    playerId: Types.ObjectId;
    status: 'JOINED' | 'FINISHED' | 'INCOMPLETE';
    finalScore?: number;
  }[];
  ranking?: { playerId: Types.ObjectId; rank: number; score: number | null }[];
  resolvedAt?: Date;
}

/**
 * In-memory MultiplayerSessionRepository: creates assign a valid ObjectId-hex
 * `id`, `findById`/`findByJoinRef` resolve the live document object, and `save`
 * is a no-op (mutations are applied in place by the service).
 */
class FakeMultiplayerSessionRepository {
  private readonly byId = new Map<string, FakeSessionDoc>();
  private readonly byJoinRef = new Map<string, FakeSessionDoc>();

  async create(session: {
    gameId: string;
    joinRef: string;
    hostPlayerId: Types.ObjectId;
    maxPlayers: number;
    state: FakeSessionDoc['state'];
    participants: FakeSessionDoc['participants'];
  }): Promise<FakeSessionDoc> {
    const doc: FakeSessionDoc = {
      id: new Types.ObjectId().toString(),
      gameId: session.gameId,
      joinRef: session.joinRef,
      hostPlayerId: session.hostPlayerId,
      maxPlayers: session.maxPlayers,
      state: session.state,
      participants: session.participants,
    };
    this.byId.set(doc.id, doc);
    this.byJoinRef.set(doc.joinRef, doc);
    return doc;
  }

  async save(doc: FakeSessionDoc): Promise<FakeSessionDoc> {
    this.byId.set(doc.id, doc);
    this.byJoinRef.set(doc.joinRef, doc);
    return doc;
  }

  async findByJoinRef(joinRef: string): Promise<FakeSessionDoc | null> {
    return this.byJoinRef.get(joinRef) ?? null;
  }

  async findById(id: string): Promise<FakeSessionDoc | null> {
    return this.byId.get(id) ?? null;
  }
}

/** A `submit` payload accepted by the stubbed Score Service. */
function submitPayload(sessionId: string, score: number) {
  return {
    sessionId,
    score,
    playTimeMs: 10_000,
    sessionNonce: new Types.ObjectId().toString(),
    signature: 'test-signature',
  };
}

/** Connects a socket to the `/match` namespace as a specific player. */
function connectClient(port: number, playerId: string): Promise<Socket> {
  const socket = io(`http://127.0.0.1:${port}/match`, {
    transports: ['websocket'],
    auth: { playerId },
    forceNew: true,
    reconnection: false,
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('socket connect timeout')),
      4000,
    );
    socket.on('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.on('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

/** Emits an event and resolves with the server's acknowledgement. */
function emitWithAck<T>(socket: Socket, event: string, payload: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`ack timeout for '${event}'`)),
      4000,
    );
    socket.emit(event, payload, (ack: T) => {
      clearTimeout(timer);
      resolve(ack);
    });
  });
}

/** Resolves the next time `event` is received on `socket`. */
function once<T>(socket: Socket, event: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`event '${event}' not received`)),
      4000,
    );
    socket.once(event, (data: T) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

type CreateAck =
  | { ok: true; data: { sessionId: string; joinRef: string } }
  | { ok: false; error: string; reason?: string };
type JoinAck =
  | { ok: true; data: { sessionId: string; players: unknown[] } }
  | { ok: false; error: string; reason?: string };
type StartAck =
  | { ok: true; data: { sessionId: string } }
  | { ok: false; error: string; reason?: string };
type SubmitAck =
  | { ok: true; data: { sessionId: string; resolved: boolean } }
  | { ok: false; error: string; reason?: string };

interface RankingBroadcast {
  ranking: { playerId: string; rank: number; score: number | null }[];
}

describe('Match multiplayer end-to-end (Req 7.6)', () => {
  let app: INestApplication;
  let port: number;
  let hostSocket: Socket | undefined;
  let guestSocket: Socket | undefined;

  const hostPlayerId = new Types.ObjectId().toString();
  const guestPlayerId = new Types.ObjectId().toString();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        MatchGateway,
        MatchService,
        {
          provide: MultiplayerSessionRepository,
          useClass: FakeMultiplayerSessionRepository,
        },
        {
          // Stubbed anti-cheat pipeline: every multiplayer submission accepts.
          provide: ScoreService,
          useValue: {
            submitScore: jest.fn().mockResolvedValue({
              recorded: true,
              personalBest: 0,
              isNewBest: false,
            }),
          },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useWebSocketAdapter(new IoAdapter(app));
    await app.init();
    await app.listen(0);

    const server = app.getHttpServer();
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    hostSocket?.disconnect();
    guestSocket?.disconnect();
    if (app) {
      await app.close();
    }
  });

  it('drives create -> join -> start -> submit and broadcasts the ranking to both participants', async () => {
    hostSocket = await connectClient(port, hostPlayerId);
    guestSocket = await connectClient(port, guestPlayerId);

    // Host creates a 2-player session (Req 7.1).
    const createAck = await emitWithAck<CreateAck>(hostSocket, 'create', {
      gameId: 'tap-rush',
      maxPlayers: 2,
    });
    expect(createAck.ok).toBe(true);
    if (!createAck.ok) {
      throw new Error('create failed');
    }
    const { sessionId, joinRef } = createAck.data;
    expect(sessionId).toBeTruthy();
    expect(joinRef).toBeTruthy();

    // Guest joins via the shareable joinRef (Req 7.2, 7.3).
    const joinAck = await emitWithAck<JoinAck>(guestSocket, 'join', { joinRef });
    expect(joinAck.ok).toBe(true);
    if (!joinAck.ok) {
      throw new Error('join failed');
    }
    expect(joinAck.data.sessionId).toBe(sessionId);
    expect(joinAck.data.players).toHaveLength(2);

    // Host starts; both participants observe 'started'.
    const hostStarted = once(hostSocket, 'started');
    const guestStarted = once(guestSocket, 'started');
    const startAck = await emitWithAck<StartAck>(hostSocket, 'start', {
      sessionId,
    });
    expect(startAck.ok).toBe(true);
    await Promise.all([hostStarted, guestStarted]);

    // Both clients listen for the final resolved ranking broadcast (Req 7.6).
    const hostRanking = once<RankingBroadcast>(hostSocket, 'ranking');
    const guestRanking = once<RankingBroadcast>(guestSocket, 'ranking');

    // Host submits first: session not yet resolved (guest still pending).
    const hostSubmit = await emitWithAck<SubmitAck>(
      hostSocket,
      'submit',
      submitPayload(sessionId, 100),
    );
    expect(hostSubmit.ok).toBe(true);
    if (!hostSubmit.ok) {
      throw new Error('host submit failed');
    }
    expect(hostSubmit.data.resolved).toBe(false);

    // Guest submits last: session resolves and the ranking is broadcast.
    const guestSubmit = await emitWithAck<SubmitAck>(
      guestSocket,
      'submit',
      submitPayload(sessionId, 250),
    );
    expect(guestSubmit.ok).toBe(true);
    if (!guestSubmit.ok) {
      throw new Error('guest submit failed');
    }
    expect(guestSubmit.data.resolved).toBe(true);

    // The resolved ranking reaches BOTH participants (Req 7.6).
    const [hostResult, guestResult] = await Promise.all([
      hostRanking,
      guestRanking,
    ]);

    for (const result of [hostResult, guestResult]) {
      expect(result.ranking).toHaveLength(2);
      // Both submitted; ordered by score descending (guest 250 > host 100).
      expect(result.ranking[0]).toMatchObject({
        playerId: guestPlayerId,
        rank: 1,
        score: 250,
      });
      expect(result.ranking[1]).toMatchObject({
        playerId: hostPlayerId,
        rank: 2,
        score: 100,
      });
    }
  });
});
