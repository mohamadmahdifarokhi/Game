import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { AuthResponse } from '@tmg/shared-types';
import { ConfigService } from '../config';
import { AuthService } from './auth.service';
import { SessionService } from './session.service';
import { FriendsService, FriendsSyncResult } from './friends.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { TelegramAuthDto } from './dto/telegram-auth.dto';
import { DevAuthDto } from './dto/dev-auth.dto';
import { FriendsSyncDto } from './dto/friends-sync.dto';

/**
 * Shape of the request once the JWT guard has populated `user` (Req 1.7).
 */
interface AuthenticatedRequest {
  user?: { playerId?: string; telegramId?: number };
}

/**
 * Auth endpoints. Exposes Telegram initData intake (Req 1.1), validation
 * (Req 1.2–1.4), Player upsert (Req 1.5, 14.1, 14.3), and JWT `Session_Token`
 * issuance (Req 1.6).
 */
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly sessionService: SessionService,
    private readonly friendsService: FriendsService,
    private readonly config: ConfigService,
  ) {}

  @Post('telegram')
  @HttpCode(HttpStatus.OK)
  async authenticateTelegram(@Body() body: TelegramAuthDto): Promise<AuthResponse> {
    if (!body || typeof body.initData !== 'string') {
      throw new BadRequestException({ error: 'MISSING_INIT_DATA' });
    }

    // Throws UnauthorizedException with INVALID_SIGNATURE / EXPIRED_AUTH_DATA
    // on failure (Req 1.3, 1.4).
    const verified = this.authService.validateInitData(body.initData);

    // A verified payload without an embedded user cannot be keyed to a Player.
    if (!verified.user) {
      throw new UnauthorizedException({ error: 'INVALID_SIGNATURE' });
    }

    // Upsert the Player keyed by Telegram id and issue a Session_Token
    // (Req 1.5, 1.6, 14.1, 14.3).
    return this.sessionService.createSessionForUser(verified.user);
  }

  /**
   * POST /auth/dev — DEVELOPMENT-ONLY browser debug login.
   *
   * Mints a Session_Token for a mock Telegram user so the Mini App can be
   * opened and exercised in a normal browser (outside Telegram), where no
   * signed `initData` is available. This bypasses the HMAC signature check, so
   * it is hard-disabled unless `NODE_ENV === 'development'` — any request in
   * another environment is rejected with 403. It must never be reachable in
   * production.
   */
  @Post('dev')
  @HttpCode(HttpStatus.OK)
  async authenticateDev(@Body() body: DevAuthDto): Promise<AuthResponse> {
    if (this.config.nodeEnv !== 'development') {
      throw new ForbiddenException({ error: 'DEV_AUTH_DISABLED' });
    }

    const telegramId =
      typeof body?.telegramId === 'number' && Number.isFinite(body.telegramId)
        ? body.telegramId
        : 999000001;

    return this.sessionService.createSessionForUser({
      id: telegramId,
      username: body?.username ?? 'devuser',
      first_name: body?.firstName ?? 'Dev',
    });
  }

  /**
   * POST /auth/friends/sync — records the player's Telegram contacts that also
   * use the platform, enabling Friend_Leaderboard membership (Req 10.1).
   * Protected: the requester is resolved from the validated Session_Token.
   */
  @Post('friends/sync')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async syncFriends(
    @Req() req: AuthenticatedRequest,
    @Body() body: FriendsSyncDto,
  ): Promise<FriendsSyncResult> {
    const playerId = req?.user?.playerId;
    const telegramId = req?.user?.telegramId;
    if (!playerId || typeof telegramId !== 'number') {
      throw new UnauthorizedException('INVALID_SESSION');
    }

    return this.friendsService.syncContacts(
      playerId,
      telegramId,
      body?.contactIds,
    );
  }
}
