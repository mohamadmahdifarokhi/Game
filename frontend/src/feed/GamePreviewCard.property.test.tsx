/**
 * Property-based test for preview content completeness (Task 13.3).
 *
 * Property 5: Preview content completeness. For any game and the requesting
 * player's personal best for it, the rendered preview contains the game name,
 * the preview asset reference, and that personal best score. Renders the real
 * GamePreviewCard with arbitrary GamePreview data via Testing Library and
 * asserts the name, preview asset src, and personal best appear in the output.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import fc from 'fast-check';
import type { GameCategory, GamePreview } from '@tmg/shared-types';
import { GamePreviewCard } from './GamePreviewCard';

const CATEGORIES: GameCategory[] = [
  'reflex',
  'puzzle',
  'arcade',
  'memory',
  'precision',
  'word',
  'rhythm',
];

/**
 * Arbitrary GamePreview. Strings are constrained to be non-empty/printable so
 * the rendered text is meaningfully assertable; the URL is a real-ish asset
 * reference so the asset `src` round-trips exactly. `personalBest` covers both
 * an actual score (including 0) and the "no score yet" null case.
 */
const previewArb: fc.Arbitrary<GamePreview> = fc.record({
  gameId: fc
    .string({ minLength: 1, maxLength: 12 })
    .map((s) => `g-${s.replace(/[^a-zA-Z0-9-]/g, '')}-${Math.random().toString(36).slice(2, 6)}`),
  name: fc.string({ minLength: 1, maxLength: 40 }).filter((s) => s.trim().length > 0),
  description: fc.string({ maxLength: 80 }),
  category: fc.constantFrom(...CATEGORIES),
  previewAssetUrl: fc
    .webPath()
    .map((p) => `https://cdn.test${p.startsWith('/') ? p : `/${p}`}.png`),
  personalBest: fc.option(fc.integer({ min: 0, max: 1_000_000 }), { nil: null }),
});

afterEach(() => {
  cleanup();
});

describe('Preview content completeness (Property 5)', () => {
  // Feature: telegram-mini-game-platform, Property 5: Preview content completeness
  it('renders the game name, preview asset, and personal best for any preview (Req 2.4)', () => {
    // Validates: Requirements 2.4
    fc.assert(
      fc.property(previewArb, (preview) => {
        cleanup();
        render(<GamePreviewCard preview={preview} onStart={() => undefined} />);

        // The game name is present in the output. Query the heading directly
        // rather than by accessible name: Testing Library collapses/trims
        // whitespace when computing the accessible name, so a raw name like
        // " !" would not match exactly. Compare the heading's untrimmed
        // textContent against the raw name instead.
        const heading = screen.getByRole('heading');
        expect(heading.textContent).toBe(preview.name);

        // The preview asset reference is rendered as the image src.
        expect(screen.getByTestId(`game-preview-asset-${preview.gameId}`)).toHaveAttribute(
          'src',
          preview.previewAssetUrl,
        );

        // The requesting player's personal best is shown (the score itself when
        // present, the explicit "no best" message when null).
        const bestLine = screen.getByTestId(`game-preview-best-${preview.gameId}`);
        if (preview.personalBest === null) {
          expect(bestLine).toHaveTextContent('No personal best yet');
        } else {
          expect(bestLine).toHaveTextContent(String(preview.personalBest));
        }
      }),
      { numRuns: 100 },
    );
  });
});
