import type { ModelProvider, ModelRequest, ModelTier } from "../types.js";
import { RetryableProviderError } from "@failsafe-ai/reliability-kit";
import { chaosController, type ChaosTarget } from "@failsafe-ai/reliability-kit";

export interface StubProviderOptions {
  tier: ModelTier;
  modelName: string;
  chaosTarget: ChaosTarget;
  /** Simulated network latency, so the demo dashboard has something to show. */
  latencyMs?: [min: number, max: number];
}

function randomBetween([min, max]: [number, number]): number {
  return Math.round(min + Math.random() * (max - min));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Stands in for a real LLM provider in FAILSAFE_MODE=dev, so the whole
 * request flow — routing, retries, fallback, escalation, observability —
 * can be exercised and demoed with zero API keys. Swap ANTHROPIC_API_KEY
 * in and flip FAILSAFE_MODE=live to use AnthropicProvider instead; nothing
 * else in the codebase needs to change, since both implement ModelProvider.
 */
export class StubProvider implements ModelProvider {
  readonly name: string;
  readonly tier: ModelTier;
  private readonly chaosTarget: ChaosTarget;
  private readonly latencyRange: [number, number];

  constructor(options: StubProviderOptions) {
    this.name = options.modelName;
    this.tier = options.tier;
    this.chaosTarget = options.chaosTarget;
    this.latencyRange = options.latencyMs ?? [150, 600];
  }

  async complete(request: ModelRequest): Promise<{ text: string; confidence: number }> {
    await sleep(randomBetween(this.latencyRange));

    if (chaosController.isForced(this.chaosTarget)) {
      throw new RetryableProviderError(
        `Simulated outage: ${this.chaosTarget} forced to fail via chaos mode`,
        "CHAOS_INJECTED"
      );
    }

    return this.generateAnswer(request);
  }

  /**
   * Simple, transparent heuristics (not a real model) so the demo response
   * and its confidence score are legible and reproducible. This is the one
   * piece of the codebase that's explicitly "fake" — everything routing,
   * retrying, and escalating around it is real.
   */
  private generateAnswer(request: ModelRequest): { text: string; confidence: number } {
    const message = request.userMessage.toLowerCase();
    const hedgeWords = ["maybe", "not sure", "complicated", "special case", "exception"];
    const isHedgy = hedgeWords.some((w) => message.includes(w));
    const mentionsRefund = message.includes("refund");

    if (!request.policyContext) {
      return {
        text: "I don't have a policy document loaded for this store yet, so I can't confirm the refund rules with confidence.",
        confidence: 0.4,
      };
    }

    if (mentionsRefund && !isHedgy) {
      return {
        text:
          `Based on the store's refund policy: ${request.policyContext.slice(0, 180)}` +
          `${request.policyContext.length > 180 ? "..." : ""} — this looks eligible. ` +
          `I'll process the refund now.`,
        confidence: this.tier === "primary" ? 0.86 : 0.78,
      };
    }

    if (isHedgy) {
      return {
        text:
          "This case has some details I'm not fully certain about against the store's policy. " +
          "I'd rather have a human confirm before we proceed.",
        confidence: 0.42,
      };
    }

    return {
      text: `Here's what the store's policy says: ${request.policyContext.slice(0, 220)}`,
      confidence: this.tier === "primary" ? 0.81 : 0.72,
    };
  }
}
