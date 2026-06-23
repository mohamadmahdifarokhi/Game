import fc from 'fast-check';
import {
  DEFAULT_QUARANTINE_CONFIG,
  PartitionableStanding,
  QuarantineStatus,
  decideQuarantine,
  promote,
  publicStandings,
  standingsVisibleTo,
} from './quarantine.logic';

/**
 * Property-based tests for the shadow-ban quarantine partition logic (task
 * 5.14, Req 9.1, 9.3, 15.2). Property 34 captures the shadow-ban contract:
 *
 *   - the PUBLIC board never leaks a quarantined score and shows every public
 *     score (Req 9.1, 9.3),
 *   - a SUBMITTER's view shows the public board PLUS their own quarantined
 *     scores and no other player's quarantined scores (visible only to its own
 *     submitter — Req 15.2), and
 *   - CLEARING a quarantined score (promote) puts it back on the public board.
 *
 * The generators below build arbitrary standings with arbitrary partitions and
 * a small pool of player ids so cross-player quarantine isolation is actually
 * exercised (multiple distinct submitters share the board).
 */

/** A small pool of player ids so multiple standings share submitters. */
const playerIdArb: fc.Arbitrary<string> = fc.constantFrom(
  'p1',
  'p2',
  'p3',
  'p4',
  'p5',
);

const statusArb: fc.Arbitrary<QuarantineStatus> = fc.constantFrom(
  'public',
  'quarantined',
);

/** An arbitrary partitionable standing tagged with its submitter + partition. */
const standingArb: fc.Arbitrary<PartitionableStanding> = fc.record({
  playerId: playerIdArb,
  status: statusArb,
});

const standingsArb: fc.Arbitrary<PartitionableStanding[]> = fc.array(
  standingArb,
  { maxLength: 50 },
);

describe('shadow-ban quarantine isolation (Property 34)', () => {
  // Feature: telegram-mini-game-platform, Property 34: Quarantined scores never appear on the public leaderboard yet remain visible to their own submitter, and cleared scores are promoted.
  it('PUBLIC board contains no quarantined entry and every public entry', () => {
    fc.assert(
      fc.property(standingsArb, (entries) => {
        const view = publicStandings(entries);

        // No quarantined entry ever reaches the public board (Req 9.1, 9.3).
        expect(view.every((e) => e.status === 'public')).toBe(true);
        expect(view.some((e) => e.status === 'quarantined')).toBe(false);

        // Every public entry is present (nothing legitimate is dropped).
        const publicCount = entries.filter(
          (e) => e.status === 'public',
        ).length;
        expect(view.length).toBe(publicCount);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 34: Quarantined scores never appear on the public leaderboard yet remain visible to their own submitter, and cleared scores are promoted.
  it("SUBMITTER view = all public entries + requester's own quarantined entries, and no other player's quarantined entries", () => {
    fc.assert(
      fc.property(standingsArb, playerIdArb, (entries, requester) => {
        const view = standingsVisibleTo(entries, requester);

        // 1. All public entries are visible.
        const publicEntries = entries.filter((e) => e.status === 'public');
        expect(view.filter((e) => e.status === 'public').length).toBe(
          publicEntries.length,
        );

        // 2. The requester's own quarantined entries are visible.
        const ownQuarantined = entries.filter(
          (e) => e.status === 'quarantined' && e.playerId === requester,
        ).length;
        const ownQuarantinedInView = view.filter(
          (e) => e.status === 'quarantined' && e.playerId === requester,
        ).length;
        expect(ownQuarantinedInView).toBe(ownQuarantined);

        // 3. No OTHER player's quarantined entry is ever visible (Req 15.2).
        const leakedOthers = view.filter(
          (e) => e.status === 'quarantined' && e.playerId !== requester,
        );
        expect(leakedOthers).toEqual([]);

        // 4. The view is exactly public + own-quarantined, nothing extra.
        expect(view.length).toBe(publicEntries.length + ownQuarantined);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 34: Quarantined scores never appear on the public leaderboard yet remain visible to their own submitter, and cleared scores are promoted.
  it('CLEARING a quarantined entry (promote) makes it appear on the public board', () => {
    fc.assert(
      fc.property(standingsArb, playerIdArb, (rest, playerId) => {
        // A quarantined entry that is currently withheld from the public board.
        const quarantined: PartitionableStanding = {
          playerId,
          status: 'quarantined',
        };
        const board = [...rest, quarantined];

        // Before clearing: not on the public board.
        expect(publicStandings(board)).not.toContainEqual(quarantined);

        // Promote (admin CLEAR) yields a public standing...
        const cleared = promote(quarantined);
        expect(cleared.status).toBe('public');
        expect(cleared.playerId).toBe(playerId);

        // ...and the cleared score now appears on the public board.
        const promotedBoard = [...rest, cleared];
        const publicView = promotedBoard.filter((e) => e.status === 'public');
        expect(publicStandings(promotedBoard)).toContainEqual(cleared);
        expect(publicStandings(promotedBoard).length).toBe(publicView.length);
      }),
      { numRuns: 200 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 34: Quarantined scores never appear on the public leaderboard yet remain visible to their own submitter, and cleared scores are promoted.
  it('decideQuarantine routes beyond-percentile scores to quarantined (with enough samples) and within-distribution scores to public', () => {
    fc.assert(
      fc.property(
        // A baseline distribution of plausible scores.
        fc.integer({ min: 1, max: 1_000 }),
        // Sample size comfortably at/above the minimum.
        fc.integer({
          min: DEFAULT_QUARANTINE_CONFIG.minSamples,
          max: DEFAULT_QUARANTINE_CONFIG.minSamples + 200,
        }),
        (maxBaseline, sampleSize) => {
          // A uniform-ish baseline sample of scores in [0, maxBaseline].
          const sample = Array.from(
            { length: sampleSize },
            (_, i) => (i % (maxBaseline + 1)),
          );

          // A score far beyond any baseline value is beyond the high
          // percentile -> quarantined.
          const outlier = maxBaseline + 1_000_000;
          const outlierDecision = decideQuarantine({ score: outlier, sample });
          expect(outlierDecision.sampleSize).toBe(sampleSize);
          expect(outlierDecision.status).toBe('quarantined');

          // A score within the distribution (not above the threshold) stays
          // public.
          const inlier = 0;
          const inlierDecision = decideQuarantine({ score: inlier, sample });
          expect(inlierDecision.status).toBe('public');
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: telegram-mini-game-platform, Property 34: Quarantined scores never appear on the public leaderboard yet remain visible to their own submitter, and cleared scores are promoted.
  it('decideQuarantine never quarantines when the sample is below the minimum, however extreme the score', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 1_000 }), {
          maxLength: DEFAULT_QUARANTINE_CONFIG.minSamples - 1,
        }),
        fc.integer({ min: 1_000_000, max: 1_000_000_000 }),
        (thinSample, extremeScore) => {
          const decision = decideQuarantine({
            score: extremeScore,
            sample: thinSample,
          });
          expect(decision.status).toBe('public');
        },
      ),
      { numRuns: 200 },
    );
  });
});
