/**
 * Catalog-to-engine importer registry (Req 3.1, 5.5, 4.2).
 *
 * Maps every catalog `gameId` to a static dynamic-`import()` of that game's
 * code-split chunk. Because each value is a literal `import('./<id>')`, Vite
 * can statically analyse and code-split every game into its own chunk (Req 4.2)
 * while the Game_Engine resolves the selected game at runtime by id (Req 3.1).
 *
 * Each chunk default-exports a `GameModule` (Req 5.5); the engine's module
 * cache normalises the `{ default }` / direct shapes.
 */
import type { GameModule } from '@tmg/shared-types';
import type { GameModuleImporter } from '../engine/module-cache';

/** A statically-analysable importer for one game chunk. */
type ChunkImporter = () => Promise<{ default: GameModule }>;

/**
 * Registry of all 50 launch games. Keys MUST match the catalog `gameId` and
 * the game's `meta.id`. Values are literal dynamic imports so Vite splits each
 * game into its own chunk.
 */
export const GAME_IMPORTERS: Readonly<Record<string, ChunkImporter>> = {
  // Reflex
  'tap-rush': () => import('./tap-rush'),
  'color-match': () => import('./color-match'),
  'reaction-time': () => import('./reaction-time'),
  'balloon-pop': () => import('./balloon-pop'),
  'dodge-storm': () => import('./dodge-storm'),
  // Arcade
  'flappy-dot': () => import('./flappy-dot'),
  'snake-classic': () => import('./snake-classic'),
  'brick-breaker': () => import('./brick-breaker'),
  'sky-jump': () => import('./sky-jump'),
  'bubble-shoot': () => import('./bubble-shoot'),
  // Puzzle
  '2048-mini': () => import('./2048-mini'),
  'math-blitz': () => import('./math-blitz'),
  'maze-runner': () => import('./maze-runner'),
  // Precision
  'stack-tower': () => import('./stack-tower'),
  'precision-ring': () => import('./precision-ring'),
  'tile-tap': () => import('./tile-tap'),
  // Memory / word / rhythm
  'memory-flip': () => import('./memory-flip'),
  'simon-says': () => import('./simon-says'),
  'word-chain': () => import('./word-chain'),
  'rhythm-tap': () => import('./rhythm-tap'),

  // --- Wave 2 (games 21–50) ------------------------------------------------
  // Reflex
  'whack-a-mole': () => import('./whack-a-mole'),
  'laser-dodge': () => import('./laser-dodge'),
  'quick-draw': () => import('./quick-draw'),
  'fruit-slash': () => import('./fruit-slash'),
  'circle-pulse': () => import('./circle-pulse'),
  // Arcade
  'space-shooter': () => import('./space-shooter'),
  'lane-runner': () => import('./lane-runner'),
  'asteroid-belt': () => import('./asteroid-belt'),
  'helix-drop': () => import('./helix-drop'),
  'jetpack-dash': () => import('./jetpack-dash'),
  'gravity-flip': () => import('./gravity-flip'),
  'tower-climb': () => import('./tower-climb'),
  // Precision
  'knife-hit': () => import('./knife-hit'),
  'perfect-park': () => import('./perfect-park'),
  'rope-cut': () => import('./rope-cut'),
  'bounce-ball': () => import('./bounce-ball'),
  // Puzzle
  'sliding-puzzle': () => import('./sliding-puzzle'),
  'color-flood': () => import('./color-flood'),
  'number-merge': () => import('./number-merge'),
  'pipe-connect': () => import('./pipe-connect'),
  'mahjong-match': () => import('./mahjong-match'),
  'sudoku-mini': () => import('./sudoku-mini'),
  // Memory
  'sequence-recall': () => import('./sequence-recall'),
  'spot-difference': () => import('./spot-difference'),
  'maze-memory': () => import('./maze-memory'),
  // Word
  'word-guess': () => import('./word-guess'),
  'anagram-rush': () => import('./anagram-rush'),
  'typing-sprint': () => import('./typing-sprint'),
  // Rhythm
  'beat-runner': () => import('./beat-runner'),
  'piano-cascade': () => import('./piano-cascade'),

  // --- Wave 3: character/avatar showcase games -----------------------------
  'ninja-run': () => import('./ninja-run'),
  'hungry-blob': () => import('./hungry-blob'),
};

/** The set of registered game ids (stable order matches the registry above). */
export const REGISTERED_GAME_IDS: readonly string[] = Object.keys(GAME_IMPORTERS);

/** True when a game id has a registered chunk importer. */
export function isRegisteredGame(gameId: string): boolean {
  return Object.prototype.hasOwnProperty.call(GAME_IMPORTERS, gameId);
}

/**
 * Resolves the engine `GameModuleImporter` for a catalog game id, or `null`
 * when the id is not registered (so the shell can surface a clear error rather
 * than dynamic-importing a missing chunk).
 */
export function getGameImporter(gameId: string): GameModuleImporter | null {
  const importer = GAME_IMPORTERS[gameId];
  return importer ? () => importer() : null;
}
