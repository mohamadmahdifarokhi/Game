/**
 * Unit test for the engine mount/result lifecycle via the React shell (Task 12.5).
 *
 * The engine-level lifecycle (mount, prompt, authoritative play-time, signed
 * submission, replay/back/share) is already covered by `game-engine.test.ts`.
 * This focused test asserts that the `GameEngineView` React component renders
 * the start prompt for the mounted module, then renders the result UI with the
 * final score and the replay / back / share controls once play ends.
 *
 * Verifies: the engine mounts the registered module, shows the prompt, and on
 * end shows the final score plus replay/return/share controls.
 * Requirements: 3.1, 3.2, 3.3, 3.4, 8.1
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import type {
  GameContext,
  GameInstance,
  GameModule,
  ScoreSubmissionResult,
} from '@tmg/shared-types';
import { GameEngineView } from './GameEngineView';

/** A controllable fake game whose context the test can drive to game-over. */
function makeFakeGame(ctxRef: { current: GameContext | null }): GameModule {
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
      // The engine mounts the module into the provided in-feed container (Req 3.1).
      const node = document.createElement('div');
      node.setAttribute('data-testid', 'mounted-game');
      ctx.container.appendChild(node);
      ctx.onReady();
      return {
        pause: () => undefined,
        resume: () => undefined,
        destroy: () => undefined,
      };
    },
  };
  return module;
}

const submissionResult: ScoreSubmissionResult = {
  recorded: true,
  personalBest: 88,
  isNewBest: true,
};

function renderView(
  overrides: Partial<Parameters<typeof GameEngineView>[0]> = {},
  ctxRef: { current: GameContext | null } = { current: null },
) {
  const module = makeFakeGame(ctxRef);

  const onExit = vi.fn();
  const onShare = vi.fn();

  render(
    <GameEngineView
      gameId="tap-rush"
      rules="Tap as fast as you can!"
      importer={async () => module}
      playerId="player-1"
      assetLoader={{ load: async () => undefined }}
      now={() => 1000}
      nonceSource={() => 'nonce-abc'}
      requestFrame={() => 1}
      cancelFrame={() => undefined}
      signer={{ sign: () => 'sig' }}
      submitter={{ submit: async () => submissionResult }}
      onExit={onExit}
      onShare={onShare}
      {...overrides}
    />,
  );

  return { ctxRef, onExit, onShare };
}

describe('GameEngineView mount/result lifecycle', () => {
  it('renders the start prompt with the mounted module name and rules (Req 3.1, 3.2)', async () => {
    renderView();

    // Prompt shows the registered module's name and rules text.
    expect(await screen.findByRole('dialog', { name: /game rules/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Tap Rush' })).toBeInTheDocument();
    expect(screen.getByText('Tap as fast as you can!')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start' })).toBeInTheDocument();
  });

  it('shows final score and replay/return/share controls when the game ends (Req 3.3, 3.4, 8.1)', async () => {
    const ctxRef: { current: GameContext | null } = { current: null };
    renderView({}, ctxRef);

    // Begin play from the prompt; the engine mounts the game into the container.
    fireEvent.click(await screen.findByRole('button', { name: 'Start' }));
    await waitFor(() => expect(ctxRef.current).not.toBeNull());
    expect(screen.getByTestId('mounted-game')).toBeInTheDocument();

    // Drive the game to completion.
    await act(async () => {
      ctxRef.current?.onGameOver({ score: 88 });
    });

    // Result UI: final score plus replay / back / share controls.
    const result = await screen.findByRole('dialog', { name: /game result/i });
    expect(result).toBeInTheDocument();
    expect(screen.getByTestId('final-score')).toHaveTextContent('Final score: 88');
    expect(screen.getByRole('button', { name: 'Replay' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to feed' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Share' })).toBeInTheDocument();
  });

  it('share control forwards the game id and final score to the shell (Req 8.1)', async () => {
    const ctxRef: { current: GameContext | null } = { current: null };
    const { onShare } = renderView({}, ctxRef);

    fireEvent.click(await screen.findByRole('button', { name: 'Start' }));
    await waitFor(() => expect(ctxRef.current).not.toBeNull());
    await act(async () => {
      ctxRef.current?.onGameOver({ score: 88 });
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Share' }));
    expect(onShare).toHaveBeenCalledWith({ gameId: 'tap-rush', score: 88 });
  });

  it('back control returns to the feed (Req 3.4)', async () => {
    const ctxRef: { current: GameContext | null } = { current: null };
    const { onExit } = renderView({}, ctxRef);

    fireEvent.click(await screen.findByRole('button', { name: 'Start' }));
    await waitFor(() => expect(ctxRef.current).not.toBeNull());
    await act(async () => {
      ctxRef.current?.onGameOver({ score: 88 });
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Back to feed' }));
    expect(onExit).toHaveBeenCalledOnce();
  });
});
