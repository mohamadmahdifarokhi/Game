import { Injectable } from '@nestjs/common';
import type { ServerGameSession } from './score.session';

/**
 * In-memory store of open server-authoritative game sessions with a short TTL
 * (task 5.7). Mirrors the {@link NonceStore} approach: an in-process map that is
 * sufficient for a single Backend_API instance and the full test suite (no
 * external services). Sessions are keyed by their opaque `sid` and lazily
 * evicted once expired so a stale id resolves as missing (`INVALID_SESSION`).
 *
 * A consumed session is retained (not deleted) until its TTL elapses so that a
 * replayed submission resolves to the still-known session and is rejected as
 * `SESSION_CONSUMED` rather than the weaker `INVALID_SESSION`.
 *
 * Exposed as an injectable service so the score service can persist, look up,
 * and consume sessions, and so the session-gating logic remains independently
 * testable (Property 31, task 5.8).
 */
@Injectable()
export class SessionStore {
  /** sid -> open session, retained until its TTL elapses. */
  private readonly sessions = new Map<string, ServerGameSession>();
  /** sids that have been consumed (single-use), retained until expiry. */
  private readonly consumedSids = new Set<string>();

  /** Persists an open session keyed by its `sid`. */
  put(sid: string, session: ServerGameSession): void {
    this.sessions.set(sid, session);
  }

  /**
   * Resolves a non-expired session by `sid` (consumed or not), evicting it once
   * it has passed its TTL. Returns `null` when the sid is unknown or expired so
   * the gate treats it as `INVALID_SESSION`.
   */
  get(sid: string, now: number = Date.now()): ServerGameSession | null {
    this.sweep(now);
    const session = this.sessions.get(sid);
    if (session === undefined) {
      return null;
    }
    if (now >= session.expiresAt) {
      this.evict(sid);
      return null;
    }
    return session;
  }

  /** Whether the session identified by `sid` has already been consumed. */
  isConsumed(sid: string): boolean {
    return this.consumedSids.has(sid);
  }

  /**
   * Marks the session as used (single-use) so a replay is rejected. The session
   * document is retained until expiry so a replayed submission still resolves to
   * it and is rejected as `SESSION_CONSUMED`.
   */
  consume(sid: string): void {
    this.consumedSids.add(sid);
  }

  /** Evicts sessions (and their consumed markers) that have passed their TTL. */
  private sweep(now: number): void {
    for (const [sid, session] of this.sessions) {
      if (now >= session.expiresAt) {
        this.evict(sid);
      }
    }
  }

  private evict(sid: string): void {
    this.sessions.delete(sid);
    this.consumedSids.delete(sid);
  }
}
