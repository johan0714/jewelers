const BASE_DELAY_MS = 2_000;
const MAX_DELAY_MS = 120_000;

/**
 * Exponential backoff delay for transient network/server errors without dropping pending ops.
 */
export function calculateBackoffMs(retryCount: number): number {
  const safeCount = Math.max(0, Math.min(retryCount, 8));
  return Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** safeCount);
}
