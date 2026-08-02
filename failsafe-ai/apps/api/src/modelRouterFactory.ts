import {
  ModelRouter,
  AnthropicProvider,
  OpenAiCompatibleProvider,
  RuleBasedProvider,
  StubProvider,
  type ModelProvider,
  type AttemptObserver,
} from "@failsafe-ai/model-router";
import { env, isDevMode } from "./env.js";

function buildPrimaryProvider(): ModelProvider {
  if (!isDevMode && env.anthropicApiKey) {
    return new AnthropicProvider({
      apiKey: env.anthropicApiKey,
      model: env.anthropicPrimaryModel,
      tier: "primary",
      timeoutMs: env.modelTimeoutMs,
    });
  }
  return new StubProvider({ tier: "primary", modelName: "stub-primary", chaosTarget: "primary" });
}

function buildSecondaryProvider(): ModelProvider {
  // Prefer a genuinely different provider for the secondary tier — a total
  // outage at Anthropic shouldn't be able to take this tier down too.
  if (env.fallbackProviderBaseUrl && env.fallbackProviderApiKey && env.fallbackProviderModel) {
    return new OpenAiCompatibleProvider({
      baseUrl: env.fallbackProviderBaseUrl,
      apiKey: env.fallbackProviderApiKey,
      model: env.fallbackProviderModel,
      tier: "secondary",
      timeoutMs: env.modelTimeoutMs,
    });
  }
  if (!isDevMode && env.anthropicApiKey) {
    return new AnthropicProvider({
      apiKey: env.anthropicApiKey,
      model: env.anthropicSecondaryModel,
      tier: "secondary",
      timeoutMs: env.modelTimeoutMs,
    });
  }
  return new StubProvider({ tier: "secondary", modelName: "stub-secondary", chaosTarget: "secondary" });
}

export function buildModelRouter(onAttempt?: AttemptObserver): ModelRouter {
  return new ModelRouter({
    providers: [buildPrimaryProvider(), buildSecondaryProvider(), new RuleBasedProvider()],
    maxAttemptsPerTier: env.modelMaxRetries,
    circuitBreaker: {
      failureThreshold: env.circuitBreakerFailureThreshold,
      cooldownMs: env.circuitBreakerCooldownMs,
    },
    onAttempt,
  });
}
