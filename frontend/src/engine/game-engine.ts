/**
 * Game Engine runtime (Requirements 3.1, 3.2, 3.3, 3.4, 6.1, 8.1).
 *
 * The engine is the single broker between the platform and an individual
 * `GameModule`. It:
 *   - dynamically imports a game's chunk and mounts it into an in-feed
 *     container (Req 3.1),
 *   - shows a rules / start prompt before play begins (Req 3.2),
 *   - runs the frame loop and measures an AUTHORITATIVE `playTimeMs` using its
 *     own clock (never trusting the game's self-reported time) for anti-cheat
 *     (Req 15 / signed submission),
 *   - issues a single-use, per-session nonce,
 *   - on game over surfaces the final score with replay / back / share controls
 *     (Req 3.3, 3.4, 8.1),
 *   - submits a signed score to the Score Service (Req 6.1).
 *
 * It is intentionally framework-agnostic: a React view (or any other shell)
 * subscribes to state changes and drives the public methods. Collaborators
 * (asset loader, module cache, clock, RNG, nonce source, signer, submitter)
 * are injected so the runtime is fully testable without a real network or DOM.
 *
 * The cache-aware AssetLoader and GameModule chunk cache are CONSUMED here via
 * their interfaces; their implementations live in `asset-loader.ts` and
 * `module-cache.ts` and are owned elsewhere.
 */
import type {
  AssetLoader,
  GameInstance,
  GameMeta,
  GameModule,
  GameResult,
  ScoreSubmission,
  ScoreSubmissionResult,
} from '@tmg/shared-types';
import { GameModuleCache, type GameModuleImporter } from './module-cache';

/** Monotonic-ish clock used for authoritative play-time measurement. */
export type Now = () => number;

/** Schedules a frame callback (RAF-like); returns a cancel handle. */
export type RequestFrame = (cb: (timestamp: number) => void) => number;
export type CancelFrame = (handle: number) => void;

/** The fields signed for a score submission (anti-cheat, see design Score Service). */
export interface ScoreSignaturePayload {
  playerId: string;
  gameId: string;
  score: number;
  playTimeMs: number;
  nonce: string;
}

/** Produces the submission signature over the canonical payload. */
export interface ScoreSigner {
  sign(payload: ScoreSignaturePayload): Promise<string> | string;
}

/** Sends a signed score to the backend Score Service (`POST /scores`). */
export interface ScoreSubmitter {
  submit(submission: ScoreSubmission): Promise<ScoreSubmissionResult>;
}

/** Lifecycle states the engine moves through for a single play session. */
export type EngineStatus =
  | 'idle' // nothing loaded
  | 'loading' // importing the game chunk
  | 'prompt' // rules / start prompt shown, awaiting begin (Req 3.2)
  | 'running' // frame loop active, game in play
  | 'paused' // play suspended, clock stopped
  | 'gameover' // final score shown with controls (Req 3.3, 3.4)
  | 'submitting' // score being sent to Score Service (Req 6.1)
  | 'error';

/** Immutable snapshot of engine state for subscribers (e.g., a React view). */
export interface EngineState {
  status: EngineStatus;
  gameId: string | null;
  meta: GameMeta | null;
  /** Live in-play score reported via `onScore`. */
  currentScore: number;
  /** Final score once the session ends (Req 3.3). */
  finalScore: number | null;
  /** Authoritative, engine-measured play time in ms (anti-cheat). */
  playTimeMs: number | null;
  /** Single-use nonce issued for this play session. */
  nonce: string | null;
  /** Result returned by the Score Service after submission (Req 6.1). */
  submission: ScoreSubmissionResult | null;
  /** True while the score submission is in flight. */
  submitting: boolean;
  /** Human-readable error, if any. */
  error: string | null;
}

