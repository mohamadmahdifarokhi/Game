import { rankEntries, type RankableEntry } from './leaderboard.logic';
import {
  buildChatLeaderboard,
  type ChatScoreSubmission,
} from '../chat-session/chat-leaderboard.logic';

/**
 * Load/performance smoke test for ranking latency (Req 18.4, task 17.8).
 *
 * Req 18.4 budgets a chat-scoped or global ranking response at p95 ≤ 500 ms
 * under the configured target concurrent load. Spinning a full HTTP + MongoDB
 * load harness in CI is impractical and flaky, so this is a **computation-
 * latency smoke test** that approximates the ranking-response budget: it
 * exercises the pure ranking read path directly — the same `rankEntries`
 * (global, Req 9.1/9.2) and `buildChatLeaderboard` (chat-scoped, Req 17.3/17.4)
 * functions a request handler invokes — and asserts the per-operation p95
 * stays within budget.
 *
 * It is deterministic and self-contained: no network, no Mongo, a seeded
 * pseudo-random dataset, and CI-safe defaults for dataset size and concurrency.
 * The DB/transport overhead a real request adds is intentionally out of scope;
 * this guards the in-process ranking computation, which is the part that scales
 * with leaderboard size and is most at risk of blowing the latency budget.
 */

/** p95 latency budget for a ranking response, per Req 18.4. */
const P95_BUDGET_MS = 500;

/**
 * Dataset size: number of entries/submissions a single ranking computation
 * ranks. Sized to a busy chat/global board while staying CI-safe. Override with
 * RANKING_SMOKE_DATASET (e.g. for a heavier local run).
 */
const DATASET_SIZE = numericEnv('RANKING_SMOKE_DATASET', 5_000);

/**
 * Concurrency: number of ranking operations driven against the read path. Each
 * is a logically concurrent ranking request; we measure every operation's
 * latency and take the p95. Override with RANKING_SMOKE_CONCURRENCY.
 */
const CONCURRENCY = numericEnv('RANKING_SMOKE_CONCURRENCY', 200);

/** Page size used for the chat-scoped read path (mirrors a paged request). */
const PAGE_LIMIT = 50;

function numericEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined) {
    return fallback;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

/**
 * Deterministic 32-bit PRNG (mulberry32) so the generated dataset — and thus
 * the measurement — is reproducible across runs and machines.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Builds a deterministic dataset of global rankable entries. */
function makeRankableEntries(size: number, seed: number): RankableEntry[] {
  const rand = mulberry32(seed);
  const base = Date.UTC(2024, 0, 1);
  const entries: RankableEntry[] = new Array(size);
  for (let i = 0; i < size; i++) {
    entries[i] = {
      playerId: `p${i.toString(36)}`,
      telegramId: 100_000 + i,
      // Bounded score range forces realistic ties that exercise the tie-break.
      score: Math.floor(rand() * 10_000),
      achievedAt: new Date(base + Math.floor(rand() * 86_400_000)),
      username: `player_${i}`,
    };
  }
  return entries;
}

/** Builds a deterministic dataset of append-only chat-scoped submissions. */
function makeChatSubmissions(size: number, seed: number): ChatScoreSubmission[] {
  const rand = mulberry32(seed);
  const base = Date.UTC(2024, 0, 1);
  const submissions: ChatScoreSubmission[] = new Array(size);
  for (let i = 0; i < size; i++) {
    submissions[i] = {
      // Many submissions per player so reduceToBestPerPlayer does real work.
      playerId: `p${(i % Math.max(1, Math.floor(size / 4))).toString(36)}`,
      score: Math.floor(rand() * 10_000),
      achievedAt: new Date(base + Math.floor(rand() * 86_400_000)),
    };
  }
  return submissions;
}

/** Computes the p95 (95th percentile) of a list of latencies in ms. */
function p95(latenciesMs: number[]): number {
  const sorted = [...latenciesMs].sort((a, b) => a - b);
  // Nearest-rank method: ceil(0.95 * N) clamped into bounds.
  const rank = Math.ceil(0.95 * sorted.length);
  const index = Math.min(sorted.length - 1, Math.max(0, rank - 1));
  return sorted[index];
}

/**
 * Drives `concurrency` ranking operations and returns each operation's wall
 * latency in ms. The work is CPU-bound and synchronous, so the operations are
 * dispatched as concurrently-scheduled microtasks; each measures its own
 * isolated compute time, which is what the per-request budget cares about.
 */
async function measureLatencies(
  concurrency: number,
  operation: () => void,
): Promise<number[]> {
  const tasks: Promise<number>[] = new Array(concurrency);
  for (let i = 0; i < concurrency; i++) {
    tasks[i] = Promise.resolve().then(() => {
      const start = performance.now();
      operation();
      return performance.now() - start;
    });
  }
  return Promise.all(tasks);
}

describe('Ranking latency under target concurrent load (smoke, Req 18.4)', () => {
  // Generous Jest timeout so a heavier local override never trips the runner
  // before the assertion itself decides pass/fail against the budget.
  const TEST_TIMEOUT_MS = 60_000;

  it(
    `serves global ranking within ${P95_BUDGET_MS}ms p95 over ${CONCURRENCY} concurrent computations of ${DATASET_SIZE} entries`,
    async () => {
      const entries = makeRankableEntries(DATASET_SIZE, 0x1234_5678);

      const latencies = await measureLatencies(CONCURRENCY, () => {
        const ranked = rankEntries(entries);
        // Touch the result so the computation cannot be optimized away.
        if (ranked.length !== entries.length) {
          throw new Error('ranking dropped entries');
        }
      });

      const observed = p95(latencies);
      // eslint-disable-next-line no-console
      console.log(
        `[ranking-latency] global p95=${observed.toFixed(2)}ms ` +
          `(n=${CONCURRENCY}, dataset=${DATASET_SIZE}, budget=${P95_BUDGET_MS}ms)`,
      );

      expect(observed).toBeLessThanOrEqual(P95_BUDGET_MS);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    `serves chat-scoped ranking within ${P95_BUDGET_MS}ms p95 over ${CONCURRENCY} concurrent paged computations of ${DATASET_SIZE} submissions`,
    async () => {
      const submissions = makeChatSubmissions(DATASET_SIZE, 0x0bad_f00d);

      const latencies = await measureLatencies(CONCURRENCY, () => {
        const page = buildChatLeaderboard(submissions, {
          offset: 0,
          limit: PAGE_LIMIT,
          requesterPlayerId: 'p0',
        });
        // Touch the result so the computation cannot be optimized away.
        if (page.entries.length > PAGE_LIMIT) {
          throw new Error('page exceeded its limit');
        }
      });

      const observed = p95(latencies);
      // eslint-disable-next-line no-console
      console.log(
        `[ranking-latency] chat-scoped p95=${observed.toFixed(2)}ms ` +
          `(n=${CONCURRENCY}, dataset=${DATASET_SIZE}, budget=${P95_BUDGET_MS}ms)`,
      );

      expect(observed).toBeLessThanOrEqual(P95_BUDGET_MS);
    },
    TEST_TIMEOUT_MS,
  );
});
