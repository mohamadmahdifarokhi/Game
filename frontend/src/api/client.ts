/**
 * REST/WS client for the Backend_API.
 *
 * Responsibilities:
 *   - resolve the API base URL from `VITE_API_BASE_URL`,
 *   - attach `Authorization: Bearer <sessionToken>` to every REST call via the
 *     injected `TokenStore` (Req 1.7),
 *   - expose the WebSocket/Socket.IO auth payload so realtime connections carry
 *     the same session token.
 *
 * The underlying `fetch` is injectable so the client is testable without a
 * real network.
 */
import { TokenStore } from './token-store';

/** A fetch-compatible function (the global `fetch` by default). */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface ApiClientOptions {
  /** API base URL. Defaults to `import.meta.env.VITE_API_BASE_URL` then ''. */
  baseUrl?: string;
  /** Token store providing the session token for header attachment. */
  tokenStore?: TokenStore;
  /** Injectable fetch implementation. Defaults to the global `fetch`. */
  fetchImpl?: FetchLike;
}

/** Error thrown for non-2xx responses, carrying the HTTP status and parsed body. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: unknown,
    message?: string,
  ) {
    super(message ?? `Request failed with status ${status}`);
    this.name = 'ApiError';
  }
}

/** Reads `VITE_API_BASE_URL` defensively (env may be absent in non-Vite contexts). */
function resolveBaseUrl(explicit?: string): string {
  if (typeof explicit === 'string') {
    return explicit;
  }
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return env?.VITE_API_BASE_URL ?? '';
  } catch {
    return '';
  }
}

/** Joins the base URL and a path, avoiding duplicate slashes. */
function joinUrl(baseUrl: string, path: string): string {
  if (!baseUrl) {
    return path;
  }
  const trimmedBase = baseUrl.replace(/\/+$/, '');
  const trimmedPath = path.startsWith('/') ? path : `/${path}`;
  return `${trimmedBase}${trimmedPath}`;
}

export interface RequestOptions {
  /** Extra headers merged with the default Content-Type and auth header. */
  headers?: Record<string, string>;
  /** Skip attaching the Authorization header (e.g. the auth bootstrap call). */
  skipAuth?: boolean;
  /** Abort signal forwarded to fetch. */
  signal?: AbortSignal;
}

export class ApiClient {
  readonly baseUrl: string;
  readonly tokenStore: TokenStore;
  private readonly fetchImpl: FetchLike;

  constructor(options: ApiClientOptions = {}) {
    this.baseUrl = resolveBaseUrl(options.baseUrl);
    this.tokenStore = options.tokenStore ?? new TokenStore();
    const injected = options.fetchImpl;
    this.fetchImpl =
      injected ??
      ((input, init) => {
        if (typeof fetch === 'undefined') {
          throw new Error('No fetch implementation available');
        }
        return fetch(input, init);
      });
  }

  /** Builds request headers, attaching the bearer token unless `skipAuth`. */
  buildHeaders(extra: Record<string, string> = {}, skipAuth = false): Record<string, string> {
    const base = { 'Content-Type': 'application/json', ...extra };
    return skipAuth ? base : this.tokenStore.authHeader(base);
  }

  /** Auth payload for a WebSocket/Socket.IO handshake (Req 1.7). */
  wsAuth(): { token?: string } {
    return this.tokenStore.wsAuth();
  }

  /** Performs a JSON request, attaching auth and parsing/raising errors. */
  async request<T>(method: string, path: string, body?: unknown, opts: RequestOptions = {}): Promise<T> {
    const headers = this.buildHeaders(opts.headers, opts.skipAuth);
    const init: RequestInit = { method, headers };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
    }
    if (opts.signal) {
      init.signal = opts.signal;
    }

    const response = await this.fetchImpl(joinUrl(this.baseUrl, path), init);
    const parsed = await parseBody(response);

    if (!response.ok) {
      throw new ApiError(response.status, parsed);
    }
    return parsed as T;
  }

  get<T>(path: string, opts?: RequestOptions): Promise<T> {
    return this.request<T>('GET', path, undefined, opts);
  }

  post<T>(path: string, body?: unknown, opts?: RequestOptions): Promise<T> {
    return this.request<T>('POST', path, body, opts);
  }
}

/** Parses a JSON response body, tolerating empty/non-JSON payloads. */
async function parseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
