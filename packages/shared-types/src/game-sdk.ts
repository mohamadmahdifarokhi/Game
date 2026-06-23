/**
 * Game SDK contract implemented by every mini-game on the platform.
 * This is the single integration surface a game author needs; the feed,
 * scoring, leaderboards, and sharing treat all games uniformly through it.
 */

export type GameCategory =
  | 'reflex'
  | 'puzzle'
  | 'arcade'
  | 'memory'
  | 'precision'
  | 'word'
  | 'rhythm';

export interface GameMeta {
  /** Stable game id, matches the catalog record. */
  id: string;
  name: string;
  category: GameCategory;
  /** Declared scoring bounds used for client-side sanity (server is source of truth). */
  scoreRange: { min: number; max: number };
  higherIsBetter: boolean;
}

export interface GameResult {
  score: number;
  /** Engine overrides playTimeMs with its own measurement before submission. */
  meta?: Record<string, number | string | boolean>;
}

export interface AssetLoader {
  /** Cache-aware asset loading; repeated requests resolve from cache. */
  load(url: string): Promise<unknown>;
}

export interface GameContext {
  container: HTMLElement;
  assets: AssetLoader;
  /** Seeded RNG for fairness/replays. */
  rng: () => number;
  /** Engine starts the <2s timer baseline. */
  onReady: () => void;
  /** Live score, used for multiplayer streams. */
  onScore: (current: number) => void;
  /** Called by the game when the session ends. */
  onGameOver: (result: GameResult) => void;
}

export interface GameInstance {
  pause(): void;
  resume(): void;
  /** Engine calls on back/replay to free memory. */
  destroy(): void;
}

export interface GameModule {
  readonly meta: GameMeta;
  /** Called by the Game Engine to start a play session in the provided container. */
  mount(ctx: GameContext): GameInstance;
}
