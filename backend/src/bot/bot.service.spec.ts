import { Telegram } from 'telegraf';
import type { Update, UserFromGetMe } from 'telegraf/types';
import { ConfigService } from '../config';
import { BotService } from './bot.service';
import { AVAILABLE_COMMANDS, OPEN_APP_BUTTON_TEXT } from './bot.messages';

/**
 * Unit tests for the {@link BotService} Telegraf command handlers (Req 12.1, 12.3).
 *
 * The service is constructed with a fake {@link ConfigService} so no real
 * secrets or network access are required. `Telegram.prototype.callApi` is
 * stubbed to capture the outbound `sendMessage` payloads produced by the
 * `/start` and unknown-command handlers (Telegraf builds a fresh `Telegram`
 * instance per update, so the stub lives on the prototype). We also pre-seed
 * `botInfo` so `handleUpdate` does not attempt a live `getMe` call.
 */
describe('BotService command handlers', () => {
  const WEB_APP_URL = 'https://app.example.com';

  interface ApiCall {
    method: string;
    payload: Record<string, unknown>;
  }

  const BOT_INFO: UserFromGetMe = {
    id: 1,
    is_bot: true,
    first_name: 'Test',
    username: 'TestBot',
    can_join_groups: true,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
  } as UserFromGetMe;

  let callApiSpy: jest.SpyInstance;
  let calls: ApiCall[];

  beforeEach(() => {
    calls = [];
    callApiSpy = jest
      .spyOn(Telegram.prototype, 'callApi')
      .mockImplementation(async (method: string, payload: unknown) => {
        calls.push({ method, payload: payload as Record<string, unknown> });
        return { ok: true } as never;
      });
  });

  afterEach(() => {
    callApiSpy.mockRestore();
  });

  function createService(): BotService {
    const fakeConfig = {
      telegramBotToken: '123456:test-token',
      webAppUrl: WEB_APP_URL,
    } as unknown as ConfigService;

    const service = new BotService(fakeConfig);
    // Pre-seed botInfo so handleUpdate skips the live getMe() network call.
    (service.telegraf as unknown as { botInfo: UserFromGetMe }).botInfo =
      BOT_INFO;
    return service;
  }

  function textUpdate(text: string): Update {
    return {
      update_id: 1,
      message: {
        message_id: 1,
        date: Math.floor(Date.now() / 1000),
        chat: { id: 42, type: 'private', first_name: 'Tester' },
        from: { id: 42, is_bot: false, first_name: 'Tester' },
        text,
        entities: [{ type: 'bot_command', offset: 0, length: text.length }],
      },
    } as unknown as Update;
  }

  type WebAppButton = { text: string; web_app: { url: string } };
  type ReplyMarkup = { inline_keyboard: WebAppButton[][] };

  it('replies to /start with a control that opens the Mini App (Req 12.1)', async () => {
    const service = createService();

    await service.telegraf.handleUpdate(textUpdate('/start'));

    expect(calls).toHaveLength(1);
    const { method, payload } = calls[0];
    expect(method).toBe('sendMessage');

    const markup = payload.reply_markup as ReplyMarkup;
    const button = markup.inline_keyboard[0][0];
    expect(button.text).toBe(OPEN_APP_BUTTON_TEXT);
    // A Web App button whose url targets the Mini App is the "control to open
    // the Mini App" required by Req 12.1.
    expect(button.web_app.url).toBe(WEB_APP_URL);
  });

  it('replies to an unknown command with the list of available commands (Req 12.3)', async () => {
    const service = createService();

    await service.telegraf.handleUpdate(textUpdate('/doesnotexist'));

    expect(calls).toHaveLength(1);
    const { method, payload } = calls[0];
    expect(method).toBe('sendMessage');

    const text = payload.text as string;
    for (const c of AVAILABLE_COMMANDS) {
      expect(text).toContain(c.command);
    }
  });
});
