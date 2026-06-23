import {
  DEFAULT_QUARANTINE_CONFIG,
  PartitionableStanding,
  appendSample,
  computePercentileThreshold,
  decideQuarantine,
  promote,
  publicStandings,
  resolveQuarantineConfig,
  standingsVisibleTo,
} from './quarantine.logic';

/**
 * Unit tests for the pure statistical shadow-ban quarantine logic (task 5.13,
 * Req 9.1, 9.3, 15.2): rolling-window sampling, percentile-threshold
 * computation, the quarantine decision, and the public/submitter partition
 * views. Property 34 (task 5.14) covers these across random inputs; these
 * examples pin the boundaries and the partition-visibility semantics.
 */

describe('resolveQuarantineConfig', () => {
  it('returns the defaults when no overrides are given', () => {
    expect(resolveQuarantineConfig()).toEqual(DEFAULT_QUARANTINE_CONFIG);
  });

  it('overrides only the provided fields', () => {
    const resolved = resolveQuarantineConfig({ percentile: 95 });
    expect(resolved.percentile).toBe(95);
    expect(resolved.minSamples).toBe(DEFAULT_QUARANTINE_CONFIG.minSamples);
  });
});

describe('appendSample', () => {
  it('appends within the cap without dropping', () => {
    expect(appendSample([1, 2], 3, 5)).toEqual([1, 2, 3]);
  });

  it('drops the oldest entries beyond the cap', () => {
    expect(appendSample([1, 2, 3], 4, 3)).toEqual([2, 3, 4]);
  });

  it('ignores non-finite values', () => {
    expect(appendSample([1, 2], Number.NaN, 5)).toEqual([1, 2]);
    expect(appendSample([1, 2], Infinity, 5)).toEqual([1, 2]);
  });
});

describe('computePercentileThreshold', () => {
  it('returns null for an empty sample', () => {
    expect(computePercentileThreshold([], 99)).toBeNull();
  });

  it('returns the lone value for a single-element sample', () => {
    expect(computePercentileThreshold([42], 99.9)).toBe(42);
  });

  it('returns the max at p100 and the min at p0', () => {
    const sample = [10, 20, 30, 40, 50];
    expect(computePercentileThreshold(sample, 100)).toBe(50);
    expect(computePercentileThreshold(sample, 0)).toBe(10);
  });

  it('interpolates linearly between ranks (p50 == median)', () => {
    expect(computePercentileThreshold([1, 2, 3, 4], 50)).toBe(2.5);
  });

  it('ignores non-finite samples', () => {
    expect(computePercentileThreshold([1, NaN, 3], 100)).toBe(3);
  });
});

describe('decideQuarantine', () => {
  // A meaningful distribution: 0..999 (1000 samples), p99.9 threshold ≈ 998.x.
  const sample = Array.from({ length: 1000 }, (_, i) => i);

  it('quarantines a score strictly beyond the high percentile', () => {
    const decision = decideQuarantine({
      score: 100_000,
      sample,
      config: { percentile: 99.9, minSamples: 100 },
    });
    expect(decision.status).toBe('quarantined');
    expect(decision.threshold).not.toBeNull();
    expect(decision.sampleSize).toBe(1000);
  });

  it('keeps a typical score public', () => {
    const decision = decideQuarantine({
      score: 500,
      sample,
      config: { percentile: 99.9, minSamples: 100 },
    });
    expect(decision.status).toBe('public');
  });

  it('does not quarantine until the sample reaches minSamples', () => {
    const decision = decideQuarantine({
      score: 100_000,
      sample: [1, 2, 3],
      config: { percentile: 99.9, minSamples: 100 },
    });
    expect(decision.status).toBe('public');
    expect(decision.sampleSize).toBe(3);
  });

  it('keeps a score equal to the threshold public (strictly-greater only)', () => {
    const flat = Array.from({ length: 200 }, () => 50);
    const decision = decideQuarantine({
      score: 50,
      sample: flat,
      config: { percentile: 99.9, minSamples: 100 },
    });
    expect(decision.threshold).toBe(50);
    expect(decision.status).toBe('public');
  });
});

describe('partition views', () => {
  const entries: PartitionableStanding[] = [
    { playerId: 'p1', status: 'public' },
    { playerId: 'p2', status: 'public' },
    { playerId: 'p3', status: 'quarantined' },
    { playerId: 'p4', status: 'quarantined' },
  ];

  it('publicStandings excludes every quarantined entry', () => {
    expect(publicStandings(entries).map((e) => e.playerId)).toEqual([
      'p1',
      'p2',
    ]);
  });

  it('standingsVisibleTo includes the requester own quarantined entry', () => {
    const visible = standingsVisibleTo(entries, 'p3').map((e) => e.playerId);
    expect(visible).toEqual(['p1', 'p2', 'p3']);
    // p4's quarantined entry is never visible to p3.
    expect(visible).not.toContain('p4');
  });

  it('standingsVisibleTo shows only public entries to a non-quarantined requester', () => {
    expect(standingsVisibleTo(entries, 'p1').map((e) => e.playerId)).toEqual([
      'p1',
      'p2',
    ]);
  });

  it('promote moves a quarantined entry into the public partition', () => {
    const promoted = promote(entries[2]);
    expect(promoted.status).toBe('public');
    // Original is not mutated.
    expect(entries[2].status).toBe('quarantined');
    expect(publicStandings([...entries.slice(0, 2), promoted]).length).toBe(3);
  });
});
