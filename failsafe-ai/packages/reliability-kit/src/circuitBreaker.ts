import { logger, circuitBreakerState } from "@failsafe-ai/observability";
import { CircuitOpenError } from "./errors.js";

export type CircuitState = "closed" | "open" | "half_open";

const STATE_GAUGE_VALUE: Record<CircuitState, number> = {
  closed: 0,
  open: 1,
  half_open: 2,
};

export interface CircuitBreakerOptions {
  dependency: string;
  failureThreshold?: number;
  cooldownMs?: number;
}

/**
 * Per-dependency circuit breaker. When a dependency is unhealthy, stop
 * calling it — a request that will fail anyway just adds latency and load
 * to something already struggling. Short-circuit instead, straight to
 * whatever fallback the caller has.
 *
 * closed       -> calls flow through normally
 * open         -> calls are rejected immediately (CircuitOpenError), no
 *                 network call is made, until the cooldown elapses
 * half_open    -> one trial call is allowed through; success closes the
 *                 circuit, failure re-opens it and restarts the cooldown
 */
export class CircuitBreaker {
  private state: CircuitState = "closed";
  private consecutiveFailures = 0;
  private openedAt = 0;
  private readonly dependency: string;
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;

  constructor(options: CircuitBreakerOptions) {
    this.dependency = options.dependency;
    this.failureThreshold = options.failureThreshold ?? 5;
    this.cooldownMs = options.cooldownMs ?? 30_000;
    this.publishState();
  }

  getState(): CircuitState {
    return this.state;
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    if (this.state === "open") {
      const elapsed = Date.now() - this.openedAt;
      if (elapsed < this.cooldownMs) {
        throw new CircuitOpenError(this.dependency);
      }
      this.transitionTo("half_open");
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      throw error;
    }
  }

  private onSuccess(): void {
    if (this.state === "half_open") {
      logger.info(`Circuit for ${this.dependency} recovered — closing`, { dependency: this.dependency });
    }
    this.consecutiveFailures = 0;
    this.transitionTo("closed");
  }

  private onFailure(): void {
    this.consecutiveFailures += 1;

    if (this.state === "half_open") {
      // The trial call failed — the dependency is still unhealthy, reopen immediately.
      this.transitionTo("open");
      return;
    }

    if (this.consecutiveFailures >= this.failureThreshold) {
      this.transitionTo("open");
    }
  }

  private transitionTo(next: CircuitState): void {
    if (next === this.state) return;
    const previous = this.state;
    this.state = next;
    if (next === "open") this.openedAt = Date.now();

    logger.warn(`Circuit for ${this.dependency}: ${previous} -> ${next}`, {
      dependency: this.dependency,
      previous,
      next,
      consecutiveFailures: this.consecutiveFailures,
    });
    this.publishState();
  }

  private publishState(): void {
    circuitBreakerState.set({ dependency: this.dependency }, STATE_GAUGE_VALUE[this.state]);
  }

  /** Test/demo helper — force the circuit back to a known state. */
  reset(): void {
    this.consecutiveFailures = 0;
    this.transitionTo("closed");
  }
}
