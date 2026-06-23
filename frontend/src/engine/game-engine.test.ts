/**
 * Unit tests for the Game Engine runtime (Task 12.2).
 *
 * Covers the engine's responsibilities: dynamic module load + prompt (Req 3.1,
 * 3.2), authoritative engine-measured playTime, per-session nonce issuance,
 * final score + replay/back/share controls (Req 3.3, 3.4, 8.1), and signed
 * score submission to the Score Service (Req 6.1).
 */
import { describe, expect, it, vi } from 'vitest';
import type {
  GameContext,
  GameInstance,
  GameModule,
  ScoreSubmission,
  ScoreSubmissionResult,
} from '@tmg/shared-types';
import { GameEngine, type ScoreSignaturePayload } from './game-engine';
import { GameModuleCache } from './module-cache';

/** A controllable fake game that lets the test drive score/gameover. */
function makeFakeGame(): {
  module: GameModule;
  ctxRef: { current: GameContext | null };
  destroyed: { count: number };
} {
  const ctxRef: { current: GameContext | null } = { current: null };
  const destroyed = { count: 0 };

  const module: GameModule = {
    meta: {
      id: 'tap-rush',
      name: 'Tap Rush',
      category: 'reflex',
      scoreRange: { min: 0, max: 1000 },
      higherIsBetter: true,
    },
    mount(ctx: GameContext): GameInstance {
      ctxRef.current = ctx;
      ctx.onReady();
      return {
        pause: () => undefined,
        resume: () => undefined,
        destroy: () => {
          destroyed.count += 1;
        },
      };
    },
  };

  return { module, ctxRef, destroyed };
}

interface Harness {
  engine: GameEngine;
  ctxRef: { current: GameContext | null };
  destroyed: { count: number };
  signedPayloads: ScoreSignaturePayload[];
  submitted: ScoreSubmission[];
  advanceClock: (ms: number) => void;
}

function makeHarness(
  overrides: {
    submitter?: (s: ScoreSubmission) => Promise<ScoreSubmissionResult>;
    nonceSource?: () => string;
  } = {},
): Harness {
  const { module, ctxRef, destroyed } = makeFakeGame();
  let clock = 1000;
  const signedPayloads: ScoreSignaturePayload[] = [];
  const submitted: ScoreSubmission[] = [];

  const engine = new GameEngine({
    playerId: 'player-1',
    assetLoader: { load: async () => undefined },
    moduleCache: new GameModuleCache(),
    now: () => clock,
    nonceSource: overrides.nonceSource ?? (() => 'nonce-abc'),
    // Synchronous frame scheduler that does not recurse infinitely.
    requestFrame: () => 1,
    cancelFrame: () => undefined,
    signer: {
      sign: (payload) => {
        signedPayloads.push(payload);
        return `sig:${payload.playerId}|${payload.gameId}|${payload.score}|${payload.playTimeMs}|${payload.nonce}`;
      },
    },
    submitter: {
      submit: async (submission) => {
        submitted.push(submission);
        if (overrides.submitter) {
          return overrides.submitter(submission);
        }
        return { recorded: true, personalBest: submission.score, isNewBest: true };
      },
    },
  });

  // Load via an importer that returns our fake module.
  void engine.load('tap-rush', async () => module, document.createElement('div'));

  return {
    engine,
    ctxRef,
    destroyed,
    signedPayloads,
    submitted,
    advanceClock: (ms: number) => {
      clock += ms;
    },
  };
}

