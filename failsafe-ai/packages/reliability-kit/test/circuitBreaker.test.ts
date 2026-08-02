import { describe, it, expect, vi } from "vitest";
import { CircuitBreaker } from "../src/circuitBreaker.js";
import { CircuitOpenError } from "../src/errors.js";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("CircuitBreaker", () => {
  it("starts closed and lets calls through", async () => {
    const cb = new CircuitBreaker({ dependency: "test" });
    expect(cb.getState()).toBe("closed");
    const result = await cb.execute(() => Promise.resolve("ok"));
    expect(result).toBe("ok");
    expect(cb.getState()).toBe("closed");
  });

  it("opens after the failure threshold and short-circuits without calling fn again", async () => {
    const cb = new CircuitBreaker({ dependency: "test", failureThreshold: 3, cooldownMs: 10_000 });
    const failing = vi.fn().mockRejectedValue(new Error("down"));

    for (let i = 0; i < 3; i++) {
      await expect(cb.execute(failing)).rejects.toThrow("down");
    }
    expect(cb.getState()).toBe("open");
    expect(failing).toHaveBeenCalledTimes(3);

    // Circuit is open — further calls must be rejected WITHOUT invoking fn.
    await expect(cb.execute(failing)).rejects.toThrow(CircuitOpenError);
    expect(failing).toHaveBeenCalledTimes(3);
  });

  it("moves to half-open after the cooldown and closes again on a successful trial call", async () => {
    const cb = new CircuitBreaker({ dependency: "test", failureThreshold: 1, cooldownMs: 20 });

    await expect(cb.execute(() => Promise.reject(new Error("down")))).rejects.toThrow("down");
    expect(cb.getState()).toBe("open");

    await sleep(30); // let the cooldown elapse

    const result = await cb.execute(() => Promise.resolve("recovered"));
    expect(result).toBe("recovered");
    expect(cb.getState()).toBe("closed");
  });

  it("re-opens immediately if the half-open trial call also fails", async () => {
    const cb = new CircuitBreaker({ dependency: "test", failureThreshold: 1, cooldownMs: 20 });

    await expect(cb.execute(() => Promise.reject(new Error("down")))).rejects.toThrow("down");
    await sleep(30);

    await expect(cb.execute(() => Promise.reject(new Error("still down")))).rejects.toThrow("still down");
    expect(cb.getState()).toBe("open");
  });
});
