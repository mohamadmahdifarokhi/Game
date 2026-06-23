import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '../config';
import { verifySessionToken } from './session-token';

/**
 * The authenticated principal the guard attaches to the request once a
 * Session_Token is validated. Controllers (Score, Ad) read `req.user.playerId`.
 */
export interface AuthenticatedUser {
  /** Player record id (from the token `sub` claim). */
  playerId: string;
  /** Telegram user id (from the token `tid` claim). */
  telegramId: number;
}

/** Minimal shape of the incoming request the guard reads from / writes to. */
interface GuardRequest {
  headers?: Record<string, unknown>;
  user?: AuthenticatedUser;
}

/**
 * Validates the `Authorization: Bearer <Session_Token>` header on protected
 * routes (Req 1.7, 1.8). On success it attaches the resolved principal to
 * `request.user`; on any missing, malformed, tampered, or expired token it
 * throws `UnauthorizedException('INVALID_SESSION')`, which Nest surfaces as a
 * 401 response.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<GuardRequest>();
    const token = extractBearerToken(request?.headers);

    if (token === null) {
      throw new UnauthorizedException('INVALID_SESSION');
    }

    const result = verifySessionToken(token, this.config.jwtSecret);
    if (!result.ok) {
      throw new UnauthorizedException('INVALID_SESSION');
    }

    request.user = {
      playerId: result.claims.sub,
      telegramId: result.claims.tid,
    };
    return true;
  }
}

/**
 * Extracts the token from an `Authorization: Bearer <token>` header. Returns
 * `null` when the header is absent or not a well-formed Bearer credential.
 */
function extractBearerToken(headers?: Record<string, unknown>): string | null {
  const raw = headers?.authorization ?? headers?.Authorization;
  if (typeof raw !== 'string') {
    return null;
  }

  const match = /^Bearer (.+)$/.exec(raw.trim());
  if (!match) {
    return null;
  }

  const token = match[1].trim();
  return token.length > 0 ? token : null;
}
