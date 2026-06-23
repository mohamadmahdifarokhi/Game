/**
 * App wiring tests.
 *
 * The static placeholder heading is gone — App now bootstraps auth, fetches the
 * catalog, and renders the feed. These tests exercise the loading/error shell
 * and the fast-check setup sanity check. The full end-to-end flow (feed →
 * engine → score → leaderboard → ad → share) is covered in App.integration.test.tsx.
 */
import { render, screen, waitFor } from '@testing-library/react';
import fc from 'fast-check';
import { App } from './App';
import { ApiClient } from './api';

describe('App', () => {
  it('shows a loading state while authenticating', () => {
    // No Telegram bridge present, but the auth call hangs on a never-resolving
    // fetch so the app stays in the authenticating phase.
    const client = new ApiClient({
      baseUrl: '',
      fetchImpl: () => new Promise(() => undefined),
    });
    render(<App client={client} />);
    expect(screen.getByText(/signing in/i)).toBeInTheDocument();
  });

  it('surfaces an error when auth fails outside Telegram (no dev login)', async () => {
    // With dev login disabled (production-like), a failed bootstrap surfaces
    // the error shell rather than the demo fallback.
    render(
      <App
        config={{
          apiBaseUrl: '',
          botUsername: 'tmg_bot',
          scoreSigningSecret: 'secret',
          allowDevLogin: false,
        }}
      />,
    );
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
  });

  it('falls back to the demo feed when auth fails and dev login is allowed', async () => {
    // No backend reachable + allowDevLogin → the Reels feed renders from the
    // local demo catalog so the app is viewable/playable offline.
    const client = new ApiClient({
      baseUrl: '',
      fetchImpl: async () => {
        throw new Error('no backend');
      },
    });
    render(
      <App
        client={client}
        config={{
          apiBaseUrl: '',
          botUsername: 'tmg_bot',
          scoreSigningSecret: 'secret',
          allowDevLogin: true,
        }}
      />,
    );
    await waitFor(() => expect(screen.getByTestId('game-feed')).toBeInTheDocument());
  });

  // Sanity check that fast-check is wired into the frontend test setup.
  it('fast-check is available and runs property iterations', () => {
    fc.assert(
      fc.property(fc.string(), (s) => [...s].reverse().reverse().join('') === s),
      { numRuns: 100 },
    );
  });
});
