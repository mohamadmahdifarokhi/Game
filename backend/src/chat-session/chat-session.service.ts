import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import type { ScoreSubmissionResult } from '@tmg/shared-types';
import { ScoreService, ScoreSubmissionContext } from '../score/score.service';
import { Surface } from '../bot/surface';
import {
  ChatSessionKey,
  ChatSessionRepository,
} from './chat-session.repository';
import {
  ChatSessionDocument,
  ChatSessionScoreDocument,
} from './chat-session.schema';
import {
  ChatLeaderboardPage,
  buildChatLeaderboard,
} from './chat-leaderboard.logic';

/** Identifies the originating chat an Inline_Game_Message was posted into. */
export interface ChatSessionLocation {
  gameId: string;
  surface: Surface;
  chatId: string;
}

/**
 * A single accepted submission within a Chat_Session, paired with the
 * anti-cheat pipeline result for the submitting Player.
 */
export interface ChatScoreSubmissionResult {
  /** The Chat_Session the submission was recorded in. */
  chatSessionId: string;
  /** The persisted chat-scoped score entry. */
  entry: ChatSessionScoreEntry;
  /** The Score Service anti-cheat result (personal-best tracking, Req 6.4). */
  scoreResult: ScoreSubmissionResult;
}

/** Plain projection of a recorded chat-scoped score (Req 17.2, 17.3). */
export interface ChatScoreSubmissionEntryInput {
  /** Player id resolved from the validated session token (Req 6.2). */
  playerId: string;
  score: number;
  playTimeMs: number;
  /** Per-session nonce; single-use to block replay. */
  sessionNonce: string;
  /** HMAC over (playerId|gameId|score|playTimeMs|nonce). */
  signature: string;
}

/** Plain projection of a recorded chat-scoped score document. */
export interface ChatSessionScoreEntry {
  playerId: string;
  score: number;
  playTimeMs: number;
  achievedAt: Date;
}

/** Parameters for a paginated chat-scoped leaderboard read (Req 17.3, 17.4, 17.6). */
export interface ChatLeaderboardQuery extends ChatSessionLocation {
  /** Zero-based offset of the first ranking entry to return. */
  offset?: number;
  /** Maximum number of entries per page. */
  limit?: number;
  /** Requesting Player's record id, for their rank within the Chat_Session. */
  requesterPlayerId?: string;
}

/**
 * Chat_Session Service (Req 17.1, 17.2, 17.5).
 *
 * Owns the persistent, chat-scoped competition created when an
 * Inline_Game_Message is posted into a group or channel. Responsibilities:
 *
 *   - {@link ensureSession}: bind/create exactly one Chat_Session to the
 *     originating `(gameId, surface, chatId)` (Req 17.1).
 *   - {@link recordSubmission}: route a Score submission through the
 *     {@link ScoreService} anti-cheat pipeline and, on acceptance, append it to
 *     the chat-scoped score collection. There is **no participant cap** —
 *     submissions from any number of distinct Players are recorded without
 *     dropping any (Req 17.2).
 *
 * This ranking is deliberately distinct from the per-Player real-time
 * {@link MultiplayerSession} of Requirement 7 (Req 17.5): a Chat_Session is a
 * chat-scoped, unbounded leaderboard, not a fixed-roster real-time match. The
 * paginated chat-scoped ranking read path is layered on top by task 17.3.
 */
@Injectable()
export class ChatSessionService {
  constructor(
    private readonly repository: ChatSessionRepository,
    private readonly scoreService: ScoreService,
  ) {}

  /**
   * Binds a Chat_Session to the originating group/channel when an
   * Inline_Game_Message is posted, creating it on first use and returning the
   * existing one thereafter (Req 17.1).
   */
  async ensureSession(
    location: ChatSessionLocation,
  ): Promise<ChatSessionDocument> {
    return this.repository.ensure(this.keyOf(location));
  }

