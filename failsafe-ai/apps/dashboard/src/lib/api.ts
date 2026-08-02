export interface ChatResponse {
  conversationId: string;
  reply: string;
  tier: "primary" | "secondary" | "rule_based";
  confidence: number;
  usedFallback: boolean;
  escalated: boolean;
  refund?: { status: string; stripeRefundId?: string };
}

export interface EscalationTicket {
  id: string;
  conversationId: string;
  reason: string;
  priority: "LOW" | "NORMAL" | "HIGH";
  status: "OPEN" | "RESOLVED";
  assignedAgent: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface DeadLetterJob {
  id: string;
  jobType: string;
  payload: unknown;
  failureReason: string;
  retryCount: number;
  createdAt: string;
  resolvedAt: string | null;
}

export interface ChaosStatus {
  primary: boolean;
  secondary: boolean;
  stripe: boolean;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`${res.status} ${res.statusText}: ${body}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  sendChat: (input: { customerRef: string; conversationId?: string; message: string; orderId?: string; amountCents?: number }) =>
    request<ChatResponse>("/api/chat", { method: "POST", body: JSON.stringify(input) }),

  listEscalations: () => request<EscalationTicket[]>("/api/escalations"),

  resolveEscalation: (id: string, assignedAgent?: string) =>
    request<EscalationTicket>(`/api/escalations/${id}/resolve`, {
      method: "POST",
      body: JSON.stringify({ assignedAgent }),
    }),

  listDeadLetter: () => request<DeadLetterJob[]>("/api/dead-letter"),

  chaosStatus: () => request<{ status: ChaosStatus }>("/api/chaos"),

  forceChaos: (target: "primary" | "secondary" | "stripe") =>
    request<{ status: ChaosStatus }>(`/api/chaos/${target}`, { method: "POST" }),

  clearChaos: (target?: "primary" | "secondary" | "stripe") =>
    request<{ status: ChaosStatus }>(`/api/chaos/clear`, {
      method: "POST",
      body: JSON.stringify({ target }),
    }),

  health: () => request<{ status: string; db: boolean; redis: boolean; mode: string }>("/api/health"),

  rawMetrics: () => fetch("/api/metrics").then((r) => r.text()),
};
