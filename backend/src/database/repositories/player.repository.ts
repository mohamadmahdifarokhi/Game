import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Player, PlayerDocument } from '../schemas';
import { runWrite } from '../persistence.error';

/**
 * Data-access for the `players` collection. All writes are wrapped so any
 * failure surfaces an error to the caller (Req 14.4).
 */
@Injectable()
export class PlayerRepository {
  constructor(
    @InjectModel(Player.name)
    private readonly model: Model<PlayerDocument>,
  ) {}

  /** Persists a new Player record (Req 14.1). */
  async create(player: Partial<Player>): Promise<PlayerDocument> {
    return runWrite('Player.create', () => this.model.create(player));
  }

  /**
   * Upserts a Player keyed by Telegram id, enforcing one record per Telegram
   * user (Req 14.3, 1.5). Returns the resulting document.
   */
  async upsertByTelegramId(
    telegramId: number,
    update: Partial<Player>,
  ): Promise<PlayerDocument> {
    return runWrite('Player.upsertByTelegramId', async () => {
      const doc = await this.model
        .findOneAndUpdate(
          { telegramId },
          { $set: update, $setOnInsert: { telegramId } },
          { new: true, upsert: true, setDefaultsOnInsert: true },
        )
        .exec();
      // findOneAndUpdate with upsert always yields a document; guard anyway so
      // we never report a phantom success.
      if (!doc) {
        throw new Error('upsert returned no document');
      }
      return doc;
    });
  }

  async findByTelegramId(telegramId: number): Promise<PlayerDocument | null> {
    return this.model.findOne({ telegramId }).exec();
  }

  async findById(id: string): Promise<PlayerDocument | null> {
    return this.model.findById(id).exec();
  }

  /**
   * Returns the players whose `telegramId` is in the given list. Used by the
   * friends/sync flow to keep only contacts that are registered platform
   * players (Req 10.1). An empty input yields an empty result without a query.
   */
  async findByTelegramIds(
    telegramIds: number[],
  ): Promise<PlayerDocument[]> {
    if (telegramIds.length === 0) {
      return [];
    }
    return this.model.find({ telegramId: { $in: telegramIds } }).exec();
  }

  /**
   * Replaces a Player's `contacts` list with the given set of platform-using
   * contact Telegram ids (Req 10.1). Returns the updated document, or `null`
   * when no Player matches the id.
   */
  async updateContacts(
    id: string,
    contacts: number[],
  ): Promise<PlayerDocument | null> {
    return runWrite('Player.updateContacts', () =>
      this.model
        .findByIdAndUpdate(id, { $set: { contacts } }, { new: true })
        .exec(),
    );
  }
}
