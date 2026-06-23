/**
 * Request body for `POST /auth/telegram` (design Auth Module contract).
 */
export class TelegramAuthDto {
  /** Raw Telegram Web App `initData` query string. */
  initData!: string;
}