export interface GameEngineOptions {
  /** Authenticated player id, included in the signed payload. */
  playerId: string;
  /** Signs the canonical score payload (injected; key strategy is external). */
  signer: ScoreSigner;
  /** Submits the signed score to the backend Score Service. */
  submitter: ScoreSubmitter;
  /** Cache-aware asset loader passed to games (Req 4.4). Consumed via interface. */
  assetLoader: AssetLoader;
  /** Session-scoped GameModule chunk cache (Req 4.4). Defaults to a fresh cache. */
  moduleCache?: GameModuleCache;
  /** Clock for authoritative play-time measurement. Defaults to performance/Date. */
  now?: Now;
  /** Per-session nonce source. Defaults to a crypto-backed UUID. */
  nonceSource?: () => string;
  /** Frame scheduler for the run loop. Defaults to requestAnimationFrame. */
  requestFrame?: RequestFrame;
  /** Cancels a scheduled frame. Defaults to cancelAnimationFrame. */
  cancelFrame?: CancelFrame;
  /** Invoked when the player chooses to return to the feed (Req 3.4). */
  onExit?: () => void;
  /** Invoked when the player activates the share control (Req 8.1). */
  onShare?: (info: { gameId: string; score: number }) => void;
  /**
   * Invoked once a session ends and the score submission settles (Req 6.1).
   * Lets the shell refresh the leaderboard display and check ad eligibility
   * after a game (Req 9.1, 11.1). `submission` is null when no score could be
   * submitted (e.g. submission failed or the session lacked a nonce).
   */
  onResult?: (info: {
    gameId: string;
    score: number;
    submission: ScoreSubmissionResult | null;
  }) => void;
}

/** Tracks active play time, excluding paused intervals (authoritative). */
class PlayClock {
  private accumulatedMs = 0;
  private runningSince: number | null = null;

  constructor(private readonly now: Now) {}

  start(): void {
    this.accumulatedMs = 0;
    this.runningSince = this.now();
  }

  pause(): void {
    if (this.runningSince !== null) {
      this.accumulatedMs += this.now() - this.runningSince;
      this.runningSince = null;
    }
  }

  resume(): void {
    if (this.runningSince === null) {
      this.runningSince = this.now();
    }
  }

  elapsedMs(): number {
    let total = this.accumulatedMs;
    if (this.runningSince !== null) {
      total += this.now() - this.runningSince;
    }
    return Math.max(0, Math.round(total));
  }

  stop(): number {
    this.pause();
    return this.elapsedMs();
  }
}

