/**
 * Deterministic game-rule core (task 5.9). Shared verbatim between the client
 * (which runs the rule live) and the server (which re-runs it from the same
 * `serverSeed` + recorded `inputLog` to recompute the authoritative score).
 *
 * Everything here is pure and seed-driven: given the same `serverSeed` and the
 * same `inputLog`, a rule always returns the same score. This is what lets the
 * server reject any submission whose claimed score (or input log) does not
 * reproduce when replayed (Req 6.2, 15.1, 15.2).
 */

/**
 * Per-game anti-cheat validation strategy (task 5.9):
 *
 * - `replay`    — deterministic games whose score the server recomputes by
 *   re-running the shared rule with `serverSeed` + `inputLog`.
 * - `heuristic` — physics / non-deterministic games that fall back to the
 *   range + play-time + signature heuristics only.
 */
export type ValidationMode = 'replay' | 'heuristic';

/** Default validation mode so existing games stay on the heuristic path. */
export const DEFAULT_VALIDATION_MODE: ValidationMode = 'heuristic';

/**
 * A single timestamped input event in a play session. `t` is milliseconds from
 * session start; the optional `type`/`value` carry the game-specific payload
 * (e.g. which lane was tapped). The log is intentionally compact so it can be
 * submitted alongside the score instead of trusting the raw score.
 */
export interface InputEvent {
  /** Milliseconds from session start; the log must be non-decreasing in `t`. */
  t: number;
  /** Optional input kind (e.g. `'tap'`). */
  type?: string;
  /** Optional numeric payload (e.g. lane index or magnitude). */
  value?: number;
}

/** A compact, ordered log of a session's input events. */
export type InputLog = InputEvent[];

/**
 * The deterministic game-rule contract: a pure function that maps a server seed
 * and an input log to a score. Implementations MUST be deterministic and free
 * of side effects so client and server agree exactly.
 */
export type GameRule = (serverSeed: string, inputLog: InputLog) => number;

/** FNV-1a hash of a seed string into a 32-bit unsigned integer. */
function hashSeed(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * mulberry32: a tiny, fast, fully deterministic 32-bit PRNG. Returns a function
 * yielding floats in `[0, 1)`. Shared by both sides so the seeded sequence is
 * identical everywhere.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function next(): number {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Number of lanes in the deterministic `tap-rush` rule. */
export const TAP_RUSH_LANES = 4;

/**
 * Deterministic rule for a `tap-rush`-style game. The seed drives a sequence of
 * "correct" lanes; each `tap` event scores a point when its `value` matches the
 * expected lane for that position. The seeded RNG advances once per event so
 * the expected-lane sequence depends only on the seed and the number of events
 * — identical on client and server.
 */
export const tapRushRule: GameRule = (serverSeed, inputLog) => {
  const rng = mulberry32(hashSeed(serverSeed));
  let score = 0;
  for (const event of inputLog) {
    const expectedLane = Math.floor(rng() * TAP_RUSH_LANES);
    if (event.type === 'tap' && event.value === expectedLane) {
      score += 1;
    }
  }
  return score;
};

/** Maximum score awarded for an instant reaction in the `reaction-time` rule. */
export const REACTION_TIME_MAX_SCORE = 1000;

/**
 * Deterministic rule for a `reaction-time`-style game. The seed fixes the "go"
 * signal time; the player's first `tap` after the signal scores
 * `REACTION_TIME_MAX_SCORE` minus the reaction delay (floored at 0). A tap
 * before the signal (a guess) scores 0.
 */
export const reactionTimeRule: GameRule = (serverSeed, inputLog) => {
  const rng = mulberry32(hashSeed(serverSeed));
  const goTime = 500 + Math.floor(rng() * 2000);
  const tap = inputLog.find((event) => event.type === 'tap');
  if (!tap || tap.t < goTime) {
    return 0;
  }
  const reaction = tap.t - goTime;
  return Math.max(0, REACTION_TIME_MAX_SCORE - reaction);
};

/**
 * Registry mapping a `gameId` to its deterministic rule. Only games listed here
 * can run on the `replay` validation path; everything else uses `heuristic`.
 */
export const GAME_RULES: Readonly<Record<string, GameRule>> = {
  'tap-rush': tapRushRule,
  'reaction-time': reactionTimeRule,
};

/** Resolves the deterministic rule for a game id, or `undefined` if none. */
export function getGameRule(gameId: string): GameRule | undefined {
  return GAME_RULES[gameId];
}
