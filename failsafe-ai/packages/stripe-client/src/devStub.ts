import type Stripe from "stripe";
import type { StripeRefundsClient } from "./types.js";
import { randomUUID } from "node:crypto";

/**
 * Explicit adapter rather than passing the real Stripe SDK instance
 * straight through — mapping only the fields the rest of the app actually
 * depends on keeps the contract obvious and avoids the whole app coupling
 * to Stripe's (much larger) real response shape.
 */
export function toRefundsClient(stripe: Stripe): StripeRefundsClient {
  return {
    refunds: {
      async create(params, options) {
        const refund = await stripe.refunds.create(params, options);
        return { id: refund.id, status: refund.status };
      },
    },
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Stands in for Stripe in FAILSAFE_MODE=dev so the full refund flow —
 * idempotency, retries, circuit breaker, chaos mode — can be exercised
 * without a real Stripe test-mode key. Swap in toRefundsClient(realStripe)
 * once STRIPE_SECRET_KEY is set; nothing else changes.
 */
export function createStripeStub(): StripeRefundsClient {
  return {
    refunds: {
      async create(params) {
        await sleep(100 + Math.random() * 200);
        return { id: `re_stub_${randomUUID().slice(0, 12)}`, status: "succeeded" };
      },
    },
  };
}
