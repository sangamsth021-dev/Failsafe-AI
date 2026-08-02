import Anthropic from "@anthropic-ai/sdk";
import type { ModelProvider, ModelRequest, ModelTier } from "../types.js";
import { NonRetryableProviderError, RetryableProviderError, TimeoutError } from "@failsafe-ai/reliability-kit";

export interface AnthropicProviderOptions {
  apiKey: string;
  model: string;
  tier: ModelTier;
  timeoutMs?: number;
}

const SYSTEM_PROMPT = `You are a customer support agent for an e-commerce store, handling refund
requests and policy questions. Ground every claim about policy strictly in the
policy text you're given — never invent a refund window, exception, or amount
that isn't in it. If the policy text doesn't cover the situation, say so
plainly rather than guessing.

Respond with a short, direct answer for the customer. End your internal
reasoning with a single line in the exact form:
CONFIDENCE: <a number between 0 and 1>
representing how confident you are that your answer is correct and fully
grounded in the provided policy. Do not show this line to the customer —
it will be parsed out programmatically.`;

function parseConfidence(text: string): { text: string; confidence: number } {
  const match = text.match(/CONFIDENCE:\s*([0-9]*\.?[0-9]+)/i);
  const confidence = match ? Math.max(0, Math.min(1, parseFloat(match[1]!))) : 0.6;
  const cleaned = text.replace(/CONFIDENCE:\s*[0-9]*\.?[0-9]+/i, "").trim();
  return { text: cleaned, confidence };
}

export class AnthropicProvider implements ModelProvider {
  readonly name: string;
  readonly tier: ModelTier;
  private readonly client: Anthropic;
  private readonly model: string;
  private readonly timeoutMs: number;

  constructor(options: AnthropicProviderOptions) {
    this.client = new Anthropic({ apiKey: options.apiKey });
    this.model = options.model;
    this.tier = options.tier;
    this.name = options.model;
    this.timeoutMs = options.timeoutMs ?? 8000;
  }

  async complete(request: ModelRequest): Promise<{ text: string; confidence: number }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const userContent = [
        request.policyContext ? `POLICY:\n${request.policyContext}` : "POLICY: (none on file)",
        `CUSTOMER MESSAGE:\n${request.userMessage}`,
      ].join("\n\n");

      const response = await this.client.messages.create(
        {
          model: this.model,
          max_tokens: 512,
          system: SYSTEM_PROMPT,
          messages: [
            ...(request.history ?? []).map((turn) => ({ role: turn.role, content: turn.content })),
            { role: "user" as const, content: userContent },
          ],
        },
        { signal: controller.signal }
      );

      const textBlock = response.content.find((block) => block.type === "text");
      if (!textBlock || textBlock.type !== "text") {
        throw new RetryableProviderError("Anthropic response contained no text block", "EMPTY_RESPONSE");
      }
      return parseConfidence(textBlock.text);
    } catch (error) {
      if (controller.signal.aborted) {
        throw new TimeoutError(`Anthropic call exceeded ${this.timeoutMs}ms`);
      }
      throw this.classify(error);
    } finally {
      clearTimeout(timer);
    }
  }

  private classify(error: unknown): Error {
    if (error instanceof Anthropic.APIError) {
      // 429 (rate limit) and 5xx are transient; 4xx (auth, bad request) are not.
      if (error.status === 429 || (error.status && error.status >= 500)) {
        return new RetryableProviderError(error.message, `HTTP_${error.status}`);
      }
      return new NonRetryableProviderError(error.message, `HTTP_${error.status ?? "UNKNOWN"}`);
    }
    return new RetryableProviderError(error instanceof Error ? error.message : "Unknown provider error");
  }
}
