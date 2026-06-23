/**
 * React shell for the Game Engine runtime (Requirements 3.1, 3.2, 3.3, 3.4, 8.1).
 *
 * This component owns the in-feed game container and renders the platform UI
 * around a `GameModule`:
 *   - a rules / start prompt before play (Req 3.2),
 *   - the live container the engine mounts the game into (Req 3.1),
 *   - the game-over panel with the final score and replay / back / share
 *     controls (Req 3.3, 3.4, 8.1).
 *
 * All game logic, play-time measurement, nonce issuance, and signed score
 * submission live in `GameEngine`; this view only reflects engine state and
 * forwards user intent.
 */
import { useEffect, useRef, useState } from 'react';
import type { GameModule } from '@tmg/shared-types';
import { GameEngine, type EngineState, type GameEngineOptions } from './game-engine';
import type { GameModuleImporter } from './module-cache';

export interface GameEngineViewProps extends GameEngineOptions {
  /** Stable catalog id of the game to load. */
  gameId: string;
  /** Optional human-readable rules text shown on the start prompt (Req 3.2). */
  rules?: string;
  /**
   * Dynamic importer for the game's code-split chunk (Req 3.1). Defaults to a
   * convention-based `import('../games/<gameId>')` when omitted.
   */
  importer?: GameModuleImporter;
}

const defaultImporter =
  (gameId: string): GameModuleImporter =>
  () =>
    import(/* @vite-ignore */ `../games/${gameId}`) as Promise<
      GameModule | { default: GameModule }
    >;

export function GameEngineView(props: GameEngineViewProps): JSX.Element {
  const { gameId, rules, importer, ...engineOptions } = props;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const [state, setState] = useState<EngineState>({
    status: 'idle',
    gameId: null,
    meta: null,
    currentScore: 0,
    finalScore: null,
    playTimeMs: null,
    nonce: null,
    submission: null,
    submitting: false,
    error: null,
  });

  // Create the engine once and load the requested game into the container.
  useEffect(() => {
    const engine = new GameEngine(engineOptions);
    engineRef.current = engine;
    const unsubscribe = engine.subscribe(setState);

    const container = containerRef.current;
    if (container) {
      const load = importer ?? defaultImporter(gameId);
      void engine.load(gameId, load, container);
    }

    return () => {
      unsubscribe();
      engine.dispose();
      engineRef.current = null;
    };
    // Re-create only when the target game changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId]);

  const engine = engineRef.current;
  const isPrompt = state.status === 'prompt';
  const isGameOver = state.status === 'gameover' || state.status === 'submitting';

  return (
    <section className="game-engine" aria-label="Game session">
      {state.status === 'loading' && (
        <div className="game-engine__overlay" role="status">
          Loading game…
        </div>
      )}

      {isPrompt && (
        <div className="game-engine__prompt" role="dialog" aria-label="Game rules">
          <h2>{state.meta?.name ?? gameId}</h2>
          {rules ? <p className="game-engine__rules">{rules}</p> : null}
          <button
            type="button"
            className="game-engine__start"
            onClick={() => engine?.beginPlay()}
          >
            Start
          </button>
        </div>
      )}

      {state.status === 'running' || state.status === 'paused' ? (
        <div className="game-engine__hud" aria-live="polite">
          Score: {state.currentScore}
        </div>
      ) : null}

      {/* The engine mounts the GameModule into this container (Req 3.1). */}
      <div
        ref={containerRef}
        className="game-engine__container"
        data-testid="game-engine-container"
      />

      {isGameOver && (
        <div className="game-engine__result" role="dialog" aria-label="Game result">
          <h2>Game Over</h2>
          <p className="game-engine__final-score" data-testid="final-score">
            Final score: {state.finalScore ?? 0}
          </p>
          {state.submitting && <p role="status">Submitting score…</p>}
          {state.submission?.isNewBest && (
            <p className="game-engine__new-best">New personal best!</p>
          )}
          {state.error && (
            <p className="game-engine__error" role="alert">
              {state.error}
            </p>
          )}
          <div className="game-engine__controls">
            <button
              type="button"
              className="game-engine__replay"
              onClick={() => engine?.replay()}
            >
              Replay
            </button>
            <button
              type="button"
              className="game-engine__back"
              onClick={() => engine?.back()}
            >
              Back to feed
            </button>
            <button
              type="button"
              className="game-engine__share"
              onClick={() => engine?.share()}
            >
              Share
            </button>
          </div>
        </div>
      )}

      {state.status === 'error' && !isGameOver && (
        <div className="game-engine__error" role="alert">
          {state.error ?? 'Something went wrong.'}
        </div>
      )}
    </section>
  );
}
