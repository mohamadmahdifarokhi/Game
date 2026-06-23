import fc from 'fast-check';
import { PersistenceError, runWrite } from './persistence.error';

// Feature: telegram-mini-game-platform, Property 17: Write failures never report success
//
// Property 17: Write failures never report success
// Validates: Requirements 14.4
//
// For any score or player write that fails at the database layer, the operation
// returns an error to the caller and does not report the write as successful.
describe('Property 17: Write failures never report success', () => {
  // Arbitrary that produces a variety of "failure causes" a driver might throw:
  // Error instances, strings, numbers, objects, null and undefined.
  const failureCause = fc.oneof(
    fc.string().map((message) => new Error(message)),
    fc.string(),
    fc.integer(),
    fc.object(),
    fc.constant(null),
    fc.constant(undefined),
  );

  it('re-throws a PersistenceError and never returns a success value for any failing write', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1 }), // operation label
        failureCause,
        fc.boolean(), // whether the thunk throws synchronously or rejects async
        async (operation, cause, throwSync) => {
          // A write thunk that always fails. A genuine success value is returned
          // only if the catch path is somehow skipped, which would fail the test.
          const failingWrite = (): Promise<never> => {
            if (throwSync) {
              throw cause;
            }
            return Promise.reject(cause);
          };

          const notReturned = Symbol('not-returned');
          const notThrown = Symbol('not-thrown');
          let returned: unknown = notReturned;
          let thrown: unknown = notThrown;

          try {
            returned = await runWrite(operation, failingWrite);
          } catch (err) {
            thrown = err;
          }

          // The write must never report success: runWrite must not return a value.
          expect(returned).toBe(notReturned);
          // An error must be surfaced to the caller...
          expect(thrown).not.toBe(notThrown);
          // ...and it must be a PersistenceError carrying the failing operation
          // and preserving the underlying cause for diagnostics.
          expect(thrown).toBeInstanceOf(PersistenceError);
          expect((thrown as PersistenceError).operation).toBe(operation);
          expect((thrown as PersistenceError).cause).toBe(cause);
        },
      ),
      { numRuns: 100 },
    );
  });
});
