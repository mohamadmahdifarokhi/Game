/**
 * Pure, side-effect-free statistical shadow-ban quarantine logic (task 5.13,
 * Req 9.1, 9.3, 15.2). Kept separate from the service so the rolling-window
 * sampling, percentile-threshold computation, quarantine decision, and the
 * public/submitter leaderboard partition views can be unit and property tested
 * in isolation (Property 34, task 5.14).
 *
 * The idea: maintain a rolling per-game score distribution and treat any score
 * beyond a configured high percentile (e.g. p99.9) as statistically suspicious.
 * Rather than hard-rejecting it (the heuristic gate already handles clear
 * cheating), the score is routed into a quarantined leaderboard *partition*: it
 * never reaches the public board, yet stays visible to its own submitter (a
 * shadow ban). An admin can later CONFIRM (ban — keep it off the board) or
 * CLEAR (promote it to the public board).
 */

/**
 * Partition a leaderboard standing belongs to:
 *
 * - `public`      — visible to everyone on the public board.
 * - `quarantined` — withheld from the public board; visible only to its own
 *   submitter until an admin reviews it (Req 9.1, 9.3, 15.2).
 */
export type QuarantineStatus = 'public' | 'quarantined';

/**
 * Review state of a quarantined score:
 *
 * - `pending`   — awaiting admin review; shadow-banned in the meantime.
 * - `confirmed` — admin confirmed it as illegitimate (banned); stays off the
 *   public board permanently.
 * - `cleared`   — admin cleared it as legitimate; promoted to the public board.
 */
export type QuarantineReviewState = 'pending' | 'confirmed' | 'cleared';

/** Default number of recent scores retained in the rolling per-game window. */
export const DEFAULT_ROLLING_SAMPLE_SIZE = 1000;

/** Default high percentile boundary beyond which scores are quarantined. */
export const DEFAULT_QUARANTINE_PERCENTILE = 99.9;

/**
 * Default minimum sample count before quarantine activates. With too few
 * samples the distribution is not yet meaningful, so nothing is quarantined —
 * the board fills normally until enough history accumulates.
 */
export const DEFAULT_MIN_SAMPLES_FOR_QUARANTINE = 100;

/** Tunable configuration for the statistical quarantine. */
export interface QuarantineConfig {
  /** High percentile boundary in `(0, 100)`; scores strictly above quarantine. */
  percentile: number;
  /** Max number of recent scores retained in the rolling per-game window. */
  rollingSampleSize: number;
  /** Minimum samples required before the quarantine boundary is enforced. */
  minSamples: number;
}

/**
 * Default quarantine configuration. Deliberately conservative: a very high
 * percentile and a minimum sample size so honest play is never quarantined on a
 * thin or new distribution. Frozen so the decision logic stays reproducible
 * (task 5.14 targets it).
 */
export const DEFAULT_QUARANTINE_CONFIG: QuarantineConfig = {
  percentile: DEFAULT_QUARANTINE_PERCENTILE,
  rollingSampleSize: DEFAULT_ROLLING_SAMPLE_SIZE,
  minSamples: DEFAULT_MIN_SAMPLES_FOR_QUARANTINE,
};

/** Resolves a full config from optional per-call overrides. */
export function resolveQuarantineConfig(
  overrides?: Partial<QuarantineConfig>,
): QuarantineConfig {
  return { ...DEFAULT_QUARANTINE_CONFIG, ...(overrides ?? {}) };
}

/**
 * Appends `value` to a rolling sample window, dropping the oldest entries so the
 * window never exceeds `maxSize`. Non-finite values are ignored. The input is
 * never mutated.
 */
export function appendSample(
  sample: readonly number[],
  value: number,
  maxSize: number,
): number[] {
  if (!Number.isFinite(value)) {
    return [...sample];
  }
  const next = [...sample, value];
  if (maxSize > 0 && next.length > maxSize) {
    return next.slice(next.length - maxSize);
  }
  return next;
}

/**
 * Computes the score value at the given `percentile` (0–100) of a sample using
 * linear interpolation between closest ranks on the sorted sample (the common
 * "linear" / numpy-default method). Returns `null` for an empty sample.
 *
 * A score is considered "beyond p" when it is strictly greater than this
 * threshold, so the threshold is the boundary value the distribution already
 * reaches at that percentile.
 */
