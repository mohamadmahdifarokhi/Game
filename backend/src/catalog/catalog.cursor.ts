/**
 * Opaque cursor for catalog pagination. Encodes the `(rank, gameId)` position
 * of the last item on a page so the next page can resume strictly after it.
 * The catalog is ordered by rank then gameId (Req 5.3), so this pair is a
 * stable, unique key for keyset pagination.
 */
export interface CatalogCursor {
  rank: number;
  gameId: string;
}

/** Encodes a cursor as a URL-safe base64 string. */
export function encodeCursor(cursor: CatalogCursor): string {
  const raw = JSON.stringify([cursor.rank, cursor.gameId]);
  return Buffer.from(raw, 'utf8').toString('base64url');
}

/**
 * Decodes a cursor produced by {@link encodeCursor}. Returns `null` when the
 * value is malformed so callers can treat a bad cursor as "start from the
 * beginning" rather than failing the request.
 */
export function decodeCursor(value: string): CatalogCursor | null {
  try {
    const raw = Buffer.from(value, 'base64url').toString('utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === 'number' &&
      typeof parsed[1] === 'string'
    ) {
      return { rank: parsed[0], gameId: parsed[1] };
    }
    return null;
  } catch {
    return null;
  }
}