describe('GameEngine runtime', () => {
  it('loads the module and shows the start prompt (Req 3.1, 3.2)', async () => {
    const h = makeHarness();
    // Allow the async load to resolve.
    await flush();

    const state = h.engine.getState();
    expect(state.status).toBe('prompt');
    expect(state.meta?.name).toBe('Tap Rush');
  });

  it('issues a per-session nonce when play begins', async () => {
    const h = makeHarness();
    await flush();
    h.engine.beginPlay();

    const state = h.engine.getState();
    expect(state.status).toBe('running');
    expect(state.nonce).toBe('nonce-abc');
  });

  it('measures authoritative playTime from the engine clock, not the game', async () => {
    const h = makeHarness();
    await flush();
    h.engine.beginPlay();

    h.advanceClock(2500);
    // The game reports a different time in meta; the engine must ignore it.
    h.ctxRef.current?.onGameOver({ score: 42, meta: { playTimeMs: 999999 } });
    await flush();

    expect(h.submitted).toHaveLength(1);
    expect(h.submitted[0].playTimeMs).toBe(2500);
    expect(h.submitted[0].score).toBe(42);
  });

  it('shows the final score and submits a signed score (Req 3.3, 6.1)', async () => {
    const h = makeHarness();
    await flush();
    h.engine.beginPlay();
    h.advanceClock(1500);
    h.ctxRef.current?.onScore(10);
    h.ctxRef.current?.onGameOver({ score: 77 });
    await flush();

    const state = h.engine.getState();
    expect(state.status).toBe('gameover');
    expect(state.finalScore).toBe(77);
    expect(state.submission).toEqual({ recorded: true, personalBest: 77, isNewBest: true });

    // Submission carried the engine nonce and a signature over the canonical payload.
    expect(h.submitted[0].sessionNonce).toBe('nonce-abc');
    expect(h.signedPayloads[0]).toEqual({
      playerId: 'player-1',
      gameId: 'tap-rush',
      score: 77,
      playTimeMs: 1500,
      nonce: 'nonce-abc',
    });
    expect(h.submitted[0].signature).toContain('sig:player-1|tap-rush|77|1500|nonce-abc');
  });

  it('replay starts a fresh session with a new nonce and resets time', async () => {
    const nonces = ['nonce-1', 'nonce-2'];
    let i = 0;
    const h = makeHarness({ nonceSource: () => nonces[i++] });
    await flush();

    h.engine.beginPlay();
    expect(h.engine.getState().nonce).toBe('nonce-1');
    h.advanceClock(3000);
    h.ctxRef.current?.onGameOver({ score: 5 });
    await flush();

    h.engine.replay();
    expect(h.engine.getState().status).toBe('running');
    expect(h.engine.getState().nonce).toBe('nonce-2');
    h.advanceClock(800);
    h.ctxRef.current?.onGameOver({ score: 9 });
    await flush();

    expect(h.submitted).toHaveLength(2);
    expect(h.submitted[1].playTimeMs).toBe(800);
    expect(h.submitted[1].sessionNonce).toBe('nonce-2');
  });

  it('back() frees the game instance and notifies the shell (Req 3.4)', async () => {
    const onExit = vi.fn();
    const { module, ctxRef, destroyed } = makeFakeGame();
    const engine = new GameEngine({
      playerId: 'p',
      assetLoader: { load: async () => undefined },
      now: () => 0,
      nonceSource: () => 'n',
      requestFrame: () => 1,
      cancelFrame: () => undefined,
      signer: { sign: () => 'sig' },
      submitter: { submit: async () => ({ recorded: true, personalBest: 0, isNewBest: false }) },
      onExit,
    });
    void engine.load('tap-rush', async () => module, document.createElement('div'));
    await flush();
    engine.beginPlay();
    expect(ctxRef.current).not.toBeNull();

    engine.back();
    expect(engine.getState().status).toBe('idle');
    expect(destroyed.count).toBeGreaterThanOrEqual(1);
    expect(onExit).toHaveBeenCalledOnce();
  });

  it('share() forwards game id and final score to the shell (Req 8.1)', async () => {
    const onShare = vi.fn();
    const { module, ctxRef } = makeFakeGame();
    const engine = new GameEngine({
      playerId: 'p',
      assetLoader: { load: async () => undefined },
      now: () => 0,
      nonceSource: () => 'n',
      requestFrame: () => 1,
      cancelFrame: () => undefined,
      signer: { sign: () => 'sig' },
      submitter: { submit: async () => ({ recorded: true, personalBest: 0, isNewBest: false }) },
      onShare,
    });
    void engine.load('tap-rush', async () => module, document.createElement('div'));
    await flush();
    engine.beginPlay();
    ctxRef.current?.onGameOver({ score: 123 });
    await flush();

    engine.share();
    expect(onShare).toHaveBeenCalledWith({ gameId: 'tap-rush', score: 123 });
  });

  it('keeps the result UI and reports an error when submission fails', async () => {
    const h = makeHarness({
      submitter: async () => {
        throw new Error('network down');
      },
    });
    await flush();
    h.engine.beginPlay();
    h.advanceClock(1200);
    h.ctxRef.current?.onGameOver({ score: 50 });
    await flush();

    const state = h.engine.getState();
    expect(state.status).toBe('gameover');
    expect(state.finalScore).toBe(50);
    expect(state.error).toBe('network down');
  });

  it('submits a completed solo session to the Score Service exactly once carrying the score (Req 6.1)', async () => {
    const h = makeHarness();
    await flush();

    // Play and complete a single solo session.
    h.engine.beginPlay();
    h.advanceClock(2000);
    h.ctxRef.current?.onGameOver({ score: 314 });
    await flush();

    // Completing the solo session results in exactly one submission to the
    // Score Service, and that submission carries the achieved score.
    expect(h.submitted).toHaveLength(1);
    expect(h.submitted[0].score).toBe(314);
    expect(h.engine.getState().status).toBe('gameover');
  });

  it('excludes paused time from authoritative playTime', async () => {
    const h = makeHarness();
    await flush();
    h.engine.beginPlay();
    h.advanceClock(1000);
    h.engine.pause();
    h.advanceClock(5000); // paused: must not count
    h.engine.resume();
    h.advanceClock(500);
    h.ctxRef.current?.onGameOver({ score: 3 });
    await flush();

    expect(h.submitted[0].playTimeMs).toBe(1500);
  });
});

/** Flush a few microtask turns so chained promises settle. */
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    await Promise.resolve();
  }
}
