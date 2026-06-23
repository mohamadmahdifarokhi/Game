import { mergeBest, bestChanges, BestCandidate } from './leaderboard.logic';

/**
 * Unit tests for the conflict-free best-score merge (Req 9.3, 9.5, 18.3). These
 * cover the decision the repository's atomic conditional upsert implements: the
 * winning entry is the max score, ties resolve to the earliest achievement, and
 * the merge is order-independent so concurrent == serial application.
 */

const at = (ms: number): Date => new Date(ms);
const cand = (bestScore: number, ms: number): BestCandidate => ({
  bestScore,
  achievedAt: at(ms),
});

describe('mergeBest', () => {
  it('returns the incoming candidate when there is no existing entry', () => {
    const incoming = cand(10, 1000);
    expect(mergeBest(null, incoming)).toBe(incoming);
    expect(mergeBest(undefined, incoming)).toBe(incoming);
  });

  it('keeps the strictly higher score', () => {
    expect(mergeBest(cand(10, 1000), cand(20, 2000))).toEqual(cand(20, 2000));
    expect(mergeBest(cand(20, 1000), cand(10, 2000))).toEqual(cand(20, 1000));
  });

  it('breaks score ties by earliest achievement', () => {
    expect(mergeBest(cand(10, 2000), cand(10, 1000))).toEqual(cand(10, 1000));
    expect(mergeBest(cand(10, 1000), cand(10, 2000))).toEqual(cand(10, 1000));
  });

  it('keeps the existing entry on an exact tie (score and time equal)', () => {
    const existing = cand(10, 1000);
    expect(mergeBest(existing, cand(10, 1000))).toBe(existing);
  });

  it('is commutative: order of two candidates does not change the winner', () => {
    const a = cand(15, 3000);
    const b = cand(15, 1000);
    expect(mergeBest(a, b)).toEqual(mergeBest(b, a));
  });

  it('is associative: folding three candidates is order-independent', () => {
    const a = cand(10, 5000);
    const b = cand(30, 4000);
    const c = cand(30, 2000);
    const left = mergeBest(mergeBest(a, b), c);
    const right = mergeBest(a, mergeBest(b, c));
    expect(left).toEqual(right);
    // The expected winner: max score 30, earliest achievement among 30s -> 2000.
    expect(left).toEqual(cand(30, 2000));
  });
});

describe('bestChanges', () => {
  it('is true when the incoming score is strictly higher', () => {
    expect(bestChanges(cand(10, 1000), cand(20, 2000))).toBe(true);
  });

  it('is true when the score ties but the incoming achievement is earlier', () => {
    expect(bestChanges(cand(10, 2000), cand(10, 1000))).toBe(true);
  });

  it('is false when the existing entry already dominates', () => {
    expect(bestChanges(cand(20, 1000), cand(10, 2000))).toBe(false);
    expect(bestChanges(cand(10, 1000), cand(10, 2000))).toBe(false);
    expect(bestChanges(cand(10, 1000), cand(10, 1000))).toBe(false);
  });
});
