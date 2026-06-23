import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Game, GameDocument } from '../schemas';
import { runWrite } from '../persistence.error';

/**
 * Data-access for the `games` catalog collection. Writes are wrapped so any
 * failure surfaces an error to the caller (Req 14.4).
 */
@Injectable()
export class GameRepository {
  constructor(
    @InjectModel(Game.name)
    private readonly model: Model<GameDocument>,
  ) {}

  /** Inserts a new game without modifying existing records (Req 5.5). */
  async create(game: Game): Promise<GameDocument> {
    return runWrite('Game.create', () => this.model.create(game));
  }

  /** Idempotent insert/update of a catalog game (used by the seed path). */
  async upsert(game: Game): Promise<GameDocument> {
    return runWrite('Game.upsert', async () => {
      const { _id, ...rest } = game;
      const doc = await this.model
        .findOneAndUpdate(
          { _id },
          { $set: rest, $setOnInsert: { _id } },
          { new: true, upsert: true, setDefaultsOnInsert: true },
        )
        .exec();
      if (!doc) {
        throw new Error('upsert returned no document');
      }
      return doc;
    });
  }

  async findById(id: string): Promise<GameDocument | null> {
    return this.model.findById(id).exec();
  }

  /** Returns enabled games ordered by rank then id (Req 5.3, 5.4). */
  async findEnabled(): Promise<GameDocument[]> {
    return this.model
      .find({ enabled: true })
      .sort({ rank: 1, _id: 1 })
      .exec();
  }

  /**
   * Returns a page of enabled games ordered by rank then id (Req 5.3, 5.4),
   * starting strictly after the supplied `(rank, gameId)` cursor. Fetches one
   * extra document so the caller can tell whether more pages remain.
   */
  async findEnabledPage(
    limit: number,
    after?: { rank: number; gameId: string },
  ): Promise<GameDocument[]> {
    const filter: Record<string, unknown> = { enabled: true };
    if (after) {
      filter.$or = [
        { rank: { $gt: after.rank } },
        { rank: after.rank, _id: { $gt: after.gameId } },
      ];
    }
    return this.model
      .find(filter)
      .sort({ rank: 1, _id: 1 })
      .limit(limit + 1)
      .exec();
  }
}