/** Deterministic, seeded RNG (mulberry32) for fairness/replays via GameContext. */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Derive a numeric seed from an arbitrary string (the session nonce). */
function seedFromString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Default high-resolution clock, falling back to Date.now where needed. */
function defaultNow(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

/** Default crypto-backed nonce source with a non-secure fallback. */
function defaultNonceSource(): string {
  const cryptoObj =
    typeof globalThis !== 'undefined' ? (globalThis.crypto as Crypto | undefined) : undefined;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `nonce-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * The Game Engine runtime controller.
 *
 * Typical flow:
 *   await engine.load(gameId, () => import('../games/tap-rush'))  // -> 'prompt'
 *   engine.beginPlay()                                            // -> 'running'
 *   // ...game calls ctx.onScore / ctx.onGameOver...
 *   // engine auto-submits the signed score                      // -> 'gameover'
 *   engine.replay() / engine.back() / engine.share()
 */
export class GameEngine {
  private readonly options: Required<
    Pick<GameEngineOptions, 'playerId' | 'signer' | 'submitter' | 'assetLoader'>
  > &
    GameEngineOptions;

  private readonly moduleCache: GameModuleCache;
  private readonly now: Now;
  private readonly nonceSource: () => string;
  private readonly requestFrame: RequestFrame;
  private readonly cancelFrame: CancelFrame;
  private readonly clock: PlayClock;

  private container: HTMLElement | null = null;
  private module: GameModule | null = null;
  private instance: GameInstance | null = null;
  private frameHandle: number | null = null;

  private state: EngineState = {
    status: 'idle',
    gameId: null,
    meta: null,
    currentScore: 0,
    finalScore: null,
    playTimeMs: null,
    nonce: null,
    submission: null,
    submitting: false,
    error: null,
  };

  private readonly listeners = new Set<(state: EngineState) => void>();

  constructor(options: GameEngineOptions) {
    this.options = options;
    this.moduleCache = options.moduleCache ?? new GameModuleCache();
    this.now = options.now ?? defaultNow;
    this.nonceSource = options.nonceSource ?? defaultNonceSource;
    this.requestFrame =
      options.requestFrame ??
      ((cb) =>
        typeof requestAnimationFrame !== 'undefined'
          ? requestAnimationFrame(cb)
          : (setTimeout(() => cb(this.now()), 16) as unknown as number));
    this.cancelFrame =
      options.cancelFrame ??
      ((handle) => {
        if (typeof cancelAnimationFrame !== 'undefined') {
          cancelAnimationFrame(handle);
        } else {
          clearTimeout(handle as unknown as ReturnType<typeof setTimeout>);
        }
      });
    this.clock = new PlayClock(this.now);
  }

  /** Current immutable state snapshot. */
  getState(): EngineState {
    return this.state;
  }

  /** Subscribe to state changes; returns an unsubscribe function. */
  subscribe(listener: (state: EngineState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Load and prepare a game for play (Req 3.1). Dynamically imports the chunk
   * (reusing the session module cache), records its meta, and moves to the
   * rules / start prompt (Req 3.2). Mounting happens in `beginPlay`.
   */
  async load(gameId: string, importer: GameModuleImporter, container: HTMLElement): Promise<void> {
    this.teardownInstance();
    this.container = container;
    this.setState({
      status: 'loading',
      gameId,
      meta: null,
      currentScore: 0,
      finalScore: null,
      playTimeMs: null,
      nonce: null,
      submission: null,
      submitting: false,
      error: null,
    });

    try {
      const module = await this.moduleCache.load(gameId, importer);
      this.module = module;
      // Rules / start prompt shown before the frame loop runs (Req 3.2).
      this.setState({ status: 'prompt', meta: module.meta });
    } catch (err) {
      this.module = null;
      this.setState({ status: 'error', error: toMessage(err) });
    }
  }

  /**
   * Begin a play session: issue a per-session nonce, mount the game into the
   * container, start the authoritative play clock, and run the frame loop.
   */
  beginPlay(): void {
    if (!this.module || !this.container) {
      this.setState({ status: 'error', error: 'No game loaded' });
      return;
    }
    if (this.state.status === 'running') {
      return;
    }

    this.teardownInstance();

    // Single-use nonce issued per play session (anti-cheat / signed submit).
    const nonce = this.nonceSource();
    const rng = createSeededRng(seedFromString(nonce));
    this.clock.start();

    this.setState({
      status: 'running',
      nonce,
      currentScore: 0,
      finalScore: null,
      playTimeMs: null,
      submission: null,
      submitting: false,
      error: null,
    });

    const ctx = {
      container: this.container,
      assets: this.options.assetLoader as AssetLoader,
      rng,
      onReady: () => {
        // Marks asset/setup readiness baseline (Req 4.1). Play time is measured
        // by the engine from mount via its own clock, independent of the game's
        // own reporting, so no game-controlled timestamp is trusted here.
      },
      onScore: (current: number) => {
        if (this.state.status === 'running' || this.state.status === 'paused') {
          this.setState({ currentScore: current });
        }
      },
      onGameOver: (result: GameResult) => {
        void this.handleGameOver(result);
      },
    };

    try {
      this.instance = this.module.mount(ctx);
      this.startFrameLoop();
    } catch (err) {
      this.clock.stop();
      this.setState({ status: 'error', error: toMessage(err) });
    }
  }

  /** Suspend play; stops the clock and the frame loop, pauses the game. */
  pause(): void {
    if (this.state.status !== 'running') {
      return;
    }
    this.clock.pause();
    this.stopFrameLoop();
    this.instance?.pause();
    this.setState({ status: 'paused' });
  }

  /** Resume a paused session; restarts the clock and frame loop. */
  resume(): void {
    if (this.state.status !== 'paused') {
      return;
    }
    this.clock.resume();
    this.instance?.resume();
    this.startFrameLoop();
    this.setState({ status: 'running' });
  }

  /** Replay the same game (Req 3.4); reuses the cached module, fresh nonce. */
  replay(): void {
    if (!this.module) {
      return;
    }
    this.beginPlay();
  }

  /** Return to the feed (Req 3.4); frees the instance and notifies the shell. */
  back(): void {
    this.teardownInstance();
    this.setState({ status: 'idle' });
    this.options.onExit?.();
  }

  /** Share the result to a Telegram chat (Req 8.1); delegates to the shell. */
  share(): void {
    const { gameId, finalScore } = this.state;
    if (gameId === null || finalScore === null) {
      return;
    }
    this.options.onShare?.({ gameId, score: finalScore });
  }

  /** Tear down everything (e.g., when unmounting the view). */
  dispose(): void {
    this.teardownInstance();
    this.listeners.clear();
  }

  // --- internals -----------------------------------------------------------

  private async handleGameOver(result: GameResult): Promise<void> {
    if (this.state.status !== 'running' && this.state.status !== 'paused') {
      return;
    }

    // Authoritative play time is the engine's measurement, NOT the game's.
    const playTimeMs = this.clock.stop();
    this.stopFrameLoop();
    this.instance?.pause();

    const finalScore = result.score;
    const gameId = this.state.gameId;
    const nonce = this.state.nonce;

    // Show the final score with controls immediately (Req 3.3, 3.4).
    this.setState({
      status: 'gameover',
      finalScore,
      playTimeMs,
      currentScore: finalScore,
    });

    if (!gameId || !nonce) {
      // No signed submission possible; still notify the shell so it can react
      // (e.g. show the leaderboard) using whatever final score we have.
      this.options.onResult?.({ gameId: gameId ?? '', score: finalScore, submission: null });
      return;
    }

    // Auto-submit the signed score to the Score Service (Req 6.1).
    await this.submitScore({ gameId, score: finalScore, playTimeMs, nonce });

    // Notify the shell after the submission settles so it can refresh the
    // leaderboard display and check ad eligibility (Req 9.1, 11.1).
    this.options.onResult?.({
      gameId,
      score: finalScore,
      submission: this.state.submission,
    });
  }

  private async submitScore(args: {
    gameId: string;
    score: number;
    playTimeMs: number;
    nonce: string;
  }): Promise<void> {
    this.setState({ status: 'submitting', submitting: true, error: null });
    try {
      const signature = await this.options.signer.sign({
        playerId: this.options.playerId,
        gameId: args.gameId,
        score: args.score,
        playTimeMs: args.playTimeMs,
        nonce: args.nonce,
      });

      const submission: ScoreSubmission = {
        gameId: args.gameId,
        score: args.score,
        playTimeMs: args.playTimeMs,
        sessionNonce: args.nonce,
        signature,
      };

      const submissionResult = await this.options.submitter.submit(submission);
      this.setState({
        status: 'gameover',
        submitting: false,
        submission: submissionResult,
      });
    } catch (err) {
      // A failed submission must not lose the result UI; surface the error but
      // keep the final score and controls visible (Req 3.3, 3.4).
      this.setState({
        status: 'gameover',
        submitting: false,
        error: toMessage(err),
      });
    }
  }

  private startFrameLoop(): void {
    if (this.frameHandle !== null) {
      return;
    }
    const tick = (): void => {
      if (this.state.status !== 'running') {
        this.frameHandle = null;
        return;
      }
      // The engine drives a heartbeat frame loop while the game runs; the game
      // renders within its own mounted instance. The loop also keeps the
      // authoritative clock the single source of play-time truth.
      this.frameHandle = this.requestFrame(tick);
    };
    this.frameHandle = this.requestFrame(tick);
  }

  private stopFrameLoop(): void {
    if (this.frameHandle !== null) {
      this.cancelFrame(this.frameHandle);
      this.frameHandle = null;
    }
  }

  private teardownInstance(): void {
    this.stopFrameLoop();
    if (this.instance) {
      try {
        this.instance.destroy();
      } catch {
        // Destroying a game must never throw out of the engine.
      }
      this.instance = null;
    }
    if (this.container) {
      this.container.replaceChildren();
    }
  }

  private setState(patch: Partial<EngineState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }
}

function toMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}

/** Convenience factory mirroring the constructor. */
export function createGameEngine(options: GameEngineOptions): GameEngine {
  return new GameEngine(options);
}
