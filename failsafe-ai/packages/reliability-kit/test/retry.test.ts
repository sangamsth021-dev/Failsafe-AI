import { describe, it, expect, vi } from "vitest";
import { retryWithBackoff } from "../src/retry.js";
import { RetryableProviderError, NonRetryableProviderError } from "../src/errors.js";

describe("retryWithBackoff", () => {
  it("returns the result immediately when the function succeeds on the first try", async () => {
    const fn = vi.fn().mockResolvedValue("ok");
    const result = await retryWithBackoff(fn, { dependency: "test", baseMs: 1, maxDelayMs: 5 });
    expect(result).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("retries a retryable error and succeeds once the dependency recovers", async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new RetryableProviderError("flaky"))
      .mockResolvedValueOnce("recovered");

    const result = await retryWithBackoff(fn, { dependency: "test", baseMs: 1, maxDelayMs: 5, maxAttempts: 3 });
    expect(result).toBe("recovered");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("does not retry a non-retryable error — fails fast", async () => {
    const fn = vi.fn().mockRejectedValue(new NonRetryableProviderError("bad request"));

    await expect(
      retryWithBackoff(fn, { dependency: "test", baseMs: 1, maxDelayMs: 5, maxAttempts: 5 })
    ).rejects.toThrow("bad request");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("gives up after maxAttempts and throws the last error", async () => {
    const fn = vi.fn().mockRejectedValue(new RetryableProviderError("still down"));

    await expect(
      retryWithBackoff(fn, { dependency: "test", baseMs: 1, maxDelayMs: 5, maxAttempts: 3 })
    ).rejects.toThrow("still down");
    expect(fn).toHaveBeenCalledTimes(3);
  });
});
