import { env } from "../env.js";
import type { ModelResponse } from "@failsafe-ai/model-router";
import type { EscalationPriority } from "@failsafe-ai/db";

export type EscalationReasonCode = "bottomed_out" | "amount_limit" | "low_confidence";

export interface EscalationDecision {
  escalate: boolean;
  reasonCode?: EscalationReasonCode;
  reason?: string;
  priority: EscalationPriority;
}

/**
 * Three independent triggers, checked in order of severity. Any one of them
 * is sufficient — this is deliberately OR, not a weighted score, so each
 * trigger stays easy to reason about and to tune independently.
 */
export function decideEscalation(response: ModelResponse, amountCents?: number): EscalationDecision {
  if (response.bottomedOut) {
    return {
      escalate: true,
      reasonCode: "bottomed_out",
      reason: "Both model tiers were unavailable — the fallback chain bottomed out at the rule-based tier.",
      priority: "HIGH",
    };
  }

  const amountUsd = (amountCents ?? 0) / 100;
  if (amountUsd > env.escalationAmountLimitUsd) {
    return {
      escalate: true,
      reasonCode: "amount_limit",
      reason: `Refund amount $${amountUsd.toFixed(2)} exceeds the $${env.escalationAmountLimitUsd.toFixed(2)} auto-approval limit.`,
      priority: "HIGH",
    };
  }

  if (response.confidence < env.escalationConfidenceThreshold) {
    return {
      escalate: true,
      reasonCode: "low_confidence",
      reason: `Model confidence ${response.confidence.toFixed(2)} is below the ${env.escalationConfidenceThreshold} threshold.`,
      priority: "NORMAL",
    };
  }

  return { escalate: false, priority: "LOW" };
}
