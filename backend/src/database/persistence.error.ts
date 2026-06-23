/**
 * Error raised when a MongoDB write operation fails.
 *
 * Every write path wraps its driver call so that any failure surfaces this
 * error to the caller and the operation is never reported as successful
 * (Req 14.4).
 */
export class PersistenceError extends Error {
  /** The logical write operation that failed, e.g. "Player.create". */
  readonly operation: string;
  /** The underlying driver/Mongoose error, preserved for diagnostics. */
  readonly cause?: unknown;

  constructor(operation: string, cause?: unknown) {
    const detail =
      cause instanceof Error ? cause.message : cause ? String(cause) : '';
    super(
      `Persistence write failed for ${operation}${detail ? `: ${detail}` : ''}`,
    );
    this.name = 'PersistenceError';
    this.operation = operation;
    this.cause = cause;
  }
}

/**
 * Executes a write operation and guarantees its result is only returned on
 * success. Any thrown error (including driver-level failures and a rejected
 * promise) is re-surfaced as a {@link PersistenceError}; a write is never
 * reported as successful when it failed (Req 14.4).
 *
 * @param operation human-readable label of the write, used in error messages.
 * @param write a thunk performing the actual write and resolving to its result.
 */
export async function runWrite<T>(
  operation: string,
  write: () => Promise<T>,
): Promise<T> {
  try {
    return await write();
  } catch (err) {
    // Never swallow the failure: re-throw so the caller cannot mistake a
    // failed write for a successful one (Req 14.4).
    throw new PersistenceError(operation, err);
  }
}
