import fc from 'fast-check';
import {
  ServerGameSession,
  SessionGateInput,
  SessionRejectionReason,
  evaluateSessionGate,
  generateServerSeed,
  generateSessionSid,
  signSessionId,
  verifySessionSignature,
} from './score.session';
import { SessionStore } from './session.store';

/**
 * Property-based tests for session-gated score submission (task 5.8, Req 6.2,
 * 15.1). The pure gate `evaluateSessionGate` is the heart of Property 31: a
 * score is accepted only with a valid, unexpired, single-use server session
 * bound to the same player and game. The first two properties exercise the gate
 * across random inputs against an independent oracle; the remaining properties
 * wire the signed-id helpers and the TTL store together to show the gate's
 * preconditions (signature round-trip, expiry, single-use) hold end to end.
 */

const idArb = fc.string({ minLength: 1, maxLength: 12 });

/** A well-formed stored session whose timestamps straddle a chosen `now`. */
const sessionArb: fc.Arbitrary<ServerGameSession> = fc
  .record({
    playerId: idArb,
    gameId: idArb,
    serverSeed: fc.hexaString({ minLength: 8, maxLength: 16 }),
    issuedAt: fc.integer({ min: 1, max: 2_000_000_000_000 }),
    lifespan: fc.integer({ min: 1, max: 600_000 }),
  })
  .map(({ playerId, gameId, serverSeed, issuedAt, lifespan }) => ({
    sessionId: 'signed-token',
    playerId,
    gameId,
    serverSeed,
    issuedAt,
    expiresAt: issuedAt + lifespan,
  }));

/**
 * Arbitrary gate inputs. `now` is drawn relative to the session window so both
 * unexpired (`now < expiresAt`) and expired (`now >= expiresAt`) cases occur,
 * and the claimed player/game sometimes match the binding and sometimes don't.
 */
const gateInputArb: fc.Arbitrary<SessionGateInput> = fc
  .record({
    session: fc.option(sessionArb, { nil: null }),
    signatureValid: fc.boolean(),
    consumed: fc.boolean(),
    matchPlayer: fc.boolean(),
    matchGame: fc.boolean(),
    altPlayerId: idArb,
    altGameId: idArb,
    nowOffset: fc.integer({ min: -300_000, max: 300_000 }),
    fallbackNow: fc.integer({ min: 1, max: 2_000_000_000_000 }),
  })
  .map((raw) => {
    const { session } = raw;
    const now =
      session === null ? raw.fallbackNow : session.expiresAt + raw.nowOffset;
    const playerId =
      session !== null && raw.matchPlayer ? session.playerId : raw.altPlayerId;
    const gameId =
      session !== null && raw.matchGame ? session.gameId : raw.altGameId;
    return {
      session,
      signatureValid: raw.signatureValid,
      consumed: raw.consumed,
      playerId,
      gameId,
      now,
    };
  });

