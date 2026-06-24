// @vitest-environment jsdom
/**
 * SocialPanel tests — likes, favorite, and comments (engagement layer).
 *
 * Uses an injected ApiClient backed by a stub fetch so the panel's load,
 * like-toggle, and comment-post flows are exercised without a real network.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ApiClient } from '../api/client';
import { SocialPanel } from './SocialPanel';

/** Builds an ApiClient whose fetch responds to the engagement endpoints. */
function makeClient(): ApiClient {
  let likeCount = 5;
  let liked = false;
  const comments = [
    {
      id: 'c1',
      gameId: 'tap-rush',
      playerId: 'p2',
      username: 'Bo',
      text: 'Love this one',
      createdAt: '2026-01-01T00:00:00Z',
      likeCount: 1,
      likedByMe: false,
    },
  ];

  const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
    const method = init?.method ?? 'GET';
    const json = (body: unknown): Response =>
      ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify(body),
      }) as unknown as Response;

    if (url.endsWith('/engagement')) {
      return json({ gameId: 'tap-rush', likeCount, commentCount: comments.length, likedByMe: liked, favoritedByMe: false });
    }
    if (url.includes('/comments') && method === 'GET') {
      return json({ items: comments, nextCursor: null });
    }
    if (url.includes('/comments') && method === 'POST') {
      const created = {
        id: 'c2',
        gameId: 'tap-rush',
        playerId: 'me',
        username: 'Me',
        text: JSON.parse(init?.body as string).text,
        createdAt: '2026-02-01T00:00:00Z',
        likeCount: 0,
        likedByMe: false,
      };
      comments.unshift(created);
      return json(created);
    }
    if (url.endsWith('/like') && method === 'POST') {
      liked = !liked;
      likeCount += liked ? 1 : -1;
      return json({ gameId: 'tap-rush', liked, likeCount });
    }
    if (url.endsWith('/favorite')) {
      return json({ gameId: 'tap-rush', favorited: true });
    }
    return json({});
  };

  return new ApiClient({ baseUrl: '', fetchImpl });
}

describe('SocialPanel', () => {
  it('loads and renders like count and existing comments', async () => {
    render(<SocialPanel client={makeClient()} gameId="tap-rush" />);
    await waitFor(() =>
      expect(screen.getByTestId('social-like-count')).toHaveTextContent('5'),
    );
    expect(screen.getByText('Love this one')).toBeInTheDocument();
  });

  it('toggles a like and updates the count', async () => {
    render(<SocialPanel client={makeClient()} gameId="tap-rush" />);
    await waitFor(() =>
      expect(screen.getByTestId('social-like-count')).toHaveTextContent('5'),
    );
    fireEvent.click(screen.getByTestId('social-like'));
    await waitFor(() =>
      expect(screen.getByTestId('social-like-count')).toHaveTextContent('6'),
    );
  });

  it('posts a new comment and prepends it to the list', async () => {
    render(<SocialPanel client={makeClient()} gameId="tap-rush" />);
    await waitFor(() => expect(screen.getByText('Love this one')).toBeInTheDocument());

    const input = screen.getByTestId('social-comment-input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'My first comment' } });
    fireEvent.click(screen.getByTestId('social-comment-submit'));

    await waitFor(() => expect(screen.getByText('My first comment')).toBeInTheDocument());
  });
});
