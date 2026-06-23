import { Controller, Get, Param, Query } from '@nestjs/common';
import type { CatalogPage, GameDTO } from '@tmg/shared-types';
import { CatalogService } from './catalog.service';

/**
 * HTTP surface for the Game_Catalog (Req 5).
 *
 *   GET /games?cursor=<id>&limit=<n>  -> { items, nextCursor }
 *   GET /games/:gameId                -> GameDTO | 404 GAME_NOT_FOUND
 */
@Controller('games')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  async list(
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ): Promise<CatalogPage> {
    const parsedLimit = limit !== undefined ? Number(limit) : undefined;
    return this.catalog.list(cursor, parsedLimit);
  }

  @Get(':gameId')
  async getOne(@Param('gameId') gameId: string): Promise<GameDTO> {
    return this.catalog.getById(gameId);
  }
}
