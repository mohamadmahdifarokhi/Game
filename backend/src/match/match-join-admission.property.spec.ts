import fc from 'fast-check';
import { evaluateJoin } from './match.logic';
import type { SessionState } from '../database';

/**
 * Property-based test for the join-admission gate (Req 7.2, 7.3, Property 19).
 *
 * Across arbitrary `found` / `state` / `participantCount` / `maxPlayers`, a
 * join is accepted **iff** the session exists, is in `LOBBY`, and the
 * participant count is strictly below `maxPlayers`. Otherwise it is denied with
 * the correctly-ordered descriptive reason:
 *   1. not found              -> NOT_FOUND
 *   2. state !== LOBBY        -> STARTED
 *   3. participantCount >= max -> FULL
 */

const sessionState: fc.Arbitrary<SessionState> = fc.constantFrom(
  'LOBBY',
  'IN_PROGRESS',
  'RESOLVED',
);

const gateInput = fc.record({
  found: fc.boolean(),
  state: sessionState,
  participantCount: fc.integer({ min: 0, max: 10 }),
  maxPlayers: fc.integer({ min: 0, max: 10 }),
});

describe('Join admission rules (properties)', () => {
  // Feature: telegram-mini-game-platform, Property 19: Join is allowed only when open and not full
  // **Validates: Requirements 7.2, 7.3**
  it('accepts a join iff found && state===LOBBY && participantCount < maxPlayers, else denies with the correctly-ordered reason', () => {
    fc.assert(
      fc.property(gateInput, ({ found, state, participantCount, maxPlayers }) => {
        const result = evaluateJoin({
          found,
          state,
          participantCount,
          maxPlayers,
        });

        const shouldAccept =
          found && state === 'LOBBY' && participantCount < maxPlayers;

        if (shouldAccept) {
          expect(result).toEqual({ ok: true });
          return;
        }

        // Denials carry the correctly-ordered descriptive reason.
        expect(result.ok).toBe(false);
        const expectedReason = !found
          ? 'NOT_FOUND'
          : state !== 'LOBBY'
            ? 'STARTED'
            : 'FULL';
        expect(result).toEqual({ ok: false, reason: expectedReason });
      }),
      { numRuns: 100 },
    );
  });
});
