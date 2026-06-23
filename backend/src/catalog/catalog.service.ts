import { Injectable, NotFoundException } from '@nestjs/common';
import type { CatalogPage, GameDTO, GamePreview } from '@tmg/shared-types';
import { GameDocument, GameRepository } from '../database';
import { decodeCursor, encodeCursor } from './catalog.cursor';

/** Default page size when the caller does not specify one. */
export const DEFAULT_PAGE_LIMIT = 10;
/** Upper bound on page size to keep responses cheap and bounded. */
export const MAX_PAGE_LIMIT = 50;

/**
 * Read model for the Game_Catalog (Req 5). Serves a cursor-paginated list of
 * enabled games ordered by rank then gameId (Req 5.3, 5.4) and a single-game
 * lookup. New games are added purely by inserting catalog records, so no
 * existing record or code path changes (Req 5.5).
 */
@Injectable()
export class CatalogService {
  constructor(private readonly games: GameRepository) {}

  /**
   * Returns a page of enabled game previews (Req 5.2, 5.3, 5.4). `nextCursor`
   * is non-null only when more pages remain.
   */
  async list(rawCursor?: string, rawLimit?: number): Promise<CatalogPage> {
    const limit = this.normalizeLimit(rawLimit);
    const after = rawCursor ? decodeCursor(rawCursor) ?? undefined : undefined;
    const cursorPos = after
      ? { rank: after.rank, gameId: after.gameId }
      : undefined;

    const docs = await this.games.findEnabledPage(limit, cursorPos);

    const hasMore = docs.length > limit;
    const pageDocs = hasMore ? docs.slice(0, limit) : docs;

    const items: GamePreview[] = pageDocs.map((doc) => this.toPreview(doc));
    const last = pageDocs[pageDocs.length - 1];
    const nextCursor =
      hasMore && last ? encodeCursor({ rank: last.rank, gameId: last._id }) : null;

    return { items, nextCursor };
  }

  /**
   * Returns the full metadata for a single game (Req 5.2). Throws a
   * `GAME_NOT_FOUND` 404 when the id is unknown.
   */
  async getById(gameId: string): Promise<GameDTO> {
    const doc = await this.games.findById(gameId);
    if (!doc) {
      throw new NotFoundException({ error: 'GAME_NOT_FOUND' });
    }
    return this.toDTO(doc);
  }

  private normalizeLimit(rawLimit?: number): number {
    if (rawLimit === undefined || Number.isNaN(rawLimit)) {
      return DEFAULT_PAGE_LIMIT;
    }
    const floored = Math.floor(rawLimit);
    if (floored < 1) {
      return DEFAULT_PAGE_LIMIT;
    }
    return Math.min(floored, MAX_PAGE_LIMIT);
  }

  private toPreview(doc: GameDocument): GamePreview {
    return {
      gameId: doc._id,
      name: doc.name,
      description: doc.description,
      category: doc.category,
      previewAssetUrl: doc.previewAssetRef,
      // Personal best is resolved by the Score module during integration;
      // the catalog read model has no per-player context.
      personalBest: null,
    };
  }

  private toDTO(doc: GameDocument): GameDTO {
    return {
      id: doc._id,
      name: doc.name,
      description: doc.description,
      category: doc.category,
      previewAssetRef: doc.previewAssetRef,
      rank: doc.rank,
      enabled: doc.enabled,
      scoreRange: { min: doc.scoreRange.min, max: doc.scoreRange.max },
      minPlayTimeMs: doc.minPlayTimeMs,
      validationMode: doc.validationMode,
    };
  }
}
