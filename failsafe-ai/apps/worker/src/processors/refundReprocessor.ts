import { repo } from "@failsafe-ai/db";
import type { DeadLetterJobRow } from "@failsafe-ai/db";
import type { RefundClient } from "@failsafe-ai/stripe-client";
import { logger } from "@failsafe-ai/observability";

interface RefundDeadLetterPayload {
  refundRequestId: string;
  orderId: string;
  amountCents: number;
}

function isRefundPayload(payload: unknown): payload is RefundDeadLetterPayload {
  return (
    typeof payload === "object" &&
    payload !== null &&
    typeof (payload as Record<string, unknown>).refundRequestId === "string" &&
    typeof (payload as Record<string, unknown>).orderId === "string" &&
    typeof (payload as Record<string, unknown>).amountCents === "number"
  );
}

export type ReprocessOutcome = "resolved" | "still_failing" | "skipped";

/**
 * The whole point of this function: retry using the ORIGINAL idempotency
 * key, never a fresh one. The key was already persisted on the
 * RefundRequest row before Stripe was first called — reusing it here is
 * what lets this run safely, any number of times, without risking a second
 * distinct refund for the same request.
 */
export async function reprocessDeadLetterJob(
  refundClient: RefundClient,
  job: DeadLetterJobRow
): Promise<ReprocessOutcome> {
  if (job.jobType !== "refund.create" || !isRefundPayload(job.payload)) {
    logger.warn("Skipping dead-letter job of unrecognized shape", { id: job.id, jobType: job.jobType });
    return "skipped";
  }

  const refundRequest = await repo.getRefundRequestById(job.payload.refundRequestId);
  if (!refundRequest) {
    logger.warn("Dead-letter job references a refund request that no longer exists", { id: job.id });
    return "skipped";
  }

  if (refundRequest.status === "SUCCEEDED") {
    // Already resolved through some other path — just close out the entry.
    await repo.resolveDeadLetterJob(job.id);
    return "resolved";
  }

  const result = await refundClient.createRefund({
    idempotencyKey: refundRequest.idempotencyKey,
    paymentIntentId: `pi_demo_${refundRequest.orderId}`,
    amountCents: refundRequest.amountCents,
  });

  await repo.updateRefundRequestResult(refundRequest.id, {
    status: result.status === "succeeded" ? "SUCCEEDED" : result.status === "failed" ? "FAILED" : "PENDING",
    stripeRefundId: result.stripeRefundId,
    errorCode: result.errorCode,
  });

  if (result.status === "succeeded") {
    await repo.resolveDeadLetterJob(job.id);
    logger.info("Dead-letter refund reprocessed successfully", {
      deadLetterJobId: job.id,
      refundRequestId: refundRequest.id,
    });
    return "resolved";
  }

  await repo.incrementDeadLetterRetryCount(job.id);
  logger.warn("Dead-letter refund still failing after reprocessing attempt", {
    deadLetterJobId: job.id,
    refundRequestId: refundRequest.id,
    errorCode: result.errorCode,
  });
  return "still_failing";
}
