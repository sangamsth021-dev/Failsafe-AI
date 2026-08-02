/**
 * Deliberately explicit error classes rather than sniffing HTTP status codes
 * all over the codebase. Retry logic asks "is this retryable?" exactly once,
 * at the boundary where the error is created — every caller upstream just
 * reacts to the class.
 */

export class TimeoutError extends Error {
  readonly retryable = true;
  readonly code = "TIMEOUT";
  constructor(message = "Operation timed out") {
    super(message);
    this.name = "TimeoutError";
  }
}

export class RetryableProviderError extends Error {
  readonly retryable = true;
  readonly code: string;
  constructor(message: string, code = "PROVIDER_ERROR") {
    super(message);
    this.name = "RetryableProviderError";
    this.code = code;
  }
}

/** e.g. bad request, auth failure, invalid input — retrying will never help. */
export class NonRetryableProviderError extends Error {
  readonly retryable = false;
  readonly code: string;
  constructor(message: string, code = "NON_RETRYABLE") {
    super(message);
    this.name = "NonRetryableProviderError";
    this.code = code;
  }
}

/** Thrown by the circuit breaker itself when it's open — the call never went out. */
export class CircuitOpenError extends Error {
  readonly retryable = false;
  readonly code = "CIRCUIT_OPEN";
  constructor(dependency: string) {
    super(`Circuit for "${dependency}" is open — short-circuiting without calling out`);
    this.name = "CircuitOpenError";
  }
}

export function isRetryable(error: unknown): boolean {
  if (error && typeof error === "object" && "retryable" in error) {
    return Boolean((error as { retryable: unknown }).retryable);
  }
  return false;
}

export function errorCode(error: unknown): string {
  if (error && typeof error === "object" && "code" in error) {
    return String((error as { code: unknown }).code);
  }
  return "UNKNOWN";
}
