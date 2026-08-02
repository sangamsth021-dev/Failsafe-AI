import type { ModelProvider, ModelRequest } from "../types.js";

/**
 * The tertiary tier. By construction this cannot throw, cannot time out,
 * and does not depend on anything external — it's the floor the whole
 * system stands on when both model tiers are unavailable. Its confidence
 * is intentionally fixed low: it exists to hand off cleanly, not to answer.
 */
export class RuleBasedProvider implements ModelProvider {
  readonly name = "rule-based-fallback";
  readonly tier = "rule_based" as const;

  async complete(request: ModelRequest): Promise<{ text: string; confidence: number }> {
    const hasPolicy = Boolean(request.policyContext);
    const text = hasPolicy
      ? "I'm having trouble reaching our AI systems right now, so I don't want to guess on this. " +
        "I've flagged your message for a support agent to review — they'll follow up shortly. " +
        "Your request has been logged and nothing has been lost."
      : "I'm not able to look up policy details right now, so I've escalated this to a human agent " +
        "who will follow up with you directly.";

    return { text, confidence: 0.3 };
  }
}
