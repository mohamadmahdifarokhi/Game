import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  MultiplayerSession,
  MultiplayerSessionDocument,
} from '../schemas';
import { runWrite } from '../persistence.error';

/**
 * Data-access for the `multiplayer_sessions` collection. Writes are wrapped so
 * any failure surfaces an error to the caller (Req 14.4).
 */
@Injectable()
export class MultiplayerSessionRepository {
  constructor(
    @InjectModel(MultiplayerSession.name)
    private readonly model: Model<MultiplayerSessionDocument>,
  ) {}

  /** Creates a session with a unique join reference (Req 7.1). */
  async create(
    session: Partial<MultiplayerSession>,
  ): Promise<MultiplayerSessionDocument> {
    return runWrite('MultiplayerSession.create', () =>
      this.model.create(session),
    );
  }

  /** Persists changes to an existing session document (Req 7.4–7.7). */
  async save(
    doc: MultiplayerSessionDocument,
  ): Promise<MultiplayerSessionDocument> {
    return runWrite('MultiplayerSession.save', () => doc.save());
  }

  async findByJoinRef(
    joinRef: string,
  ): Promise<MultiplayerSessionDocument | null> {
    return this.model.findOne({ joinRef }).exec();
  }

  async findById(id: string): Promise<MultiplayerSessionDocument | null> {
    return this.model.findById(id).exec();
  }
}
