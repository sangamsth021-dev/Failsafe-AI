import { escalationsTotal, logger } from "@failsafe-ai/observability";
import { repo } from "@failsafe-ai/db";
import type { EscalationDecision } from "./confidenceScorer.js";
import type { EscalationTicketRow } from "@failsafe-ai/db";

export async function escalate(
  conversationId: string,
  decision: EscalationDecision
): Promise<EscalationTicketRow> {
  const ticket = await repo.createEscalationTicket({
    conversationId,
    reason: decision.reason ?? "Escalated",
    priority: decision.priority,
  });
  await repo.updateConversationStatus(conversationId, "ESCALATED");

  escalationsTotal.inc({ reason: decision.reasonCode ?? "unspecified" });
  logger.info("Conversation escalated to a human agent", {
    conversationId,
    reasonCode: decision.reasonCode,
    priority: decision.priority,
  });

  return ticket;
}
