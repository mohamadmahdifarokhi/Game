import fc from 'fast-check';
import { resolveSession } from './match.logic';
import type { ResolvableParticipant } from './match.logic';
import type { ParticipantStatus } from '../database';

/**
 * Property-based test for multiplayer session resolution (Req 7.4, 7.5, 7.7,
 * Property 20). Targets the pure {@link resolveSession} over arbitrary
 * participant sets where some submitted a score and others never did
 * (including disconnects marked `INCOMPLETE`).
 *
 * For any such session, when resolution occurs:
 *   - participants who submitted are ranked by score in descending order;
 *   - participants who never submitted (including disconnects) are marked
 *     `INCOMPLETE` and ranked **after** every submitter;
 *   - the resolved ranking includes **every** participant exactly once and the
 *     session reaches the `RESOLVED` state (modelled here by the per-participant
 *     terminal statuses the service writes before flipping state to RESOLVED).
 */

// A participant who submitted: a FINISHED-able status plus a finite score.
const submitterArb: fc.Arbitrary<ResolvableParticipant> = fc.record({
  playerId: fc.uuid(),
  status: fc.constantFrom<ParticipantStatus>('JOINED', 'FINISHED'),
  finalScore: fc.integer({ min: 0, max: 1_000_000 }),
});

// A non-submitter: either explicitly INCOMPLETE (e.g. a disconnect) or still
// pending with no/null score. Either way `hasSubmitted` must treat them as
// non-submitters and they must be ranked last.
const nonSubmitterArb: fc.Arbitrary<ResolvableParticipant> = fc.oneof(
  // Disconnect: marked INCOMPLETE, possibly carrying a stale score.
  fc.record({
    playerId: fc.uuid(),
    status: fc.constant<ParticipantStatus>('INCOMPLETE'),
    finalScore: fc.option(fc.integer({ min: 0, max: 1_000_000 }), {
      nil: null,
    }),
  }),
  // Never submitted: still JOINED with a null/absent score.
  fc.record({
    playerId: fc.uuid(),
    status: fc.constant<ParticipantStatus>('JOINED'),
    finalScore: fc.constant<number | null>(null),
  }),
);

const participantArb = fc.oneof(submitterArb, nonSubmitterArb);

// Arbitrary participant sets with unique playerIds (a session never has the
// same player twice). Empty sets are allowed to exercise the degenerate case.
const participantsArb = fc
  .array(participantArb, { minLength: 0, maxLength: 12 })
  .map((ps) => {
    const seen = new Set<string>();
    return ps.filter((p) => {
      if (seen.has(p.playerId)) {
        return false;
      }
      seen.add(p.playerId);
      return true;
    });
  });

// Mirror of match.logic's hasSubmitted for the oracle in the test.
function submitted(p: ResolvableParticipant): boolean {
  return (
    p.status !== 'INCOMPLETE' &&
    typeof p.finalScore === 'number' &&
    Number.isFinite(p.finalScore)
  );
}

describe('Session resolution (properties)', () => {
  // Feature: telegram-mini-game-platform, Property 20: Session resolution ranks submitters and tolerates non-submitters
  // **Validates: Requirements 7.4, 7.5, 7.7**
  it('ranks submitters by score desc, marks non-submitters INCOMPLETE and last, and includes every participant', () => {
    fc.assert(
      fc.property(participantsArb, (participants) => {
        const outcome = resolveSession(participants);
        const { ranking, statuses } = outcome;

        const submitters = participants.filter(submitted);
        const nonSubmitters = participants.filter((p) => !submitted(p));

        // The ranking includes every participant exactly once (Req 7.5).
        expect(ranking).toHaveLength(participants.length);
        const rankedIds = ranking.map((r) => r.playerId).sort();
        const inputIds = participants.map((p) => p.playerId).sort();
        expect(rankedIds).toEqual(inputIds);

        // Ranks are 1-based, dense, and sequential (1..n) in array order.
        ranking.forEach((entry, index) => {
          expect(entry.rank).toBe(index + 1);
        });

        // Submitters occupy the leading positions; non-submitters trail them.
        const submitterEntries = ranking.slice(0, submitters.length);
        const nonSubmitterEntries = ranking.slice(submitters.length);
        expect(submitterEntries).toHaveLength(submitters.length);
        expect(nonSubmitterEntries).toHaveLength(nonSubmitters.length);

        // Submitters are ordered by score descending (Req 7.4, 7.5).
        for (let i = 1; i < submitterEntries.length; i += 1) {
          const prev = submitterEntries[i - 1].score as number;
          const curr = submitterEntries[i].score as number;
          expect(prev).toBeGreaterThanOrEqual(curr);
        }

        // Every submitter entry carries a numeric score; every submitter id is
        // present among the leading entries.
        const submitterIds = new Set(submitters.map((p) => p.playerId));
        for (const entry of submitterEntries) {
          expect(typeof entry.score).toBe('number');
          expect(submitterIds.has(entry.playerId)).toBe(true);
        }

        // Non-submitters (incl. disconnects) are ranked last with a null score
        // and a terminal status of INCOMPLETE (Req 7.7).
        const nonSubmitterIds = new Set(nonSubmitters.map((p) => p.playerId));
        const statusById = new Map(statuses.map((s) => [s.playerId, s.status]));
        for (const entry of nonSubmitterEntries) {
          expect(entry.score).toBeNull();
          expect(nonSubmitterIds.has(entry.playerId)).toBe(true);
          expect(statusById.get(entry.playerId)).toBe('INCOMPLETE');
        }

        // Every submitter reaches the FINISHED terminal status (Req 7.5).
        for (const p of submitters) {
          expect(statusById.get(p.playerId)).toBe('FINISHED');
        }

        // Statuses cover every participant exactly once.
        expect(statuses).toHaveLength(participants.length);
        expect(statuses.map((s) => s.playerId).sort()).toEqual(inputIds);
      }),
      { numRuns: 100 },
    );
  });
});
