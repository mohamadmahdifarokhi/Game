/**
 * Engagement DTOs — likes, favorites, and comments on games.
 *
 * These power the social "stickiness" layer on top of the catalog: players can
 * like a game, save it to favorites, and leave short comments. The aggregate
 * counts plus the requester's own like/favorite state are returned so the UI
 * can render filled/outlined hearts and stars without a second round-trip.
 */

/** Aggregated social stats for a single game, scoped to the requester. */
export interface GameEngagement {
  gameId: string;
  /** Total number of likes across all players. */
  likeCount: number;
  /** Total number of comments. */
  commentCount: number;
  /** Whether the requesting player has liked this game. */
  likedByMe: boolean;
  /** Whether the requesting player has favorited this game. */
  favoritedByMe: boolean;
}

/** Result of toggling a like on a game. */
export interface ToggleLikeResult {
  gameId: string;
  liked: boolean;
  likeCount: number;
}

/** Result of toggling a favorite on a game. */
export interface ToggleFavoriteResult {
  gameId: string;
  favorited: boolean;
}

/** A single player comment on a game. */
export interface GameComment {
  id: string;
  gameId: string;
  playerId: string;
  username?: string;
  text: string;
  createdAt: string;
  /** Number of likes on this comment. */
  likeCount: number;
  /** Whether the requesting player liked this comment. */
  likedByMe: boolean;
}

/** A cursor-paginated page of comments (newest first). */
export interface CommentPage {
  items: GameComment[];
  nextCursor: string | null;
}

/** Request body for posting a comment. */
export interface PostCommentRequest {
  text: string;
}
