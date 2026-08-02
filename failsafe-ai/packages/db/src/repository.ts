import { randomUUID } from "node:crypto";
import { pool } from "./pool.js";
import type {
  ConversationRow,
  ConversationChannel,
  MessageRow,
  MessageRole,
  RefundRequestRow,
  RefundStatus,
  EscalationTicketRow,
  EscalationPriority,
  ModelCallLogRow,
  CallTier,
  PolicyDocumentRow,
  DeadLetterJobRow,
} from "./types.js";

function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, "")}`;
}

// ---------- Conversations ----------

export async function createConversation(input: {
  customerRef: string;
  channel: ConversationChannel;
  correlationId: string;
}): Promise<ConversationRow> {
  const id = newId("conv");
  const { rows } = await pool.query<ConversationRow>(
    `INSERT INTO conversations (id, "customerRef", channel, status, "correlationId", "updatedAt")
     VALUES ($1, $2, $3, 'OPEN', $4, now())
     RETURNING *`,
    [id, input.customerRef, input.channel, input.correlationId]
  );
  return rows[0]!;
}

export async function getConversationById(id: string): Promise<ConversationRow | null> {
  const { rows } = await pool.query<ConversationRow>(`SELECT * FROM conversations WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

export async function updateConversationStatus(
  id: string,
  status: ConversationRow["status"]
): Promise<void> {
  await pool.query(`UPDATE conversations SET status = $2, "updatedAt" = now() WHERE id = $1`, [id, status]);
}

// ---------- Messages ----------