  /**
   * Records a Score submission within the Chat_Session bound to `location`.
   *
   * The submission is first validated through the {@link ScoreService}
   * anti-cheat pipeline (range/play-time/signature/nonce). Only an accepted
   * submission is appended to the chat-scoped score collection, and every
   * accepted submission is recorded as its own entry — so participation is
   * unbounded and no accepted submission is dropped (Req 17.2). A rejected
   * submission propagates the Score Service error and writes nothing here.
   */
  async recordSubmission(
    location: ChatSessionLocation,
    submission: ChatScoreSubmissionEntryInput,
  ): Promise<ChatScoreSubmissionResult> {
    const session = await this.ensureSession(location);

    const context: ScoreSubmissionContext = {
      playerId: submission.playerId,
      gameId: location.gameId,
      score: submission.score,
      playTimeMs: submission.playTimeMs,
      sessionNonce: submission.sessionNonce,
      signature: submission.signature,
    };

    // Route through the shared anti-cheat pipeline; a rejection throws here and
    // no chat-scoped entry is written.
    const scoreResult = await this.scoreService.submitScore(context);

    const achievedAt = new Date();
    const recorded = await this.repository.recordScore({
      chatSessionId: session._id,
      gameId: location.gameId,
      surface: location.surface,
      chatId: location.chatId,
      playerId: new Types.ObjectId(submission.playerId),
      score: submission.score,
      playTimeMs: submission.playTimeMs,
      achievedAt,
    });

    return {
      chatSessionId: session._id.toString(),
      entry: this.toEntry(recorded),
      scoreResult,
    };
  }

  /** Number of recorded submissions in a Chat_Session. */
  async countSubmissions(chatSessionId: string): Promise<number> {
    return this.repository.countScores(chatSessionId);
  }

  /**
   * Lists recorded chat-scoped submissions for a session ordered by `(score
   * desc, achievedAt asc)`, optionally paginated (Req 17.3, 17.6). Returns plain
   * projections so callers (task 17.3 ranking endpoint) are decoupled from the
   * Mongoose document shape.
   */
  async listScores(
    chatSessionId: string,
    skip = 0,
    limit?: number,
  ): Promise<ChatSessionScoreEntry[]> {
    const docs = await this.repository.findRanked(chatSessionId, skip, limit);
    return docs.map((doc) => this.toEntry(doc));
  }

  /**
   * Returns a page of the chat-scoped ranking for the Chat_Session bound to
   * `(gameId, surface, chatId)`, ordered by `(score desc, achievedAt asc)`, plus
   * the requester's rank within that Chat_Session (Req 17.3, 17.4, 17.6).
   *
   * The append-only submissions are reduced to one best entry per distinct
   * Player before ranking, so the leaderboard ranks Players rather than raw
   * submissions. When the Chat_Session does not yet exist, an empty page is
   * returned. Ranking/pagination/requester-rank logic lives in the pure
   * {@link buildChatLeaderboard}; this method only loads submissions and
   * delegates.
   */
  async getChatLeaderboard(
    query: ChatLeaderboardQuery,
  ): Promise<ChatLeaderboardPage> {
    const session = await this.repository.findByKey(this.keyOf(query));
    if (!session) {
      return buildChatLeaderboard([], {
        offset: query.offset,
        limit: query.limit,
        requesterPlayerId: query.requesterPlayerId,
      });
    }

    // Load all recorded submissions for the session; the pure ranking pipeline
    // reduces them to best-per-player and paginates over the complete ordering
    // so pages never overlap or skip an entry.
    const submissions = await this.listScores(session._id.toString());
    return buildChatLeaderboard(submissions, {
      offset: query.offset,
      limit: query.limit,
      requesterPlayerId: query.requesterPlayerId,
    });
  }

  private keyOf(location: ChatSessionLocation): ChatSessionKey {
    return {
      gameId: location.gameId,
      surface: location.surface,
      chatId: location.chatId,
    };
  }

  private toEntry(doc: ChatSessionScoreDocument): ChatSessionScoreEntry {
    return {
      playerId: doc.playerId.toString(),
      score: doc.score,
      playTimeMs: doc.playTimeMs,
      achievedAt: doc.achievedAt,
    };
  }
}
