export type ModelTier = "primary" | "secondary" | "rule_based";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface ModelRequest {
  conversationId: string;
  userMessage: string;
  /** Retrieved policy text to ground the answer in — never let the model invent policy. */
  policyContext?: string;
  history?: ChatTurn[];
}

export interface ModelResponse {
  text: string;
  /** 0..1 — how confident the *system* should be in this answer, not a model's self-report alone. */
  confidence: number;
  tier: ModelTier;
  modelName: string;
  /** true once any tier below "primary" was needed to produce this response. */
  usedFallback: boolean;
  /** true once the chain bottomed out at the rule-based tier — a strong escalation signal. */
  bottomedOut: boolean;
  attempts: AttemptRecord[];
}

export interface AttemptRecord {
  tier: ModelTier;
  modelName: string;
  attemptNumber: number;
  success: boolean;
  latencyMs: number;
  errorCode?: string;
}

export interface ModelProvider {
  readonly name: string;
  readonly tier: ModelTier;
  complete(request: ModelRequest): Promise<{ text: string; confidence: number }>;
}

export type AttemptObserver = (attempt: AttemptRecord & { conversationId: string }) => void;
