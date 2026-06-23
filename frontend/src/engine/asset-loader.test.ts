import { describe, expect, it, vi } from 'vitest';
import { SessionAssetLoader, type FetchLike } from './asset-loader';

/** Build a fake fetch that counts calls and returns a per-URL payload. */
function makeFetch(): { fetch: FetchLike; calls: () => string[] } {
  const calls: string[] = [];
  const fetch: FetchLike = (url: string) => {
    calls.push(url);
    return Promise.resolve({
      ok: true,
      status: 200,
      blob: () => Promise.resolve(`blob:${url}`),
    });
  };
  return { fetch, calls: () => calls };
}

describe('SessionAssetLoader', () => {
  it('fetches an asset once on first load', async () => {
    const { fetch, calls } = makeFetch();
    const loader = new SessionAssetLoader({ fetchImpl: fetch });

    const result = await loader.load('/a.png');

    expect(result).toBe('blob:/a.png');
    expect(calls()).toEqual(['/a.png']);
    expect(loader.networkFetchCount).toBe(1);
  });

  it('reuses the cached asset without re-fetching (Req 4.4)', async () => {
    const { fetch, calls } = makeFetch();
    const loader = new SessionAssetLoader({ fetchImpl: fetch });

    const first = await loader.load('/a.png');
    const second = await loader.load('/a.png');

    expect(second).toBe(first);
    expect(calls()).toEqual(['/a.png']); // exactly one network fetch
    expect(loader.networkFetchCount).toBe(1);
    expect(loader.has('/a.png')).toBe(true);
  });

  it('de-duplicates concurrent loads of the same url', async () => {
    const fetchImpl = vi.fn<Parameters<FetchLike>, ReturnType<FetchLike>>(
      (url: string) =>
        Promise.resolve({
          ok: true,
          status: 200,
          blob: () => Promise.resolve(`blob:${url}`),
        }),
    );
    const loader = new SessionAssetLoader({ fetchImpl });

    const [a, b] = await Promise.all([loader.load('/x'), loader.load('/x')]);

    expect(a).toBe(b);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('fetches distinct urls separately', async () => {
    const { fetch, calls } = makeFetch();
    const loader = new SessionAssetLoader({ fetchImpl: fetch });

    await loader.load('/a');
    await loader.load('/b');

    expect(calls()).toEqual(['/a', '/b']);
    expect(loader.networkFetchCount).toBe(2);
  });

  it('does not cache failed loads and retries on next request', async () => {
    let attempt = 0;
    const fetchImpl: FetchLike = (url: string) => {
      attempt += 1;
      if (attempt === 1) {
        return Promise.resolve({ ok: false, status: 500, blob: () => Promise.resolve(null) });
      }
      return Promise.resolve({ ok: true, status: 200, blob: () => Promise.resolve(`blob:${url}`) });
    };
    const loader = new SessionAssetLoader({ fetchImpl });

    await expect(loader.load('/a')).rejects.toThrow(/HTTP 500/);
    expect(loader.has('/a')).toBe(false);

    const ok = await loader.load('/a');
    expect(ok).toBe('blob:/a');
    expect(loader.networkFetchCount).toBe(2);
  });

  it('clear() drops the cache so the next load re-fetches', async () => {
    const { fetch, calls } = makeFetch();
    const loader = new SessionAssetLoader({ fetchImpl: fetch });

    await loader.load('/a');
    loader.clear();
    await loader.load('/a');

    expect(calls()).toEqual(['/a', '/a']);
  });
});
