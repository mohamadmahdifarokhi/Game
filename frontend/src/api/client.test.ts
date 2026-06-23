import { describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError, type FetchLike } from './client';
import { TokenStore } from './token-store';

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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('ApiClient', () => {
  it('attaches the bearer token to authenticated REST calls (Req 1.7)', async () => {
    const tokenStore = memoryStore();
    tokenStore.set('session-123');
    const fetchImpl = vi.fn<Parameters<FetchLike>, ReturnType<FetchLike>>(() =>
      Promise.resolve(jsonResponse({ ok: true })),
    );
    const client = new ApiClient({ baseUrl: 'https://api.test', tokenStore, fetchImpl });

    await client.get('/games');

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://api.test/games');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer session-123');
  });

  it('omits Authorization when skipAuth is set (auth bootstrap call)', async () => {
    const tokenStore = memoryStore();
    tokenStore.set('stale');
    const fetchImpl = vi.fn<Parameters<FetchLike>, ReturnType<FetchLike>>(() =>
      Promise.resolve(jsonResponse({ ok: true })),
    );
    const client = new ApiClient({ baseUrl: 'https://api.test', tokenStore, fetchImpl });

    await client.post('/auth/telegram', { initData: 'x' }, { skipAuth: true });

    const init = fetchImpl.mock.calls[0][1];
    expect((init?.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('throws ApiError with status and parsed body on non-2xx', async () => {
    const fetchImpl = vi.fn(() =>
      Promise.resolve(jsonResponse({ error: 'INVALID_SESSION' }, 401)),
    );
    const client = new ApiClient({ baseUrl: '', tokenStore: memoryStore(), fetchImpl });

    await expect(client.get('/games')).rejects.toMatchObject({
      status: 401,
      body: { error: 'INVALID_SESSION' },
    });
    await expect(client.get('/games')).rejects.toBeInstanceOf(ApiError);
  });

  it('exposes the WebSocket auth payload from the token store', () => {
    const tokenStore = memoryStore();
    tokenStore.set('ws-token');
    const client = new ApiClient({ tokenStore, fetchImpl: vi.fn() });

    expect(client.wsAuth()).toEqual({ token: 'ws-token' });
  });
});
