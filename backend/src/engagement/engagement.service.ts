import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  CommentPage,
  GameComment as GameCommentDTO,
  GameEngagement,
  ToggleFavoriteResult,
  ToggleLikeResult,
} from '@tmg/shared-types';
import {
  EngagementRepository,
  GameCommentDocument,
  GameRepository,
  PlayerRepository,
} from '../database';

/** Default and maximum comment page sizes. */
const DEFAULT_COMMENT_LIMIT = 20;
const MAX_COMMENT_LIMIT = 50;

/**
 * Engagement Service — likes, favorites, and comments on games (social layer).
 *
 * Keeps each game's like/comment counts and the requester's own like/favorite
 * state available in one call so the feed can render hearts, stars, and comment
 * badges without extra round-trips. All toggles are idempotent.
 */
@Injectable()
export class EngagementService {
  constructor(
    private readonly engagement: EngagementRepository,
    private readonly games: GameRepository,
    private readonly players: PlayerRepository,
  ) {}

  /** Returns aggregated social stats for a game, scoped to the requester. */
  async getEngagement(gameId: string, playerId: string): Promise<GameEngagement> {
    const [likeCount, commentCount, likedByMe, favoritedByMe] = await Promise.all([
      this.engagement.countLikes(gameId),
      this.engagement.countComments(gameId),
      this.engagement.hasLiked(gameId, playerId),
      this.engagement.isFavorited(gameId, playerId),
    ]);
    return { gameId, likeCount, commentCount, likedByMe, favoritedByMe };
  }

  /** Toggles the requester's like on a game and returns the new state. */
  async toggleLike(gameId: string, playerId: string): Promise<ToggleLikeResult> {
    await this.assertGameExists(gameId);
    const liked = await this.engagement.hasLiked(gameId, playerId);
    if (liked) {
      await this.engagement.removeLike(gameId, playerId);
    } else {
      await this.engagement.addLike(gameId, playerId);
    }
    const likeCount = await this.engagement.countLikes(gameId);
    return { gameId, liked: !liked, likeCount };
  }

  /** Toggles the requester's favorite on a game. */
  async toggleFavorite(
    gameId: string,
    playerId: string,
  ): Promise<ToggleFavoriteResult> {
    await this.assertGameExists(gameId);
    const favorited = await this.engagement.isFavorited(gameId, playerId);
    if (favorited) {
      await this.engagement.removeFavorite(gameId, playerId);
    } else {
      await this.engagement.addFavorite(gameId, playerId);
    }
    return { gameId, favorited: !favorited };
  }

  /** Returns the requester's favorited gameIds, newest first. */
  async listFavorites(playerId: string): Promise<string[]> {
    return this.engagement.listFavoriteGameIds(playerId);
  }

  /** Posts a comment and returns it shaped for the wire. */
  async addComment(
    gameId: string,
    playerId: string,
    text: string,
  ): Promise<GameCommentDTO> {
    await this.assertGameExists(gameId);
    const player = await this.players.findById(playerId);
    const doc = await this.engagement.addComment({
      gameId,
      playerId,
      username: player?.username,
      text,
    });
    return this.toCommentDTO(doc, playerId);
  }

  /** Returns a page of comments for a game (newest first). */
  async listComments(
    gameId: string,
    playerId: string,
    rawCursor?: string,
    rawLimit?: number,
  ): Promise<CommentPage> {
    const limit = this.normalizeLimit(rawLimit);
    const before = rawCursor ? this.decodeCursor(rawCursor) : undefined;
    const docs = await this.engagement.findCommentsPage(gameId, limit, before);

    const hasMore = docs.length > limit;
    const pageDocs = hasMore ? docs.slice(0, limit) : docs;
    const items = pageDocs.map((doc) => this.toCommentDTO(doc, playerId));
    const last = pageDocs[pageDocs.length - 1];
    const nextCursor =
      hasMore && last ? this.encodeCursor(last.createdAt) : null;
    return { items, nextCursor };
  }

  /** Toggles a like on a comment; throws 404 when the comment is unknown. */
  async toggleCommentLike(
    commentId: string,
    playerId: string,
  ): Promise<{ id: string; likeCount: number; liked: boolean }> {
    const result = await this.engagement.toggleCommentLike(commentId, playerId);
    if (!result) {
      throw new NotFoundException({ error: 'COMMENT_NOT_FOUND' });
    }
    return { id: commentId, ...result };
  }

  private async assertGameExists(gameId: string): Promise<void> {
    const game = await this.games.findById(gameId);
    if (!game) {
      throw new NotFoundException({ error: 'GAME_NOT_FOUND' });
    }
  }

  private toCommentDTO(
    doc: GameCommentDocument,
    requesterPlayerId: string,
  ): GameCommentDTO {
    const likedByMe = doc.likedBy.some((id) => id.toString() === requesterPlayerId);
    return {
      id: doc._id.toString(),
      gameId: doc.gameId,
      playerId: doc.playerId.toString(),
      username: doc.username,
      text: doc.text,
      createdAt: doc.createdAt.toISOString(),
      likeCount: doc.likedBy.length,
      likedByMe,
    };
  }

  private normalizeLimit(rawLimit?: number): number {
    if (rawLimit === undefined || Number.isNaN(rawLimit)) {
      return DEFAULT_COMMENT_LIMIT;
    }
    const floored = Math.floor(rawLimit);
    if (floored < 1) return DEFAULT_COMMENT_LIMIT;
    return Math.min(floored, MAX_COMMENT_LIMIT);
  }

  private encodeCursor(date: Date): string {
    return Buffer.from(date.toISOString(), 'utf8').toString('base64url');
  }

  private decodeCursor(cursor: string): Date | undefined {
    try {
      const iso = Buffer.from(cursor, 'base64url').toString('utf8');
      const date = new Date(iso);
      return Number.isNaN(date.getTime()) ? undefined : date;
    } catch {
      return undefined;
    }
  }
}
