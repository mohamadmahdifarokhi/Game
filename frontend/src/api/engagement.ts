/**
 * Engagement client — likes, favorites, and comments on games.
 *
 * Wraps the social endpoints so the feed can render hearts/stars/comment counts
 * and the post-game screen can show and post comments.
 */
import type {
  CommentPage,
  GameComment,
  GameEngagement,
  ToggleFavoriteResult,
  ToggleLikeResult,
} from '@tmg/shared-types';
import { ApiClient } from './client';

/** Fetches aggregated like/comment counts + the requester's like/fav state. */
export function fetchEngagement(
  client: ApiClient,
  gameId: string,
): Promise<GameEngagement> {
  return client.get<GameEngagement>(
    `/games/${encodeURIComponent(gameId)}/engagement`,
  );
}

/** Toggles the requester's like on a game. */
export function toggleLike(
  client: ApiClient,
  gameId: string,
): Promise<ToggleLikeResult> {
  return client.post<ToggleLikeResult>(`/games/${encodeURIComponent(gameId)}/like`);
}

/** Toggles the requester's favorite on a game. */
export function toggleFavorite(
  client: ApiClient,
  gameId: string,
): Promise<ToggleFavoriteResult> {
  return client.post<ToggleFavoriteResult>(
    `/games/${encodeURIComponent(gameId)}/favorite`,
  );
}

/** Returns the requester's favorited gameIds (newest first). */
export function fetchFavorites(client: ApiClient): Promise<{ gameIds: string[] }> {
  return client.get<{ gameIds: string[] }>('/me/favorites');
}

/** Fetches a page of comments for a game (newest first). */
export function fetchComments(
  client: ApiClient,
  gameId: string,
  options: { cursor?: string; limit?: number } = {},
): Promise<CommentPage> {
  const params = new URLSearchParams();
  if (options.cursor) params.set('cursor', options.cursor);
  if (options.limit) params.set('limit', String(options.limit));
  const query = params.toString();
  const path = `/games/${encodeURIComponent(gameId)}/comments${query ? `?${query}` : ''}`;
  return client.get<CommentPage>(path);
}

/** Posts a comment on a game and returns the created comment. */
export function postComment(
  client: ApiClient,
  gameId: string,
  text: string,
): Promise<GameComment> {
  return client.post<GameComment>(`/games/${encodeURIComponent(gameId)}/comments`, {
    text,
  });
}

/** Toggles a like on a single comment. */
export function toggleCommentLike(
  client: ApiClient,
  commentId: string,
): Promise<{ id: string; liked: boolean; likeCount: number }> {
  return client.post<{ id: string; liked: boolean; likeCount: number }>(
    `/comments/${encodeURIComponent(commentId)}/like`,
  );
}
