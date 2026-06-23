import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  ChatSession,
  ChatSessionDocument,
  ChatSessionScore,
  ChatSessionScoreDocument,
} from './chat-session.schema';
import { runWrite, PersistenceError } from '../database/persistence.error';
import { Surface } from '../bot/surface';

/** Natural key identifying exactly one Chat_Session (Req 17.1). */
export interface ChatSessionKey {
  gameId: string;
  surface: Surface;
  chatId: string;
}

/** Bounds the ensure-session retry loop that resolves concurrent inserts. */
const MAX_ENSURE_RETRIES = 5;

/**
 * Data-access for the `chat_sessions` and `chat_session_scores` collections.
 * Writes are wrapped so any failure surfaces an error to the caller (Req 14.4).
 */
@Injectable()
export class ChatSessionRepository {
  constructor(
    @InjectModel(ChatSession.name)
    private readonly sessions: Model<ChatSessionDocument>,
    @InjectModel(ChatSessionScore.name)
    private readonly scores: Model<ChatSessionScoreDocument>,
  ) {}

  /**
   * Returns the existing Chat_Session for a `(gameId, surface, chatId)` key, or
   * creates it if absent (Req 17.1). Concurrency-safe: a racing insert that
   * loses the unique index surfaces a duplicate-key error, which is handled by
   * re-reading the now-present session, so callers always converge on the same
   * single session.
   */
  async ensure(key: ChatSessionKey): Promise<ChatSessionDocument> {
    return runWrite('ChatSession.ensure', async () => {
      for (let attempt = 0; attempt < MAX_ENSURE_RETRIES; attempt += 1) {
        const existing = await this.sessions.findOne(key).exec();
        if (existing) {
          return existing;
        }
        try {
          return await this.sessions.create(key);
        } catch (err) {
          if (isDuplicateKeyError(err)) {
            continue;
          }
          throw err;
        }
      }
      throw new Error('ChatSession.ensure exhausted retries resolving a concurrent insert');
    });
  }

  async findByKey(key: ChatSessionKey): Promise<ChatSessionDocument | null> {
    return this.sessions.findOne(key).exec();
  }

  async findById(id: string): Promise<ChatSessionDocument | null> {
    return this.sessions.findById(id).exec();
  }

  /**
   * Appends an accepted Score submission to a Chat_Session (Req 17.2). Each call
   * inserts a distinct document, so submissions from any number of Players are
   * recorded without dropping any.
   */
  async recordScore(
    score: Omit<ChatSessionScore, 'createdAt'>,
  ): Promise<ChatSessionScoreDocument> {
    return runWrite('ChatSession.recordScore', () => this.scores.create(score));
  }

  /** Total number of recorded submissions for a session. */
  async countScores(chatSessionId: string): Promise<number> {
    return this.scores.countDocuments({ chatSessionId }).exec();
  }

  /**
   * Returns recorded submissions for a session ordered by `(score desc,
   * achievedAt asc)` — the chat-scoped ranking order (Req 17.3, 17.6). Supports
   * pagination via `skip`/`limit` for large participant counts (Req 17.6); when
   * `limit` is omitted all matching submissions are returned.
   */
  async findRanked(
    chatSessionId: string,
    skip = 0,
    limit?: number,
  ): Promise<ChatSessionScoreDocument[]> {
    let query = this.scores
      .find({ chatSessionId })
      .sort({ score: -1, achievedAt: 1 })
      .skip(skip);
    if (typeof limit === 'number') {
      query = query.limit(limit);
    }
    return query.exec();
  }
}

/** Detects a MongoDB duplicate-key error (code 11000), raw or wrapped. */
function isDuplicateKeyError(err: unknown): boolean {
  const cause = err instanceof PersistenceError ? err.cause : err;
  return (
    typeof cause === 'object' &&
    cause !== null &&
    (cause as { code?: number }).code === 11000
  );
}
