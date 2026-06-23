import { describe, expect, it, vi } from 'vitest';
import type { AuthResponse } from '@tmg/shared-types';
import { ApiClient, type FetchLike } from './client';
import { authenticateWithInitData, bootstrapAuth, MissingInitDataError } from './auth';
import { TokenStore } from './token-store';
import type { TelegramWebApp } from './telegram';

function memoryStore(): TokenStore {
  const map = new Map<string, string>();
  return new TokenStore({
    storage: {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => void map.set(k, v),
      removeItem: (k) => void map.delete(k),
    },
  });
}

const authResponse: AuthResponse = {
  sessionToken: 'issued-token',
  player: { id: 'p1', telegramId: 42, username: 'tester' },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Telegram auth bootstrap (Req 1.1, 1.6)', () => {
  it('POSTs initData to /auth/telegram and stores the returned token', async () => {
    const tokenStore = memoryStore();
    const fetchImpl: FetchLike = vi.fn(() => Promise.resolve(jsonResponse(authResponse)));
    const client = new ApiClient({ baseUrl: 'https://api.test', tokenStore, fetchImpl });

    const result = await authenticateWithInitData(client, 'raw-init-data');

    const [url, init] = (fetchImpl as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe('https://api.test/auth/telegram');
    expect(JSON.parse(init?.body as string)).toEqual({ initData: 'raw-init-data' });
    expect(result).toEqual(authResponse);
    // Token stored and now attached to subsequent calls.
    expect(tokenStore.authHeader().Authorization).toBe('Bearer issued-token');
  });

  it('reads initData from the Telegram bridge and calls ready()', async () => {
    const tokenStore = memoryStore();
    const fetchImpl: FetchLike = vi.fn(() => Promise.resolve(jsonResponse(authResponse)));
    const client = new ApiClient({ baseUrl: '', tokenStore, fetchImpl });
    const ready = vi.fn();
    const webApp: TelegramWebApp = { initData: 'bridge-init-data', ready };

    await bootstrapAuth(client, { webApp });

    expect(ready).toHaveBeenCalledOnce();
    expect(JSON.parse((fetchImpl as ReturnType<typeof vi.fn>).mock.calls[0][1]?.body as string)).toEqual({
      initData: 'bridge-init-data',
    });
    expect(tokenStore.get()).toBe('issued-token');
  });

  it('throws MissingInitDataError when no init data is available', async () => {
    const client = new ApiClient({ tokenStore: memoryStore(), fetchImpl: vi.fn() });

    await expect(bootstrapAuth(client, { webApp: { initData: '' } })).rejects.toBeInstanceOf(
      MissingInitDataError,
    );
  });
});
