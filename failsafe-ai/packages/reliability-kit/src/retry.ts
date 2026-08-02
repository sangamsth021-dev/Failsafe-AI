import { logger, retriesTotal } from "@failsafe-ai/observability";
import { isRetryable, errorCode } from "./errors.js";

export interface RetryOptions {
  dependency: string;
  maxAttempts?: number;
  baseMs?: number;
  maxDelayMs?: number;
  /** Override the default "does error.retryable === true" check. */
  isRetryable?: (error: unknown) => boolean;
}

/**
 * Exponential backoff with full jitter (AWS's recommended formula):
 * delay = random(0, min(maxDelayMs, baseMs * 2^(attempt-1)))
 *
 * Jitter matters as much as the exponential part — without it, every caller
 * that failed at the same moment (e.g. after a brief provider outage) retries
 * in lockstep and re-creates the exact spike that caused the outage.
 */
function computeDelayMs(attempt: number, baseMs: number, maxDelayMs: number): number {
  const cap = Math.min(maxDelayMs, baseMs * 2 ** (attempt - 1));
  return Math.random() * cap;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function retryWithBackoff<T>(fn: () => Promise<T>, options: RetryOptions): Promise<T> {
  const { dependency, maxAttempts = 3, baseMs = 200, maxDelayMs = 4000 } = options;
  const retryCheck = options.isRetryable ?? isRetryable;

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const canRetry = retryCheck(error) && attempt < maxAttempts;

      logger.warn(`${dependency} call failed (attempt ${attempt}/${maxAttempts})`, {
        dependency,
        attempt,
        errorCode: errorCode(error),
        willRetry: canRetry,
      });

      if (!canRetry) throw error;

      retriesTotal.inc({ dependency });
      const delay = computeDelayMs(attempt, baseMs, maxDelayMs);
      await sleep(delay);
    }
  }
  // Unreachable given the loop above always returns or throws, but keeps TS happy.
  throw lastError;
}
