import { describe, it, expect, beforeEach, vi } from "vitest";
import Stripe from "stripe";
import { RefundClient } from "../src/refundClient.js";
import { chaosController } from "@failsafe-ai/reliability-kit";
import type { StripeRefundsClient } from "../src/types.js";

function fakeStripeClient(create: StripeRefundsClient["refunds"]["create"]): StripeRefundsClient {
  return { refunds: { create } };
}

const baseInput = {
  idempotencyKey: "refund_req_123",
  paymentIntentId: "pi_123",
  amountCents: 2500,
  reason: "requested_by_customer" as const,
};

describe("RefundClient", () => {
  beforeEach(() => chaosController.clear());

  it("passes the caller-supplied idempotency key straight through to Stripe", async () => {
    const create = vi.fn().mockResolvedValue({ id: "re_1", status: "succeeded" });
    const rc = new RefundClient({ client: fakeStripeClient(create), retry: { baseMs: 1, maxDelayMs: 5 } });

    const result = await rc.createRefund(baseInput);

    expect(result).toEqual({ status: "succeeded", stripeRefundId: "re_1" });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ payment_intent: "pi_123", amount: 2500 }),
      { idempotencyKey: "refund_req_123" }
    );
  });

  it("refuses to call Stripe at all without an idempotency key — this is a caller bug, not a Stripe failure", async () => {
    const create = vi.fn();
    const rc = new RefundClient({ client: fakeStripeClient(create) });

    await expect(rc.createRefund({ ...baseInput, idempotencyKey: "" })).rejects.toThrow(/idempotencyKey/i);
    expect(create).not.toHaveBeenCalled();
  });

  it("retries a transient StripeConnectionError and succeeds once Stripe recovers", async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce(new Stripe.errors.StripeConnectionError({ message: "network blip" }))
      .mockResolvedValueOnce({ id: "re_2", status: "succeeded" });

    const rc = new RefundClient({ client: fakeStripeClient(create), retry: { baseMs: 1, maxDelayMs: 5 } });
    const result = await rc.createRefund(baseInput);

    expect(result.status).toBe("succeeded");
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("does NOT retry a declined card — fails fast with the outcome intact", async () => {
    const create = vi
      .fn()
      .mockRejectedValue(new Stripe.errors.StripeCardError({ message: "Your card was declined.", type: "StripeCardError" }));

    const rc = new RefundClient({ client: fakeStripeClient(create), retry: { baseMs: 1, maxDelayMs: 5 } });
    const result = await rc.createRefund(baseInput);

    expect(result.status).toBe("failed");
    expect(result.errorCode).toBe("StripeCardError");
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("opens the circuit after repeated Stripe failures and stops calling out", async () => {
    const create = vi.fn().mockRejectedValue(new Stripe.errors.StripeAPIError({ message: "down" }));
    const rc = new RefundClient({
      client: fakeStripeClient(create),
      maxAttempts: 1,
      circuitBreaker: { failureThreshold: 2, cooldownMs: 10_000 },
      retry: { baseMs: 1, maxDelayMs: 5 },
    });

    await rc.createRefund(baseInput);
    await rc.createRefund({ ...baseInput, idempotencyKey: "refund_req_124" });
    expect(rc.getCircuitState()).toBe("open");
    expect(create).toHaveBeenCalledTimes(2);

    // Circuit is open — a third call must short-circuit without hitting Stripe again.
    const result = await rc.createRefund({ ...baseInput, idempotencyKey: "refund_req_125" });
    expect(result.status).toBe("failed");
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("simulates a Stripe outage in chaos mode and recovers cleanly once cleared", async () => {
    const create = vi.fn().mockResolvedValue({ id: "re_3", status: "succeeded" });
    const rc = new RefundClient({
      client: fakeStripeClient(create),
      maxAttempts: 1,
      retry: { baseMs: 1, maxDelayMs: 5 },
    });

    chaosController.forceFailure("stripe");
    const duringChaos = await rc.createRefund(baseInput);
    expect(duringChaos.status).toBe("failed");
    expect(duringChaos.errorCode).toBe("CHAOS_INJECTED");
    expect(create).not.toHaveBeenCalled(); // chaos short-circuits before Stripe is ever called

    chaosController.clear("stripe");
    const afterRecovery = await rc.createRefund({ ...baseInput, idempotencyKey: "refund_req_126" });
    expect(afterRecovery.status).toBe("succeeded");
  });
});
