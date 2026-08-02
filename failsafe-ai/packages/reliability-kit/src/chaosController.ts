/**
 * A deliberate, in-memory failure switch. Wiring a real chaos-engineering
 * setup (Toxiproxy, network partition injection, etc.) is out of scope for
 * a portfolio project, but the *value* of chaos testing — proving the
 * fallback chain and circuit breaker actually work — doesn't need that
 * machinery. This gives the same demo: flip a flag, watch the system route
 * around the failure, flip it back.
 */

// Any dependency in the system can register itself as a chaos target by
// name — the LLM tiers ("primary", "secondary") and the payment client
// ("stripe") all share this one controller and one /api/chaos endpoint.
export type ChaosTarget = "primary" | "secondary" | "stripe";

const ALL_TARGETS: ChaosTarget[] = ["primary", "secondary", "stripe"];

class ChaosController {
  private forced = new Set<ChaosTarget>();

  forceFailure(target: ChaosTarget): void {
    this.forced.add(target);
  }

  clear(target?: ChaosTarget): void {
    if (target) this.forced.delete(target);
    else this.forced.clear();
  }

  isForced(target: ChaosTarget): boolean {
    return this.forced.has(target);
  }

  status(): Record<ChaosTarget, boolean> {
    return Object.fromEntries(ALL_TARGETS.map((t) => [t, this.forced.has(t)])) as Record<ChaosTarget, boolean>;
  }
}

export const chaosController = new ChaosController();
