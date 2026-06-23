import { randomBytes } from 'crypto';
import type { ParticipantStatus, SessionState } from '../database';

/**
 * Pure, side-effect-free logic for the Match bounded context (Req 7.1, 7.2,
 * 7.3). Kept separate from the gateway/service so the join-admission gate and
 * the join-reference generator can be unit/property tested in isolation
 * (Property 18 -> task 8.2, Property 19 -> task 8.3).
 */

/**
 * Reasons a join request is denied. These map onto the descriptive error
 * returned by the `/match` gateway `join` handler (design: Match Service
 * contract, error `NOT_JOINABLE`):
 *
 * - `NOT_FOUND` — the `joinRef` does not resolve to any session (Req 7.2).
 * - `STARTED`   — the session has left `LOBBY` (`IN_PROGRESS`/`RESOLVED`) so it
 *   can no longer be joined (Req 7.3).
 * - `FULL`      — the session is in `LOBBY` but already has `maxPlayers`
 *   participants (Req 7.3).
 */
export type JoinDenialReason = 'NOT_FOUND' | 'STARTED' | 'FULL';

/** Inputs to the (pure) join-admission gate. */
export interface JoinGateInput {
  /** Whether the `joinRef` resolved to an existing session (Req 7.2). */
  found: boolean;
  /** Current session state; required when `found` is true. */
  state?: SessionState;
  /** Current number of participants in the session. */
  participantCount?: number;
  /** Configured maximum participant count for the session. */
  maxPlayers?: number;
}

/** Outcome of the join-admission gate. */
export type JoinGateResult =
  | { ok: true }
  | { ok: false; reason: JoinDenialReason };

/**
 * Evaluates whether a player may join a session (Req 7.2, 7.3). A join is
 * accepted **if and only if** the session exists, is in `LOBBY`, and its
 * participant count is strictly below `maxPlayers`. The checks are ordered so
 * the most specific descriptive reason is returned:
 *
 *   1. session resolves        -> else NOT_FOUND
 *   2. state is LOBBY          -> else STARTED
 *   3. participantCount < max  -> else FULL
 *
 * Pure: the caller resolves the session first, then passes its state/counts in.
 */
export function evaluateJoin(input: JoinGateInput): JoinGateResult {
  if (!input.found) {
    return { ok: false, reason: 'NOT_FOUND' };
  }

  if (input.state !== 'LOBBY') {
    return { ok: false, reason: 'STARTED' };
  }

  const participantCount = input.participantCount ?? 0;
  const maxPlayers = input.maxPlayers ?? 0;
  if (participantCount >= maxPlayers) {
    return { ok: false, reason: 'FULL' };
  }

  return { ok: true };
}

/**
 * Generates a unique, URL-safe shareable join reference (Req 7.1). Uses 12
 * bytes of cryptographically strong randomness encoded as base64url (16
 * characters), giving a 96-bit token whose collision probability is
 * negligible. The repository's unique index on `joinRef` is the final
 * authority; callers regenerate on the rare write conflict.
 */
export function generateJoinRef(): string {
  return randomBytes(12).toString('base64url');
}

/**
 * Pure resolution logic for a multiplayer session (Req 7.5, 7.6, 7.7). The
 * ranking computation is isolated here so it can be property-tested in
 * isolation (Property 20 -> task 8.5) without any persistence or WebSocket
 * machinery.
 */

/** A participant as seen by the (pure) resolution function. */
export interface ResolvableParticipant {
  /** Stable identifier for the participant (e.g. stringified ObjectId). */
  playerId: string;
  /** Current lifecycle status of the participant. */
  status: ParticipantStatus;
  /**
   * Final submitted score, or `null`/`undefined` when the participant never
   * submitted (including disconnects). Non-submitters are ranked last.
   */
  finalScore?: number | null;
}

/** A single resolved ranking entry (design: `RankedResult`). */
export interface RankedEntry {
  playerId: string;
  /** 1-based rank; submitters first by score desc, non-submitters last. */
  rank: number;
  /** The submitted score, or `null` for non-submitters/disconnects. */
  score: number | null;
}

/** Outcome of resolving a session: the final per-participant status + ranking. */
export interface ResolutionOutcome {
  /**
   * Final status for each participant, in the same order as the input. A
   * participant who submitted a score is `FINISHED`; everyone else (never
   * submitted, including disconnects) is `INCOMPLETE`.
   */
  statuses: { playerId: string; status: ParticipantStatus }[];
  /** The session ranking broadcast to all participants (Req 7.5, 7.6). */
  ranking: RankedEntry[];
}

/**
 * Determines whether a participant counts as having submitted a final score. A
 * submission is any non-null numeric `finalScore`; a participant explicitly
 * marked `INCOMPLETE` (e.g. a disconnect) is never treated as a submitter even
 * if a stale score is present.
 */
export function hasSubmitted(p: ResolvableParticipant): boolean {
  return (
    p.status !== 'INCOMPLETE' &&
    typeof p.finalScore === 'number' &&
    Number.isFinite(p.finalScore)
  );
}

/**
 * Whether a session is ready to resolve (Req 7.5): every participant has
 * reached a terminal state — they either submitted a final score (`FINISHED`)
 * or are marked `INCOMPLETE` (e.g. a disconnect) — so none are still `JOINED`
 * and pending a submission. Returns false for an empty participant list.
 */
export function isReadyToResolve(
  participants: { status: ParticipantStatus }[],
): boolean {
  if (participants.length === 0) {
    return false;
  }
  return participants.every((p) => p.status !== 'JOINED');
}

/**
 * Resolves a multiplayer session (Req 7.5, 7.7). Participants who submitted a
 * final score are ranked by score in **descending** order; participants who
 * never submitted (including disconnects) are marked `INCOMPLETE` and ranked
 * **last**. Ranks are 1-based and dense — ties share input order as a stable
 * secondary key, and each subsequent entry takes the next sequential rank.
 *
 * Pure and deterministic: equal inputs always yield equal rankings, with the
 * original participant order preserved as the tie-break so results are stable.
 */
export function resolveSession(
  participants: ResolvableParticipant[],
): ResolutionOutcome {
  // Tag each participant with its original index to keep a stable tie-break.
  const tagged = participants.map((p, index) => ({ p, index }));

  const submitters = tagged.filter(({ p }) => hasSubmitted(p));
  const nonSubmitters = tagged.filter(({ p }) => !hasSubmitted(p));

  // Submitters: score descending, original order as the stable tie-break.
  submitters.sort((a, b) => {
    const scoreDelta = (b.p.finalScore as number) - (a.p.finalScore as number);
    if (scoreDelta !== 0) {
      return scoreDelta;
    }
    return a.index - b.index;
  });

  // Non-submitters keep their original relative order, ranked after submitters.
  nonSubmitters.sort((a, b) => a.index - b.index);

  const ranking: RankedEntry[] = [];
  let rank = 1;
  for (const { p } of submitters) {
    ranking.push({
      playerId: p.playerId,
      rank,
      score: p.finalScore as number,
    });
    rank += 1;
  }
  for (const { p } of nonSubmitters) {
    ranking.push({ playerId: p.playerId, rank, score: null });
    rank += 1;
  }

  const statuses = participants.map((p) => ({
    playerId: p.playerId,
    status: (hasSubmitted(p) ? 'FINISHED' : 'INCOMPLETE') as ParticipantStatus,
  }));

  return { statuses, ranking };
}
