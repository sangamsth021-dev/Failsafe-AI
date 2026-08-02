import { randomUUID } from "node:crypto";
import type { RefundClient } from "@failsafe-ai/stripe-client";
import { repo } from "@failsafe-ai/db";
import type { RefundRequestRow, RefundStatus } from "@failsafe-ai/db";

function toRowStatus(outcome: "succeeded" | "pending" | "failed"): RefundStatus {
  if (outcome === "succeeded") return "SUCCEEDED";
  if (outcome === "failed") return "FAILED";
  return "PENDING";
}

export async function processRefund(
  refundClient: RefundClient,
  input: { conversationId: string; orderId: string; amountCents: number }
): Promise<RefundRequestRow> {
  const idempotencyKey = `refund_${randomUUID()}`;

  // Step 1: persist the pending row BEFORE calling out. If this process
  // crashes right after this write, the row still exists with its key —
  // a retry can reuse it instead of generating a new key and risking a
  // second, distinct Stripe refund for the same request.
  const pending = await repo.createPendingRefundRequest({
    conversationId: input.conversationId,
    orderId: input.orderId,
    amountCents: input.amountCents,
    idempotencyKey,
  });

  // Step 2: call out, using the key that's already durably stored.
  const result = await refundClient.createRefund({
    idempotencyKey,
    // Demo stand-in: a real store would resolve this from its own order
    // records. Out of scope here since there's no real order system.
    paymentIntentId: `pi_demo_${input.orderId}`,
    amountCents: input.amountCents,
  });

  // Step 3: persist the outcome.
  return repo.updateRefundRequestResult(pending.id, {
    status: toRowStatus(result.status),
    stripeRefundId: result.stripeRefundId,
    errorCode: result.errorCode,
  });
}
