import Stripe from "stripe";
import { logger, refundsTotal } from "@failsafe-ai/observability";
import {
  CircuitBreaker,
  retryWithBackoff,
  chaosController,
  RetryableProviderError,
  NonRetryableProviderError,
  errorCode,
} from "@failsafe-ai/reliability-kit";
import type { CreateRefundInput, RefundResult, StripeRefundsClient } from "./types.js";

export interface RefundClientOptions {
  client: StripeRefundsClient;
  maxAttempts?: number;
  circuitBreaker?: { failureThreshold?: number; cooldownMs?: number };
  retry?: { baseMs?: number; maxDelayMs?: number };
}

/**
 * IMPORTANT — idempotency contract:
 *
 * The caller (the refund service / BullMQ processor) MUST generate
 * `idempotencyKey` and persist it on the RefundRequest row — with the row's
 * status set to "pending" — BEFORE calling createRefund(). That ordering is
 * what makes retries safe:
 *
 *   1. write RefundRequest{ idempotencyKey, status: "pending" } to Postgres
 *   2. call createRefund({ idempotencyKey, ... })
 *   3. update the row with the result
 *
 * If the process crashes between steps 2 and 3 (or a caller retries after a
 * timeout), replaying step 2 with the SAME idempotencyKey is safe: Stripe
 * recognizes the key and returns the original result instead of creating a
 * second refund. Generating a fresh key on every call attempt — a common
 * mistake — defeats the entire point of idempotency keys.
 */
export class RefundClient {
  private readonly client: StripeRefundsClient;
  private readonly breaker: CircuitBreaker;
  private readonly maxAttempts: number;
  private readonly retryTiming?: { baseMs?: number; maxDelayMs?: number };

  constructor(options: RefundClientOptions) {
    this.client = options.client;
    this.maxAttempts = options.maxAttempts ?? 3;
    this.retryTiming = options.retry;
    this.breaker = new CircuitBreaker({
      dependency: "stripe",
      failureThreshold: options.circuitBreaker?.failureThreshold,
      cooldownMs: options.circuitBreaker?.cooldownMs,
    });
  }

  async createRefund(input: CreateRefundInput): Promise<RefundResult> {
    if (!input.idempotencyKey) {
      // Not a "retryable" condition — it's a programming error at the call site.
      throw new NonRetryableProviderError(
        "createRefund() called without an idempotencyKey — persist one on the RefundRequest row first",
        "MISSING_IDEMPOTENCY_KEY"
      );
    }

    try {
      const refund = await this.breaker.execute(() =>
        retryWithBackoff(() => this.callStripe(input), {
          dependency: "stripe",
          maxAttempts: this.maxAttempts,
          baseMs: this.retryTiming?.baseMs,
          maxDelayMs: this.retryTiming?.maxDelayMs,
        })
      );

      const status = refund.status === "succeeded" ? "succeeded" : "pending";
      refundsTotal.inc({ status });
      logger.info("Refund processed", {
        stripeRefundId: refund.id,
        status,
        idempotencyKey: input.idempotencyKey,
      });
      return { status, stripeRefundId: refund.id };
    } catch (error) {
      refundsTotal.inc({ status: "failed" });
      const code = errorCode(error);
      logger.error("Refund failed after retries/circuit check", {
        idempotencyKey: input.idempotencyKey,
        errorCode: code,
      });
      return {
        status: "failed",
        errorCode: code,
        errorMessage: error instanceof Error ? error.message : "Unknown error",
      };
    }
  }

  getCircuitState() {
    return this.breaker.getState();
  }

  private async callStripe(input: CreateRefundInput): ReturnType<StripeRefundsClient["refunds"]["create"]> {
    if (chaosController.isForced("stripe")) {
      throw new RetryableProviderError("Simulated Stripe outage via chaos mode", "CHAOS_INJECTED");
    }

    try {
      return await this.client.refunds.create(
        {
          payment_intent: input.paymentIntentId,
          amount: input.amountCents,
          reason: input.reason,
        },
        { idempotencyKey: input.idempotencyKey }
      );
    } catch (error) {
      throw this.classify(error);
    }
  }

  private classify(error: unknown): Error {
    if (error instanceof Stripe.errors.StripeError) {
      switch (error.type) {
        case "StripeConnectionError":
        case "StripeAPIError":
          return new RetryableProviderError(error.message, error.type);
        case "StripeRateLimitError":
          return new RetryableProviderError(error.message, "RATE_LIMIT");
        case "StripeCardError":
        case "StripeInvalidRequestError":
        case "StripeAuthenticationError":
        case "StripePermissionError":
          // Retrying a declined card or a malformed request never helps.
          return new NonRetryableProviderError(error.message, error.type);
        default:
          return new RetryableProviderError(error.message, error.type ?? "STRIPE_UNKNOWN");
      }
    }
    return new RetryableProviderError(error instanceof Error ? error.message : "Unknown Stripe client error");
  }
}
