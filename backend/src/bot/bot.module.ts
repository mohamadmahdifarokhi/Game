import { Module } from '@nestjs/common';
import { ConfigModule } from '../config';
import { BotService } from './bot.service';

/**
 * Telegram Bot bounded context (Req 8, 12). Wires the Telegraf-backed
 * {@link BotService}, reading the bot token and Mini_App URL from the global
 * {@link ConfigService}.
 */
@Module({
  imports: [ConfigModule],
  providers: [BotService],
  exports: [BotService],
})
export class BotModule {}
