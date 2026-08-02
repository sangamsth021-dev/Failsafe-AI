/**
 * These mirror prisma/schema.prisma field-for-field. If you swap this
 * repository layer for @prisma/client later, these types map 1:1 onto the
 * generated model types — nothing downstream (routes, services) needs to
 * change beyond the import path.
 */

export type ConversationChannel = "WEB_CHAT" | "API";
export type ConversationStatus = "OPEN" | "RESOLVED" | "ESCALATED";
export type MessageRole = "USER" | "ASSISTANT" | "SYSTEM";
export type CallTier = "PRIMARY" | "SECONDARY" | "RULE_BASED";
export type RefundStatus = "PENDING" | "SUCCEEDED" | "FAILED";
export type EscalationPriority = "LOW" | "NORMAL" | "HIGH";
export type EscalationStatus = "OPEN" | "RESOLVED";

export interface ConversationRow {
  id: string;
  customerRef: string;
  channel: ConversationChannel;
  status: ConversationStatus;
  correlationId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface MessageRow {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  modelUsed: string | null;
  confidence: number | null;
  latencyMs: number | null;
  createdAt: Date;
}

export interface RefundRequestRow {
  id: string;
  conversationId: string;
  orderId: string;
  amountCents: number;
  status: RefundStatus;
  idempotencyKey: string;
  stripeRefundId: string | null;
  errorCode: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface EscalationTicketRow {
  id: string;
  conversationId: string;
  reason: string;
  priority: EscalationPriority;
  status: EscalationStatus;
  assignedAgent: string | null;
  createdAt: Date;
  resolvedAt: Date | null;
}

export interface ModelCallLogRow {
  id: string;
  conversationId: string;
  tier: CallTier;
  modelName: string;
  attemptNumber: number;
  success: boolean;
  errorCode: string | null;
  latencyMs: number;
  createdAt: Date;
}

export interface PolicyDocumentRow {
  id: string;
  storeId: string;
  title: string;
  content: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface DeadLetterJobRow {
  id: string;
  jobType: string;
  payload: unknown;
  failureReason: string;
  retryCount: number;
  createdAt: Date;
  resolvedAt: Date | null;
}
