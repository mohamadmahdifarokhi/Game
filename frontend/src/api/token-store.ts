/**
 * Session token storage and header attachment (Req 1.6, 1.7).
 *
 * The session token issued by `POST /auth/telegram` must be:
 *   - held in memory for fast, synchronous access on every request,
 *   - mirrored to `sessionStorage` so a reload within the same tab/session
 *     can rehydrate without re-authenticating,
 *   - attached as `Authorization: Bearer <token>` to subsequent REST calls and
 *     exposed for the WebSocket/Socket.IO `auth` payload.
 *
 * The store is deliberately decoupled from the network layer and from any
 * concrete storage implementation (a `StorageLike` is injected) so the
 * token-attachment logic stays trivially unit-testable.
 */

/** The subset of the Web Storage API the token store relies on. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const DEFAULT_STORAGE_KEY = 'tmg.sessionToken';

/** Resolves the browser `sessionStorage`, or `undefined` when unavailable. */
function defaultStorage(): StorageLike | undefined {
  try {
    if (typeof globalThis !== 'undefined' && 'sessionStorage' in globalThis) {
      return (globalThis as unknown as { sessionStorage: StorageLike }).sessionStorage;
    }
  } catch {
    // Access to sessionStorage can throw (e.g. disabled cookies); fall through.
  }
  return undefined;
}

export interface TokenStoreOptions {
  /** Persistent storage backing the in-memory token. Defaults to sessionStorage. */
  storage?: StorageLike;
  /** Key under which the token is persisted. */
  storageKey?: string;
}

/**
 * Holds the session token in memory (source of truth) and mirrors it to a
 * persistent `StorageLike`. Rehydrates from storage on construction.
 */
export class TokenStore {
  private token: string | null = null;
  private readonly storage?: StorageLike;
  private readonly storageKey: string;

  constructor(options: TokenStoreOptions = {}) {
    this.storage = options.storage ?? defaultStorage();
    this.storageKey = options.storageKey ?? DEFAULT_STORAGE_KEY;
    // Rehydrate a token persisted earlier in this browser session.
    const persisted = this.safeRead();
    if (persisted) {
      this.token = persisted;
    }
  }

  /** Returns the current token, or `null` when not authenticated. */
  get(): string | null {
    return this.token;
  }

  /** True when a non-empty token is held. */
  has(): boolean {
    return this.token !== null && this.token.length > 0;
  }

  /** Stores a token in memory and mirrors it to persistent storage (Req 1.6). */
  set(token: string): void {
    this.token = token;
    this.safeWrite(token);
  }

  /** Clears the token from memory and persistent storage. */
  clear(): void {
    this.token = null;
    this.safeRemove();
  }

  /**
   * Returns the `Authorization` header for REST calls, merged with any base
   * headers. When no token is held, no `Authorization` header is added (Req 1.7).
   */
  authHeader(base: Record<string, string> = {}): Record<string, string> {
    if (!this.has()) {
      return { ...base };
    }
    return { ...base, Authorization: `Bearer ${this.token}` };
  }

  /**
   * Returns the auth payload for a WebSocket/Socket.IO handshake
   * (e.g. `io(url, { auth: store.wsAuth() })`). Empty object when unauthenticated.
   */
  wsAuth(): { token?: string } {
    if (!this.has()) {
      return {};
    }
    return { token: this.token as string };
  }

  private safeRead(): string | null {
    try {
      return this.storage?.getItem(this.storageKey) ?? null;
    } catch {
      return null;
    }
  }

  private safeWrite(token: string): void {
    try {
      this.storage?.setItem(this.storageKey, token);
    } catch {
      // Persistence is best-effort; the in-memory token remains authoritative.
    }
  }

  private safeRemove(): void {
    try {
      this.storage?.removeItem(this.storageKey);
    } catch {
      // Ignore storage errors on clear.
    }
  }
}