describe('evaluateSessionGate (properties)', () => {
  // Feature: telegram-mini-game-platform, Property 31: A score is accepted only with a valid, unexpired, single-use server session bound to the same player and game.
  it('accepts iff the session exists, signature is valid, now < expiresAt, not consumed, and bound to the same player and game; otherwise returns the matching rejection reason', () => {
    fc.assert(
      fc.property(gateInputArb, (input) => {
        const result = evaluateSessionGate(input);
        const { session } = input;

        // Independent oracle for each precondition.
        const valid =
          session !== null &&
          input.signatureValid &&
          input.now < session.expiresAt;
        const boundMatch =
          session !== null &&
          session.playerId === input.playerId &&
          session.gameId === input.gameId;

        const shouldAccept = valid && !input.consumed && boundMatch;

        expect(result.ok).toBe(shouldAccept);

        if (result.ok) {
          expect(result.session).toBe(session);
          return;
        }

        // Ordered rejection reason: invalid (missing/expired/tampered) ->
        // consumed -> mismatched binding.
        let expected: SessionRejectionReason;
        if (!valid) {
          expected = 'INVALID_SESSION';
        } else if (input.consumed) {
          expected = 'SESSION_CONSUMED';
        } else {
          expected = 'SESSION_MISMATCH';
        }

        expect(result.reason).toBe(expected);
      }),
      { numRuns: 300 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 31: A score is accepted only with a valid, unexpired, single-use server session bound to the same player and game.
  it('never accepts a missing, tampered, expired, or consumed session regardless of binding', () => {
    fc.assert(
      fc.property(
        gateInputArb,
        fc.constantFrom<'missing' | 'tampered' | 'expired' | 'consumed'>(
          'missing',
          'tampered',
          'expired',
          'consumed',
        ),
        (input, defect) => {
          let broken: SessionGateInput = input;
          switch (defect) {
            case 'missing':
              broken = { ...input, session: null };
              break;
            case 'tampered':
              broken = { ...input, signatureValid: false };
              break;
            case 'expired':
              broken =
                input.session === null
                  ? { ...input, session: null }
                  : { ...input, now: input.session.expiresAt };
              break;
            case 'consumed':
              broken = { ...input, consumed: true };
              break;
          }
          expect(evaluateSessionGate(broken).ok).toBe(false);
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe('session helpers + store back the gate preconditions (properties)', () => {
  // Feature: telegram-mini-game-platform, Property 31: A score is accepted only with a valid, unexpired, single-use server session bound to the same player and game.
  it('a freshly issued, stored session is accepted end to end and replays/mismatches are rejected', () => {
    fc.assert(
      fc.property(
        idArb,
        idArb,
        fc.hexaString({ minLength: 8, maxLength: 16 }),
        idArb,
        idArb,
        fc.integer({ min: 1, max: 2_000_000_000_000 }),
        fc.integer({ min: 1, max: 600_000 }),
        (secret, playerId, sidSalt, otherPlayerId, otherGameId, issuedAt, ttl) => {
          // Distinct ids so mismatch cases are genuine.
          const gameId = `g-${sidSalt}`;
          const realSecret = `s-${secret}`;
          const sid = generateSessionSid();
          const serverSeed = generateServerSeed();
          const expiresAt = issuedAt + ttl;
          const now = issuedAt; // within the window (now < expiresAt)

          const sessionId = signSessionId(
            { sid, playerId, gameId, issuedAt },
            realSecret,
          );
          const session: ServerGameSession = {
            sessionId,
            playerId,
            gameId,
            serverSeed,
            issuedAt,
            expiresAt,
          };

          const store = new SessionStore();
          store.put(sid, session);

          const stored = store.get(sid, now);
          expect(stored).toEqual(session);

          const signatureValid = verifySessionSignature(
            sessionId,
            stored!.playerId,
            stored!.gameId,
            realSecret,
          );
          expect(signatureValid).toBe(true);

          // Happy path: valid, unexpired, unconsumed, matching binding.
          const accepted = evaluateSessionGate({
            session: stored,
            signatureValid,
            consumed: store.isConsumed(sid),
            playerId,
            gameId,
            now,
          });
          expect(accepted.ok).toBe(true);

          // Single-use: after consuming, the same submission is rejected.
          store.consume(sid);
          const replay = evaluateSessionGate({
            session: store.get(sid, now),
            signatureValid,
            consumed: store.isConsumed(sid),
            playerId,
            gameId,
            now,
          });
          expect(replay).toEqual({ ok: false, reason: 'SESSION_CONSUMED' });

          // Expiry: at/after expiresAt the store evicts and the gate rejects.
          const expired = evaluateSessionGate({
            session: store.get(sid, expiresAt),
            signatureValid,
            consumed: store.isConsumed(sid),
            playerId,
            gameId,
            now: expiresAt,
          });
          expect(expired).toEqual({ ok: false, reason: 'INVALID_SESSION' });

          // Mismatched binding (using a fresh, unconsumed store).
          const store2 = new SessionStore();
          store2.put(sid, session);
          const wrongPlayer = `${otherPlayerId}-x`;
          const wrongGame = `${otherGameId}-y`;
          const mismatch = evaluateSessionGate({
            session: store2.get(sid, now),
            signatureValid,
            consumed: store2.isConsumed(sid),
            playerId: wrongPlayer === playerId ? `${wrongPlayer}!` : wrongPlayer,
            gameId: wrongGame === gameId ? `${wrongGame}!` : wrongGame,
            now,
          });
          expect(mismatch).toEqual({ ok: false, reason: 'SESSION_MISMATCH' });
        },
      ),
      { numRuns: 100 },
    );
  });
});