export async function insertMessage(input: {
  conversationId: string;
  role: MessageRole;
  content: string;
  modelUsed?: string;
  confidence?: number;
  latencyMs?: number;
}): Promise<MessageRow> {
  const id = newId("msg");
  const { rows } = await pool.query<MessageRow>(
    `INSERT INTO messages (id, "conversationId", role, content, "modelUsed", confidence, "latencyMs")
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [
      id,
      input.conversationId,
      input.role,
      input.content,
      input.modelUsed ?? null,
      input.confidence ?? null,
      input.latencyMs ?? null,
    ]
  );
  return rows[0]!;
}

export async function listMessages(conversationId: string): Promise<MessageRow[]> {
  const { rows } = await pool.query<MessageRow>(
    `SELECT * FROM messages WHERE "conversationId" = $1 ORDER BY "createdAt" ASC`,
    [conversationId]
  );
  return rows;
}

// ---------- Refund requests ----------
// createPendingRefundRequest MUST be called — and awaited — before the
// Stripe call is made. See packages/stripe-client/src/refundClient.ts for
// why that ordering is what makes retries idempotent instead of dangerous.

export async function createPendingRefundRequest(input: {
  conversationId: string;
  orderId: string;
  amountCents: number;
  idempotencyKey: string;
}): Promise<RefundRequestRow> {
  const id = newId("rr");
  const { rows } = await pool.query<RefundRequestRow>(
    `INSERT INTO refund_requests (id, "conversationId", "orderId", "amountCents", status, "idempotencyKey", "updatedAt")
     VALUES ($1, $2, $3, $4, 'PENDING', $5, now())
     RETURNING *`,
    [id, input.conversationId, input.orderId, input.amountCents, input.idempotencyKey]
  );
  return rows[0]!;
}

export async function updateRefundRequestResult(
  id: string,
  result: { status: RefundStatus; stripeRefundId?: string; errorCode?: string }
): Promise<RefundRequestRow> {
  const { rows } = await pool.query<RefundRequestRow>(
    `UPDATE refund_requests
     SET status = $2, "stripeRefundId" = $3, "errorCode" = $4, "updatedAt" = now()
     WHERE id = $1
     RETURNING *`,
    [id, result.status, result.stripeRefundId ?? null, result.errorCode ?? null]
  );
  return rows[0]!;
}

export async function getRefundRequestById(id: string): Promise<RefundRequestRow | null> {
  const { rows } = await pool.query<RefundRequestRow>(`SELECT * FROM refund_requests WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

// ---------- Escalation tickets ----------

export async function createEscalationTicket(input: {
  conversationId: string;
  reason: string;
  priority: EscalationPriority;
}): Promise<EscalationTicketRow> {
  const id = newId("esc");
  const { rows } = await pool.query<EscalationTicketRow>(
    `INSERT INTO escalation_tickets (id, "conversationId", reason, priority, status)
     VALUES ($1, $2, $3, $4, 'OPEN')
     RETURNING *`,
    [id, input.conversationId, input.reason, input.priority]
  );
  return rows[0]!;
}

export async function listOpenEscalations(): Promise<EscalationTicketRow[]> {
  const { rows } = await pool.query<EscalationTicketRow>(
    `SELECT * FROM escalation_tickets WHERE status = 'OPEN' ORDER BY "createdAt" ASC`
  );
  return rows;
}

export async function resolveEscalationTicket(
  id: string,
  assignedAgent?: string
): Promise<EscalationTicketRow | null> {
  const { rows } = await pool.query<EscalationTicketRow>(
    `UPDATE escalation_tickets
     SET status = 'RESOLVED', "assignedAgent" = COALESCE($2, "assignedAgent"), "resolvedAt" = now()
     WHERE id = $1
     RETURNING *`,
    [id, assignedAgent ?? null]
  );
  return rows[0] ?? null;
}

// ---------- Model call logs ----------

export async function insertModelCallLog(input: {
  conversationId: string;
  tier: CallTier;
  modelName: string;
  attemptNumber: number;
  success: boolean;
  errorCode?: string;
  latencyMs: number;
}): Promise<ModelCallLogRow> {
  const id = newId("mcl");
  const { rows } = await pool.query<ModelCallLogRow>(
    `INSERT INTO model_call_logs
       (id, "conversationId", tier, "modelName", "attemptNumber", success, "errorCode", "latencyMs")
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [
      id,
      input.conversationId,
      input.tier,
      input.modelName,
      input.attemptNumber,
      input.success,
      input.errorCode ?? null,
      input.latencyMs,
    ]
  );
  return rows[0]!;
}

// ---------- Policy documents ----------
// MVP retrieval is a plain lookup by store, not a vector search — see
// services/policyRetrieval.ts for the pgvector query this is designed to
// grow into once policy docs are actually embedded.

export async function getLatestPolicyForStore(storeId: string): Promise<PolicyDocumentRow | null> {
  const { rows } = await pool.query<PolicyDocumentRow>(
    `SELECT id, "storeId", title, content, version, "createdAt", "updatedAt"
     FROM policy_documents WHERE "storeId" = $1 ORDER BY version DESC LIMIT 1`,
    [storeId]
  );
  return rows[0] ?? null;
}

export async function createPolicyDocument(input: {
  storeId: string;
  title: string;
  content: string;
}): Promise<PolicyDocumentRow> {
  const existing = await getLatestPolicyForStore(input.storeId);
  const version = (existing?.version ?? 0) + 1;
  const id = newId("pol");
  const { rows } = await pool.query<PolicyDocumentRow>(
    `INSERT INTO policy_documents (id, "storeId", title, content, version, "updatedAt")
     VALUES ($1, $2, $3, $4, $5, now())
     RETURNING id, "storeId", title, content, version, "createdAt", "updatedAt"`,
    [id, input.storeId, input.title, input.content, version]
  );
  return rows[0]!;
}

// ---------- Dead-letter jobs ----------

export async function insertDeadLetterJob(input: {
  jobType: string;
  payload: unknown;
  failureReason: string;
  retryCount?: number;
}): Promise<DeadLetterJobRow> {
  const id = newId("dlj");
  const { rows } = await pool.query<DeadLetterJobRow>(
    `INSERT INTO dead_letter_jobs (id, "jobType", payload, "failureReason", "retryCount")
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [id, input.jobType, JSON.stringify(input.payload), input.failureReason, input.retryCount ?? 0]
  );
  return rows[0]!;
}

export async function listDeadLetterJobs(): Promise<DeadLetterJobRow[]> {
  const { rows } = await pool.query<DeadLetterJobRow>(`SELECT * FROM dead_letter_jobs ORDER BY "createdAt" DESC`);
  return rows;
}

export async function listUnresolvedDeadLetterJobs(jobType?: string): Promise<DeadLetterJobRow[]> {
  const { rows } = await pool.query<DeadLetterJobRow>(
    `SELECT * FROM dead_letter_jobs
     WHERE "resolvedAt" IS NULL AND ($1::text IS NULL OR "jobType" = $1)
     ORDER BY "createdAt" ASC`,
    [jobType ?? null]
  );
  return rows;
}

export async function getDeadLetterJobById(id: string): Promise<DeadLetterJobRow | null> {
  const { rows } = await pool.query<DeadLetterJobRow>(`SELECT * FROM dead_letter_jobs WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

export async function resolveDeadLetterJob(id: string): Promise<void> {
  await pool.query(`UPDATE dead_letter_jobs SET "resolvedAt" = now() WHERE id = $1`, [id]);
}

export async function incrementDeadLetterRetryCount(id: string): Promise<void> {
  await pool.query(`UPDATE dead_letter_jobs SET "retryCount" = "retryCount" + 1 WHERE id = $1`, [id]);
}
