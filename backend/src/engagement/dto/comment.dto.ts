import { BadRequestException } from '@nestjs/common';
import type { PostCommentRequest } from '@tmg/shared-types';

/** Maximum allowed length of a single comment. */
export const MAX_COMMENT_LENGTH = 280;

/**
 * Validates and normalizes a raw comment body. Trims whitespace, rejects empty
 * or over-long text, and collapses control characters so stored comments are
 * safe to render. Throws `BadRequestException` on invalid input.
 */
export function parseCommentText(body: PostCommentRequest | undefined): string {
  const raw = typeof body?.text === 'string' ? body.text : '';
  // Strip control characters (keep normal whitespace) and trim.
  const cleaned = raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
  if (cleaned.length === 0) {
    throw new BadRequestException('EMPTY_COMMENT');
  }
  if (cleaned.length > MAX_COMMENT_LENGTH) {
    throw new BadRequestException('COMMENT_TOO_LONG');
  }
  return cleaned;
}
