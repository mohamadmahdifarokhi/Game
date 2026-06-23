/**
 * Request body for `POST /auth/dev` — the development-only browser debug login.
 *
 * All fields are optional; sensible mock defaults are applied when omitted so a
 * plain `POST /auth/dev` with an empty body yields a usable session.
 */
export class DevAuthDto {
  /** Mock Telegram user id. Defaults to a fixed dev id when omitted. */
  telegramId?: number;
  /** Mock username. */
  username?: string;
  /** Mock first name. */
  firstName?: string;
}
