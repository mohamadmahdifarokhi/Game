/**
 * App — top-level end-to-end wiring (Req 2.1, 3.1, 6.1, 8.1, 9.1, 11.1).
 *
 * Orchestrates the full player flow:
 *   1. Bootstrap Telegram auth on mount (read initData, POST /auth/telegram),
 *      store the session token (Req 1.1).
 *   2. Fetch the catalog (GET /games) and render the Reels-style GameFeed
 *      (Req 2.1), paginating via cursor as the player scrolls (Req 2.6).
 *   3. On Start, mount the GameEngineView for the selected game, resolving its
 *      code-split chunk from the static catalog-to-engine importer registry
 *      (Req 3.1).
 *   4. On game over, the engine submits the signed score to POST /scores
 *      (Req 6.1); the shell then refreshes the leaderboard display (Req 9.1)
 *      and checks interstitial ad eligibility (Req 11.1).
 *   5. The share control opens the Telegram bot share flow (Req 8.1).
 *
 * Collaborators (ApiClient, signer, asset loader, share config) are created
 * once and can be injected for testing.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  GamePreview,
  LeaderboardRange,
  LeaderboardResponse,
  LeaderboardScope,
  PlayerDTO,
} from '@tmg/shared-types';
import {
  ApiClient,
  bootstrapAuth,
  checkInterstitialEligibility,
  createScoreSigner,
  fetchCatalog,
  fetchLeaderboard,
  HttpScoreSubmitter,
  shareResult,
} from './api';
import type { ScoreSigner, ScoreSubmitter } from './engine/game-engine';
import { SessionAssetLoader, type FetchLike as AssetFetchLike } from './engine/asset-loader';
import { GameEngineView } from './engine/GameEngineView';
import { GameFeed, type GameFeedHandle } from './feed';
import { LeaderboardPanel } from './feed/LeaderboardPanel';
import { SocialPanel } from './feed/SocialPanel';
import { getGameImporter } from './games/registry';
import { loadConfig, type AppConfig } from './config';
import { DEMO_CATALOG, DEMO_PLAYER } from './demo';

/** Injectable seams so the wiring is testable without a real network/Telegram. */
export interface AppProps {
  /** Pre-built API client (defaults to one reading VITE_API_BASE_URL). */
  client?: ApiClient;
  /** Score signer (defaults to an HMAC signer from VITE_SCORE_SIGNING_SECRET). */
  signer?: ScoreSigner;
  /** Score submitter (defaults to POST /scores via the client). */
  submitter?: ScoreSubmitter;
  /** Resolved app config (defaults to reading import.meta.env). */
  config?: AppConfig;
  /** Skip the Telegram auth bootstrap (used by tests). */
  skipAuth?: boolean;
}

type Phase = 'authenticating' | 'loading-catalog' | 'feed' | 'playing' | 'error';

/** A noop fetch used when no global fetch exists (keeps the loader constructible). */
const noopAssetFetch: AssetFetchLike = async () => ({
  ok: true,
  status: 200,
  blob: async () => new Uint8Array(),
});

