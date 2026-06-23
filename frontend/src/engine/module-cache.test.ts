import { describe, expect, it, vi } from 'vitest';
import type { GameModule } from '@tmg/shared-types';
import { GameModuleCache } from './module-cache';

function fakeModule(id: string): GameModule {
  return {
    meta: {
      id,
      name: id,
      category: 'reflex',
      scoreRange: { min: 0, max: 100 },
      higherIsBetter: true,
    },
    mount: () => ({ pause() {}, resume() {}, destroy() {} }),
  };
}

describe('GameModuleCache', () => {
  it('invokes the importer once on first load', async () => {
    const cache = new GameModuleCache();
    const importer = vi.fn(() => Promise.resolve(fakeModule('tap-rush')));

    const module = await cache.load('tap-rush', importer);

    expect(module.meta.id).toBe('tap-rush');
    expect(importer).toHaveBeenCalledTimes(1);
    expect(cache.importCount).toBe(1);
  });

  it('reuses the cached module without re-importing (Req 4.4)', async () => {
    const cache = new GameModuleCache();
    const importer = vi.fn(() => Promise.resolve(fakeModule('tap-rush')));

    const first = await cache.load('tap-rush', importer);
    const second = await cache.load('tap-rush', importer);

    expect(second).toBe(first);
    expect(importer).toHaveBeenCalledTimes(1);
    expect(cache.has('tap-rush')).toBe(true);
  });

  it('resolves modules exported under a default key', async () => {
    const cache = new GameModuleCache();
    const module = await cache.load('snake', () =>
      Promise.resolve({ default: fakeModule('snake') }),
    );
    expect(module.meta.id).toBe('snake');
  });

  it('de-duplicates concurrent loads of the same id', async () => {
    const cache = new GameModuleCache();
    const importer = vi.fn(() => Promise.resolve(fakeModule('flappy-dot')));

    const [a, b] = await Promise.all([
      cache.load('flappy-dot', importer),
      cache.load('flappy-dot', importer),
    ]);

    expect(a).toBe(b);
    expect(importer).toHaveBeenCalledTimes(1);
  });

  it('caches modules independently per game id', async () => {
    const cache = new GameModuleCache();
    await cache.load('a', () => Promise.resolve(fakeModule('a')));
    await cache.load('b', () => Promise.resolve(fakeModule('b')));
    expect(cache.importCount).toBe(2);
  });

  it('does not cache a failed import', async () => {
    const cache = new GameModuleCache();
    let attempt = 0;
    const importer = () => {
      attempt += 1;
      if (attempt === 1) return Promise.reject(new Error('chunk load failed'));
      return Promise.resolve(fakeModule('x'));
    };

    await expect(cache.load('x', importer)).rejects.toThrow('chunk load failed');
    expect(cache.has('x')).toBe(false);

    const module = await cache.load('x', importer);
    expect(module.meta.id).toBe('x');
    expect(cache.importCount).toBe(2);
  });
});
