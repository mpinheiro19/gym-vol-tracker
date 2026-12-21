/** The three statements a driver runs around a transaction. */
export interface TransactionControl {
  begin(): Promise<void>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
}

/**
 * BEGIN → task → COMMIT, shared by both drivers so the tests run the device code. On failure
 * it rolls back and rethrows the original error: a ROLLBACK that fails too must not hide why the
 * transaction failed (slice 004, QA round 2, finding 4).
 */
export async function runTransaction<T>(
  control: TransactionControl,
  task: () => Promise<T>,
): Promise<T> {
  await control.begin();
  try {
    const result = await task();
    await control.commit();
    return result;
  } catch (err) {
    try {
      await control.rollback();
    } catch {
      // Keep the original error; a failed ROLLBACK adds nothing to the diagnosis.
    }
    throw err;
  }
}
