import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type {
  CommentPage,
  GameComment,
  GameEngagement,
  PostCommentRequest,
  ToggleFavoriteResult,
  ToggleLikeResult,
} from '@tmg/shared-types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { EngagementService } from './engagement.service';
import { parseCommentText } from './dto/comment.dto';

interface AuthenticatedRequest {
  user?: { playerId?: string; telegramId?: number };
}

/**
 * HTTP surface for the social engagement layer (likes / favorites / comments).
 *
 *   GET  /games/:gameId/engagement              -> GameEngagement
 *   POST /games/:gameId/like                     -> ToggleLikeResult
 *   POST /games/:gameId/favorite                 -> ToggleFavoriteResult
 *   GET  /me/favorites                           -> { gameIds: string[] }
 *   GET  /games/:gameId/comments?cursor=&limit=  -> CommentPage
 *   POST /games/:gameId/comments  { text }       -> GameComment
 *   POST /comments/:commentId/like               -> { id, liked, likeCount }
 *
 * All routes require a valid Session_Token.
 */
@Controller()
@UseGuards(JwtAuthGuard)
export class EngagementController {
  constructor(private readonly engagement: EngagementService) {}

  @Get('me/favorites')
  async favorites(@Req() req: AuthenticatedRequest): Promise<{ gameIds: string[] }> {
    const playerId = this.requirePlayer(req);
    const gameIds = await this.engagement.listFavorites(playerId);
    return { gameIds };
  }

  @Get('games/:gameId/engagement')
  async get(
    @Req() req: AuthenticatedRequest,
    @Param('gameId') gameId: string,
  ): Promise<GameEngagement> {
    const playerId = this.requirePlayer(req);
    return this.engagement.getEngagement(gameId, playerId);
  }

  @Post('games/:gameId/like')
  async like(
    @Req() req: AuthenticatedRequest,
    @Param('gameId') gameId: string,
  ): Promise<ToggleLikeResult> {
    const playerId = this.requirePlayer(req);
    return this.engagement.toggleLike(gameId, playerId);
  }

  @Post('games/:gameId/favorite')
  async favorite(
    @Req() req: AuthenticatedRequest,
    @Param('gameId') gameId: string,
  ): Promise<ToggleFavoriteResult> {
    const playerId = this.requirePlayer(req);
    return this.engagement.toggleFavorite(gameId, playerId);
  }

  @Get('games/:gameId/comments')
  async listComments(
    @Req() req: AuthenticatedRequest,
    @Param('gameId') gameId: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ): Promise<CommentPage> {
    const playerId = this.requirePlayer(req);
    const parsedLimit = limit !== undefined ? Number(limit) : undefined;
    return this.engagement.listComments(gameId, playerId, cursor, parsedLimit);
  }

  @Post('games/:gameId/comments')
  async addComment(
    @Req() req: AuthenticatedRequest,
    @Param('gameId') gameId: string,
    @Body() body: PostCommentRequest,
  ): Promise<GameComment> {
    const playerId = this.requirePlayer(req);
    const text = parseCommentText(body);
    return this.engagement.addComment(gameId, playerId, text);
  }

  @Post('comments/:commentId/like')
  async likeComment(
    @Req() req: AuthenticatedRequest,
    @Param('commentId') commentId: string,
  ): Promise<{ id: string; liked: boolean; likeCount: number }> {
    const playerId = this.requirePlayer(req);
    return this.engagement.toggleCommentLike(commentId, playerId);
  }

  private requirePlayer(req: AuthenticatedRequest): string {
    const playerId = req?.user?.playerId;
    if (!playerId) {
      throw new UnauthorizedException({ error: 'INVALID_SESSION' });
    }
    return playerId;
  }
}
