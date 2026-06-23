import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '../config';
import {
  InitDataError,
  VerifiedInitData,
  verifyTelegramInitData,
} from './telegram-init-data';

/**
 * Authentication errors returned to the client as the 401 body's `error` field
 * (design Auth Module contract).
 */
export type AuthErrorCode = InitDataError;

/**
 * Auth service. For now this is responsible only for Telegram `initData`
 * validation (Req 1.1–1.4). Player upsert and JWT session issuance are added
 * in a later task (3.3); until then {@link authenticateWithInitData} returns
 * the verified payload so callers can be wired incrementally.
 */
@Injectable()
export class AuthService {
  constructor(private readonly config: ConfigService) {}

  /**
   * Validates incoming Telegram `initData` against the configured bot token.
   *
   * @throws {UnauthorizedException} with body `{ error: 'INVALID_SIGNATURE' | 'EXPIRED_AUTH_DATA' }`
   *   when the signature is invalid (Req 1.3) or the `auth_date` is stale (Req 1.4).
   */
  validateInitData(initData: string): VerifiedInitData {
    const result = verifyTelegramInitData(
      initData,
      this.config.telegramBotToken,
    );

    if (!result.ok) {
      throw new UnauthorizedException({ error: result.error });
    }

    return result;
  }
}
