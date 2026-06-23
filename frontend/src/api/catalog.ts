/**
 * Game Catalog client (Req 5.2, 5.3, 2.1).
 *
 * Thin typed wrapper over `GET /games?cursor=&limit=` returning a
 * {@link CatalogPage} of feed previews plus the cursor for the next page. The
 * feed renders these previews and requests further pages via the same call
 * (Req 2.6).
 */
import type { CatalogPage } from '@tmg/shared-types';
import { ApiClient } from './client';

export interface FetchCatalogOptions {
  /** Pagination cursor returned by a previous page (Req 2.6). */
  cursor?: string | null;
  /** Page size hint forwarded to the backend. */
  limit?: number;
}

/** Builds the `/games` query string from the optional cursor/limit. */
function buildGamesPath(options: FetchCatalogOptions = {}): string {
  const params = new URLSearchParams();
  if (options.cursor) {
    params.set('cursor', options.cursor);
  }
  if (typeof options.limit === 'number' && Number.isFinite(options.limit)) {
    params.set('limit', String(options.limit));
  }
  const query = params.toString();
  return query ? `/games?${query}` : '/games';
}

/** Fetches a page of catalog previews for the feed (Req 5.2, 2.1). */
export function fetchCatalog(
  client: ApiClient,
  options: FetchCatalogOptions = {},
): Promise<CatalogPage> {
  return client.get<CatalogPage>(buildGamesPath(options));
}