export function App({
  client: injectedClient,
  signer: injectedSigner,
  submitter: injectedSubmitter,
  config: injectedConfig,
  skipAuth = false,
}: AppProps = {}): JSX.Element {
  const config = useMemo(() => injectedConfig ?? loadConfig(), [injectedConfig]);
  const client = useMemo(
    () => injectedClient ?? new ApiClient({ baseUrl: config.apiBaseUrl }),
    [injectedClient, config.apiBaseUrl],
  );

  const [phase, setPhase] = useState<Phase>(skipAuth ? 'loading-catalog' : 'authenticating');
  const [error, setError] = useState<string | null>(null);
  const [player, setPlayer] = useState<PlayerDTO | null>(null);
  const [items, setItems] = useState<GamePreview[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [activeGameId, setActiveGameId] = useState<string | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardResponse | null>(null);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [leaderboardScope, setLeaderboardScope] = useState<LeaderboardScope>('global');
  const [leaderboardRange, setLeaderboardRange] = useState<LeaderboardRange>('alltime');
  const [adEligible, setAdEligible] = useState(false);

  const feedRef = useRef<GameFeedHandle | null>(null);
  // Feed index captured when entering a game, restored on return (Req 3.5).
  const capturedPosition = useRef<number | null>(null);

  // Asset loader + score signer/submitter are session-scoped singletons.
  const assetLoader = useMemo(() => {
    const hasFetch = typeof fetch !== 'undefined';
    return new SessionAssetLoader(hasFetch ? {} : { fetchImpl: noopAssetFetch });
  }, []);

  const signer = useMemo<ScoreSigner | null>(() => {
    if (injectedSigner) {
      return injectedSigner;
    }
    try {
      return createScoreSigner({ secret: config.scoreSigningSecret });
    } catch {
      // Web Crypto unavailable (e.g. older test env); the engine still renders.
      return null;
    }
  }, [injectedSigner, config.scoreSigningSecret]);

  const submitter = useMemo<ScoreSubmitter>(
    () => injectedSubmitter ?? new HttpScoreSubmitter(client),
    [injectedSubmitter, client],
  );

  // 1. Bootstrap Telegram auth on mount (Req 1.1).
  useEffect(() => {
    if (skipAuth) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const auth = await bootstrapAuth(client, {
          allowDevFallback: config.allowDevLogin,
        });
        if (cancelled) return;
        setPlayer(auth.player);
        setPhase('loading-catalog');
      } catch (err) {
        if (cancelled) return;
        // Dev/offline fallback: with no backend reachable, drop into a local
        // demo so the Reels feed is still fully viewable and playable.
        if (config.allowDevLogin) {
          setPlayer(DEMO_PLAYER);
          setItems(DEMO_CATALOG);
          setCursor(null);
          setPhase('feed');
          return;
        }
        setError(toMessage(err));
        setPhase('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, skipAuth]);

  // 2. Fetch the first catalog page once authenticated (Req 2.1).
  useEffect(() => {
    if (phase !== 'loading-catalog') {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const page = await fetchCatalog(client);
        if (cancelled) return;
        setItems(page.items);
        setCursor(page.nextCursor);
        setPhase('feed');
      } catch (err) {
        if (cancelled) return;
        // Dev/offline fallback: show the local demo catalog (Reels feed) when
        // the backend catalog can't be fetched.
        if (config.allowDevLogin) {
          setItems(DEMO_CATALOG);
          setCursor(null);
          setPhase('feed');
          return;
        }
        setError(toMessage(err));
        setPhase('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [phase, client, config.allowDevLogin]);

  // Pagination seam for the feed (Req 2.6).
  const fetchNextPage = useCallback(
    (pageCursor: string) => fetchCatalog(client, { cursor: pageCursor }),
    [client],
  );

  // Preload the successor preview asset (Req 2.7).
  const preloadAsset = useCallback(
    (url: string) => {
      void assetLoader.load(url).catch(() => undefined);
    },
    [assetLoader],
  );

  // Prefetch the successor game's module chunk (Req 2.7, 4.4).
  const prefetchModule = useCallback((gameId: string) => {
    const importer = getGameImporter(gameId);
    if (importer) {
      void importer().catch(() => undefined);
    }
  }, []);

  // Refresh the leaderboard display for a game (Req 9.1, 10.1).
  const refreshLeaderboard = useCallback(
    async (gameId: string, scope: LeaderboardScope, range: LeaderboardRange) => {
      setLeaderboardLoading(true);
      try {
        const board = await fetchLeaderboard(client, gameId, { scope, range });
        setLeaderboard(board);
      } catch {
        setLeaderboard(null);
      } finally {
        setLeaderboardLoading(false);
      }
    },
    [client],
  );

  // Refetch whenever the active game, scope, or range changes (Req 9.1, 10.1).
  useEffect(() => {
    if (phase !== 'playing' || !activeGameId) {
      return;
    }
    void refreshLeaderboard(activeGameId, leaderboardScope, leaderboardRange);
  }, [phase, activeGameId, leaderboardScope, leaderboardRange, refreshLeaderboard]);

  // 3. Start a game: capture feed position and mount the engine (Req 3.1, 3.5).
  const handleStartGame = useCallback((gameId: string) => {
    capturedPosition.current = feedRef.current?.capturePosition() ?? null;
    setLeaderboard(null);
    setLeaderboardScope('global');
    setLeaderboardRange('alltime');
    setAdEligible(false);
    setActiveGameId(gameId);
    setPhase('playing');
  }, []);

  // 4. After a game ends: refresh leaderboard + check ad eligibility (Req 9.1, 11.1).
  const handleResult = useCallback(
    (info: { gameId: string; score: number }) => {
      void refreshLeaderboard(info.gameId, leaderboardScope, leaderboardRange);
      void checkInterstitialEligibility(client, info.gameId).then(setAdEligible);
    },
    [client, refreshLeaderboard, leaderboardScope, leaderboardRange],
  );

  // Return to the feed and restore the captured position (Req 3.4, 3.5).
  const handleExit = useCallback(() => {
    setActiveGameId(null);
    setPhase('feed');
    setLeaderboard(null);
    setAdEligible(false);
    // Restore position after the feed remounts.
    requestAnimationFrame(() => {
      feedRef.current?.restorePosition(capturedPosition.current);
    });
  }, []);

  // 5. Share the result through the Telegram bot share flow (Req 8.1).
  const handleShare = useCallback(
    (info: { gameId: string; score: number }) => {
      const preview = items.find((item) => item.gameId === info.gameId);
      shareResult(
        {
          gameId: info.gameId,
          gameName: preview?.name ?? info.gameId,
          score: info.score,
          refPlayerId: player?.id,
        },
        { botUsername: config.botUsername },
      );
    },
    [items, player?.id, config.botUsername],
  );

  if (phase === 'error') {
    return (
      <main className="app app--error">
        <h1>Telegram Mini Game Platform</h1>
        <p role="alert">{error ?? 'Something went wrong.'}</p>
      </main>
    );
  }

  if (phase === 'authenticating' || phase === 'loading-catalog') {
    return (
      <main className="app app--loading">
        <h1>Telegram Mini Game Platform</h1>
        <p role="status">
          {phase === 'authenticating' ? 'Signing in…' : 'Loading games…'}
        </p>
      </main>
    );
  }

  if (phase === 'playing' && activeGameId) {
    const importer = getGameImporter(activeGameId) ?? undefined;
    return (
      <main className="app app--playing">
        {signer ? (
          <GameEngineView
            gameId={activeGameId}
            importer={importer}
            playerId={player?.id ?? ''}
            signer={signer}
            submitter={submitter}
            assetLoader={assetLoader}
            onExit={handleExit}
            onShare={handleShare}
            onResult={handleResult}
          />
        ) : (
          <p role="alert">Scoring is unavailable in this environment.</p>
        )}

        <LeaderboardPanel
          leaderboard={leaderboard}
          loading={leaderboardLoading}
          scope={leaderboardScope}
          range={leaderboardRange}
          onScopeChange={setLeaderboardScope}
          onRangeChange={setLeaderboardRange}
        />

        <SocialPanel client={client} gameId={activeGameId} />

        {adEligible && (
          <p className="app__ad-slot" data-testid="ad-eligible" role="note">
            Sponsored break available.
          </p>
        )}
      </main>
    );
  }

  return (
    <main className="app app--feed">
      <GameFeed
        ref={feedRef}
        items={items}
        onStartGame={handleStartGame}
        initialCursor={cursor}
        fetchNextPage={fetchNextPage}
        preloadAsset={preloadAsset}
        prefetchModule={prefetchModule}
      />
    </main>
  );
}

function toMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}
