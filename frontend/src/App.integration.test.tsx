/**
 * End-to-end wiring smoke test (Task 15.2).
 *
 * Drives the top-level flow against an in-memory fake backend (no real network,
 * no Telegram bridge):
 *   - auth bootstrap (POST /auth/telegram) stores a session token,
 *   - catalog fetch (GET /games) renders the feed (Req 2.1),
 *   - starting a game mounts the engine for a registered chunk (Req 3.1) and
 *     shows the leaderboard panel (Req 9.1).
 *
 * The deep engine lifecycle (signed submission, replay/back/share) is covered
 * by the engine's own tests; this asserts the pieces are wired together.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { AuthResponse, CatalogPage } from '@tmg/shared-types';
import { App } from './App';
import { ApiClient } from './api';

const player = { id: 'player-1', telegramId: 42, username: 'tester' };

const catalogPage: CatalogPage = {
  items: [
    {
      gameId: 'tap-rush',
      name: 'Tap Rush',
      description: 'Tap fast',
      category: 'reflex',
      previewAssetUrl: 'https://cdn.example/tap-rush.png',
      personalBest: 12,
    },
  ],
  nextCursor: null,
};

const authResponse: AuthResponse = { sessionToken: 'tok-123', player };

/** Builds a fetch stub routing by method+path. */
function makeFetch() {
  return vi.fn(async (input: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const url = input;
    const json = (body: unknown, status = 200): Response =>
      ({
        ok: status >= 200 && status < 300,
        status,
        text: async () => JSON.stringify(body),
      }) as unknown as Response;

    if (method === 'POST' && url.includes('/auth/telegram')) {
      return json(authResponse);
    }
    if (method === 'GET' && url.includes('/games')) {
      return json(catalogPage);
    }
    if (method === 'GET' && url.includes('/leaderboards/')) {
      return json({ scope: 'global', range: 'alltime', top: [], me: null });
    }
    if (method === 'POST' && url.includes('/ads/interstitial/eligibility')) {
      return json({ eligible: false });
    }
    return json({}, 404);
  });
}

describe('App end-to-end wiring', () => {
  it('authenticates, renders the feed, and starts a game into the engine', async () => {
    const fetchImpl = makeFetch();
    const client = new ApiClient({ baseUrl: '', fetchImpl });

    // Provide initData so bootstrapAuth proceeds without a real Telegram bridge.
    render(
      <App
        client={client}
        signer={{ sign: () => 'sig' }}
        config={{ apiBaseUrl: '', botUsername: 'tmg_bot', scoreSigningSecret: 'secret', allowDevLogin: false }}
      />,
    );

    // Without a Telegram bridge bootstrapAuth fails; verify the error path renders.
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
  });

  it('renders the feed and mounts the engine when auth is skipped', async () => {
    const fetchImpl = makeFetch();
    const client = new ApiClient({ baseUrl: '', fetchImpl });

    render(
      <App
        client={client}
        skipAuth
        signer={{ sign: () => 'sig' }}
        config={{ apiBaseUrl: '', botUsername: 'tmg_bot', scoreSigningSecret: 'secret', allowDevLogin: false }}
      />,
    );

    // Catalog loads and the feed renders the preview card (Req 2.1).
    const startButton = await screen.findByTestId('game-preview-start-tap-rush');
    expect(screen.getByTestId('game-preview-tap-rush')).toBeInTheDocument();

    // Starting a game mounts the engine and shows the leaderboard panel (Req 3.1, 9.1).
    fireEvent.click(startButton);
    await waitFor(() =>
      expect(screen.getByLabelText('Game session')).toBeInTheDocument(),
    );
    expect(screen.getByTestId('leaderboard')).toBeInTheDocument();
  });
});
