/**
 * SocialPanel — likes, favorite, and comments for a game (engagement layer).
 *
 * Shown alongside the leaderboard after a game ends. Renders a like button with
 * a live count, a favorite (star) toggle, and a comment thread with a composer.
 * All state is owned here; the parent injects the API client and gameId.
 */
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { GameComment, GameEngagement } from '@tmg/shared-types';
import {
  fetchComments,
  fetchEngagement,
  postComment,
  toggleCommentLike,
  toggleFavorite,
  toggleLike,
} from '../api/engagement';
import type { ApiClient } from '../api/client';

export interface SocialPanelProps {
  client: ApiClient;
  gameId: string;
}

export function SocialPanel({ client, gameId }: SocialPanelProps): JSX.Element {
  const [engagement, setEngagement] = useState<GameEngagement | null>(null);
  const [comments, setComments] = useState<GameComment[]>([]);
  const [draft, setDraft] = useState('');
  const [posting, setPosting] = useState(false);
  const [busyLike, setBusyLike] = useState(false);
  const [busyFav, setBusyFav] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Load engagement + first page of comments when the game changes.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [eng, page] = await Promise.all([
          fetchEngagement(client, gameId),
          fetchComments(client, gameId, { limit: 20 }),
        ]);
        if (cancelled) return;
        setEngagement(eng);
        setComments(Array.isArray(page.items) ? page.items : []);
      } catch {
        if (!cancelled) {
          setEngagement(null);
          setComments([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, gameId]);

  const onToggleLike = useCallback(async () => {
    if (busyLike) return;
    setBusyLike(true);
    try {
      const res = await toggleLike(client, gameId);
      setEngagement((prev) =>
        prev ? { ...prev, liked: res.liked, likedByMe: res.liked, likeCount: res.likeCount } : prev,
      );
    } catch {
      /* keep current state on failure */
    } finally {
      setBusyLike(false);
    }
  }, [busyLike, client, gameId]);

  const onToggleFavorite = useCallback(async () => {
    if (busyFav) return;
    setBusyFav(true);
    try {
      const res = await toggleFavorite(client, gameId);
      setEngagement((prev) =>
        prev ? { ...prev, favoritedByMe: res.favorited } : prev,
      );
    } catch {
      /* ignore */
    } finally {
      setBusyFav(false);
    }
  }, [busyFav, client, gameId]);

  const onSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      const text = draft.trim();
      if (!text || posting) return;
      setPosting(true);
      try {
        const created = await postComment(client, gameId, text);
        setComments((prev) => [created, ...prev]);
        setEngagement((prev) =>
          prev ? { ...prev, commentCount: prev.commentCount + 1 } : prev,
        );
        setDraft('');
      } catch {
        /* leave draft so the user can retry */
      } finally {
        setPosting(false);
      }
    },
    [client, draft, gameId, posting],
  );

  const onLikeComment = useCallback(
    async (commentId: string) => {
      try {
        const res = await toggleCommentLike(client, commentId);
        setComments((prev) =>
          prev.map((c) =>
            c.id === res.id ? { ...c, likeCount: res.likeCount, likedByMe: res.liked } : c,
          ),
        );
      } catch {
        /* ignore */
      }
    },
    [client],
  );

  const likeCount = engagement?.likeCount ?? 0;
  const liked = engagement?.likedByMe ?? false;
  const favorited = engagement?.favoritedByMe ?? false;
  const commentCount = engagement?.commentCount ?? comments.length;

  return (
    <section className="social" aria-label="Game social" data-testid="social-panel">
      <div className="social__actions">
        <button
          type="button"
          className={'social__btn' + (liked ? ' social__btn--active' : '')}
          aria-pressed={liked}
          data-testid="social-like"
          onClick={onToggleLike}
        >
          <span className="social__icon">{liked ? '❤️' : '🤍'}</span>
          <span className="social__count" data-testid="social-like-count">
            {likeCount.toLocaleString()}
          </span>
        </button>

        <button
          type="button"
          className={'social__btn' + (favorited ? ' social__btn--active' : '')}
          aria-pressed={favorited}
          data-testid="social-favorite"
          onClick={onToggleFavorite}
        >
          <span className="social__icon">{favorited ? '⭐' : '☆'}</span>
          <span className="social__label">{favorited ? 'Saved' : 'Save'}</span>
        </button>

        <div className="social__btn social__btn--static" aria-label="comment count">
          <span className="social__icon">💬</span>
          <span className="social__count">{commentCount.toLocaleString()}</span>
        </div>
      </div>

      <form className="social__composer" onSubmit={onSubmit}>
        <input
          type="text"
          className="social__input"
          placeholder="Add a comment…"
          aria-label="add a comment"
          maxLength={280}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          data-testid="social-comment-input"
        />
        <button
          type="submit"
          className="social__post"
          disabled={posting || draft.trim().length === 0}
          data-testid="social-comment-submit"
        >
          Post
        </button>
      </form>

      {comments.length === 0 ? (
        <p className="social__empty" data-testid="social-comments-empty">
          No comments yet. Start the conversation!
        </p>
      ) : (
        <ul className="social__comments">
          {comments.map((c) => (
            <li key={c.id} className="social__comment" data-testid={`social-comment-${c.id}`}>
              <div className="social__comment-head">
                <span className="social__comment-author">{c.username ?? 'Player'}</span>
                <button
                  type="button"
                  className={'social__comment-like' + (c.likedByMe ? ' social__comment-like--active' : '')}
                  onClick={() => onLikeComment(c.id)}
                  aria-pressed={c.likedByMe}
                  aria-label="like comment"
                >
                  {c.likedByMe ? '❤️' : '🤍'} {c.likeCount}
                </button>
              </div>
              <p className="social__comment-text">{c.text}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
