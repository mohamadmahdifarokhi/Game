import {
  ScoreGateInput,
  applyPersonalBest,
  canonicalScorePayload,
  computeScoreSignature,
  evaluateScoreGate,
  verifyScoreSignature,
} from './score.logic';

/**
 * Unit tests for the pure anti-cheat score validation logic (task 5.1):
 * the ordered validation gate (Req 6.2, 6.3, 15.1–15.4) and the HMAC
 * signature helpers. Property 14 (task 5.2) covers the gate across random
 * inputs; these examples pin the ordered-reason behavior and edge cases.
 */
describe('evaluateScoreGate', () => {
  const base: ScoreGateInput = {
    gameKnown: true,
    scoreRange: { min: 0, max: 100 },
    minPlayTimeMs: 1000,
    score: 50,
    playTimeMs: 2000,
    signatureValid: true,
    nonceAlreadyUsed: false,
  };

  it('accepts a fully valid submission', () => {
    expect(evaluateScoreGate(base)).toEqual({ ok: true });
  });

  it('rejects an unknown game first and does not audit it', () => {
    const result = evaluateScoreGate({
      ...base,
      gameKnown: false,
      signatureValid: false,
      score: 9999,
      playTimeMs: 0,
    });
    expect(result).toEqual({
      ok: false,
      reason: 'UNKNOWN_GAME',
      record: false,
    });
  });

  it('rejects a bad signature with an audited event', () => {
    const result = evaluateScoreGate({ ...base, signatureValid: false });
    expect(result).toEqual({
      ok: false,
      reason: 'BAD_SIGNATURE',
      record: true,
    });
  });

  it('rejects a replayed (already-used) nonce as BAD_SIGNATURE', () => {
    const result = evaluateScoreGate({ ...base, nonceAlreadyUsed: true });
    expect(result).toEqual({
      ok: false,
      reason: 'BAD_SIGNATURE',
      record: true,
    });
  });

  it('rejects a score below the range', () => {
    const result = evaluateScoreGate({ ...base, score: -1 });
    expect(result).toEqual({
      ok: false,
      reason: 'SCORE_OUT_OF_RANGE',
      record: true,
    });
  });

  it('rejects a score above the range', () => {
    const result = evaluateScoreGate({ ...base, score: 101 });
    expect(result).toEqual({
      ok: false,
      reason: 'SCORE_OUT_OF_RANGE',
      record: true,
    });
  });

  it('accepts scores exactly on the range boundaries', () => {
    expect(evaluateScoreGate({ ...base, score: 0 })).toEqual({ ok: true });
    expect(evaluateScoreGate({ ...base, score: 100 })).toEqual({ ok: true });
  });

  it('rejects play time equal to the minimum (must be strictly greater)', () => {
    const result = evaluateScoreGate({ ...base, playTimeMs: 1000 });
    expect(result).toEqual({
      ok: false,
      reason: 'PLAYTIME_TOO_SHORT',
      record: true,
    });
  });

  it('rejects play time below the minimum', () => {
    const result = evaluateScoreGate({ ...base, playTimeMs: 500 });
    expect(result).toEqual({
      ok: false,
      reason: 'PLAYTIME_TOO_SHORT',
      record: true,
    });
  });

  it('checks signature before range (ordered pipeline)', () => {
    const result = evaluateScoreGate({
      ...base,
      signatureValid: false,
      score: 9999,
    });
    expect(result).toMatchObject({ reason: 'BAD_SIGNATURE' });
  });

  it('checks range before play time (ordered pipeline)', () => {
    const result = evaluateScoreGate({
      ...base,
      score: 9999,
      playTimeMs: 0,
    });
    expect(result).toMatchObject({ reason: 'SCORE_OUT_OF_RANGE' });
  });
});

describe('score signature helpers', () => {
  const secret = 'test-secret';
  const payload = {
    playerId: 'player-1',
    gameId: 'tap-rush',
    score: 42,
    playTimeMs: 3000,
    nonce: 'nonce-abc',
  };

  it('builds the canonical payload as playerId|gameId|score|playTimeMs|nonce', () => {
    expect(canonicalScorePayload(payload)).toBe(
      'player-1|tap-rush|42|3000|nonce-abc',
    );
  });

  it('verifies a signature it computed', () => {
    const sig = computeScoreSignature(payload, secret);
    expect(verifyScoreSignature(payload, sig, secret)).toBe(true);
  });

  it('rejects a signature computed with a different secret', () => {
    const sig = computeScoreSignature(payload, 'other-secret');
    expect(verifyScoreSignature(payload, sig, secret)).toBe(false);
  });

  it('rejects a signature when any signed field is tampered', () => {
    const sig = computeScoreSignature(payload, secret);
    expect(
      verifyScoreSignature({ ...payload, score: 43 }, sig, secret),
    ).toBe(false);
    expect(
      verifyScoreSignature({ ...payload, nonce: 'nonce-xyz' }, sig, secret),
    ).toBe(false);
  });

  it('rejects empty or malformed signatures', () => {
    expect(verifyScoreSignature(payload, '', secret)).toBe(false);
    expect(verifyScoreSignature(payload, 'deadbeef', secret)).toBe(false);
  });
});

/**
 * Unit tests for the personal-best running-maximum fold (task 5.3): the
 * personal best advances only when a new score strictly exceeds the prior best
 * (Req 6.4) and querying returns that running maximum (Req 6.5). Property 15
 * (task 5.4) covers this across random score sequences.
 */
describe('applyPersonalBest', () => {
  it('uses the new score when there is no prior best', () => {
    expect(applyPersonalBest(null, 10)).toEqual({
      personalBest: 10,
      isNewBest: true,
    });
  });

  it('treats zero as a valid first best (not confused with no prior best)', () => {
    expect(applyPersonalBest(null, 0)).toEqual({
      personalBest: 0,
      isNewBest: true,
    });
  });

  it('advances only when the new score strictly exceeds the prior best', () => {
    expect(applyPersonalBest(10, 11)).toEqual({
      personalBest: 11,
      isNewBest: true,
    });
  });

  it('does not advance on a score equal to the prior best', () => {
    expect(applyPersonalBest(10, 10)).toEqual({
      personalBest: 10,
      isNewBest: false,
    });
  });

  it('does not advance on a score below the prior best', () => {
    expect(applyPersonalBest(10, 4)).toEqual({
      personalBest: 10,
      isNewBest: false,
    });
  });

  it('keeps the running maximum across a sequence of scores', () => {
    const scores = [5, 3, 8, 8, 2, 9, 1];
    let best: number | null = null;
    let advances = 0;
    for (const s of scores) {
      const result = applyPersonalBest(best, s);
      if (result.isNewBest) {
        advances += 1;
      }
      best = result.personalBest;
    }
    expect(best).toBe(Math.max(...scores));
    // Advances at 5 (first), 8, 9.
    expect(advances).toBe(3);
  });
});