export function computePercentileThreshold(
  sample: readonly number[],
  percentile: number,
): number | null {
  const finite = sample.filter((v) => Number.isFinite(v));
  if (finite.length === 0) {
    return null;
  }
  const sorted = [...finite].sort((a, b) => a - b);
  if (sorted.length === 1) {
    return sorted[0];
  }
  const p = Math.min(100, Math.max(0, percentile));
  // Fractional rank in [0, n-1].
  const rank = (p / 100) * (sorted.length - 1);
  const lowerIndex = Math.floor(rank);
  const upperIndex = Math.ceil(rank);
  if (lowerIndex === upperIndex) {
    return sorted[lowerIndex];
  }
  const weight = rank - lowerIndex;
  return sorted[lowerIndex] * (1 - weight) + sorted[upperIndex] * weight;
}

/** Outcome of the (pure) quarantine decision. */
export interface QuarantineDecision {
  /** `quarantined` when the score is beyond the percentile, else `public`. */
  status: QuarantineStatus;
  /** The computed percentile threshold, or `null` when the sample was empty. */
  threshold: number | null;
  /** Number of finite samples the decision considered. */
  sampleSize: number;
}

/** Inputs to the (pure) quarantine decision. */
export interface QuarantineDecisionInput {
  /** The candidate score being routed. */
  score: number;
  /** The current rolling per-game score distribution (excluding `score`). */
  sample: readonly number[];
  /** Per-call config overrides; unset fields fall back to the defaults. */
  config?: Partial<QuarantineConfig>;
}

/**
 * Decides whether a score should be routed to the quarantined partition rather
 * than the public board (Req 9.1, 9.3, 15.2). A score is quarantined only when
 * BOTH hold:
 *
 *   1. the rolling sample has reached `minSamples` (the distribution is
 *      meaningful), AND
 *   2. the score is strictly greater than the configured percentile threshold.
 *
 * Otherwise it is `public`. Pure and deterministic: the caller supplies the
 * current distribution snapshot.
 */
export function decideQuarantine(
  input: QuarantineDecisionInput,
): QuarantineDecision {
  const config = resolveQuarantineConfig(input.config);
  const finite = input.sample.filter((v) => Number.isFinite(v));
  const sampleSize = finite.length;
  const threshold = computePercentileThreshold(finite, config.percentile);

  const beyondPercentile =
    threshold !== null &&
    Number.isFinite(input.score) &&
    input.score > threshold;
  const enoughSamples = sampleSize >= config.minSamples;

  return {
    status: beyondPercentile && enoughSamples ? 'quarantined' : 'public',
    threshold,
    sampleSize,
  };
}

/**
 * Minimal shape the partition views need: a standing tagged with the player it
 * belongs to and its current partition.
 */
export interface PartitionableStanding {
  /** Player record id (stringified ObjectId). */
  playerId: string;
  /** Which partition this standing currently lives in. */
  status: QuarantineStatus;
}

/**
 * The public leaderboard view: every standing in the `public` partition, with
 * all quarantined standings removed (Req 9.1, 9.3). This is what other players
 * see — a quarantined score never appears here. The input is not mutated.
 */
export function publicStandings<T extends PartitionableStanding>(
  entries: readonly T[],
): T[] {
  return entries.filter((e) => e.status === 'public');
}

/**
 * The view a specific submitter sees: all public standings PLUS the submitter's
 * own quarantined standings, so a shadow-banned player still sees their own
 * score and remains unaware it is withheld from everyone else (Req 9.1, 9.3,
 * 15.2). The input is not mutated.
 */
export function standingsVisibleTo<T extends PartitionableStanding>(
  entries: readonly T[],
  requesterPlayerId: string,
): T[] {
  return entries.filter(
    (e) => e.status === 'public' || e.playerId === requesterPlayerId,
  );
}

/**
 * Promotes a quarantined standing into the public partition (admin CLEAR). The
 * returned standing has `status: 'public'` so it subsequently appears in
 * {@link publicStandings}; the input is not mutated.
 */
export function promote<T extends PartitionableStanding>(entry: T): T {
  return { ...entry, status: 'public' };
}
