import { RefundClient, createStripeClient, toRefundsClient, createStripeStub } from "@failsafe-ai/stripe-client";
import { env, isDevMode } from "./env.js";

export function buildRefundClient(): RefundClient {
  const client =
    !isDevMode && env.stripeSecretKey && env.stripeSecretKey !== "sk_test_xxx"
      ? toRefundsClient(createStripeClient(env.stripeSecretKey))
      : createStripeStub();

  return new RefundClient({
    client,
    maxAttempts: env.modelMaxRetries + 1,
    circuitBreaker: {
      failureThreshold: env.circuitBreakerFailureThreshold,
      cooldownMs: env.circuitBreakerCooldownMs,
    },
  });
}
