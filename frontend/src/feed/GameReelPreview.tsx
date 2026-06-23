/**
 * GameReelPreview — a live, auto-playing preview of a game inside a feed card.
 *
 * This is what makes the feed feel like Instagram Reels: instead of a static
 * thumbnail, each visible slide actually runs the real game in a muted,
 * non-interactive "attract" loop in the background. When the player taps the
 * card they drop straight into the playable session.
 *
 * Behaviour:
 *  - Only the ACTIVE slide (and its immediate neighbours, via the feed's
 *    virtualization) mounts a live preview; inactive slides tear theirs down to
 *    keep things light.
 *  - The preview mounts the real `GameModule` chunk (resolved from the catalog
 *    importer registry) with a no-op, seeded context. It ignores score/ready
 *    callbacks and simply restarts on game-over so the loop never stops.
 *  - The preview layer is `pointer-events: none`; the card owns the tap.
 *  - When no chunk is registered for the id (e.g. in unit tests with synthetic
 *    ids) it falls back to an animated neon gradient so the slide still looks
 *    alive without importing anything.
 */
import { useEffect, useRef } from 'react';
import type { GameContext, GameInstance, GameModule } from '@tmg/shared-types';
import { getGameImporter } from '../games/registry';
import type { GameModuleImporter } from '../engine/module-cache';

export interface GameReelPreviewProps {
  /** Catalog game id whose chunk to preview. */
  gameId: string;
  /** Whether this slide is the active/visible one (drives mount/teardown). */
  active: boolean;
  /** Override the importer (tests); defaults to the catalog registry. */
  importer?: GameModuleImporter | null;
}

/** Deterministic mulberry32 RNG seeded from the game id, for stable previews. */
function seedFromId(id: string): () => number {
  let s = 0;
  for (let i = 0; i < id.length; i += 1) {
    s = (Math.imul(31, s) + id.charCodeAt(i)) | 0;
  }
  let state = s >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function GameReelPreview({
  gameId,
  active,
  importer,
}: GameReelPreviewProps): JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!active) {
      return;
    }
    const host = hostRef.current;
    if (!host) {
      return;
    }
    const resolved = importer ?? getGameImporter(gameId);
    if (!resolved) {
      // No registered chunk — the CSS gradient fallback carries the slide.
      return;
    }

    let disposed = false;
    let instance: GameInstance | null = null;
    let currentModule: GameModule | null = null;
    let restartTimer: ReturnType<typeof setTimeout> | null = null;

    const buildContext = (): GameContext => ({
      container: host,
      assets: { load: async () => undefined },
      rng: seedFromId(gameId),
      onReady: () => undefined,
      onScore: () => undefined,
      // Loop the attract preview: when the demo "ends", start a fresh one.
      onGameOver: () => {
        if (disposed) return;
        restartTimer = setTimeout(() => {
          if (disposed) return;
          teardown();
          start();
        }, 600);
      },
    });

    const start = (): void => {
      try {
        host.replaceChildren();
        if (currentModule) {
          instance = currentModule.mount(buildContext());
        }
      } catch {
        // A preview must never break the feed; fail silently to the fallback.
      }
    };

    const teardown = (): void => {
      try {
        instance?.destroy();
      } catch {
        /* ignore */
      }
      instance = null;
    };

    void resolved()
      .then((mod) => {
        if (disposed) return;
        const m = (mod as { default?: GameModule }).default ?? (mod as GameModule);
        currentModule = m;
        start();
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      if (restartTimer) clearTimeout(restartTimer);
      teardown();
      if (host) host.replaceChildren();
    };
  }, [gameId, active, importer]);

  return (
    <div
      ref={hostRef}
      className="reel-preview"
      data-testid={`reel-preview-${gameId}`}
      aria-hidden="true"
    />
  );
}
