import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { SessionService } from './session.service';
import { FriendsService } from './friends.service';
import { JwtAuthGuard } from './jwt-auth.guard';

/**
 * Auth bounded context (Req 1). Provides Telegram `initData` validation, the
 * `POST /auth/telegram` endpoint, Player upsert + JWT `Session_Token`
 * issuance, and the `POST /auth/friends/sync` contact-sync endpoint (Req 10.1).
 * Depends on the global ConfigModule (bot token, JWT secret) and the global
 * DatabaseModule (PlayerRepository).
 */
@Module({
  controllers: [AuthController],
  providers: [AuthService, SessionService, FriendsService, JwtAuthGuard],
  exports: [AuthService, SessionService, FriendsService, JwtAuthGuard],
})
export class AuthModule {}
