import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Telegraf } from 'telegraf';
import { ConfigService } from '../config';
import { parseStartPayload } from './bot.helpers';
import {
  buildGameStartReply,
  buildHelpReply,
  buildStartReply,
} from './bot.messages';
import {
  GAME_SHORT_NAME,
  buildInlineGameResult,
} from './inline-message';
import {
  checkSurfacePermissions,
  type BotPermissions,
} from './permission';
import {
  buildLaunchUrl,
  resolveGameLaunch,
  resolveSurface,
  type Surface,
} from './surface';

/**
 * Telegram Bot bounded context (Req 8, 12). Wires Telegraf command handlers to
 * the pure reply builders in {@link bot.messages} and the deep-link helpers.
 *
 * The bot token and Mini_App URL are read from {@link ConfigService}. The bot
 * is launched (long-polling) on module init and stopped on shutdown. Launch is
 * best-effort: a failure to reach Telegram never crashes the Backend_API.
 */
@Injectable()
export class BotService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BotService.name);
  private readonly bot: Telegraf;

  constructor(private readonly config: ConfigService) {
    this.bot = new Telegraf(this.config.telegramBotToken);
    this.registerHandlers();
  }

  /** Exposes the underlying Telegraf instance (e.g. for webhook wiring/tests). */
  get telegraf(): Telegraf {
    return this.bot;
  }

  private registerHandlers(): void {
    const webAppUrl = this.config.webAppUrl;

    // `/start` and `/start <payload>` (Req 12.1, 12.2, 8.3).
    this.bot.start(async (ctx) => {
      // Telegraf exposes the start parameter via `ctx.startPayload`.
      const payload = (ctx as { startPayload?: string }).startPayload ?? '';
      const { gameId, refPlayerId } = parseStartPayload(payload);

      const reply = gameId
        ? buildGameStartReply(webAppUrl, gameId, refPlayerId)
        : buildStartReply(webAppUrl);

      await ctx.reply(reply.text, reply.markup);
    });

    // `/play` posts an Inline_Game_Message with a Play control into the current
    // surface (private chat, group, or channel). The bot first verifies it has
    // the permissions required to post in that surface and, if not, reports the
    // missing permission to the requester instead of failing silently
    // (Req 16.1, 16.2, 16.3, 16.7).
    this.bot.command('play', async (ctx) => {
      const surface = resolveSurface(ctx.chat?.type);
      if (surface === null) {
        return;
      }

      const permissions = await this.resolveBotPermissions(ctx, surface);
      const check = checkSurfacePermissions(surface, permissions);
      if (!check.allowed) {
        await ctx.reply(check.message);
        return;
      }

      // Post the playable game message carrying the Play control (Req 16.2, 16.3).
      await ctx.replyWithGame(GAME_SHORT_NAME);
    });

    // Inline mode: answer any inline query with an Inline_Game_Message so the
    // game can be posted into private chats, groups, and channels (Req 16.1,
    // 16.2, 16.3).
    this.bot.on('inline_query', async (ctx) => {
      const result = buildInlineGameResult(`game_${GAME_SHORT_NAME}`);
      await ctx.answerInlineQuery([result], { cache_time: 0 });
    });

    // `callback_game`: a member tapped the Play control. Resolve the launching
    // player and originating surface, then open the Game for that player so the
    // resulting Score is attributed to them within that surface (Req 16.4).
    this.bot.gameQuery(async (ctx) => {
      const resolution = resolveGameLaunch(
        {
          fromUserId: ctx.from?.id,
          chatType: ctx.callbackQuery.message?.chat?.type,
        },
        GAME_SHORT_NAME,
      );
      if (!resolution.ok) {
        await ctx.answerCbQuery('Unable to launch the game here.');
        return;
      }
      const url = buildLaunchUrl(webAppUrl, resolution.launch);
      await ctx.answerGameQuery(url);
    });

    // Unknown command → list available commands (Req 12.3).
    this.bot.on('text', async (ctx) => {
      const text = ctx.message.text ?? '';
      if (!text.startsWith('/')) {
        return;
      }
      const reply = buildHelpReply();
      await ctx.reply(reply.text, reply.markup);
    });
  }

  /**
   * Reads the bot's effective permissions in the current chat via
   * `getChatMember`, mapping the reported member status to {@link BotPermissions}.
   * Defaults to no permissions on any failure so the caller reports a missing
   * permission rather than crashing (Req 16.7). Private chats need no grant.
   */
  private async resolveBotPermissions(
    ctx: {
      telegram: {
        getChatMember: (chatId: number, userId: number) => Promise<unknown>;
      };
      chat?: { id: number };
      botInfo?: { id: number };
    },
    surface: Surface,
  ): Promise<BotPermissions> {
    if (surface === 'private') {
      return {};
    }
    const chatId = ctx.chat?.id;
    const botId = ctx.botInfo?.id;
    if (chatId === undefined || botId === undefined) {
      return {};
    }
    try {
      const member = (await ctx.telegram.getChatMember(chatId, botId)) as {
        can_send_messages?: boolean;
        can_post_messages?: boolean;
        can_send_other_messages?: boolean;
      };
      return {
        can_send_messages: member.can_send_messages,
        can_post_messages: member.can_post_messages,
        can_send_other_messages: member.can_send_other_messages,
      };
    } catch (err) {
      this.logger.warn(
        `getChatMember failed while resolving bot permissions: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return {};
    }
  }

  async onModuleInit(): Promise<void> {
    // Launch in the background; `launch()` only resolves when the bot stops.
    void this.bot
      .launch()
      .catch((err: unknown) =>
        this.logger.warn(
          `Telegram bot launch failed: ${
            err instanceof Error ? err.message : String(err)
          }`,
        ),
      );
  }

  async onModuleDestroy(): Promise<void> {
    try {
      this.bot.stop('SIGTERM');
    } catch (err) {
      this.logger.warn(
        `Telegram bot stop failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }
}
