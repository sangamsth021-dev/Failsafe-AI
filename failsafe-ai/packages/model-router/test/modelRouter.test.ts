import { describe, it, expect, beforeEach } from "vitest";
import { ModelRouter } from "../src/modelRouter.js";
import { chaosController } from "@failsafe-ai/reliability-kit";
import { RetryableProviderError } from "@failsafe-ai/reliability-kit";
import type { ModelProvider, ModelRequest } from "../src/types.js";

function makeProvider(opts: {
  name: string;
  tier: "primary" | "secondary" | "rule_based";
  behavior: "always_succeed" | "always_fail" | "fail_once_then_succeed";
}): ModelProvider {
  let callCount = 0;
  return {
    name: opts.name,
    tier: opts.tier,
    async complete() {
      callCount += 1;
      if (opts.behavior === "always_fail") {
        throw new RetryableProviderError(`${opts.name} is down`);
      }
      if (opts.behavior === "fail_once_then_succeed" && callCount === 1) {
        throw new RetryableProviderError(`${opts.name} transient blip`);
      }
      return { text: `response from ${opts.name}`, confidence: 0.9 };
    },
  };
}

const baseRequest: ModelRequest = { conversationId: "conv-1", userMessage: "Can I get a refund?" };

describe("ModelRouter", () => {
  beforeEach(() => chaosController.clear());

  it("serves from the primary tier when it succeeds — no fallback used", async () => {
    const router = new ModelRouter({
      providers: [
        makeProvider({ name: "primary", tier: "primary", behavior: "always_succeed" }),
        makeProvider({ name: "secondary", tier: "secondary", behavior: "always_succeed" }),
        makeProvider({ name: "rule-based", tier: "rule_based", behavior: "always_succeed" }),
      ],
      retry: { baseMs: 1, maxDelayMs: 5 },
    });

    const response = await router.route(baseRequest);
    expect(response.tier).toBe("primary");
    expect(response.usedFallback).toBe(false);
    expect(response.bottomedOut).toBe(false);
    expect(response.attempts).toHaveLength(1);
  });

  it("recovers within the primary tier via retry, without falling back", async () => {
    const router = new ModelRouter({
      providers: [
        makeProvider({ name: "primary", tier: "primary", behavior: "fail_once_then_succeed" }),
        makeProvider({ name: "secondary", tier: "secondary", behavior: "always_succeed" }),
        makeProvider({ name: "rule-based", tier: "rule_based", behavior: "always_succeed" }),
      ],
      maxAttemptsPerTier: 2,
      retry: { baseMs: 1, maxDelayMs: 5 },
    });

    const response = await router.route(baseRequest);
    expect(response.tier).toBe("primary");
    expect(response.usedFallback).toBe(false);
    expect(response.attempts).toHaveLength(1); // one tier-level record, even though it retried internally
  });

  it("falls back to secondary when the primary tier is exhausted", async () => {
    const router = new ModelRouter({
      providers: [
        makeProvider({ name: "primary", tier: "primary", behavior: "always_fail" }),
        makeProvider({ name: "secondary", tier: "secondary", behavior: "always_succeed" }),
        makeProvider({ name: "rule-based", tier: "rule_based", behavior: "always_succeed" }),
      ],
      maxAttemptsPerTier: 1,
      retry: { baseMs: 1, maxDelayMs: 5 },
    });

    const response = await router.route(baseRequest);
    expect(response.tier).toBe("secondary");
    expect(response.usedFallback).toBe(true);
    expect(response.bottomedOut).toBe(false);
    expect(response.attempts.map((a) => a.tier)).toEqual(["primary", "secondary"]);
  });

  it("bottoms out at the rule-based tier when both model tiers are down", async () => {
    const router = new ModelRouter({
      providers: [
        makeProvider({ name: "primary", tier: "primary", behavior: "always_fail" }),
        makeProvider({ name: "secondary", tier: "secondary", behavior: "always_fail" }),
        makeProvider({ name: "rule-based", tier: "rule_based", behavior: "always_succeed" }),
      ],
      maxAttemptsPerTier: 1,
      retry: { baseMs: 1, maxDelayMs: 5 },
    });

    const response = await router.route(baseRequest);
    expect(response.tier).toBe("rule_based");
    expect(response.usedFallback).toBe(true);
    expect(response.bottomedOut).toBe(true);
    expect(response.attempts).toHaveLength(3);
  });

  it("routes around a chaos-forced primary failure and recovers once chaos is cleared", async () => {
    const { StubProvider } = await import("../src/providers/stubProvider.js");
    const { RuleBasedProvider } = await import("../src/providers/ruleBasedProvider.js");

    const router = new ModelRouter({
      providers: [
        new StubProvider({ tier: "primary", modelName: "stub-primary", chaosTarget: "primary", latencyMs: [1, 2] }),
        new StubProvider({ tier: "secondary", modelName: "stub-secondary", chaosTarget: "secondary", latencyMs: [1, 2] }),
        new RuleBasedProvider(),
      ],
      maxAttemptsPerTier: 1,
      retry: { baseMs: 1, maxDelayMs: 5 },
    });

    chaosController.forceFailure("primary");
    const duringChaos = await router.route({ ...baseRequest, policyContext: "Refunds within 30 days." });
    expect(duringChaos.tier).toBe("secondary");
    expect(duringChaos.usedFallback).toBe(true);

    chaosController.clear("primary");
    const afterRecovery = await router.route({ ...baseRequest, policyContext: "Refunds within 30 days." });
    expect(afterRecovery.tier).toBe("primary");
    expect(afterRecovery.usedFallback).toBe(false);
  });

  it("invokes onAttempt for every tier that was tried, tagged with the conversation ID", async () => {
    const observed: Array<{ tier: string; success: boolean; conversationId: string }> = [];
    const router = new ModelRouter({
      providers: [
        makeProvider({ name: "primary", tier: "primary", behavior: "always_fail" }),
        makeProvider({ name: "secondary", tier: "secondary", behavior: "always_succeed" }),
        makeProvider({ name: "rule-based", tier: "rule_based", behavior: "always_succeed" }),
      ],
      maxAttemptsPerTier: 1,
      retry: { baseMs: 1, maxDelayMs: 5 },
      onAttempt: (a) => observed.push({ tier: a.tier, success: a.success, conversationId: a.conversationId }),
    });

    await router.route(baseRequest);
    expect(observed).toEqual([
      { tier: "primary", success: false, conversationId: "conv-1" },
      { tier: "secondary", success: true, conversationId: "conv-1" },
    ]);
  });
});
