import { logger, modelCallsTotal, modelCallLatencyMs } from "@failsafe-ai/observability";
import { CircuitBreaker, retryWithBackoff, errorCode } from "@failsafe-ai/reliability-kit";
import type { AttemptObserver, AttemptRecord, ModelProvider, ModelRequest, ModelResponse } from "./types.js";

export interface ModelRouterOptions {
  /** Ordered fallback chain — index 0 is tried first. The last entry should be a provider that cannot fail. */
  providers: ModelProvider[];
  maxAttemptsPerTier?: number;
  circuitBreaker?: { failureThreshold?: number; cooldownMs?: number };
  retry?: { baseMs?: number; maxDelayMs?: number };
  onAttempt?: AttemptObserver;
}

export class ModelRouter {
  private readonly providers: ModelProvider[];
  private readonly breakers = new Map<string, CircuitBreaker>();
  private readonly maxAttemptsPerTier: number;
  private readonly retryTiming?: { baseMs?: number; maxDelayMs?: number };
  private readonly onAttempt?: AttemptObserver;

  constructor(options: ModelRouterOptions) {
    if (options.providers.length === 0) {
      throw new Error("ModelRouter requires at least one provider");
    }
    this.providers = options.providers;
    this.maxAttemptsPerTier = options.maxAttemptsPerTier ?? 2;
    this.retryTiming = options.retry;
    this.onAttempt = options.onAttempt;

    for (const provider of this.providers) {
      this.breakers.set(
        provider.name,
        new CircuitBreaker({
          dependency: provider.name,
          failureThreshold: options.circuitBreaker?.failureThreshold,
          cooldownMs: options.circuitBreaker?.cooldownMs,
        })
      );
    }
  }

  async route(request: ModelRequest): Promise<ModelResponse> {
    const attempts: AttemptRecord[] = [];

    for (let i = 0; i < this.providers.length; i++) {
      const provider = this.providers[i]!;
      const isLastTier = i === this.providers.length - 1;
      const breaker = this.breakers.get(provider.name)!;
      const startedAt = Date.now();

      try {
        const result = await breaker.execute(() =>
          retryWithBackoff(() => provider.complete(request), {
            dependency: provider.name,
            maxAttempts: isLastTier ? 1 : this.maxAttemptsPerTier,
            baseMs: this.retryTiming?.baseMs,
            maxDelayMs: this.retryTiming?.maxDelayMs,
          })
        );

        const latencyMs = Date.now() - startedAt;
        const record: AttemptRecord = {
          tier: provider.tier,
          modelName: provider.name,
          attemptNumber: i + 1,
          success: true,
          latencyMs,
        };
        attempts.push(record);
        this.recordAttempt(request.conversationId, record);

        return {
          text: result.text,
          confidence: result.confidence,
          tier: provider.tier,
          modelName: provider.name,
          usedFallback: i > 0,
          bottomedOut: provider.tier === "rule_based",
          attempts,
        };
      } catch (error) {
        const latencyMs = Date.now() - startedAt;
        const record: AttemptRecord = {
          tier: provider.tier,
          modelName: provider.name,
          attemptNumber: i + 1,
          success: false,
          latencyMs,
          errorCode: errorCode(error),
        };
        attempts.push(record);
        this.recordAttempt(request.conversationId, record);

        logger.warn(`Tier "${provider.tier}" (${provider.name}) failed — falling back`, {
          conversationId: request.conversationId,
          tier: provider.tier,
          errorCode: errorCode(error),
          isLastTier,
        });

        if (isLastTier) {
          // The rule-based tier is contractually not allowed to fail. If it
          // did, that's a bug in that provider, not a normal fallback case.
          throw new Error(
            `Fatal: the last tier in the fallback chain ("${provider.name}") threw. ` +
              `The last provider must be a guaranteed-success rule-based responder.`
          );
        }
        // otherwise: continue the loop to try the next tier
      }
    }

    // Unreachable: the loop above always returns on the last (guaranteed) tier or throws.
    throw new Error("ModelRouter exhausted its provider chain without a guaranteed-success tier");
  }

  getCircuitState(providerName: string) {
    return this.breakers.get(providerName)?.getState();
  }

  private recordAttempt(conversationId: string, record: AttemptRecord): void {
    modelCallsTotal.inc({ tier: record.tier, status: record.success ? "success" : "failure" });
    modelCallLatencyMs.observe({ tier: record.tier }, record.latencyMs);
    this.onAttempt?.({ ...record, conversationId });
  }
}
