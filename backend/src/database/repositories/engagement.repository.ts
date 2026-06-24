import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  GameComment,
  GameCommentDocument,
  GameFavorite,
  GameFavoriteDocument,
  GameLike,
  GameLikeDocument,
} from '../schemas';
import { runWrite, PersistenceError } from '../persistence.error';

/** Detects a MongoDB duplicate-key error (code 11000), raw or wrapped. */
function isDuplicateKeyError(err: unknown): boolean {
  const cause = err instanceof PersistenceError ? err.cause : err;
  return (
    typeof cause === 'object' &&
    cause !== null &&
    (cause as { code?: number }).code === 11000
  );
}

/**
 * Data-access for the social engagement collections: likes, favorites, and
 * comments. Toggle operations are idempotent (guarded by unique indexes) and
 * all writes are wrapped so failures surface to the caller (Req 14.4).
 */
@Injectable()
export class EngagementRepository {
  constructor(
    @InjectModel(GameLike.name) private readonly likes: Model<GameLikeDocument>,
    @InjectModel(GameFavorite.name)
    private readonly favorites: Model<GameFavoriteDocument>,
    @InjectModel(GameComment.name)
    private readonly comments: Model<GameCommentDocument>,
  ) {}

  // --- Likes ----------------------------------------------------------------

  /** Adds a like; idempotent (a duplicate is treated as success). */
  async addLike(gameId: string, playerId: string): Promise<void> {
    await runWrite('GameLike.add', async () => {
      try {
        await this.likes.create({ gameId, playerId: new Types.ObjectId(playerId) });
      } catch (err) {
        if (!isDuplicateKeyError(err)) throw err;
      }
    });
  }

  /** Removes a like; idempotent (no-op when absent). */
  async removeLike(gameId: string, playerId: string): Promise<void> {
    await runWrite('GameLike.remove', () =>
      this.likes.deleteOne({ gameId, playerId: new Types.ObjectId(playerId) }).exec(),
    );
  }

  async countLikes(gameId: string): Promise<number> {
    return this.likes.countDocuments({ gameId }).exec();
  }

  async hasLiked(gameId: string, playerId: string): Promise<boolean> {
    const doc = await this.likes
      .findOne({ gameId, playerId: new Types.ObjectId(playerId) })
      .lean()
      .exec();
    return doc !== null;
  }

  // --- Favorites ------------------------------------------------------------

  async addFavorite(gameId: string, playerId: string): Promise<void> {
    await runWrite('GameFavorite.add', async () => {
      try {
        await this.favorites.create({ gameId, playerId: new Types.ObjectId(playerId) });
      } catch (err) {
        if (!isDuplicateKeyError(err)) throw err;
      }
    });
  }

  async removeFavorite(gameId: string, playerId: string): Promise<void> {
    await runWrite('GameFavorite.remove', () =>
      this.favorites.deleteOne({ gameId, playerId: new Types.ObjectId(playerId) }).exec(),
    );
  }

  async isFavorited(gameId: string, playerId: string): Promise<boolean> {
    const doc = await this.favorites
      .findOne({ gameId, playerId: new Types.ObjectId(playerId) })
      .lean()
      .exec();
    return doc !== null;
  }

  /** Returns the player's favorited gameIds, newest first. */
  async listFavoriteGameIds(playerId: string): Promise<string[]> {
    const docs = await this.favorites
      .find({ playerId: new Types.ObjectId(playerId) })
      .sort({ createdAt: -1 })
      .lean()
      .exec();
    return docs.map((d) => d.gameId);
  }

  // --- Comments -------------------------------------------------------------

  async countComments(gameId: string): Promise<number> {
    return this.comments.countDocuments({ gameId }).exec();
  }

  async addComment(input: {
    gameId: string;
    playerId: string;
    username?: string;
    text: string;
  }): Promise<GameCommentDocument> {
    return runWrite('GameComment.add', () =>
      this.comments.create({
        gameId: input.gameId,
        playerId: new Types.ObjectId(input.playerId),
        username: input.username,
        text: input.text,
        likedBy: [],
      }),
    );
  }

  /**
   * Returns a page of comments for a game, newest first. When `before` (an
   * ISO timestamp cursor) is supplied, only comments created strictly before it
   * are returned. Fetches one extra doc so the caller can detect more pages.
   */
  async findCommentsPage(
    gameId: string,
    limit: number,
    before?: Date,
  ): Promise<GameCommentDocument[]> {
    const filter: Record<string, unknown> = { gameId };
    if (before) {
      filter.createdAt = { $lt: before };
    }
    return this.comments
      .find(filter)
      .sort({ createdAt: -1 })
      .limit(limit + 1)
      .exec();
  }

  async findCommentById(id: string): Promise<GameCommentDocument | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return this.comments.findById(id).exec();
  }

  /** Toggles a like on a comment; returns the new like count and state. */
  async toggleCommentLike(
    commentId: string,
    playerId: string,
  ): Promise<{ likeCount: number; liked: boolean } | null> {
    if (!Types.ObjectId.isValid(commentId)) return null;
    const pid = new Types.ObjectId(playerId);
    return runWrite('GameComment.toggleLike', async () => {
      // Try to remove first (atomic). If it changed a doc, the like was present.
      const pulled = await this.comments
        .findOneAndUpdate(
          { _id: commentId, likedBy: pid },
          { $pull: { likedBy: pid } },
          { new: true },
        )
        .exec();
      if (pulled) {
        return { likeCount: pulled.likedBy.length, liked: false };
      }
      const pushed = await this.comments
        .findOneAndUpdate(
          { _id: commentId },
          { $addToSet: { likedBy: pid } },
          { new: true },
        )
        .exec();
      if (!pushed) return null;
      return { likeCount: pushed.likedBy.length, liked: true };
    });
  }
}
