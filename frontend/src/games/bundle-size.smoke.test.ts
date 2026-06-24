// @vitest-environment node
/**
 * Per-game bundle-size smoke test (Task 14.6).
 *
 * Requirement 4.2: "THE initial download payload of any single Game SHALL NOT
 * exceed 2 megabytes." Every launch game is a code-split chunk that the engine
 * loads on demand via dynamic `import('../games/<gameId>')`, so the initial
 * download payload for a single game is essentially that game's own JS chunk.
 *
 * Rather than depend on a pre-existing `vite build` output (which may be stale
 * or absent), this test deterministically bundles each game entry with esbuild
 * exactly as a production code-split chunk would be produced:
 *   - `bundle: true`  — inline the game's local runtime deps (`_shared/*`) just
 *     like Rollup/Vite would when emitting the chunk.
 *   - `minify: true`  — match the production minification Vite applies.
 *   - `@tmg/shared-types` is marked external because the game imports only
 *     *types* from it (erased at build time), so it contributes 0 bytes.
 *
 * The measured byte length of the bundled+minified chunk is then asserted to be
 * within the 2 MB budget. This is self-contained and deterministic: it always
 * reflects the current source and does not require a prior build step.
 */
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

const GAMES_DIR = dirname(fileURLToPath(import.meta.url));

/** The 2 MB per-game budget from Requirement 4.2 (megabytes = 1024 * 1024). */
const MAX_CHUNK_BYTES = 2 * 1024 * 1024;

/** All 50 launch games; each is its own code-split chunk under `<gameId>/index.ts`. */
const GAME_IDS = [
  'tap-rush',
  'color-match',
  'stack-tower',
  'flappy-dot',
  '2048-mini',
  'memory-flip',
  'reaction-time',
  'snake-classic',
  'brick-breaker',
  'word-chain',
  'math-blitz',
  'rhythm-tap',
  'maze-runner',
  'balloon-pop',
  'sky-jump',
  'simon-says',
  'dodge-storm',
  'precision-ring',
  'tile-tap',
  'bubble-shoot',
  // Wave 2 (21–50)
  'whack-a-mole',
  'laser-dodge',
  'quick-draw',
  'fruit-slash',
  'circle-pulse',
  'space-shooter',
  'lane-runner',
  'asteroid-belt',
  'helix-drop',
  'jetpack-dash',
  'gravity-flip',
  'tower-climb',
  'knife-hit',
  'perfect-park',
  'rope-cut',
  'bounce-ball',
  'sliding-puzzle',
  'color-flood',
  'number-merge',
  'pipe-connect',
  'mahjong-match',
  'sudoku-mini',
  'sequence-recall',
  'spot-difference',
  'maze-memory',
  'word-guess',
  'anagram-rush',
  'typing-sprint',
  'beat-runner',
  'piano-cascade',
  // Wave 3 (avatar showcase)
  'ninja-run',
  'hungry-blob',
] as const;

/** Bundle a single game entry the way a production code-split chunk is built. */
async function bundledChunkBytes(gameId: string): Promise<number> {
  const result = await build({
    entryPoints: [join(GAMES_DIR, gameId, 'index.ts')],
    bundle: true,
    minify: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2021',
    write: false,
    // Type-only dependency: erased at build time, contributes no runtime bytes.
    external: ['@tmg/shared-types'],
    logLevel: 'silent',
  });
  return result.outputFiles.reduce((total, file) => total + file.contents.byteLength, 0);
}

describe('per-game bundle size (Req 4.2)', () => {
  it.each(GAME_IDS)('chunk for "%s" is at most 2 MB', async (gameId) => {
    const bytes = await bundledChunkBytes(gameId);
    expect(bytes).toBeGreaterThan(0);
    expect(bytes).toBeLessThanOrEqual(MAX_CHUNK_BYTES);
  });
});
