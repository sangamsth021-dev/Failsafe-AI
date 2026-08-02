import type { ModelRouter } from "@failsafe-ai/model-router";
import type { RefundClient } from "@failsafe-ai/stripe-client";
import { newCorrelationId, runWithCorrelationId } from "@failsafe-ai/observability";
import { repo } from "@failsafe-ai/db";
import { retrievePolicyContext } from "./policyRetrieval.js";
import { decideEscalation } from "./confidenceScorer.js";
import { escalate } from "./escalationService.js";
import { processRefund } from "./refundService.js";
import type { ConversationRow, RefundRequestRow } from "@failsafe-ai/db";

export interface ChatInput {
  customerRef: string;
  conversationId?: string;
  message: string;
  /** Present when the message concerns a specific order the demo can act on. */
  orderId?: string;
  amountCents?: number;
}

export interface ChatOutput {
  conversationId: string;
  reply: string;
  tier: string;
  confidence: number;
  usedFallback: boolean;
  escalated: boolean;
  refund?: { status: string; stripeRefundId?: string };
}

async function getOrCreateConversation(input: ChatInput): Promise<ConversationRow> {
  if (input.conversationId) {
    const existing = await repo.getConversationById(input.conversationId);
    if (existing) return existing;
  }
  return repo.createConversation({
    customerRef: input.customerRef,
    channel: "API",
    correlationId: newCorrelationId(),
  });
}

/** A response only ever *offers* to refund when the model actually said so — never trigger a real Stripe call on a guess. */
function modelApprovedRefund(replyText: string): boolean {
  return /process(ing)? the refund|refund now|refund has been (processed|issued)/i.test(replyText);
}

export async function handleChatTurn(
  modelRouter: ModelRouter,
  refundClient: RefundClient,
  input: ChatInput
): Promise<ChatOutput> {
  const conversation = await getOrCreateConversation(input);

  return runWithCorrelationId({ correlationId: conversation.correlationId, conversationId: conversation.id }, async () => {
    await repo.insertMessage({ conversationId: conversation.id, role: "USER", content: input.message });

    const policyContext = await retrievePolicyContext();
    const response = await modelRouter.route({
      conversationId: conversation.id,
      userMessage: input.message,
      policyContext,
    });

    const totalLatencyMs = response.attempts.reduce((sum, a) => sum + a.latencyMs, 0);
    await repo.insertMessage({
      conversationId: conversation.id,
      role: "ASSISTANT",
      content: response.text,
      modelUsed: response.modelName,
      confidence: response.confidence,
      latencyMs: totalLatencyMs,
    });

    const decision = decideEscalation(response, input.amountCents);
    let refundRow: RefundRequestRow | undefined;

    if (decision.escalate) {
      await escalate(conversation.id, decision);
    } else {
      await repo.updateConversationStatus(conversation.id, "RESOLVED");
      if (input.orderId && input.amountCents && modelApprovedRefund(response.text)) {
        refundRow = await processRefund(refundClient, {
          conversationId: conversation.id,
          orderId: input.orderId,
          amountCents: input.amountCents,
        });

        // The model approved the refund and the escalation checks passed —
        // but Stripe itself failed after every retry and the circuit check.
        // That's not something to silently report as "failed" and move on
        // from: it needs a human, and it needs to not vanish from view.
        if (refundRow.status === "FAILED") {
          await repo.insertDeadLetterJob({
            jobType: "refund.create",
            payload: { refundRequestId: refundRow.id, orderId: input.orderId, amountCents: input.amountCents },
            failureReason: refundRow.errorCode ?? "unknown_stripe_failure",
          });
          await escalate(conversation.id, {
            escalate: true,
            reasonCode: "bottomed_out",
            reason: `Refund approved but Stripe failed after retries (${refundRow.errorCode ?? "unknown error"}).`,
            priority: "HIGH",
          });
        }
      }
    }

    return {
      conversationId: conversation.id,
      reply: response.text,
      tier: response.tier,
      confidence: response.confidence,
      usedFallback: response.usedFallback,
      escalated: decision.escalate || refundRow?.status === "FAILED",
      refund: refundRow
        ? { status: refundRow.status, stripeRefundId: refundRow.stripeRefundId ?? undefined }
        : undefined,
    };
  });
}
